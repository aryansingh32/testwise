import type { PetActionId, PetEventRule, PetMicroEventId, PetPeekZone } from '@testwise/shared';
import type { AnimationName } from './assets';
import { createPetRng, type PetRng } from './rng';

export interface PetMicroEvent {
  id: string;
  ruleId: PetMicroEventId;
  priority: number;
  dedupeKey: string;
  createdAt: number;
  expiresAt: number;
  animation: AnimationName;
  messageEn: string;
  messageHi: string;
  actionId?: PetActionId;
  actionLabelEn?: string;
  actionLabelHi?: string;
  actionRoute?: string;
  secondaryActionLabelEn?: string;
  secondaryActionLabelHi?: string;
  secondaryActionRoute?: string;
  scrollAnchorId?: string;
  dismissCategory?: string;
  trackClickEvent?: string;
  trackAdId?: string;
  campaignId?: string;
  copyText?: string;
  copyLabelEn?: string;
  copyLabelHi?: string;
  shareText?: string;
  peekZone?: PetPeekZone;
  targetBell?: boolean;
  allowDuringForm?: boolean;
  explicitUserIntent?: boolean;
}

export class PetEventQueue {
  private queue: PetMicroEvent[] = [];
  private seenKeys = new Map<string, number>();
  private lastRuleAt = new Map<PetMicroEventId, number>();
  private rng: PetRng;

  constructor(seed?: number) {
    this.rng = createPetRng(seed);
  }

  setSeed(seed: number) {
    this.rng = createPetRng(seed);
  }

  getRng() {
    return this.rng;
  }

  canSchedule(rule: PetEventRule | undefined, dedupeKey: string, now = Date.now()): boolean {
    if (rule && !rule.enabled) return false;
    const prevSeen = this.seenKeys.get(dedupeKey);
    if (prevSeen !== undefined && now - prevSeen < 30 * 60_000) return false;
    if (rule && rule.cooldownSeconds > 0) {
      const last = this.lastRuleAt.get(rule.id);
      if (last !== undefined && now - last < rule.cooldownSeconds * 1000) return false;
    }
    return true;
  }

  enqueue(event: PetMicroEvent, rule?: PetEventRule, now = Date.now()): boolean {
    this.prune(now);
    if (!event.id || !event.dedupeKey || !Number.isFinite(event.priority) ||
        !Number.isFinite(event.createdAt) || !Number.isFinite(event.expiresAt) ||
        event.createdAt > now || event.expiresAt <= now || event.expiresAt <= event.createdAt ||
        !event.messageEn.trim() || !event.messageHi.trim()) return false;
    if (!this.canSchedule(rule, event.dedupeKey, now)) return false;

    const existingIdx = this.queue.findIndex((e) => e.dedupeKey === event.dedupeKey);
    if (existingIdx >= 0) return false;

    // Coalesce multiple queued low-priority notifications/discoveries so users aren't spammed.
    if (event.ruleId === 'notification_arrived') {
      const idx = this.queue.findIndex((e) => e.ruleId === 'notification_arrived');
      if (idx >= 0) {
        this.queue[idx] = event;
        return true;
      }
    }

    this.queue.push(event);
    this.queue.sort((a, b) => b.priority - a.priority || a.createdAt - b.createdAt);
    if (this.queue.length > 8) this.queue.length = 8;
    return true;
  }

  peek(now = Date.now()): PetMicroEvent | null {
    this.prune(now);
    return this.queue[0] ?? null;
  }

  peekAll(now = Date.now()): PetMicroEvent[] {
    this.prune(now);
    return [...this.queue];
  }

  remove(id: string) {
    this.queue = this.queue.filter((e) => e.id !== id);
  }

  takeNext(now = Date.now()): PetMicroEvent | null {
    this.prune(now);
    const next = this.queue.shift() ?? null;
    if (next) {
      this.seenKeys.set(next.dedupeKey, now);
      this.lastRuleAt.set(next.ruleId, now);
    }
    return next;
  }

  markHandled(event: Pick<PetMicroEvent, 'dedupeKey' | 'ruleId'>, now = Date.now()) {
    this.seenKeys.set(event.dedupeKey, now);
    this.lastRuleAt.set(event.ruleId, now);
    this.queue = this.queue.filter((e) => e.dedupeKey !== event.dedupeKey);
  }

  clearRule(ruleId: PetMicroEventId) {
    this.queue = this.queue.filter((e) => e.ruleId !== ruleId);
  }

  clearLowPriority(minPriority = 18) {
    this.queue = this.queue.filter((e) => e.priority >= minPriority);
  }

  clearAll() {
    this.queue = [];
  }

  prune(now = Date.now()) {
    this.queue = this.queue.filter((e) => e.expiresAt > now);
    for (const [k, at] of this.seenKeys.entries()) {
      if (now - at > 60 * 60_000) this.seenKeys.delete(k);
    }
  }
}

