import { z } from 'zod';

export const TELEMETRY_EVENT_TYPES = [
  'page_view',
  'page_dwell',
  'click',
  'scroll',
  'route_change',
  'session_start',
  'session_heartbeat',
  'session_end',
  'search',
  'filter',
  'funnel_step',
  'form_submit',
  'api_error',
  'purchase_intent',
  'feature_use',
  'cookie_consent',
  'custom',
] as const;

export const userTelemetryEventSchema = z.object({
  eventType: z.enum(TELEMETRY_EVENT_TYPES),
  route: z.string().trim().min(1).max(300),
  sessionId: z.string().trim().min(1).max(120).optional(),
  visitorId: z.string().trim().min(1).max(120).optional(),
  elementId: z.string().trim().max(160).optional(),
  elementTag: z.string().trim().max(64).optional(),
  elementText: z.string().trim().max(240).optional(),
  x: z.number().min(0).max(20000).optional(),
  y: z.number().min(0).max(50000).optional(),
  viewportW: z.number().int().min(0).max(10000).optional(),
  viewportH: z.number().int().min(0).max(10000).optional(),
  scrollDepth: z.number().min(0).max(100).optional(),
  durationMs: z.number().int().min(0).max(86_400_000).optional(),
  activeMs: z.number().int().min(0).max(300_000).optional(),
  tab: z.string().trim().max(60).optional(),
  searchQuery: z.string().trim().max(200).optional(),
  funnelName: z.string().trim().max(80).optional(),
  funnelStep: z.string().trim().max(80).optional(),
  statusCode: z.number().int().min(0).max(999).optional(),
  referrer: z.string().trim().max(500).optional(),
  deviceFingerprint: z.string().trim().max(160).optional(),
  meta: z.record(z.string(), z.unknown()).optional(),
  timestamp: z.string().datetime().optional(),
});

export const userTelemetryBatchSchema = z.object({
  events: z.array(userTelemetryEventSchema).min(1).max(100),
});

export type UserTelemetryEventInput = z.infer<typeof userTelemetryEventSchema>;

export const blockedIpCreateSchema = z.object({
  ip: z.string().trim().min(3).max(64).optional(),
  cidr: z.string().trim().min(3).max(64).optional(),
  reason: z.string().trim().min(2).max(500),
  isPermanent: z.boolean().optional(),
  expiresAt: z.string().datetime().optional().nullable(),
});

export const blockedDeviceCreateSchema = z.object({
  fingerprint: z.string().trim().min(4).max(200),
  userId: z.string().trim().min(2).max(80).optional().nullable(),
  reason: z.string().trim().min(2).max(500),
  expiresAt: z.string().datetime().optional().nullable(),
});

export const rateLimitRuleSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  path: z.string().trim().min(1).max(200).optional(),
  endpoint: z.string().trim().min(1).max(200).optional(),
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'ALL']).default('ALL'),
  limit: z.number().int().min(1).max(1_000_000),
  windowSeconds: z.number().int().min(1).max(86_400).optional(),
  windowMs: z.number().int().min(1000).max(86_400_000).optional(),
  scope: z.enum(['ip', 'user', 'global']).default('ip'),
  keyGenerator: z.enum(['ip', 'user', 'device', 'composite']).optional(),
  action: z.enum(['block', 'throttle', 'log']).default('block'),
  enabled: z.boolean().default(true),
  description: z.string().trim().max(500).optional().nullable(),
});

export const wafRuleSchema = z.object({
  name: z.string().trim().min(2).max(120),
  pattern: z.string().trim().min(1).max(500).optional(),
  condition: z.string().trim().min(1).max(500).optional(),
  target: z.enum(['uri', 'body', 'headers', 'query', 'ip', 'user_agent']).default('uri'),
  action: z.enum(['block', 'log', 'challenge', 'rate_limit']).default('block'),
  severity: z.enum(['low', 'medium', 'high', 'critical']).default('medium'),
  priority: z.number().int().min(0).max(1000).default(100),
  enabled: z.boolean().default(true),
  testMode: z.boolean().default(false),
  description: z.string().trim().max(500).optional().default(''),
});

export const wafTestSchema = z.object({
  pattern: z.string().trim().min(1).max(500),
  target: z.enum(['uri', 'body', 'headers', 'query', 'ip', 'user_agent']).default('uri'),
  sample: z.string().max(4000),
});

export const fraudAlertUpdateSchema = z.object({
  status: z.enum(['open', 'pending', 'investigating', 'confirmed_fraud', 'false_positive', 'resolved']),
  resolution: z.string().trim().max(1000).optional().nullable(),
  assignedTo: z.string().trim().max(80).optional().nullable(),
  freezeUser: z.boolean().optional(),
  suspendUser: z.boolean().optional(),
});

export const runbookStepSchema = z.object({
  order: z.number().int().min(1).max(100),
  title: z.string().trim().min(1).max(160),
  action: z.string().trim().min(1).max(1000),
  automated: z.boolean().default(false),
});

export const runbookSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().min(2).max(500),
  category: z.string().trim().min(2).max(60).optional(),
  steps: z.array(runbookStepSchema).min(1).max(50),
  triggerConditions: z.array(z.string().trim().max(120)).optional(),
  triggers: z.array(z.string().trim().max(120)).optional(),
  autoExecute: z.boolean().default(false),
});

export const maintenanceWindowSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  title: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().min(2).max(1000),
  scheduledStart: z.string().datetime().optional(),
  scheduledEnd: z.string().datetime().optional(),
  startsAt: z.string().datetime().optional(),
  endsAt: z.string().datetime().optional(),
  affectedServices: z.array(z.string().trim().min(1).max(60)).optional(),
  services: z.array(z.string().trim().min(1).max(60)).optional(),
  status: z.enum(['scheduled', 'active', 'in_progress', 'completed', 'cancelled']).optional(),
});

export const alertRuleSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).default(''),
  metric: z.string().trim().min(2).max(120),
  condition: z.enum(['gt', 'lt', 'eq', 'ne', 'gte', 'lte']),
  threshold: z.number(),
  windowSeconds: z.number().int().min(10).max(86_400).optional(),
  windowMinutes: z.number().int().min(1).max(1440).optional(),
  cooldownMinutes: z.number().int().min(1).max(1440).default(60),
  severity: z.enum(['SEV1', 'SEV2', 'SEV3', 'SEV4', 'low', 'medium', 'high', 'critical']),
  channels: z.array(z.string().trim().min(1).max(60)).optional(),
  notificationChannels: z.array(z.record(z.string(), z.unknown())).optional(),
  enabled: z.boolean().default(true),
});

export const postMortemSchema = z.object({
  incidentId: z.string().trim().min(2).max(80),
  summary: z.string().trim().min(5).max(5000),
  rootCause: z.string().trim().min(5).max(5000),
  impact: z.string().trim().min(2).max(5000),
  timeline: z.array(z.record(z.string(), z.unknown())).default([]),
  actionItems: z.array(z.record(z.string(), z.unknown())).default([]),
  lessonsLearned: z.array(z.string().trim().max(500)).default([]),
  status: z.enum(['draft', 'published']).default('draft'),
});

export const funnelQuerySchema = z.object({
  name: z.string().trim().max(80).default('onboarding_to_purchase'),
  steps: z.array(z.string().trim().min(1).max(80)).min(2).max(10),
  days: z.number().int().min(1).max(365).default(30),
});

export const exportJobCreateSchema = z.object({
  type: z.enum(['users', 'orders', 'transactions', 'attempts', 'audit_logs', 'telemetry', 'user_data', 'audit_log', 'analytics', 'financial', 'full_backup', 'custom']),
  format: z.enum(['csv', 'json', 'xlsx', 'parquet']).default('json'),
  filters: z.record(z.string(), z.unknown()).default({}),
});

export const gdprRequestCreateSchema = z.object({
  userId: z.string().trim().min(2).max(80),
  type: z.enum(['export', 'deletion', 'rectification', 'access', 'erasure', 'portability', 'restriction', 'objection']),
  reason: z.string().trim().max(500).optional(),
});

export const scheduledExportSchema = z.object({
  name: z.string().trim().min(2).max(120),
  type: z.enum(['users', 'orders', 'transactions', 'attempts', 'audit_logs', 'telemetry', 'user_data', 'audit_log', 'analytics', 'financial', 'full_backup', 'custom']),
  format: z.enum(['csv', 'json', 'xlsx', 'parquet']).default('json'),
  schedule: z.string().trim().min(3).max(80),
  cronExpression: z.string().trim().max(80).optional().nullable(),
  filters: z.record(z.string(), z.unknown()).default({}),
  destination: z.string().trim().max(240).optional().nullable(),
  destinationConfig: z.record(z.string(), z.string()).optional(),
  enabled: z.boolean().default(true),
});

export const dataRetentionPolicySchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  entityType: z.string().trim().min(2).max(80).optional(),
  dataType: z.string().trim().min(2).max(80).optional(),
  retentionDays: z.number().int().min(1).max(3650),
  archiveAfterDays: z.number().int().min(1).max(3650).optional().nullable(),
  deleteAfterDays: z.number().int().min(1).max(3650).optional().nullable(),
  action: z.enum(['delete', 'anonymize', 'archive']).default('anonymize'),
  enabled: z.boolean().default(true),
});

export const customDashboardSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).optional().nullable(),
  isDefault: z.boolean().default(false),
});

export const dashboardWidgetSchema = z.object({
  dashboardId: z.string().trim().max(80).optional(),
  title: z.string().trim().min(1).max(120),
  type: z.enum(['metric', 'chart', 'table', 'map', 'timeline', 'slo']),
  query: z.string().trim().min(1).max(500),
  config: z.record(z.string(), z.unknown()).default({}),
  position: z.object({
    x: z.number().int().min(0).max(12),
    y: z.number().int().min(0).max(100),
    w: z.number().int().min(1).max(12),
    h: z.number().int().min(1).max(20),
  }),
});

export const refundWorkflowActionSchema = z.object({
  action: z.enum(['review', 'approve', 'reject', 'process']),
  reason: z.string().trim().max(500).optional(),
  notes: z.string().trim().max(1000).optional(),
});

export const chargebackActionSchema = z.object({
  status: z.enum(['evidence_submitted', 'won', 'lost', 'resolved']),
  evidence: z.record(z.string(), z.unknown()).optional(),
  notes: z.string().trim().max(1000).optional(),
});

export const pciCheckUpdateSchema = z.object({
  status: z.enum(['compliant', 'non_compliant', 'pending']),
  evidence: z.string().trim().max(1000).optional().nullable(),
});
