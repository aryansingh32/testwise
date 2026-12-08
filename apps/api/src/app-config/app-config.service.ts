import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CONFIG_KEYS, CONFIG_REGISTRY, type ConfigKey, type ConfigValue, type PublicAppConfig } from '@testwise/shared';
import { assertInputBudget } from '../common/input-budget';
import { AuditService, type AuditActor } from '../common/audit.service';
import { PrismaService } from '../common/prisma.service';
import { RedisService } from '../common/redis.service';

const CACHE_SECONDS = 30;
/** In-process layer over Redis: config is read many times per request (Redis GET + JSON.parse + zod each time). */
const LOCAL_TTL_MS = 2_000;

/** Server-side detection tuning that must not be readable from the app (it would tell a cheater exactly where the lines are). */
const SERVER_ONLY: Partial<Record<ConfigKey, string[]>> = {
  'proctoring.policy': ['rules', 'autoTerminateAtPoints', 'autoTerminateOnCritical', 'collusionMinSharedWrong', 'collusionMinRatio', 'minSecondsPerAnswer', 'attestationCertDigests', 'attestationFailOpen', 'blockedApps', 'accessibilityAllowlist'],
  'duels.settings': ['xpFromBotDuels'],
  'pet.published': [
    'campaigns',
    'revenueCampaigns',
    'experiments',
    'behaviorRules',
    'psychologyProfiling',
    'collectiveLearning',
    'revenueOptimization',
    'messageTemplates',
    'arbitration',
  ],
};
function redactPublic(key: ConfigKey, value: unknown) {
  const drop = SERVER_ONLY[key];
  if (!drop || typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).filter(([k]) => !drop.includes(k)));
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Recursively merges stored config fields over defaults while keeping arrays intact. */
function mergeConfigDefaults<T>(def: T, stored: unknown): T {
  if (!isPlainObject(def) || !isPlainObject(stored)) return (stored === undefined ? def : stored) as T;
  const out: Record<string, unknown> = { ...def };
  for (const [k, v] of Object.entries(stored)) {
    if (v === undefined) continue;
    const base = out[k];
    out[k] = isPlainObject(base) && isPlainObject(v) ? mergeConfigDefaults(base, v) : v;
  }
  return out as T;
}

function collectDiffPaths(before: unknown, after: unknown, prefix = '', depth = 0): string[] {
  if (before === after || depth > 3) return [];
  if (!isPlainObject(before) || !isPlainObject(after)) {
    return JSON.stringify(before) === JSON.stringify(after) ? [] : [prefix || 'root'];
  }
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const diffs: string[] = [];
  for (const k of keys) {
    const p = prefix ? `${prefix}.${k}` : k;
    diffs.push(...collectDiffPaths(before[k], after[k], p, depth + 1));
    if (diffs.length >= 25) break;
  }
  return diffs.slice(0, 25);
}

const SECRET_MASK = '••••••••';
const ADMIN_SECRET_FIELDS: Partial<Record<ConfigKey, string[]>> = {
  'payments.gateway': ['razorpayKeySecret', 'razorpayWebhookSecret'],
};
function maskAdminSecrets(key: string, value: unknown): unknown {
  const fields = ADMIN_SECRET_FIELDS[key as ConfigKey];
  if (!fields || !isPlainObject(value)) return value;
  const copy: Record<string, unknown> = { ...value };
  for (const f of fields) {
    if (typeof copy[f] === 'string' && copy[f].trim().length > 0) {
      copy[f] = SECRET_MASK;
    }
  }
  return copy;
}
function hasMaskedSecret(key: string, value: unknown): boolean {
  const fields = ADMIN_SECRET_FIELDS[key as ConfigKey];
  if (!fields || !isPlainObject(value)) return false;
  return fields.some((f) => value[f] === SECRET_MASK);
}
function preserveMaskedSecrets(key: string, nextValue: unknown, previousValue: unknown): unknown {
  const fields = ADMIN_SECRET_FIELDS[key as ConfigKey];
  if (!fields || !isPlainObject(nextValue)) return nextValue;
  const copy: Record<string, unknown> = { ...nextValue };
  for (const f of fields) {
    if (copy[f] === SECRET_MASK) {
      if (isPlainObject(previousValue) && typeof previousValue[f] === 'string' && previousValue[f].trim().length > 0) {
        copy[f] = previousValue[f];
      } else {
        copy[f] = '';
      }
    }
  }
  return copy;
}

@Injectable()
export class AppConfigService implements OnModuleInit {
  private readonly logger = new Logger(AppConfigService.name);
  private readonly validators = new Map<string, (value: unknown) => string | null>();
  private readonly local = new Map<string, { exp: number; value: unknown }>();
  private publicCache: { exp: number; value: PublicAppConfig } | null = null;

  async onModuleInit() {
    if (typeof this.redis?.subscribe === 'function') {
      await this.redis.subscribe('config:changed', (payload) => {
        const key = (payload as { key?: string } | null)?.key;
        if (key) this.local.delete(key);
        this.publicCache = null;
      });
    }
  }

  /** Extra business rules a module enforces on a setting (e.g. a gateway must be configured before it is selected). */
  registerValidator(key: ConfigKey, fn: (value: unknown) => string | null) {
    this.validators.set(key, fn);
  }

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly redis: RedisService,
  ) {}

  isKey(key: string): key is ConfigKey {
    return Object.hasOwn(CONFIG_REGISTRY, key);
  }

  /** Stored value merged over the registry default, so new fields get defaults. */
  async get<K extends ConfigKey>(key: K): Promise<ConfigValue<K>> {
    const hit = this.local.get(key);
    if (hit && hit.exp > Date.now()) return structuredClone(hit.value) as ConfigValue<K>;
    const def = CONFIG_REGISTRY[key].default as ConfigValue<K>;
    let stored = await this.redis.getJson<{ v: object | null }>(`config:${key}`);
    if (!stored) {
      const row = await this.prisma.appConfig.findUnique({ where: { key } });
      stored = { v: (row?.value as object) ?? null };
      await this.redis.setJson(`config:${key}`, stored, CACHE_SECONDS);
    }
    let value: ConfigValue<K> = def;
    if (stored.v) {
      const merged = mergeConfigDefaults(def, stored.v);
      const parsed = CONFIG_REGISTRY[key].schema.safeParse(merged);
      if (parsed.success) {
        value = parsed.data as ConfigValue<K>;
      } else {
        this.logger.warn(`Stored config ${key} failed schema validation; using defaults: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
        value = def;
      }
    }
    this.local.set(key, { exp: Date.now() + LOCAL_TTL_MS, value });
    // Callers get their own copy so one request can never mutate what another reads.
    return structuredClone(value);
  }

  async getPublic(): Promise<PublicAppConfig> {
    if (this.publicCache && this.publicCache.exp > Date.now()) return structuredClone(this.publicCache.value);
    const keys = CONFIG_KEYS.filter((k) => CONFIG_REGISTRY[k].public);
    const values = await Promise.all(keys.map((k) => this.get(k)));
    const out: Record<string, unknown> = {};
    keys.forEach((k, i) => (out[k] = redactPublic(k, values[i])));
    this.publicCache = { exp: Date.now() + LOCAL_TTL_MS, value: out as PublicAppConfig };
    return structuredClone(this.publicCache.value);
  }

  async listForAdmin() {
    const rows = await this.prisma.appConfig.findMany();
    const byKey = new Map(rows.map((r) => [r.key, r]));
    return CONFIG_KEYS.map((key) => {
      const row = byKey.get(key);
      const def = CONFIG_REGISTRY[key].default;
      const merged = mergeConfigDefaults(def, row?.value);
      const parsed = CONFIG_REGISTRY[key].schema.safeParse(merged);
      if (row && !parsed.success) {
        this.logger.warn(`Admin list config ${key} v${row.version} fell back to defaults: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
      }
      return {
        key,
        label: CONFIG_REGISTRY[key].label,
        description: CONFIG_REGISTRY[key].description,
        public: CONFIG_REGISTRY[key].public,
        // Values and versions must come from the same DB read, never a stale cache.
        value: maskAdminSecrets(key, parsed.success ? parsed.data : def),
        default: maskAdminSecrets(key, def),
        version: row?.version ?? 0,
        updatedAt: row?.updatedAt ?? null,
      };
    });
  }

  private parseSchema(key: string, value: unknown) {
    if (!this.isKey(key)) throw new NotFoundException(`Unknown config key ${key}`);
    assertInputBudget(value);
    const parsed = CONFIG_REGISTRY[key].schema.safeParse(value);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Invalid config value',
        issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    return parsed.data;
  }

  private runValidator(key: string, value: unknown) {
    const rule = this.validators.get(key)?.(value);
    if (rule) throw new BadRequestException(rule);
    return value as Prisma.InputJsonValue;
  }

  preview(key: string, value: unknown): { value: Prisma.InputJsonValue } | Promise<{ value: Prisma.InputJsonValue }> {
    const parsed = this.parseSchema(key, value);
    if (!hasMaskedSecret(key, parsed)) {
      const validated = this.runValidator(key, parsed);
      return { value: maskAdminSecrets(key, validated) as Prisma.InputJsonValue };
    }
    return Promise.resolve(this.prisma.appConfig?.findUnique?.({ where: { key } }) ?? null).then((existing) => {
      const unmasked = preserveMaskedSecrets(key, parsed, existing?.value);
      this.runValidator(key, unmasked);
      return { value: maskAdminSecrets(key, unmasked) as Prisma.InputJsonValue };
    });
  }

  async restore(key: string, version: number, expectedVersion: number, actor: AuditActor) {
    if (!this.isKey(key)) throw new NotFoundException(`Unknown config key ${key}`);
    if (!Number.isSafeInteger(version) || version < 1 || !Number.isSafeInteger(expectedVersion) || expectedVersion < 0) {
      throw new BadRequestException('Valid source and current versions are required');
    }
    const source = await this.prisma.configChange.findFirst({ where: { key, version } });
    if (!source) throw new NotFoundException('Configuration version not found');
    // Restoration is a new validated, audited write; historical rows never change.
    return this.update(key, source.newValue, actor, expectedVersion, version);
  }

  /** Server-side convenience helper to write a validated, audited config value directly. */
  async set<K extends ConfigKey>(
    key: K,
    value: ConfigValue<K>,
    actor: AuditActor = { type: 'SYSTEM', id: 'system' },
  ) {
    return this.update(key, value, actor);
  }

  async update(key: string, value: unknown, actor: AuditActor, expectedVersion?: number, restoredFromVersion?: number) {
    if (expectedVersion !== undefined && (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0)) {
      throw new BadRequestException('expectedVersion must be a non-negative integer');
    }
    const parsedValue = this.parseSchema(key, value);
    const saved = await this.prisma.$transaction(async (tx) => {
      // An advisory lock also protects the first write, when there is no row to lock.
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
      const existing = await tx.appConfig.findUnique({ where: { key } });
      if (expectedVersion !== undefined && expectedVersion !== (existing?.version ?? 0)) {
        throw new ConflictException('This setting changed since you opened it. Reload the current version before saving.');
      }
      const unmaskedValue = this.runValidator(key, preserveMaskedSecrets(key, parsedValue, existing?.value));
      const version = (existing?.version ?? 0) + 1;
      const row = await tx.appConfig.upsert({
        where: { key },
        create: { key, value: unmaskedValue, version, updatedById: actor.id },
        update: { value: unmaskedValue, version, updatedById: actor.id },
      });
      await tx.configChange.create({
        data: {
          key,
          version,
          oldValue: existing ? (existing.value as Prisma.InputJsonValue) : Prisma.DbNull,
          newValue: unmaskedValue,
          changedById: actor.id ?? 'system',
        },
      });
      const changedFields = collectDiffPaths(existing?.value ?? (this.isKey(key) ? CONFIG_REGISTRY[key].default : {}), unmaskedValue);
      await this.audit.log(
        actor,
        {
          action: 'config.update',
          entityType: 'AppConfig',
          entityId: key,
          before: maskAdminSecrets(key, existing?.value),
          after: maskAdminSecrets(key, unmaskedValue),
          meta: {
            changedFields,
            version,
            ...(restoredFromVersion !== undefined ? { restoredFromVersion } : {}),
          },
        },
        tx,
      );
      return row;
    });
    await this.redis?.del?.(`config:${key}`);
    this.local.delete(key);
    this.publicCache = null;
    await this.redis?.publish?.('config:changed', { key });
    return { ...saved, value: maskAdminSecrets(key, saved.value) };
  }

  async history(key: string) {
    if (!this.isKey(key)) throw new NotFoundException(`Unknown config key ${key}`);
    const rows = await this.prisma.configChange.findMany({ where: { key }, orderBy: { createdAt: 'desc' }, take: 50 });
    return rows.map((r) => ({
      ...r,
      oldValue: maskAdminSecrets(key, r.oldValue),
      newValue: maskAdminSecrets(key, r.newValue),
    }));
  }
}
