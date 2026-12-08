/**
 * Collective Learning & Safe Interaction Telemetry — Local-only model cache plus
 * consent-gated, anonymized interaction batching (`impression`, `click`, `dismiss`).
 * Never calls admin-restricted endpoints or fabricates rewards/revenue on client.
 */
import {
  normalizePetRoute,
  type CollectiveLearningModel,
  type PetBehaviorProfile,
  type PetConfig,
  type PetContextDto,
  type UserPsychologyProfile,
} from '@testwise/shared';
import { api } from '../lib/api';
import { storage } from '../lib/storage';

const INITIAL_SYNC_DELAY_MS = 30_000;
const DEFAULT_FLUSH_INTERVAL_MS = 30_000;
const MAX_LOCAL_EVENTS = 500;
const MAX_API_BATCH_SIZE = 100;
const ALLOWED_INTERACTION_TYPES = new Set<LocalAnalyticsEvent['eventType']>(['impression', 'click', 'dismiss']);

type MessageEffectivenessEntry = CollectiveLearningModel['messageEffectiveness'][string];
type RevenueDriverEntry = CollectiveLearningModel['revenueDrivers'][number];

export interface LocalAnalyticsEvent {
  clientId?: string;
  userId: string;
  sessionId: string;
  timestamp: number;
  eventType: 'impression' | 'click' | 'dismiss' | 'conversion' | 'revenue';
  context: {
    route: string;
    petState: string;
    triggerId: string;
    variantId: string;
    experimentId?: string;
  };
  userPsychology?: UserPsychologyProfile;
  outcome?: {
    action?: string;
    revenue?: number;
    coinsSpent?: number;
    timeToAction?: number;
  };
}

export interface TelemetryConsentOptions {
  telemetryConsent?: boolean;
  personalizationConsent?: boolean;
  analyticsEnabled?: boolean;
}

let activeUserId: string | null = null;
let activeAnalyticsEnabled = true;
let activeTelemetryConsent = true;
let activeBatchSize = 50;
let initialSyncTimer: ReturnType<typeof setTimeout> | null = null;
let periodicSyncTimer: ReturnType<typeof setInterval> | null = null;
let syncInFlight = false;
let loopGeneration = 0;
let eventSeq = 0;
const storageLocks = new Map<string, Promise<void>>();

function modelStorageKey(userId: string): string {
  return `pet:collective:${userId}:model`;
}

function eventsStorageKey(userId: string): string {
  return `pet:collective:${userId}:events`;
}

function withStorageLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  const prev = storageLocks.get(userId) ?? Promise.resolve();
  let resolveNext!: () => void;
  const gate = new Promise<void>((res) => {
    resolveNext = res;
  });
  const chained = prev.then(() => gate);
  storageLocks.set(userId, chained);

  return prev
    .then(fn)
    .finally(() => {
      resolveNext();
      if (storageLocks.get(userId) === chained) {
        storageLocks.delete(userId);
      }
    });
}

function eventKey(ev: LocalAnalyticsEvent): string {
  if (ev.clientId) return ev.clientId;
  return `legacy:${ev.timestamp}:${ev.sessionId}:${ev.eventType}:${ev.context?.triggerId ?? ''}:${ev.context?.variantId ?? ''}`;
}

function safeRoutePath(rawRoute: string): string {
  const norm = normalizePetRoute(rawRoute);
  return /^\/[a-zA-Z0-9/_:-]*$/.test(norm) ? norm.slice(0, 180) : '/';
}

function sanitizeStoredEvent(event: LocalAnalyticsEvent, clientId?: string): LocalAnalyticsEvent {
  const cleanOutcome =
    event.outcome && (event.outcome.action || typeof event.outcome.timeToAction === 'number')
      ? {
          ...(event.outcome.action ? { action: String(event.outcome.action).slice(0, 80) } : {}),
          ...(typeof event.outcome.timeToAction === 'number' && Number.isFinite(event.outcome.timeToAction)
            ? { timeToAction: Math.max(0, Math.round(event.outcome.timeToAction)) }
            : {}),
        }
      : undefined;

  return {
    clientId: clientId ?? event.clientId ?? `${Date.now()}_${++eventSeq}`,
    userId: event.userId,
    sessionId: String(event.sessionId).slice(0, 120),
    timestamp: Number.isFinite(event.timestamp) ? Math.floor(event.timestamp) : Date.now(),
    eventType: event.eventType,
    context: {
      route: safeRoutePath(event.context.route),
      petState: String(event.context.petState || 'IDLE').slice(0, 60),
      triggerId: String(event.context.triggerId || '').slice(0, 80),
      variantId: String(event.context.variantId || '').slice(0, 80),
      ...(event.context.experimentId ? { experimentId: String(event.context.experimentId).slice(0, 60) } : {}),
    },
    ...(cleanOutcome ? { outcome: cleanOutcome } : {}),
  };
}

function safeParseModel(raw: string | null): CollectiveLearningModel | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof (parsed as CollectiveLearningModel).version === 'number' &&
      typeof (parsed as CollectiveLearningModel).trainedAt === 'string'
    ) {
      return parsed as CollectiveLearningModel;
    }
  } catch {
    // Ignore corrupted storage entry
  }
  return null;
}

function safeParseEvents(raw: string | null): LocalAnalyticsEvent[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter(
        (ev): ev is LocalAnalyticsEvent =>
          Boolean(ev) &&
          typeof ev === 'object' &&
          typeof (ev as LocalAnalyticsEvent).userId === 'string' &&
          typeof (ev as LocalAnalyticsEvent).sessionId === 'string' &&
          typeof (ev as LocalAnalyticsEvent).timestamp === 'number' &&
          ALLOWED_INTERACTION_TYPES.has((ev as LocalAnalyticsEvent).eventType),
      );
    }
  } catch {
    // Ignore corrupted storage entry
  }
  return [];
}

/** Updates active telemetry consent & analytics toggle safely at runtime. */
export function setCollectiveTelemetryConsent(telemetryConsent: boolean, analyticsEnabled = activeAnalyticsEnabled): void {
  activeTelemetryConsent = telemetryConsent;
  activeAnalyticsEnabled = analyticsEnabled;
  if (!telemetryConsent || !analyticsEnabled) {
    if (initialSyncTimer !== null) {
      clearTimeout(initialSyncTimer);
      initialSyncTimer = null;
    }
    if (periodicSyncTimer !== null) {
      clearInterval(periodicSyncTimer);
      periodicSyncTimer = null;
    }
  }
}

/** Stops any active background sync timers and clears the active session reference. */
export function disposeCollectiveLearning(): void {
  loopGeneration++;
  activeUserId = null;
  activeAnalyticsEnabled = true;
  activeTelemetryConsent = true;
  activeBatchSize = 50;
  if (initialSyncTimer !== null) {
    clearTimeout(initialSyncTimer);
    initialSyncTimer = null;
  }
  if (periodicSyncTimer !== null) {
    clearInterval(periodicSyncTimer);
    periodicSyncTimer = null;
  }
}

/**
 * Initializes local collective model cache and starts the safe analytics flush loop
 * when `analytics.enabled !== false` and `telemetryConsent !== false`.
 * Never calls admin-restricted `GET /v1/pet/collective-model`.
 */
export async function initializeCollectiveLearning(
  config: PetConfig,
  userId = 'anonymous',
  consent?: TelemetryConsentOptions,
): Promise<CollectiveLearningModel | null> {
  disposeCollectiveLearning();
  if (!userId) return null;

  const analyticsEnabled = config.analytics?.enabled !== false && consent?.analyticsEnabled !== false;
  const telemetryAllowed = consent?.telemetryConsent !== false;
  activeUserId = userId;
  activeAnalyticsEnabled = analyticsEnabled;
  activeTelemetryConsent = telemetryAllowed;
  activeBatchSize = Math.max(1, Math.min(MAX_API_BATCH_SIZE, config.analytics?.eventBatchSize ?? 50));
  const gen = loopGeneration;

  let model: CollectiveLearningModel | null = null;
  if (consent?.personalizationConsent === false) {
    await storage.remove(modelStorageKey(userId)).catch(() => undefined);
  } else if (config.collectiveLearning?.enabled) {
    model = await loadCachedModel(userId);
    if (gen !== loopGeneration || activeUserId !== userId) return null;
  }

  if (analyticsEnabled && telemetryAllowed) {
    startSyncLoop(config, userId, gen);
  }
  return model;
}

async function loadCachedModel(userId: string): Promise<CollectiveLearningModel | null> {
  try {
    const data = await storage.get(modelStorageKey(userId));
    return safeParseModel(data);
  } catch {
    return null;
  }
}

function startSyncLoop(config: PetConfig, userId: string, gen: number): void {
  const flushSeconds = config.analytics?.flushIntervalSeconds ?? 30;
  const intervalMs = Math.max(5_000, Math.min(3_600_000, flushSeconds * 1000 || DEFAULT_FLUSH_INTERVAL_MS));
  const initialDelayMs = Math.min(INITIAL_SYNC_DELAY_MS, intervalMs);

  initialSyncTimer = setTimeout(() => {
    initialSyncTimer = null;
    if (gen === loopGeneration && activeUserId === userId) {
      void syncWithServer(userId, gen);
    }
  }, initialDelayMs);

  periodicSyncTimer = setInterval(() => {
    if (gen === loopGeneration && activeUserId === userId) {
      void syncWithServer(userId, gen);
    }
  }, intervalMs);
}

async function syncWithServer(userId: string, gen: number): Promise<void> {
  if (syncInFlight || gen !== loopGeneration || activeUserId !== userId) return;
  if (!activeAnalyticsEnabled || !activeTelemetryConsent) return;
  syncInFlight = true;
  try {
    await flushAnalyticsEvents(userId, gen);
  } catch {
    // Keep existing local state intact on transient errors
  } finally {
    syncInFlight = false;
  }
}

/**
 * Records a safe anonymized interaction event (`impression`, `click`, `dismiss`)
 * when telemetry consent and analytics collection are enabled.
 */
export async function recordAnalyticsEvent(
  event: LocalAnalyticsEvent,
  options?: TelemetryConsentOptions,
): Promise<void> {
  if (!event.userId || !event.sessionId) return;
  if (!ALLOWED_INTERACTION_TYPES.has(event.eventType)) return;
  const telemetryAllowed = options?.telemetryConsent ?? activeTelemetryConsent;
  const analyticsEnabled = options?.analyticsEnabled ?? activeAnalyticsEnabled;
  if (telemetryAllowed === false || analyticsEnabled === false) return;

  const cleanEvent = sanitizeStoredEvent(event);
  await withStorageLock(event.userId, async () => {
    try {
      const key = eventsStorageKey(event.userId);
      const events = safeParseEvents(await storage.get(key));
      events.push(cleanEvent);
      const trimmed = events.length > MAX_LOCAL_EVENTS ? events.slice(-MAX_LOCAL_EVENTS) : events;
      await storage.set(key, JSON.stringify(trimmed));
    } catch {
      // Ignore storage failure
    }
  });
}

/**
 * Flushes batched safe interaction events (`impression`, `click`, `dismiss`) to
 * `/v1/pet/analytics/batch` without dropping events appended or trimmed mid-flight.
 */
export async function flushAnalyticsEvents(
  userId: string,
  gen = loopGeneration,
  options?: TelemetryConsentOptions,
): Promise<void> {
  if (!userId) return;
  const telemetryAllowed = options?.telemetryConsent ?? activeTelemetryConsent;
  const analyticsEnabled = options?.analyticsEnabled ?? activeAnalyticsEnabled;
  if (telemetryAllowed === false || analyticsEnabled === false) return;

  const key = eventsStorageKey(userId);
  const batchLimit = Math.max(1, Math.min(MAX_API_BATCH_SIZE, activeBatchSize));

  const batch = await withStorageLock(userId, async () => {
    try {
      const events = safeParseEvents(await storage.get(key));
      return events.slice(0, batchLimit);
    } catch {
      return [] as LocalAnalyticsEvent[];
    }
  });

  if (batch.length === 0) return;

  const payloadEvents = batch.map((ev) => ({
    sessionId: ev.sessionId,
    timestamp: ev.timestamp,
    eventType: ev.eventType,
    route: safeRoutePath(ev.context.route),
    context: {
      route: safeRoutePath(ev.context.route),
      petState: String(ev.context.petState || 'IDLE').slice(0, 60),
      triggerId: String(ev.context.triggerId || '').slice(0, 80),
      variantId: String(ev.context.variantId || '').slice(0, 80),
      ...(ev.context.experimentId ? { experimentId: String(ev.context.experimentId).slice(0, 60) } : {}),
    },
    ...(ev.outcome?.action || typeof ev.outcome?.timeToAction === 'number'
      ? {
          outcome: {
            ...(ev.outcome.action ? { action: String(ev.outcome.action).slice(0, 80) } : {}),
            ...(typeof ev.outcome.timeToAction === 'number' && Number.isFinite(ev.outcome.timeToAction)
              ? { timeToAction: Math.max(0, Math.round(ev.outcome.timeToAction)) }
              : {}),
          },
        }
      : {}),
  }));

  try {
    await api('/v1/pet/analytics/batch', {
      method: 'POST',
      body: {
        sessionId: batch[0].sessionId,
        events: payloadEvents,
      },
      idempotent: true,
    });
  } catch {
    // Preserve queued events for retry on next flush
    return;
  }

  if (gen !== loopGeneration) return;

  const sentIds = new Set(batch.map((ev) => eventKey(ev)));
  await withStorageLock(userId, async () => {
    try {
      const latest = safeParseEvents(await storage.get(key));
      const remaining = latest.filter((ev) => !sentIds.has(eventKey(ev)));
      await storage.set(key, JSON.stringify(remaining));
    } catch {
      // Ignore storage write error
    }
  });
}

/**
 * Computes local pattern updates from recent user behavior for real-time personalization.
 */
export function computeLocalPatterns(
  _ctx: PetContextDto,
  _userProfile: UserPsychologyProfile,
  _behaviorProfile: PetBehaviorProfile,
  recentEvents: LocalAnalyticsEvent[],
): Partial<CollectiveLearningModel> {
  const segmentResponseRates: CollectiveLearningModel['segmentResponseRates'] = {};
  const messageEffectiveness: CollectiveLearningModel['messageEffectiveness'] = {};
  const revenueDrivers: CollectiveLearningModel['revenueDrivers'] = [];
  const banditArms: CollectiveLearningModel['banditArms'] = {};

  const segmentActionCounts = new Map<string, Map<string, { impressions: number; clicks: number; conversions: number; revenue: number }>>();

  for (const event of recentEvents) {
    if (event.eventType === 'impression' || event.eventType === 'click' || event.eventType === 'conversion') {
      const segment = event.userPsychology?.segments?.[0] || 'general';
      const action = event.context.triggerId;

      let actionMap = segmentActionCounts.get(segment);
      if (!actionMap) {
        actionMap = new Map();
        segmentActionCounts.set(segment, actionMap);
      }

      let stats = actionMap.get(action);
      if (!stats) {
        stats = { impressions: 0, clicks: 0, conversions: 0, revenue: 0 };
        actionMap.set(action, stats);
      }

      if (event.eventType === 'impression') stats.impressions++;
      else if (event.eventType === 'click') stats.clicks++;
      else if (event.eventType === 'conversion') {
        stats.conversions++;
        stats.revenue += event.outcome?.revenue ?? 0;
      }
    }
  }

  for (const [segment, actionMap] of segmentActionCounts) {
    segmentResponseRates[segment] = {};
    for (const [action, stats] of actionMap) {
      segmentResponseRates[segment][action] = stats.impressions > 0 ? stats.clicks / stats.impressions : 0;
    }
  }

  const templateStats = new Map<string, { impressions: number; clicks: number; conversions: number; revenue: number }>();
  for (const event of recentEvents) {
    const templateId = event.context.variantId;
    let stats = templateStats.get(templateId);
    if (!stats) {
      stats = { impressions: 0, clicks: 0, conversions: 0, revenue: 0 };
      templateStats.set(templateId, stats);
    }

    if (event.eventType === 'impression') stats.impressions++;
    else if (event.eventType === 'click') stats.clicks++;
    else if (event.eventType === 'conversion') {
      stats.conversions++;
      stats.revenue += event.outcome?.revenue ?? 0;
    }
  }

  for (const [templateId, stats] of templateStats) {
    messageEffectiveness[templateId] = {
      impressions: stats.impressions,
      clicks: stats.clicks,
      conversions: stats.conversions,
      revenue: stats.revenue,
      ctr: stats.impressions > 0 ? stats.clicks / stats.impressions : 0,
      cvr: stats.clicks > 0 ? stats.conversions / stats.clicks : 0,
      rpm: stats.impressions > 0 ? stats.revenue / (stats.impressions / 1000) : 0,
    };
  }

  for (const [templateId, stats] of templateStats) {
    const context = templateId.split(':')[0] || 'default';
    if (!banditArms[context]) {
      banditArms[context] = { arms: [], context };
    }
    const arm = banditArms[context].arms.find((a) => a.action === templateId);
    const ctr = stats.impressions > 0 ? stats.clicks / stats.impressions : 0;
    const ucb = ctr + Math.sqrt((2 * Math.log(stats.impressions + 1)) / Math.max(1, stats.clicks));

    if (arm) {
      arm.reward = ctr;
      arm.pulls = stats.clicks;
      arm.ucb = ucb;
    } else {
      banditArms[context].arms.push({
        action: templateId,
        reward: ctr,
        pulls: stats.clicks,
        ucb,
      });
    }
  }

  return { segmentResponseRates, messageEffectiveness, revenueDrivers, banditArms };
}

/**
 * Merges server model with local patterns (client-side model update).
 */
export function mergeModels(
  serverModel: CollectiveLearningModel,
  localPatterns: Partial<CollectiveLearningModel>,
  weight = 0.3,
): CollectiveLearningModel {
  return {
    ...serverModel,
    segmentResponseRates: mergeMaps(
      serverModel.segmentResponseRates,
      localPatterns.segmentResponseRates ?? {},
      weight,
    ),
    messageEffectiveness: mergeEffectiveness(
      serverModel.messageEffectiveness,
      localPatterns.messageEffectiveness ?? {},
      weight,
    ),
    revenueDrivers: mergeRevenueDrivers(
      serverModel.revenueDrivers,
      localPatterns.revenueDrivers ?? [],
    ),
    banditArms: mergeBanditArms(
      serverModel.banditArms,
      localPatterns.banditArms ?? {},
      weight,
    ),
    version: serverModel.version,
    trainedAt: serverModel.trainedAt,
    trainingSamples: serverModel.trainingSamples,
    psychologyModel: serverModel.psychologyModel,
  };
}

function mergeMaps(
  server: Record<string, Record<string, number>>,
  local: Record<string, Record<string, number>>,
  weight: number,
): Record<string, Record<string, number>> {
  const merged: Record<string, Record<string, number>> = { ...server };

  for (const [segment, actions] of Object.entries(local)) {
    merged[segment] = { ...(merged[segment] ?? {}) };
    for (const [action, rate] of Object.entries(actions)) {
      const serverRate = merged[segment][action] ?? 0;
      merged[segment][action] = serverRate * (1 - weight) + rate * weight;
    }
  }

  return merged;
}

function mergeEffectiveness(
  server: Record<string, MessageEffectivenessEntry>,
  local: Record<string, MessageEffectivenessEntry>,
  weight: number,
): Record<string, MessageEffectivenessEntry> {
  const merged: Record<string, MessageEffectivenessEntry> = { ...server };

  for (const [templateId, stats] of Object.entries(local)) {
    const existing = merged[templateId];
    if (!existing) {
      merged[templateId] = { ...stats };
    } else {
      merged[templateId] = {
        impressions: existing.impressions + stats.impressions,
        clicks: existing.clicks + stats.clicks,
        conversions: existing.conversions + stats.conversions,
        revenue: existing.revenue + stats.revenue,
        ctr: existing.ctr * (1 - weight) + stats.ctr * weight,
        cvr: existing.cvr * (1 - weight) + stats.cvr * weight,
        rpm: existing.rpm * (1 - weight) + stats.rpm * weight,
      };
    }
  }

  return merged;
}

function mergeRevenueDrivers(
  server: RevenueDriverEntry[],
  local: RevenueDriverEntry[],
): RevenueDriverEntry[] {
  const merged = [...server];
  const existingKeys = new Set(server.map((d) => `${d.condition}:${d.action}`));

  for (const driver of local) {
    const key = `${driver.condition}:${driver.action}`;
    if (!existingKeys.has(key)) {
      existingKeys.add(key);
      merged.push(driver);
    } else {
      const idx = merged.findIndex((d) => `${d.condition}:${d.action}` === key);
      if (idx >= 0 && driver.confidence > merged[idx].confidence) {
        merged[idx] = driver;
      }
    }
  }

  return merged;
}

interface BanditArm {
  action: string;
  reward: number;
  pulls: number;
  ucb: number;
}

interface BanditData {
  arms: BanditArm[];
  context: string;
}

function mergeBanditArms(
  server: Record<string, BanditData>,
  local: Record<string, BanditData>,
  weight: number,
): Record<string, BanditData> {
  const merged: Record<string, BanditData> = { ...server };

  for (const [context, data] of Object.entries(local)) {
    if (!merged[context]) {
      merged[context] = { context: data.context, arms: data.arms.map((a) => ({ ...a })) };
    } else {
      const serverArms = merged[context].arms.map((a) => ({ ...a }));
      const armMap = new Map(serverArms.map((a) => [a.action, a]));

      for (const localArm of data.arms) {
        const serverArm = armMap.get(localArm.action);
        if (serverArm) {
          serverArm.reward = serverArm.reward * (1 - weight) + localArm.reward * weight;
          serverArm.pulls += localArm.pulls;
          serverArm.ucb =
            serverArm.reward + Math.sqrt((2 * Math.log(serverArm.pulls + 1)) / Math.max(1, serverArm.pulls));
        } else {
          serverArms.push({ ...localArm });
        }
      }
      merged[context] = { context: merged[context].context, arms: serverArms };
    }
  }

  return merged;
}

/**
 * Gets recent analytics events from user-scoped local storage.
 */
export async function getRecentAnalyticsEvents(userId: string, limit = 200): Promise<LocalAnalyticsEvent[]> {
  if (!userId) return [];
  try {
    const events = safeParseEvents(await storage.get(eventsStorageKey(userId)));
    return events.slice(-limit);
  } catch {
    return [];
  }
}

export type { CollectiveLearningModel } from '@testwise/shared';
