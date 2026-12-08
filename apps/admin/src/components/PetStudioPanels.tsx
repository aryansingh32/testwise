import { type ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, RefreshCw, Sparkles, TrendingUp } from 'lucide-react';
import {
  formatRupees,
  PET_ANCHOR_CATALOG,
  PET_ANCHOR_GROUPS,
  PET_ANIMATIONS,
  PET_AUDIENCE_SEGMENTS,
  PET_EVENT_NAMES,
  PET_PAGE_REGISTRY,
  type ABExperiment,
  type BehaviorRule,
  type CollectiveLearningConfig,
  type MessageTemplate,
  type MessageVariant,
  type PetSegmentDefinition,
  type PetSegmentId,
  type PsychologyProfiling,
  type RevenueCampaign,
  type RevenueOptimization,
} from '@testwise/shared';
import {
  api,
  formatDurationHms,
  trainPetCollectiveModel,
  type CollectiveElementDriver,
  type CollectiveFunnelDriver,
  type CollectiveModelResponse,
  type CollectiveOptimalTiming,
} from '../lib/api';
import {
  Badge,
  Button,
  Card,
  CsvInput,
  DraftNumberInput,
  Empty,
  ErrorBox,
  Field,
  Input,
  Select,
  Textarea,
  Toggle,
  cx,
  fmtDate,
  fromLocalInput,
  toLocalInput,
} from './ui';

const TRAIT_KEYS = [
  'openness',
  'conscientiousness',
  'extraversion',
  'agreeableness',
  'neuroticism',
  'competitiveness',
  'lossAversion',
  'instantGratification',
] as const;

type TraitKey = (typeof TRAIT_KEYS)[number];

const TEMPLATE_CATEGORIES: MessageTemplate['category'][] = [
  'greeting',
  'topup',
  'contest',
  'duel',
  'series',
  'referral',
  'retention',
  'celebration',
  'streak_risk',
  'skill_gap',
  'social_proof',
  'urgency',
  'loss_aversion',
  'personalized_offer',
];

const REVENUE_ACTIONS: RevenueCampaign['type'][] = [
  'topup',
  'contest_entry',
  'duel',
  'series_purchase',
  'referral',
  'retention',
  'cross_sell',
];

const BEHAVIOR_ACTIONS: BehaviorRule['action']['type'][] = [
  'show_message',
  'highlight_element',
  'navigate',
  'trigger_campaign',
  'update_trait',
  'schedule_followup',
  'suppress_pet',
];

const TRIGGER_CONDITION_OPERATORS = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'nin', 'contains'] as const;
type TriggerConditionOperator = (typeof TRIGGER_CONDITION_OPERATORS)[number];

const TRIGGER_CONDITION_FIELDS = [
  { value: 'route', label: 'Current route (e.g. /home)' },
  { value: 'hour', label: 'IST hour (0–23)' },
  { value: 'dayOfWeek', label: 'Day of week (0=Sun..6=Sat)' },
  { value: 'isWeekend', label: 'Is weekend (true/false)' },
  { value: 'isPeakHour', label: 'Is peak study hour (true/false)' },
  { value: 'availableCoins', label: 'Available coin balance' },
  { value: 'testsCompleted', label: 'Tests completed count' },
  { value: 'streakDays', label: 'Current streak days' },
  { value: 'motivationLevel', label: 'Motivation level (low/medium/high)' },
  { value: 'frustrationLevel', label: 'Frustration level (0–1)' },
  { value: 'urgencySignals', label: 'Urgency signals (array)' },
  { value: 'traits.competitiveness', label: 'Trait: competitiveness (0–1)' },
  { value: 'traits.conscientiousness', label: 'Trait: conscientiousness (0–1)' },
  { value: 'traits.openness', label: 'Trait: openness (0–1)' },
] as const;

const NUMERIC_TRIGGER_FIELDS = new Set([
  'hour',
  'dayOfWeek',
  'availableCoins',
  'testsCompleted',
  'streakDays',
  'frustrationLevel',
  'traits.competitiveness',
  'traits.conscientiousness',
  'traits.openness',
]);

export interface ExperimentTelemetrySummary {
  experiment: string;
  usersExposed: number;
  interactions: number;
  clicks: number;
  dismissals: number;
  paidOrdersCount: number;
  grossRevenuePaise: number;
  refundedPaise: number;
  gatewayFeesPaise: number;
  netContributionPaise: number;
}

export interface PanelFocusRequest {
  path: string;
  nonce: number;
}

const ANCHOR_META_MAP = new Map(
  PET_ANCHOR_GROUPS.flatMap((g) =>
    g.anchors.map((a) => [
      a.id,
      { route: g.route, titleEn: g.titleEn, labelEn: a.labelEn, conditional: Boolean(a.conditional) },
    ]),
  ),
);

/** Normalize an identifier to safe lowercase slug characters (`[a-z0-9_.-]`). */
export function sanitizeId(raw: string, fallback = 'item'): string {
  const cleaned = raw.toLowerCase().replace(/[^a-z0-9_.-]/g, '').slice(0, 80);
  return cleaned || fallback;
}

/** Normalize route target arrays to valid leading-slash path patterns (max 12). */
export function sanitizeRoutes(routes: string[]): string[] {
  return routes
    .map((r) => r.trim())
    .filter(Boolean)
    .map((r) => (r.startsWith('/') ? r : `/${r}`).replace(/[^a-zA-Z0-9/_:*-]/g, ''))
    .filter((r) => /^\/[a-zA-Z0-9/_:*-]*$/.test(r))
    .slice(0, 12);
}

/** Normalize an optional action route to a leading-slash path without query/unsafe characters. */
export function sanitizeActionRoute(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const prefixed = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return prefixed.replace(/[^a-zA-Z0-9/_:-]/g, '');
}

let panelSeq = 0;
function nextUniqueId(prefix: string, existing: { id: string }[]): string {
  const taken = new Set(existing.map((e) => e.id));
  let candidate = `${prefix}.${Date.now().toString(36)}`;
  while (taken.has(candidate)) {
    panelSeq += 1;
    candidate = `${prefix}.${Date.now().toString(36)}_${panelSeq}`;
  }
  return candidate;
}

function extractIndexedFocus(focusRequest: PanelFocusRequest | null | undefined, prefix: string): number | null {
  if (!focusRequest?.path.startsWith(`${prefix}.`)) return null;
  const idx = Number(focusRequest.path.slice(prefix.length + 1).split('.')[0]);
  return Number.isInteger(idx) && idx >= 0 ? idx : null;
}

/* -------------------------------------------------------------------------- */
/* Shared Accessible Studio Primitives                                        */
/* -------------------------------------------------------------------------- */

/** Accessible horizontally scrollable table wrapper with unique region label. */
export function PetTable({
  head,
  children,
  ariaLabel,
  striped = true,
}: {
  head: ReactNode[];
  children: ReactNode;
  ariaLabel: string;
  striped?: boolean;
}) {
  return (
    <div
      className="data-table-scroll w-full min-w-0 overflow-x-auto overscroll-x-contain rounded-2xl border border-slate-200/90 bg-white shadow-sm dark:border-slate-700 dark:bg-[#142039]"
      role="region"
      tabIndex={0}
      aria-label={ariaLabel}
    >
      <table className="min-w-max w-full text-left text-sm tabular-nums">
        <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300">
          <tr>
            {head.map((h, i) => (
              <th key={i} scope="col" className="whitespace-nowrap px-4 py-3">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody
          className={cx(
            'divide-y divide-slate-100 dark:divide-slate-700/70',
            striped && '[&>tr:nth-child(even)]:bg-slate-50/50 dark:[&>tr:nth-child(even)]:bg-slate-800/35',
          )}
        >
          {children}
        </tbody>
      </table>
    </div>
  );
}

/** Field wrapper tagged with `data-field-path` for programmatic scroll + focus on validation failures. */
export function ValidatedField({
  fieldPath,
  label,
  hint,
  error,
  children,
  className,
}: {
  fieldPath?: string;
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div data-field-path={fieldPath} className={cx('min-w-0', className)}>
      <Field label={label} hint={hint} error={error}>
        {children}
      </Field>
    </div>
  );
}

/** Semantic `<fieldset>` + `<legend>` container for checkbox and switch groups. */
export function CheckboxGroupFieldset({
  legend,
  hint,
  error,
  children,
  className,
}: {
  legend: string;
  hint?: string;
  error?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <fieldset
      className={cx(
        'space-y-2 rounded-xl border p-4',
        error ? 'border-rose-300 dark:border-rose-700' : 'border-slate-200 dark:border-slate-700',
        className,
      )}
    >
      <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
        {legend}
      </legend>
      {hint && <p className="text-xs text-slate-600 dark:text-slate-300">{hint}</p>}
      {children}
      {error && (
        <p role="alert" className="text-xs font-medium text-rose-700 dark:text-rose-300">
          {error}
        </p>
      )}
    </fieldset>
  );
}

/** Shared audience segment checkbox fieldset backed by `PET_AUDIENCE_SEGMENTS`. */
export function SegmentSelectorFieldset({
  legend,
  selected,
  onToggle,
  disabled,
  error,
  className,
}: {
  legend: string;
  selected: PetSegmentId[];
  onToggle: (segment: PetSegmentId) => void;
  disabled?: boolean;
  error?: string;
  className?: string;
}) {
  return (
    <CheckboxGroupFieldset legend={legend} error={error} className={className}>
      <div className="flex flex-wrap gap-2">
        {PET_AUDIENCE_SEGMENTS.map((seg) => (
          <label
            key={seg}
            className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-xs text-slate-800 dark:border-slate-700 dark:text-slate-100"
          >
            <input
              type="checkbox"
              disabled={disabled}
              checked={selected.includes(seg)}
              onChange={() => onToggle(seg)}
            />
            {seg}
          </label>
        ))}
      </div>
    </CheckboxGroupFieldset>
  );
}

/** Searchable `<datalist>` populated from the canonical 44-route `PET_PAGE_REGISTRY`. */
export function RouteDatalist({ id, includeWildcard = false }: { id: string; includeWildcard?: boolean }) {
  return (
    <datalist id={id}>
      {includeWildcard && <option value="*">* — All eligible routes</option>}
      {PET_PAGE_REGISTRY.map((page) => (
        <option key={page.routePattern} value={page.routePattern}>
          {page.titleEn} ({page.mode})
        </option>
      ))}
    </datalist>
  );
}

/** Canonical grouped & searchable anchor picker powered by `PET_ANCHOR_GROUPS` and `PET_ANCHOR_CATALOG`. */
export function AnchorPickerField({
  label,
  value,
  onChange,
  disabled,
  error,
  fieldPath,
  placeholder = 'e.g. home.coins',
  className,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  error?: string;
  fieldPath?: string;
  placeholder?: string;
  className?: string;
}) {
  const listId = useId();
  const trimmed = value.trim();
  const meta = trimmed ? ANCHOR_META_MAP.get(trimmed) : undefined;
  const known = !trimmed || PET_ANCHOR_CATALOG.includes(trimmed);
  const resolvedHint = meta
    ? `${meta.titleEn} (${meta.route}) — ${meta.labelEn}${meta.conditional ? ' · conditional' : ''}`
    : !known
      ? 'Custom anchor (not in canonical PET_ANCHOR_CATALOG)'
      : `Pick from ${PET_ANCHOR_CATALOG.length} canonical anchors across ${PET_ANCHOR_GROUPS.length} annotated routes`;

  return (
    <ValidatedField fieldPath={fieldPath} label={label} hint={resolvedHint} error={error} className={className}>
      <div className="flex min-w-0 gap-2">
        <Input
          aria-label={label}
          list={listId}
          disabled={disabled}
          value={value}
          placeholder={placeholder}
          aria-invalid={error ? true : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
        <Select
          aria-label={`Pick canonical anchor for ${label}`}
          className="max-w-[190px]"
          disabled={disabled}
          value=""
          onChange={(e) => {
            if (e.target.value) onChange(e.target.value);
          }}
        >
          <option value="">Pick anchor…</option>
          {PET_ANCHOR_GROUPS.map((group) => (
            <optgroup key={group.route} label={`${group.titleEn} (${group.route})`}>
              {group.anchors.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.id} — {a.labelEn}
                  {a.conditional ? ' (conditional)' : ''}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
        <datalist id={listId}>
          {PET_ANCHOR_GROUPS.flatMap((group) =>
            group.anchors.map((a) => (
              <option key={`${group.route}:${a.id}`} value={a.id}>
                {group.titleEn} ({group.route}) — {a.labelEn}
                {a.conditional ? ' (conditional)' : ''}
              </option>
            )),
          )}
        </datalist>
      </div>
    </ValidatedField>
  );
}

/* -------------------------------------------------------------------------- */
/* 1. Message Templates CRUD                                                   */
/* -------------------------------------------------------------------------- */

export function MessageTemplatesPanel({
  templates,
  lockFields,
  onChange,
  fieldErrors = {},
  focusRequest,
}: {
  templates: MessageTemplate[];
  lockFields: boolean;
  onChange: (next: MessageTemplate[]) => void;
  fieldErrors?: Record<string, string>;
  focusRequest?: PanelFocusRequest | null;
}) {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const safeIdx = Math.min(selectedIdx, Math.max(0, templates.length - 1));
  const current = templates[safeIdx];
  const routeDatalistId = useId();

  useEffect(() => {
    const idx = extractIndexedFocus(focusRequest, 'messageTemplates');
    if (idx !== null && idx < templates.length) setSelectedIdx(idx);
  }, [focusRequest, templates.length]);

  const updateCurrent = (patch: Partial<MessageTemplate>) => {
    const now = new Date().toISOString();
    onChange(templates.map((t, i) => (i === safeIdx ? { ...t, ...patch, updatedAt: now } : t)));
  };

  const addTemplate = () => {
    const now = new Date().toISOString();
    const id = nextUniqueId('tmpl', templates);
    const created: MessageTemplate = {
      id,
      name: 'New Pet Prompt Template',
      category: 'topup',
      variants: [
        {
          id: 'var.a',
          textEn: 'Hi {{name}}, explore active packs in Wallet.',
          textHi: '{{name}}, वॉलेट में सक्रिय पैक देखें।',
          animation: 'Greetings',
          actionLabelEn: 'Open Wallet',
          actionLabelHi: 'वॉलेट खोलें',
          actionRoute: '/wallet',
          weight: 100,
          impressions: 0,
          clicks: 0,
          conversions: 0,
          revenue: 0,
        },
      ],
      variables: ['name'],
      conditions: [],
      priority: 20,
      cooldownHours: 24,
      targetSegments: [],
      targetRoutes: ['/home'],
      enabled: true,
      createdAt: now,
      updatedAt: now,
    };
    onChange([...templates, created]);
    setSelectedIdx(templates.length);
  };

  const addVariant = () => {
    if (!current) return;
    const vid = nextUniqueId('var', current.variants);
    const created: MessageVariant = {
      id: vid,
      textEn: 'Variant copy in English',
      textHi: 'हिन्दी में संदेश पाठ',
      animation: 'Pointing_Left',
      actionLabelEn: 'Explore',
      actionLabelHi: 'देखें',
      actionRoute: '/home',
      weight: 50,
      impressions: 0,
      clicks: 0,
      conversions: 0,
      revenue: 0,
    };
    updateCurrent({ variants: [...current.variants, created] });
  };

  const updateVariant = (idx: number, patch: Partial<MessageVariant>) => {
    if (!current) return;
    updateCurrent({
      variants: current.variants.map((v, i) => (i === idx ? { ...v, ...patch } : v)),
    });
  };

  const toggleSegment = (seg: PetSegmentId) => {
    if (!current) return;
    const exists = current.targetSegments.includes(seg);
    updateCurrent({
      targetSegments: exists ? current.targetSegments.filter((s) => s !== seg) : [...current.targetSegments, seg],
    });
  };

  return (
    <Card
      title="Message Templates & Copy Variants (CRUD)"
      actions={
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={lockFields} onClick={addTemplate}>
            + Add Template
          </Button>
          {current && (
            <Button
              size="sm"
              variant="danger"
              disabled={lockFields}
              onClick={() => {
                onChange(templates.filter((_, i) => i !== safeIdx));
                setSelectedIdx(Math.max(0, safeIdx - 1));
              }}
            >
              Delete Template
            </Button>
          )}
        </div>
      }
    >
      <RouteDatalist id={routeDatalistId} />
      <p className="-mt-2 mb-4 text-sm text-slate-600 dark:text-slate-300">
        Reusable bilingual copy templates with bandit-weighted A/B variants consumed by revenue campaigns and behavior rules.
      </p>

      {!templates.length ? (
        <Empty>No message templates defined yet. Add a template to drive personalized pet copy.</Empty>
      ) : (
        <div className="space-y-5">
          <Select
            aria-label="Select message template"
            className="max-w-xl"
            value={safeIdx}
            onChange={(e) => setSelectedIdx(Number(e.target.value))}
          >
            {templates.map((t, i) => (
              <option key={`${t.id}-${i}`} value={i}>
                {t.enabled ? '[ON]' : '[OFF]'} · {t.category} · {t.name} ({t.variants.length} variant{t.variants.length === 1 ? '' : 's'})
              </option>
            ))}
          </Select>

          {current && (
            <fieldset disabled={lockFields} className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="flex items-center rounded-xl bg-slate-50 px-3 dark:bg-slate-800/60">
                  <Toggle
                    checked={current.enabled}
                    disabled={lockFields}
                    onChange={(enabled) => updateCurrent({ enabled })}
                    label="Template Enabled"
                  />
                </div>
                <ValidatedField
                  fieldPath={`messageTemplates.${safeIdx}.id`}
                  label="Template ID"
                  error={fieldErrors[`messageTemplates.${safeIdx}.id`] ?? fieldErrors.messageTemplates}
                >
                  <Input
                    value={current.id}
                    maxLength={80}
                    className="font-mono text-xs"
                    onChange={(e) => updateCurrent({ id: sanitizeId(e.target.value, current.id) })}
                  />
                </ValidatedField>
                <ValidatedField
                  fieldPath={`messageTemplates.${safeIdx}.name`}
                  label="Name"
                  error={fieldErrors[`messageTemplates.${safeIdx}.name`]}
                >
                  <Input
                    value={current.name}
                    maxLength={120}
                    onChange={(e) => updateCurrent({ name: e.target.value })}
                  />
                </ValidatedField>
                <ValidatedField fieldPath={`messageTemplates.${safeIdx}.category`} label="Category">
                  <Select
                    value={current.category}
                    onChange={(e) => updateCurrent({ category: e.target.value as MessageTemplate['category'] })}
                  >
                    {TEMPLATE_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </Select>
                </ValidatedField>
                <ValidatedField
                  fieldPath={`messageTemplates.${safeIdx}.priority`}
                  label="Priority (0–100)"
                  error={fieldErrors[`messageTemplates.${safeIdx}.priority`]}
                >
                  <DraftNumberInput
                    ariaLabel="Template priority (0 to 100)"
                    value={current.priority}
                    integer
                    min={0}
                    max={100}
                    disabled={lockFields}
                    onCommit={(priority) => updateCurrent({ priority })}
                  />
                </ValidatedField>
                <ValidatedField
                  fieldPath={`messageTemplates.${safeIdx}.cooldownHours`}
                  label="Cooldown (hours)"
                  error={fieldErrors[`messageTemplates.${safeIdx}.cooldownHours`]}
                >
                  <DraftNumberInput
                    ariaLabel="Template cooldown in hours"
                    value={current.cooldownHours}
                    integer
                    min={0}
                    max={168}
                    disabled={lockFields}
                    onCommit={(cooldownHours) => updateCurrent({ cooldownHours })}
                  />
                </ValidatedField>
                <ValidatedField
                  fieldPath={`messageTemplates.${safeIdx}.variables`}
                  label="Variables (comma separated)"
                  hint="Without braces, e.g. name, coins, streak"
                  error={fieldErrors[`messageTemplates.${safeIdx}.variables`]}
                >
                  <CsvInput
                    ariaLabel="Template placeholder variables (comma separated)"
                    values={current.variables}
                    disabled={lockFields}
                    placeholder="name, coins"
                    onChange={(variables) => updateCurrent({ variables })}
                  />
                </ValidatedField>
                <ValidatedField
                  fieldPath={`messageTemplates.${safeIdx}.targetRoutes`}
                  label="Target Routes (comma separated)"
                  error={fieldErrors[`messageTemplates.${safeIdx}.targetRoutes`]}
                  className="sm:col-span-2"
                >
                  <CsvInput
                    ariaLabel="Template target routes (comma separated)"
                    values={current.targetRoutes}
                    disabled={lockFields}
                    placeholder="/home, /wallet, /arena"
                    onChange={(routes) => updateCurrent({ targetRoutes: sanitizeRoutes(routes) })}
                  />
                </ValidatedField>
              </div>

              <SegmentSelectorFieldset
                legend="Target Audience Segments (empty = all)"
                selected={current.targetSegments}
                disabled={lockFields}
                onToggle={toggleSegment}
              />

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold">Copy Variants ({current.variants.length})</h3>
                  <Button size="sm" variant="secondary" disabled={lockFields || current.variants.length >= 10} onClick={addVariant}>
                    + Add Variant
                  </Button>
                </div>

                {current.variants.map((v, vIdx) => (
                  <div
                    key={`${v.id}-${vIdx}`}
                    className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge tone="indigo">Variant {vIdx + 1}</Badge>
                      {current.variants.length > 1 && (
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={lockFields}
                          onClick={() => updateCurrent({ variants: current.variants.filter((_, i) => i !== vIdx) })}
                        >
                          Remove Variant
                        </Button>
                      )}
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <ValidatedField
                        fieldPath={`messageTemplates.${safeIdx}.variants.${vIdx}.id`}
                        label="Variant ID"
                        error={fieldErrors[`messageTemplates.${safeIdx}.variants.${vIdx}.id`]}
                      >
                        <Input
                          value={v.id}
                          maxLength={80}
                          className="font-mono text-xs"
                          onChange={(e) => updateVariant(vIdx, { id: sanitizeId(e.target.value, v.id) })}
                        />
                      </ValidatedField>
                      <ValidatedField fieldPath={`messageTemplates.${safeIdx}.variants.${vIdx}.animation`} label="Animation">
                        <Select
                          value={v.animation}
                          onChange={(e) => updateVariant(vIdx, { animation: e.target.value as MessageVariant['animation'] })}
                        >
                          {PET_ANIMATIONS.map((a) => (
                            <option key={a} value={a}>
                              {a}
                            </option>
                          ))}
                        </Select>
                      </ValidatedField>
                      <ValidatedField
                        fieldPath={`messageTemplates.${safeIdx}.variants.${vIdx}.weight`}
                        label="Bandit Weight (0–100)"
                        error={fieldErrors[`messageTemplates.${safeIdx}.variants.${vIdx}.weight`]}
                      >
                        <DraftNumberInput
                          ariaLabel={`Variant ${vIdx + 1} bandit weight`}
                          value={v.weight}
                          min={0}
                          max={100}
                          disabled={lockFields}
                          onCommit={(weight) => updateVariant(vIdx, { weight })}
                        />
                      </ValidatedField>
                      <ValidatedField
                        fieldPath={`messageTemplates.${safeIdx}.variants.${vIdx}.actionRoute`}
                        label="Action Route"
                        error={fieldErrors[`messageTemplates.${safeIdx}.variants.${vIdx}.actionRoute`]}
                      >
                        <Input
                          value={v.actionRoute}
                          list={routeDatalistId}
                          onChange={(e) => updateVariant(vIdx, { actionRoute: sanitizeActionRoute(e.target.value) })}
                          placeholder="/wallet"
                        />
                      </ValidatedField>
                      <ValidatedField
                        fieldPath={`messageTemplates.${safeIdx}.variants.${vIdx}.textEn`}
                        label="Message Text (EN)"
                        error={fieldErrors[`messageTemplates.${safeIdx}.variants.${vIdx}.textEn`]}
                        className="sm:col-span-2"
                      >
                        <Textarea
                          rows={2}
                          value={v.textEn}
                          maxLength={500}
                          onChange={(e) => updateVariant(vIdx, { textEn: e.target.value })}
                        />
                      </ValidatedField>
                      <ValidatedField
                        fieldPath={`messageTemplates.${safeIdx}.variants.${vIdx}.textHi`}
                        label="Message Text (HI)"
                        error={fieldErrors[`messageTemplates.${safeIdx}.variants.${vIdx}.textHi`]}
                        className="sm:col-span-2"
                      >
                        <Textarea
                          rows={2}
                          className="hindi"
                          value={v.textHi}
                          maxLength={500}
                          onChange={(e) => updateVariant(vIdx, { textHi: e.target.value })}
                        />
                      </ValidatedField>
                      <ValidatedField
                        fieldPath={`messageTemplates.${safeIdx}.variants.${vIdx}.actionLabelEn`}
                        label="CTA Label (EN)"
                        error={fieldErrors[`messageTemplates.${safeIdx}.variants.${vIdx}.actionLabelEn`]}
                        className="sm:col-span-2"
                      >
                        <Input
                          value={v.actionLabelEn}
                          maxLength={80}
                          onChange={(e) => updateVariant(vIdx, { actionLabelEn: e.target.value })}
                        />
                      </ValidatedField>
                      <ValidatedField
                        fieldPath={`messageTemplates.${safeIdx}.variants.${vIdx}.actionLabelHi`}
                        label="CTA Label (HI)"
                        error={fieldErrors[`messageTemplates.${safeIdx}.variants.${vIdx}.actionLabelHi`]}
                        className="sm:col-span-2"
                      >
                        <Input
                          className="hindi"
                          value={v.actionLabelHi}
                          maxLength={80}
                          onChange={(e) => updateVariant(vIdx, { actionLabelHi: e.target.value })}
                        />
                      </ValidatedField>
                    </div>
                  </div>
                ))}
              </div>
            </fieldset>
          )}
        </div>
      )}
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. Revenue Campaigns CRUD + Revenue Optimization                           */
/* -------------------------------------------------------------------------- */

function formatTriggerValue(value: unknown): string {
  if (Array.isArray(value)) return value.join(', ');
  if (value === undefined || value === null) return '';
  return String(value);
}

function parseTriggerValue(raw: string, field: string, operator: TriggerConditionOperator): unknown {
  const trimmed = raw.trim();
  if (operator === 'in' || operator === 'nin') {
    return trimmed
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((item) => {
        if (NUMERIC_TRIGGER_FIELDS.has(field) && /^-?\d+(\.\d+)?$/.test(item)) return Number(item);
        return item;
      });
  }
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (
    (NUMERIC_TRIGGER_FIELDS.has(field) || operator === 'gt' || operator === 'gte' || operator === 'lt' || operator === 'lte') &&
    trimmed !== '' &&
    /^-?\d+(\.\d+)?$/.test(trimmed)
  ) {
    return Number(trimmed);
  }
  return trimmed;
}

function TriggerConditionValueInput({
  value,
  field,
  operator,
  disabled,
  ariaLabel,
  onCommit,
}: {
  value: unknown;
  field: string;
  operator: TriggerConditionOperator;
  disabled?: boolean;
  ariaLabel: string;
  onCommit: (next: unknown) => void;
}) {
  const formatted = formatTriggerValue(value);
  const [text, setText] = useState(formatted);
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setText(formatted);
  }, [formatted]);

  return (
    <Input
      aria-label={ariaLabel}
      disabled={disabled}
      value={text}
      placeholder={operator === 'in' || operator === 'nin' ? 'comma, separated, values' : 'e.g. 50 or /wallet'}
      onFocus={() => {
        focused.current = true;
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        if (!raw.trimEnd().endsWith(',') && !raw.endsWith('.')) {
          onCommit(parseTriggerValue(raw, field, operator));
        }
      }}
      onBlur={() => {
        focused.current = false;
        const parsed = parseTriggerValue(text, field, operator);
        onCommit(parsed);
        setText(formatTriggerValue(parsed));
      }}
    />
  );
}

export function RevenueCampaignsPanel({
  revenueCampaigns,
  revenueOptimization,
  messageTemplates,
  lockFields,
  onChangeCampaigns,
  onChangeOptimization,
  fieldErrors = {},
  focusRequest,
}: {
  revenueCampaigns: RevenueCampaign[];
  revenueOptimization: RevenueOptimization;
  messageTemplates: MessageTemplate[];
  lockFields: boolean;
  onChangeCampaigns: (next: RevenueCampaign[]) => void;
  onChangeOptimization: (next: RevenueOptimization) => void;
  fieldErrors?: Record<string, string>;
  focusRequest?: PanelFocusRequest | null;
}) {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [customVariantWeightId, setCustomVariantWeightId] = useState('');
  const safeIdx = Math.min(selectedIdx, Math.max(0, revenueCampaigns.length - 1));
  const current = revenueCampaigns[safeIdx];
  const triggerEventsId = useId();
  const triggerFieldsId = useId();
  const routeDatalistId = useId();

  useEffect(() => {
    const idx = extractIndexedFocus(focusRequest, 'revenueCampaigns');
    if (idx !== null && idx < revenueCampaigns.length) setSelectedIdx(idx);
  }, [focusRequest, revenueCampaigns.length]);

  const updateCurrent = (patch: Partial<RevenueCampaign>) => {
    const now = new Date().toISOString();
    onChangeCampaigns(revenueCampaigns.map((c, i) => (i === safeIdx ? { ...c, ...patch, updatedAt: now } : c)));
  };

  const addRevenueCampaign = () => {
    const now = new Date().toISOString();
    const id = nextUniqueId('rev_camp', revenueCampaigns);
    const defaultTemplateId = messageTemplates[0]?.id ?? 'tmpl.default';
    const created: RevenueCampaign = {
      id,
      name: 'New Revenue Campaign',
      type: 'topup',
      status: 'DRAFT',
      priority: 25,
      targetSegments: ['topup_explorer'],
      targetRoutes: ['/home', '/wallet'],
      triggers: [{ event: 'app_opened', conditions: [] }],
      messageTemplates: [defaultTemplateId],
      revenueTarget: {
        action: 'topup',
        minExpectedRevenue: 49,
        conversionTarget: 0.08,
      },
      startsAt: null,
      endsAt: null,
      cooldownSeconds: 3600,
      maxImpressionsPerDay: 2,
      maxImpressionsPerSession: 1,
      hideAfterDismissals: 2,
      variantWeights: {},
      impressions: 0,
      clicks: 0,
      conversions: 0,
      revenue: 0,
      createdAt: now,
      updatedAt: now,
    };
    onChangeCampaigns([...revenueCampaigns, created]);
    setSelectedIdx(revenueCampaigns.length);
  };

  const toggleSegment = (seg: PetSegmentId) => {
    if (!current) return;
    const exists = current.targetSegments.includes(seg);
    updateCurrent({
      targetSegments: exists ? current.targetSegments.filter((s) => s !== seg) : [...current.targetSegments, seg],
    });
  };

  const primaryTrigger = current?.triggers[0] ?? { event: 'app_opened', conditions: [] };
  const primaryConditions = primaryTrigger.conditions ?? [];

  const updatePrimaryTrigger = (nextTrigger: RevenueCampaign['triggers'][number]) => {
    if (!current) return;
    updateCurrent({ triggers: [nextTrigger, ...current.triggers.slice(1)] });
  };

  const linkedVariantIds = useMemo(() => {
    if (!current) return [];
    const fromTemplates = messageTemplates
      .filter((t) => current.messageTemplates.includes(t.id))
      .flatMap((t) => t.variants.map((v) => v.id));
    return Array.from(new Set([...fromTemplates, ...Object.keys(current.variantWeights ?? {})]));
  }, [current, messageTemplates]);

  const scheduleError =
    current?.startsAt && current?.endsAt && new Date(current.startsAt).getTime() >= new Date(current.endsAt).getTime()
      ? 'End date/time must be after Start date/time.'
      : undefined;

  return (
    <div className="space-y-6">
      <RouteDatalist id={routeDatalistId} />
      <Card
        title="Revenue Optimization Guardrails"
        actions={
          <Toggle
            checked={revenueOptimization.enabled}
            disabled={lockFields}
            onChange={(enabled) => onChangeOptimization({ ...revenueOptimization, enabled })}
            label="Optimization Engine Enabled"
          />
        }
      >
        <fieldset disabled={lockFields} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
            <Toggle
              checked={revenueOptimization.topup.enabled}
              disabled={lockFields}
              onChange={(enabled) =>
                onChangeOptimization({
                  ...revenueOptimization,
                  topup: { ...revenueOptimization.topup, enabled },
                })
              }
              label="Top-up Nudge"
            />
            <ValidatedField fieldPath="revenueOptimization.topup.minShortfallCoins" label="Min Shortfall Coins">
              <DraftNumberInput
                ariaLabel="Minimum shortfall coins for top-up nudge"
                value={revenueOptimization.topup.minShortfallCoins}
                integer
                min={0}
                disabled={lockFields}
                onCommit={(minShortfallCoins) =>
                  onChangeOptimization({
                    ...revenueOptimization,
                    topup: { ...revenueOptimization.topup, minShortfallCoins },
                  })
                }
              />
            </ValidatedField>
            <ValidatedField fieldPath="revenueOptimization.topup.packRecommendationStrategy" label="Pack Strategy">
              <Select
                value={revenueOptimization.topup.packRecommendationStrategy}
                onChange={(e) =>
                  onChangeOptimization({
                    ...revenueOptimization,
                    topup: {
                      ...revenueOptimization.topup,
                      packRecommendationStrategy: e.target.value as RevenueOptimization['topup']['packRecommendationStrategy'],
                    },
                  })
                }
              >
                <option value="ml_optimized">ML Optimized</option>
                <option value="highest_value">Highest Value</option>
                <option value="most_popular">Most Popular</option>
                <option value="cheapest">Cheapest</option>
              </Select>
            </ValidatedField>
          </div>

          <div className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
            <Toggle
              checked={revenueOptimization.contests.enabled}
              disabled={lockFields}
              onChange={(enabled) =>
                onChangeOptimization({
                  ...revenueOptimization,
                  contests: { ...revenueOptimization.contests, enabled },
                })
              }
              label="Contest Recommendations"
            />
            <ValidatedField fieldPath="revenueOptimization.contests.winProbabilityThreshold" label="Min Win Probability (0–1)">
              <DraftNumberInput
                ariaLabel="Minimum win probability threshold (0 to 1)"
                value={revenueOptimization.contests.winProbabilityThreshold}
                min={0}
                max={1}
                step={0.05}
                disabled={lockFields}
                onCommit={(winProbabilityThreshold) =>
                  onChangeOptimization({
                    ...revenueOptimization,
                    contests: { ...revenueOptimization.contests, winProbabilityThreshold },
                  })
                }
              />
            </ValidatedField>
            <Toggle
              checked={revenueOptimization.contests.freeEntryPriority}
              disabled={lockFields}
              onChange={(freeEntryPriority) =>
                onChangeOptimization({
                  ...revenueOptimization,
                  contests: { ...revenueOptimization.contests, freeEntryPriority },
                })
              }
              label="Prioritize Free Entries First"
            />
          </div>

          <div className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
            <Toggle
              checked={revenueOptimization.duels.enabled}
              disabled={lockFields}
              onChange={(enabled) =>
                onChangeOptimization({
                  ...revenueOptimization,
                  duels: { ...revenueOptimization.duels, enabled },
                })
              }
              label="Duel Matching"
            />
            <ValidatedField fieldPath="revenueOptimization.duels.ratingBandWidth" label="Rating Band Width (Elo)">
              <DraftNumberInput
                ariaLabel="Duel matchmaking rating band width in Elo"
                value={revenueOptimization.duels.ratingBandWidth}
                integer
                min={10}
                max={500}
                disabled={lockFields}
                onCommit={(ratingBandWidth) =>
                  onChangeOptimization({
                    ...revenueOptimization,
                    duels: { ...revenueOptimization.duels, ratingBandWidth },
                  })
                }
              />
            </ValidatedField>
            <Toggle
              checked={revenueOptimization.duels.coinBattlePromotion}
              disabled={lockFields}
              onChange={(coinBattlePromotion) =>
                onChangeOptimization({
                  ...revenueOptimization,
                  duels: { ...revenueOptimization.duels, coinBattlePromotion },
                })
              }
              label="Promote Coin Battles"
            />
          </div>
        </fieldset>
      </Card>

      <Card
        title="Revenue Campaigns (Template & Trigger Matrix)"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={lockFields} onClick={addRevenueCampaign}>
              + Add Revenue Campaign
            </Button>
            {current && (
              <Button
                size="sm"
                variant="danger"
                disabled={lockFields}
                onClick={() => {
                  onChangeCampaigns(revenueCampaigns.filter((_, i) => i !== safeIdx));
                  setSelectedIdx(Math.max(0, safeIdx - 1));
                }}
              >
                Delete Campaign
              </Button>
            )}
          </div>
        }
      >
        {!revenueCampaigns.length ? (
          <Empty>No revenue campaigns defined yet. Add one to link event triggers, message templates, and conversion goals.</Empty>
        ) : (
          <div className="space-y-4">
            <Select
              aria-label="Select revenue campaign"
              className="max-w-xl"
              value={safeIdx}
              onChange={(e) => setSelectedIdx(Number(e.target.value))}
            >
              {revenueCampaigns.map((c, i) => (
                <option key={`${c.id}-${i}`} value={i}>
                  [{c.status}] · {c.type} · {c.name}
                </option>
              ))}
            </Select>

            {current && (
              <fieldset disabled={lockFields} className="space-y-5">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <ValidatedField
                    fieldPath={`revenueCampaigns.${safeIdx}.id`}
                    label="Campaign ID"
                    error={fieldErrors[`revenueCampaigns.${safeIdx}.id`] ?? fieldErrors.revenueCampaigns}
                  >
                    <Input
                      value={current.id}
                      maxLength={80}
                      className="font-mono text-xs"
                      onChange={(e) => updateCurrent({ id: sanitizeId(e.target.value, current.id) })}
                    />
                  </ValidatedField>
                  <ValidatedField
                    fieldPath={`revenueCampaigns.${safeIdx}.name`}
                    label="Name"
                    error={fieldErrors[`revenueCampaigns.${safeIdx}.name`]}
                  >
                    <Input
                      value={current.name}
                      maxLength={120}
                      onChange={(e) => updateCurrent({ name: e.target.value })}
                    />
                  </ValidatedField>
                  <ValidatedField fieldPath={`revenueCampaigns.${safeIdx}.status`} label="Status">
                    <Select
                      value={current.status}
                      onChange={(e) => updateCurrent({ status: e.target.value as RevenueCampaign['status'] })}
                    >
                      <option value="DRAFT">DRAFT</option>
                      <option value="ACTIVE">ACTIVE</option>
                      <option value="PAUSED">PAUSED</option>
                      <option value="ARCHIVED">ARCHIVED</option>
                    </Select>
                  </ValidatedField>
                  <ValidatedField fieldPath={`revenueCampaigns.${safeIdx}.type`} label="Objective Type">
                    <Select
                      value={current.type}
                      onChange={(e) => {
                        const nextType = e.target.value as RevenueCampaign['type'];
                        updateCurrent({
                          type: nextType,
                          revenueTarget: { ...current.revenueTarget, action: nextType },
                        });
                      }}
                    >
                      {REVENUE_ACTIONS.map((a) => (
                        <option key={a} value={a}>
                          {a}
                        </option>
                      ))}
                    </Select>
                  </ValidatedField>
                  <ValidatedField
                    fieldPath={`revenueCampaigns.${safeIdx}.triggers.0.event`}
                    label="Primary Trigger Event"
                    error={fieldErrors[`revenueCampaigns.${safeIdx}.triggers.0.event`]}
                  >
                    <Input
                      value={primaryTrigger.event}
                      list={triggerEventsId}
                      onChange={(e) =>
                        updatePrimaryTrigger({
                          event: e.target.value || 'app_opened',
                          conditions: primaryConditions,
                        })
                      }
                    />
                  </ValidatedField>
                  <datalist id={triggerEventsId}>
                    {PET_EVENT_NAMES.map((ev) => (
                      <option key={ev} value={ev} />
                    ))}
                  </datalist>
                  <ValidatedField
                    fieldPath={`revenueCampaigns.${safeIdx}.priority`}
                    label="Priority (0–100)"
                    error={fieldErrors[`revenueCampaigns.${safeIdx}.priority`]}
                  >
                    <DraftNumberInput
                      ariaLabel="Revenue campaign priority (0 to 100)"
                      value={current.priority}
                      integer
                      min={0}
                      max={100}
                      disabled={lockFields}
                      onCommit={(priority) => updateCurrent({ priority })}
                    />
                  </ValidatedField>
                  <ValidatedField
                    fieldPath={`revenueCampaigns.${safeIdx}.messageTemplates`}
                    label="Linked Template IDs (comma separated)"
                    error={fieldErrors[`revenueCampaigns.${safeIdx}.messageTemplates`]}
                    className="sm:col-span-2"
                  >
                    <div className="flex gap-2">
                      <CsvInput
                        ariaLabel="Linked message template IDs (comma separated)"
                        values={current.messageTemplates}
                        disabled={lockFields}
                        className="flex-1"
                        onChange={(list) => updateCurrent({ messageTemplates: list.length ? list : ['tmpl.default'] })}
                      />
                      {messageTemplates.length > 0 && (
                        <Select
                          aria-label="Append template ID"
                          className="max-w-[180px]"
                          value=""
                          onChange={(e) => {
                            if (!e.target.value) return;
                            const set = new Set([
                              ...current.messageTemplates.filter((id) => id !== 'tmpl.default'),
                              e.target.value,
                            ]);
                            updateCurrent({ messageTemplates: [...set] });
                          }}
                        >
                          <option value="">+ Add template…</option>
                          {messageTemplates.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.id}
                            </option>
                          ))}
                        </Select>
                      )}
                    </div>
                  </ValidatedField>
                  <ValidatedField
                    fieldPath={`revenueCampaigns.${safeIdx}.targetRoutes`}
                    label="Target Routes (comma separated)"
                    error={fieldErrors[`revenueCampaigns.${safeIdx}.targetRoutes`]}
                  >
                    <CsvInput
                      ariaLabel="Revenue campaign target routes (comma separated)"
                      values={current.targetRoutes}
                      disabled={lockFields}
                      placeholder="/home, /wallet"
                      onChange={(routes) => updateCurrent({ targetRoutes: sanitizeRoutes(routes) })}
                    />
                  </ValidatedField>
                  <ValidatedField
                    fieldPath={`revenueCampaigns.${safeIdx}.revenueTarget.minExpectedRevenue`}
                    label="Min Expected Revenue (₹)"
                  >
                    <DraftNumberInput
                      ariaLabel="Minimum expected revenue in rupees"
                      value={current.revenueTarget.minExpectedRevenue ?? 0}
                      min={0}
                      disabled={lockFields}
                      onCommit={(minExpectedRevenue) =>
                        updateCurrent({ revenueTarget: { ...current.revenueTarget, minExpectedRevenue } })
                      }
                    />
                  </ValidatedField>
                  <ValidatedField
                    fieldPath={`revenueCampaigns.${safeIdx}.revenueTarget.conversionTarget`}
                    label="Conversion Target (0–1)"
                  >
                    <DraftNumberInput
                      ariaLabel="Conversion rate target (0 to 1)"
                      value={current.revenueTarget.conversionTarget ?? 0.05}
                      min={0}
                      max={1}
                      step={0.01}
                      disabled={lockFields}
                      onCommit={(conversionTarget) =>
                        updateCurrent({ revenueTarget: { ...current.revenueTarget, conversionTarget } })
                      }
                    />
                  </ValidatedField>
                  <ValidatedField
                    fieldPath={`revenueCampaigns.${safeIdx}.cooldownSeconds`}
                    label="Cooldown (60–604800s)"
                    error={fieldErrors[`revenueCampaigns.${safeIdx}.cooldownSeconds`]}
                  >
                    <DraftNumberInput
                      ariaLabel="Revenue campaign cooldown in seconds"
                      value={current.cooldownSeconds}
                      integer
                      min={60}
                      max={604800}
                      disabled={lockFields}
                      onCommit={(cooldownSeconds) => updateCurrent({ cooldownSeconds })}
                    />
                  </ValidatedField>
                  <ValidatedField
                    fieldPath={`revenueCampaigns.${safeIdx}.maxImpressionsPerDay`}
                    label="Max Impressions / Day (1–10)"
                    error={fieldErrors[`revenueCampaigns.${safeIdx}.maxImpressionsPerDay`]}
                  >
                    <DraftNumberInput
                      ariaLabel="Max impressions per day (1 to 10)"
                      value={current.maxImpressionsPerDay}
                      integer
                      min={1}
                      max={10}
                      disabled={lockFields}
                      onCommit={(maxImpressionsPerDay) => updateCurrent({ maxImpressionsPerDay })}
                    />
                  </ValidatedField>
                  <ValidatedField
                    fieldPath={`revenueCampaigns.${safeIdx}.maxImpressionsPerSession`}
                    label="Max Impressions / Session (1–5)"
                  >
                    <DraftNumberInput
                      ariaLabel="Max impressions per session (1 to 5)"
                      value={current.maxImpressionsPerSession}
                      integer
                      min={1}
                      max={5}
                      disabled={lockFields}
                      onCommit={(maxImpressionsPerSession) => updateCurrent({ maxImpressionsPerSession })}
                    />
                  </ValidatedField>
                  <ValidatedField
                    fieldPath={`revenueCampaigns.${safeIdx}.hideAfterDismissals`}
                    label="Hide After Dismissals (1–10)"
                  >
                    <DraftNumberInput
                      ariaLabel="Hide after dismissals count (1 to 10)"
                      value={current.hideAfterDismissals}
                      integer
                      min={1}
                      max={10}
                      disabled={lockFields}
                      onCommit={(hideAfterDismissals) => updateCurrent({ hideAfterDismissals })}
                    />
                  </ValidatedField>
                  <ValidatedField fieldPath={`revenueCampaigns.${safeIdx}.startsAt`} label="Starts At (optional)">
                    <Input
                      type="datetime-local"
                      value={toLocalInput(current.startsAt)}
                      onChange={(e) =>
                        updateCurrent({ startsAt: e.target.value ? fromLocalInput(e.target.value) || null : null })
                      }
                    />
                  </ValidatedField>
                  <ValidatedField
                    fieldPath={`revenueCampaigns.${safeIdx}.endsAt`}
                    label="Ends At (optional)"
                    error={scheduleError ?? fieldErrors[`revenueCampaigns.${safeIdx}.endsAt`]}
                  >
                    <Input
                      type="datetime-local"
                      value={toLocalInput(current.endsAt)}
                      onChange={(e) =>
                        updateCurrent({ endsAt: e.target.value ? fromLocalInput(e.target.value) || null : null })
                      }
                    />
                  </ValidatedField>
                </div>

                {/* Primary Trigger Conditions Editor */}
                <div className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold">Trigger Conditions (AND rules on primary trigger)</h3>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        Evaluated against runtime context, coins, and psychometrics before firing the campaign.
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={lockFields}
                      onClick={() =>
                        updatePrimaryTrigger({
                          event: primaryTrigger.event || 'app_opened',
                          conditions: [...primaryConditions, { field: 'availableCoins', operator: 'lt', value: 50 }],
                        })
                      }
                    >
                      + Add Condition
                    </Button>
                  </div>
                  <datalist id={triggerFieldsId}>
                    {TRIGGER_CONDITION_FIELDS.map((f) => (
                      <option key={f.value} value={f.value}>
                        {f.label}
                      </option>
                    ))}
                  </datalist>

                  {primaryConditions.length === 0 ? (
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      No extra conditions — fires whenever target segments, routes, and event match.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {primaryConditions.map((cond, cIdx) => (
                        <div
                          key={cIdx}
                          className="grid gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-[1.3fr_0.9fr_1.4fr_auto] dark:border-slate-700 dark:bg-slate-800/40"
                        >
                          <Field label="Field">
                            <Input
                              aria-label={`Condition ${cIdx + 1} field`}
                              list={triggerFieldsId}
                              value={cond.field}
                              placeholder="availableCoins"
                              onChange={(e) => {
                                const next = primaryConditions.map((item, idx) =>
                                  idx === cIdx ? { ...item, field: e.target.value } : item,
                                );
                                updatePrimaryTrigger({ event: primaryTrigger.event, conditions: next });
                              }}
                            />
                          </Field>
                          <Field label="Operator">
                            <Select
                              aria-label={`Condition ${cIdx + 1} operator`}
                              value={cond.operator}
                              onChange={(e) => {
                                const nextOp = e.target.value as TriggerConditionOperator;
                                const next = primaryConditions.map((item, idx) =>
                                  idx === cIdx ? { ...item, operator: nextOp } : item,
                                );
                                updatePrimaryTrigger({ event: primaryTrigger.event, conditions: next });
                              }}
                            >
                              {TRIGGER_CONDITION_OPERATORS.map((op) => (
                                <option key={op} value={op}>
                                  {op}
                                </option>
                              ))}
                            </Select>
                          </Field>
                          <Field label="Value">
                            <TriggerConditionValueInput
                              ariaLabel={`Condition ${cIdx + 1} value`}
                              disabled={lockFields}
                              field={cond.field}
                              operator={cond.operator}
                              value={cond.value}
                              onCommit={(val) => {
                                const next = primaryConditions.map((item, idx) =>
                                  idx === cIdx ? { ...item, value: val } : item,
                                );
                                updatePrimaryTrigger({ event: primaryTrigger.event, conditions: next });
                              }}
                            />
                          </Field>
                          <div className="flex items-end">
                            <Button
                              size="sm"
                              variant="danger"
                              disabled={lockFields}
                              onClick={() =>
                                updatePrimaryTrigger({
                                  event: primaryTrigger.event,
                                  conditions: primaryConditions.filter((_, idx) => idx !== cIdx),
                                })
                              }
                            >
                              Remove
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Variant Weights Override */}
                <div className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold">Template Variant Weights (0–100)</h3>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        Optional campaign-level allocation weights overriding default variant bandit weights.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        aria-label="Custom variant ID for weight override"
                        className="w-40 font-mono text-xs"
                        placeholder="var.id"
                        value={customVariantWeightId}
                        onChange={(e) => setCustomVariantWeightId(sanitizeId(e.target.value, ''))}
                      />
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={lockFields || !customVariantWeightId}
                        onClick={() => {
                          if (!customVariantWeightId) return;
                          updateCurrent({
                            variantWeights: {
                              ...(current.variantWeights ?? {}),
                              [customVariantWeightId]: current.variantWeights?.[customVariantWeightId] ?? 50,
                            },
                          });
                          setCustomVariantWeightId('');
                        }}
                      >
                        + Add Weight
                      </Button>
                    </div>
                  </div>
                  {linkedVariantIds.length === 0 ? (
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Link a message template with variants or add a variant ID above to configure weights.
                    </p>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      {linkedVariantIds.map((vid) => {
                        const hasOverride = Object.prototype.hasOwnProperty.call(current.variantWeights ?? {}, vid);
                        const weightVal = current.variantWeights?.[vid] ?? 50;
                        return (
                          <div
                            key={vid}
                            className="flex flex-col justify-between gap-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate font-mono text-xs font-semibold">{vid}</span>
                              {hasOverride && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  disabled={lockFields}
                                  onClick={() => {
                                    const next = { ...(current.variantWeights ?? {}) };
                                    delete next[vid];
                                    updateCurrent({ variantWeights: next });
                                  }}
                                >
                                  Clear
                                </Button>
                              )}
                            </div>
                            <DraftNumberInput
                              ariaLabel={`Campaign weight override for variant ${vid}`}
                              value={hasOverride ? weightVal : undefined}
                              placeholder="Template default"
                              integer
                              min={0}
                              max={100}
                              disabled={lockFields}
                              onCommit={(val) =>
                                updateCurrent({
                                  variantWeights: { ...(current.variantWeights ?? {}), [vid]: val },
                                })
                              }
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <SegmentSelectorFieldset
                  legend="Target Segments"
                  selected={current.targetSegments}
                  disabled={lockFields}
                  onToggle={toggleSegment}
                />
              </fieldset>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. A/B Experiments CRUD                                                     */
/* -------------------------------------------------------------------------- */

function VariantConfigJsonField({
  variantKey,
  config,
  disabled,
  fieldPath,
  externalError,
  onCommit,
  onValidityChange,
}: {
  variantKey: string;
  config: Record<string, unknown>;
  disabled: boolean;
  fieldPath: string;
  externalError?: string;
  onCommit: (next: Record<string, unknown>) => void;
  onValidityChange: (fieldPath: string, error: string | null) => void;
}) {
  const formatted = useMemo(() => JSON.stringify(config ?? {}, null, 2), [config]);
  const [text, setText] = useState(formatted);
  const [parseError, setParseError] = useState<string | null>(null);
  const focused = useRef(false);
  const validityRef = useRef(onValidityChange);
  validityRef.current = onValidityChange;

  useEffect(() => {
    if (!focused.current) {
      setText(formatted);
      setParseError(null);
      validityRef.current(fieldPath, null);
    }
  }, [formatted, variantKey, fieldPath]);

  useEffect(() => () => validityRef.current(fieldPath, null), [fieldPath]);

  const handleEdit = (raw: string) => {
    setText(raw);
    const trimmed = raw.trim();
    if (!trimmed) {
      setParseError(null);
      onValidityChange(fieldPath, null);
      onCommit({});
      return;
    }
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        const msg = 'Config must be a plain JSON object (e.g. {"speed": 1.2}).';
        setParseError(msg);
        onValidityChange(fieldPath, msg);
        return;
      }
      setParseError(null);
      onValidityChange(fieldPath, null);
      onCommit(parsed as Record<string, unknown>);
    } catch (err) {
      const msg = err instanceof Error ? `Invalid JSON: ${err.message}` : 'Invalid JSON object.';
      setParseError(msg);
      onValidityChange(fieldPath, msg);
    }
  };

  return (
    <ValidatedField
      fieldPath={fieldPath}
      label="Variant Config Overrides (JSON object)"
      hint='Optional key-value overrides, e.g. {"promotionsEnabled": true, "greetingDelayMs": 800}'
      error={parseError ?? externalError}
      className="sm:col-span-4"
    >
      <Textarea
        rows={2}
        className="font-mono text-xs"
        disabled={disabled}
        value={text}
        placeholder="{}"
        onFocus={() => {
          focused.current = true;
        }}
        onBlur={() => {
          focused.current = false;
        }}
        onChange={(e) => handleEdit(e.target.value)}
      />
    </ValidatedField>
  );
}

export function ExperimentsPanel({
  experiments,
  experimentAnalytics = [],
  lockFields,
  onChange,
  fieldErrors = {},
  focusRequest,
  onJsonErrorsChange,
}: {
  experiments: ABExperiment[];
  experimentAnalytics?: ExperimentTelemetrySummary[];
  lockFields: boolean;
  onChange: (next: ABExperiment[]) => void;
  fieldErrors?: Record<string, string>;
  focusRequest?: PanelFocusRequest | null;
  onJsonErrorsChange?: (errors: Record<string, string>) => void;
}) {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [variantJsonErrors, setVariantJsonErrors] = useState<Record<string, string>>({});
  const safeIdx = Math.min(selectedIdx, Math.max(0, experiments.length - 1));
  const current = experiments[safeIdx];
  const routeDatalistId = useId();

  const onJsonErrorsChangeRef = useRef(onJsonErrorsChange);
  onJsonErrorsChangeRef.current = onJsonErrorsChange;

  useEffect(() => {
    const idx = extractIndexedFocus(focusRequest, 'experiments');
    if (idx !== null && idx < experiments.length) setSelectedIdx(idx);
  }, [focusRequest, experiments.length]);

  useEffect(() => {
    onJsonErrorsChangeRef.current?.(variantJsonErrors);
  }, [variantJsonErrors]);

  const handleVariantJsonValidity = useCallback((path: string, error: string | null) => {
    setVariantJsonErrors((prev) => {
      if (error === null && !(path in prev)) return prev;
      if (error !== null && prev[path] === error) return prev;
      const next = { ...prev };
      if (error === null) delete next[path];
      else next[path] = error;
      return next;
    });
  }, []);

  const updateCurrent = (patch: Partial<ABExperiment>) => {
    const now = new Date().toISOString();
    onChange(experiments.map((e, i) => (i === safeIdx ? { ...e, ...patch, updatedAt: now } : e)));
  };

  const toggleSegment = (seg: PetSegmentId) => {
    if (!current) return;
    const has = current.targetSegments.includes(seg);
    updateCurrent({
      targetSegments: has ? current.targetSegments.filter((s) => s !== seg) : [...current.targetSegments, seg],
    });
  };

  const addExperiment = () => {
    const now = new Date().toISOString();
    const id = nextUniqueId('exp', experiments);
    const created: ABExperiment = {
      id,
      name: 'New Companion Experiment',
      hypothesis: 'Proactive personalized guidance increases completed actions without increasing dismissals.',
      status: 'DRAFT',
      trafficAllocation: 1,
      variants: [
        { id: 'control', name: 'Control', weight: 0.5, config: {} },
        { id: 'treatment', name: 'Treatment A', weight: 0.5, config: {} },
      ],
      targetSegments: [],
      targetRoutes: ['/home'],
      primaryMetric: 'conversion_rate',
      secondaryMetrics: ['ctr'],
      minimumDetectableEffect: 0.05,
      confidenceLevel: 0.95,
      statisticalTest: 'bayesian',
      startedAt: null,
      endedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    onChange([...experiments, created]);
    setSelectedIdx(experiments.length);
  };

  const weightSum = current ? current.variants.reduce((sum, v) => sum + (Number.isFinite(v.weight) ? v.weight : 0), 0) : 1;
  const weightSumWarning = current && Math.abs(weightSum - 1) > 0.01;
  const matchedAnalytics = current ? experimentAnalytics.find((row) => row.experiment === current.id) : undefined;

  return (
    <Card
      title="A/B Experiments (Multi-Variant Testing)"
      actions={
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={lockFields} onClick={addExperiment}>
            + Add Experiment
          </Button>
          {current && (
            <Button
              size="sm"
              variant="danger"
              disabled={lockFields}
              onClick={() => {
                onChange(experiments.filter((_, i) => i !== safeIdx));
                setSelectedIdx(Math.max(0, safeIdx - 1));
              }}
            >
              Delete Experiment
            </Button>
          )}
        </div>
      }
    >
      <RouteDatalist id={routeDatalistId} />
      {!experiments.length ? (
        <Empty>No A/B experiments configured yet.</Empty>
      ) : (
        <div className="space-y-5">
          <Select
            aria-label="Select A/B experiment"
            className="max-w-xl"
            value={safeIdx}
            onChange={(e) => setSelectedIdx(Number(e.target.value))}
          >
            {experiments.map((exp, i) => (
              <option key={`${exp.id}-${i}`} value={i}>
                [{exp.status}] · {exp.name} ({exp.variants.length} variants)
              </option>
            ))}
          </Select>

          {current && (
            <fieldset disabled={lockFields} className="space-y-5">
              {/* Live Telemetry Snapshot for Selected Experiment */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-800/40">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold">
                    Live Experiment Attribution (<span className="font-mono text-xs">{current.id}</span>)
                  </h3>
                  <Badge tone={matchedAnalytics ? 'emerald' : 'gray'}>
                    {matchedAnalytics ? 'Telemetry Active (30d)' : 'No 30d Telemetry Yet'}
                  </Badge>
                </div>
                {matchedAnalytics ? (
                  <div className="grid gap-3 text-xs tabular-nums sm:grid-cols-4 lg:grid-cols-8">
                    <div>
                      <div className="text-slate-600 dark:text-slate-300">Exposed</div>
                      <div className="mt-0.5 font-mono text-sm font-bold">{matchedAnalytics.usersExposed}</div>
                    </div>
                    <div>
                      <div className="text-slate-600 dark:text-slate-300">Interactions</div>
                      <div className="mt-0.5 font-mono text-sm font-bold">{matchedAnalytics.interactions}</div>
                    </div>
                    <div>
                      <div className="text-slate-600 dark:text-slate-300">Clicks</div>
                      <div className="mt-0.5 font-mono text-sm font-bold">{matchedAnalytics.clicks}</div>
                    </div>
                    <div>
                      <div className="text-slate-600 dark:text-slate-300">Dismissals</div>
                      <div className="mt-0.5 font-mono text-sm font-bold">{matchedAnalytics.dismissals}</div>
                    </div>
                    <div>
                      <div className="text-slate-600 dark:text-slate-300">Paid Orders</div>
                      <div className="mt-0.5 font-mono text-sm font-bold">{matchedAnalytics.paidOrdersCount}</div>
                    </div>
                    <div>
                      <div className="text-slate-600 dark:text-slate-300">Gross Rev.</div>
                      <div className="mt-0.5 font-mono text-sm font-bold">{formatRupees(matchedAnalytics.grossRevenuePaise)}</div>
                    </div>
                    <div>
                      <div className="text-slate-600 dark:text-slate-300">Refunds + Fees</div>
                      <div className="mt-0.5 font-mono text-sm font-bold">
                        {formatRupees(matchedAnalytics.refundedPaise + matchedAnalytics.gatewayFeesPaise)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-600 dark:text-slate-300">Net Margin</div>
                      <div className="mt-0.5 font-mono text-sm font-bold text-emerald-700 dark:text-emerald-300">
                        {formatRupees(matchedAnalytics.netContributionPaise)}
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    No users exposed or orders attributed to <span className="font-mono">{current.id}</span> in the last 30 days.
                  </p>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <ValidatedField
                  fieldPath={`experiments.${safeIdx}.id`}
                  label="Experiment ID"
                  error={fieldErrors[`experiments.${safeIdx}.id`] ?? fieldErrors.experiments}
                >
                  <Input
                    value={current.id}
                    maxLength={80}
                    className="font-mono text-xs"
                    onChange={(e) => updateCurrent({ id: sanitizeId(e.target.value, current.id) })}
                  />
                </ValidatedField>
                <ValidatedField
                  fieldPath={`experiments.${safeIdx}.name`}
                  label="Name"
                  error={fieldErrors[`experiments.${safeIdx}.name`]}
                >
                  <Input
                    value={current.name}
                    maxLength={120}
                    onChange={(e) => updateCurrent({ name: e.target.value })}
                  />
                </ValidatedField>
                <ValidatedField fieldPath={`experiments.${safeIdx}.status`} label="Status">
                  <Select
                    value={current.status}
                    onChange={(e) => updateCurrent({ status: e.target.value as ABExperiment['status'] })}
                  >
                    <option value="DRAFT">DRAFT</option>
                    <option value="RUNNING">RUNNING</option>
                    <option value="PAUSED">PAUSED</option>
                    <option value="COMPLETED">COMPLETED</option>
                    <option value="ARCHIVED">ARCHIVED</option>
                  </Select>
                </ValidatedField>
                <ValidatedField
                  fieldPath={`experiments.${safeIdx}.trafficAllocation`}
                  label="Traffic Allocation (0–1)"
                  error={fieldErrors[`experiments.${safeIdx}.trafficAllocation`]}
                >
                  <DraftNumberInput
                    ariaLabel="Experiment traffic allocation (0 to 1)"
                    value={current.trafficAllocation}
                    min={0}
                    max={1}
                    step={0.05}
                    disabled={lockFields}
                    onCommit={(trafficAllocation) => updateCurrent({ trafficAllocation })}
                  />
                </ValidatedField>
                <ValidatedField fieldPath={`experiments.${safeIdx}.primaryMetric`} label="Primary Metric">
                  <Select
                    value={current.primaryMetric}
                    onChange={(e) => updateCurrent({ primaryMetric: e.target.value as ABExperiment['primaryMetric'] })}
                  >
                    <option value="conversion_rate">conversion_rate</option>
                    <option value="revenue_per_user">revenue_per_user</option>
                    <option value="engagement_rate">engagement_rate</option>
                    <option value="retention_rate">retention_rate</option>
                    <option value="ctr">ctr</option>
                  </Select>
                </ValidatedField>
                <ValidatedField fieldPath={`experiments.${safeIdx}.statisticalTest`} label="Statistical Test">
                  <Select
                    value={current.statisticalTest}
                    onChange={(e) => updateCurrent({ statisticalTest: e.target.value as ABExperiment['statisticalTest'] })}
                  >
                    <option value="bayesian">Bayesian</option>
                    <option value="z_test">Z-Test</option>
                    <option value="chi_square">Chi-Square</option>
                  </Select>
                </ValidatedField>
                <ValidatedField
                  fieldPath={`experiments.${safeIdx}.confidenceLevel`}
                  label="Confidence Level (0–1)"
                  error={fieldErrors[`experiments.${safeIdx}.confidenceLevel`]}
                >
                  <DraftNumberInput
                    ariaLabel="Statistical confidence level (0 to 1)"
                    value={current.confidenceLevel}
                    min={0}
                    max={1}
                    step={0.01}
                    disabled={lockFields}
                    onCommit={(confidenceLevel) => updateCurrent({ confidenceLevel })}
                  />
                </ValidatedField>
                <ValidatedField
                  fieldPath={`experiments.${safeIdx}.minimumDetectableEffect`}
                  label="Min Detectable Effect (0–1)"
                  error={fieldErrors[`experiments.${safeIdx}.minimumDetectableEffect`]}
                >
                  <DraftNumberInput
                    ariaLabel="Minimum detectable effect (0 to 1)"
                    value={current.minimumDetectableEffect}
                    min={0}
                    max={1}
                    step={0.01}
                    disabled={lockFields}
                    onCommit={(minimumDetectableEffect) => updateCurrent({ minimumDetectableEffect })}
                  />
                </ValidatedField>
                <ValidatedField
                  fieldPath={`experiments.${safeIdx}.targetRoutes`}
                  label="Target Routes (comma separated)"
                  hint="Empty = all eligible routes"
                  error={fieldErrors[`experiments.${safeIdx}.targetRoutes`]}
                >
                  <CsvInput
                    ariaLabel="Experiment target routes (comma separated)"
                    values={current.targetRoutes}
                    disabled={lockFields}
                    placeholder="/home, /store"
                    onChange={(routes) => updateCurrent({ targetRoutes: sanitizeRoutes(routes) })}
                  />
                </ValidatedField>
                <ValidatedField
                  fieldPath={`experiments.${safeIdx}.hypothesis`}
                  label="Hypothesis"
                  error={fieldErrors[`experiments.${safeIdx}.hypothesis`]}
                  className="sm:col-span-2 lg:col-span-3"
                >
                  <Textarea
                    rows={2}
                    maxLength={500}
                    value={current.hypothesis}
                    onChange={(e) => updateCurrent({ hypothesis: e.target.value })}
                  />
                </ValidatedField>
              </div>

              <SegmentSelectorFieldset
                legend="Target Audience Segments (empty = all users)"
                selected={current.targetSegments}
                disabled={lockFields}
                onToggle={toggleSegment}
              />

              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold">
                    Experiment Variants ({current.variants.length}) · Weight Sum:{' '}
                    <span className="font-mono">{weightSum.toFixed(2)}</span>
                  </h3>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={lockFields || current.variants.length >= 10}
                    onClick={() =>
                      updateCurrent({
                        variants: [
                          ...current.variants,
                          {
                            id: `variant_${current.variants.length + 1}`,
                            name: `Variant ${current.variants.length + 1}`,
                            weight: 0,
                            config: {},
                          },
                        ],
                      })
                    }
                  >
                    + Add Variant
                  </Button>
                </div>

                {weightSumWarning && (
                  <div
                    role="status"
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200"
                  >
                    <span>
                      Variant weights sum to <strong className="font-mono">{weightSum.toFixed(2)}</strong> (expected ≈ 1.00).
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={lockFields}
                      onClick={() => {
                        const total = current.variants.reduce((s, item) => s + Math.max(0, item.weight), 0);
                        const normalized =
                          total > 0
                            ? current.variants.map((item) => ({
                                ...item,
                                weight: Math.round((Math.max(0, item.weight) / total) * 1000) / 1000,
                              }))
                            : current.variants.map((item) => ({
                                ...item,
                                weight: Math.round((1 / current.variants.length) * 1000) / 1000,
                              }));
                        updateCurrent({ variants: normalized });
                      }}
                    >
                      Normalize to 1.0
                    </Button>
                  </div>
                )}

                {current.variants.map((v, vIdx) => {
                  const cfgPath = `experiments.${safeIdx}.variants.${vIdx}.config`;
                  return (
                    <div
                      key={`${v.id}-${vIdx}`}
                      className="grid gap-3 rounded-xl border border-slate-200 p-3 sm:grid-cols-4 dark:border-slate-700"
                    >
                      <ValidatedField
                        fieldPath={`experiments.${safeIdx}.variants.${vIdx}.id`}
                        label="Variant ID"
                        error={fieldErrors[`experiments.${safeIdx}.variants.${vIdx}.id`]}
                      >
                        <Input
                          value={v.id}
                          className="font-mono text-xs"
                          onChange={(e) =>
                            updateCurrent({
                              variants: current.variants.map((item, i) =>
                                i === vIdx ? { ...item, id: e.target.value } : item,
                              ),
                            })
                          }
                        />
                      </ValidatedField>
                      <ValidatedField
                        fieldPath={`experiments.${safeIdx}.variants.${vIdx}.name`}
                        label="Label"
                        error={fieldErrors[`experiments.${safeIdx}.variants.${vIdx}.name`]}
                      >
                        <Input
                          value={v.name}
                          onChange={(e) =>
                            updateCurrent({
                              variants: current.variants.map((item, i) =>
                                i === vIdx ? { ...item, name: e.target.value } : item,
                              ),
                            })
                          }
                        />
                      </ValidatedField>
                      <ValidatedField
                        fieldPath={`experiments.${safeIdx}.variants.${vIdx}.weight`}
                        label="Weight (0–1)"
                        error={fieldErrors[`experiments.${safeIdx}.variants.${vIdx}.weight`]}
                      >
                        <DraftNumberInput
                          ariaLabel={`Experiment variant ${vIdx + 1} weight (0 to 1)`}
                          value={v.weight}
                          min={0}
                          max={1}
                          step={0.05}
                          disabled={lockFields}
                          onCommit={(weight) =>
                            updateCurrent({
                              variants: current.variants.map((item, i) => (i === vIdx ? { ...item, weight } : item)),
                            })
                          }
                        />
                      </ValidatedField>
                      <div className="flex items-end">
                        {current.variants.length > 2 && (
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={lockFields}
                            onClick={() =>
                              updateCurrent({
                                variants: current.variants.filter((_, i) => i !== vIdx),
                              })
                            }
                          >
                            Remove
                          </Button>
                        )}
                      </div>
                      <VariantConfigJsonField
                        variantKey={`${current.id}:${vIdx}`}
                        config={v.config ?? {}}
                        disabled={lockFields}
                        fieldPath={cfgPath}
                        externalError={variantJsonErrors[cfgPath] ?? fieldErrors[cfgPath]}
                        onValidityChange={handleVariantJsonValidity}
                        onCommit={(config) =>
                          updateCurrent({
                            variants: current.variants.map((item, i) => (i === vIdx ? { ...item, config } : item)),
                          })
                        }
                      />
                    </div>
                  );
                })}
              </div>
            </fieldset>
          )}
        </div>
      )}
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/* 4. Behavior Rules CRUD                                                      */
/* -------------------------------------------------------------------------- */

function compactUserState(
  state: BehaviorRule['condition']['userState'] | undefined,
): BehaviorRule['condition']['userState'] | undefined {
  if (!state) return undefined;
  const cleaned: NonNullable<BehaviorRule['condition']['userState']> = {
    ...(state.motivationLevel ? { motivationLevel: state.motivationLevel } : {}),
    ...(state.frustrationLevel ? { frustrationLevel: state.frustrationLevel } : {}),
    ...(state.confidenceLevel ? { confidenceLevel: state.confidenceLevel } : {}),
    ...(state.urgencySignals?.length ? { urgencySignals: state.urgencySignals } : {}),
  };
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

function compactContext(
  context: BehaviorRule['condition']['context'] | undefined,
): BehaviorRule['condition']['context'] | undefined {
  if (!context) return undefined;
  const cleaned: NonNullable<BehaviorRule['condition']['context']> = {
    ...(context.route ? { route: context.route } : {}),
    ...(context.timeOfDay ? { timeOfDay: context.timeOfDay } : {}),
    ...(context.dayOfWeek?.length ? { dayOfWeek: context.dayOfWeek } : {}),
    ...(context.recentActions?.length ? { recentActions: context.recentActions } : {}),
  };
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

export function BehaviorRulesPanel({
  rules,
  messageTemplates,
  revenueCampaigns,
  lockFields,
  onChange,
  fieldErrors = {},
  focusRequest,
}: {
  rules: BehaviorRule[];
  messageTemplates: MessageTemplate[];
  revenueCampaigns: RevenueCampaign[];
  lockFields: boolean;
  onChange: (next: BehaviorRule[]) => void;
  fieldErrors?: Record<string, string>;
  focusRequest?: PanelFocusRequest | null;
}) {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const safeIdx = Math.min(selectedIdx, Math.max(0, rules.length - 1));
  const current = rules[safeIdx];
  const routeDatalistId = useId();
  const templatesDatalistId = useId();
  const campaignsDatalistId = useId();

  useEffect(() => {
    const idx = extractIndexedFocus(focusRequest, 'behaviorRules');
    if (idx !== null && idx < rules.length) setSelectedIdx(idx);
  }, [focusRequest, rules.length]);

  const updateCurrent = (patch: Partial<BehaviorRule>) => {
    const now = new Date().toISOString();
    onChange(rules.map((r, i) => (i === safeIdx ? { ...r, ...patch, updatedAt: now } : r)));
  };

  const toggleSegment = (seg: PetSegmentId) => {
    if (!current) return;
    const prev = current.condition.segments ?? [];
    const exists = prev.includes(seg);
    const nextSegs = exists ? prev.filter((s) => s !== seg) : [...prev, seg];
    updateCurrent({
      condition: {
        ...current.condition,
        segments: nextSegs,
      },
    });
  };

  const addRule = () => {
    const now = new Date().toISOString();
    const id = nextUniqueId('rule', rules);
    const created: BehaviorRule = {
      id,
      name: 'New Behavioral Trigger Rule',
      description: 'Trigger personalized guidance when user matches condition.',
      enabled: true,
      priority: 20,
      condition: {
        context: { route: '/home' },
        segments: [],
      },
      action: {
        type: 'show_message',
        messageTemplateId: messageTemplates[0]?.id ?? '',
        route: '/home',
      },
      cooldownHours: 24,
      triggers: 0,
      conversions: 0,
      createdAt: now,
      updatedAt: now,
    };
    onChange([...rules, created]);
    setSelectedIdx(rules.length);
  };

  const confRange = current?.condition.userState?.confidenceLevel;
  const confRangeError =
    confRange && confRange.min > confRange.max ? 'Min confidence cannot exceed Max confidence.' : undefined;
  const timeOfDay = current?.condition.context?.timeOfDay;

  return (
    <Card
      title="Behavioral If-Then Rules Engine"
      actions={
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={lockFields} onClick={addRule}>
            + Add Behavior Rule
          </Button>
          {current && (
            <Button
              size="sm"
              variant="danger"
              disabled={lockFields}
              onClick={() => {
                onChange(rules.filter((_, i) => i !== safeIdx));
                setSelectedIdx(Math.max(0, safeIdx - 1));
              }}
            >
              Delete Rule
            </Button>
          )}
        </div>
      }
    >
      <RouteDatalist id={routeDatalistId} includeWildcard />
      <datalist id={templatesDatalistId}>
        {messageTemplates.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </datalist>
      <datalist id={campaignsDatalistId}>
        {revenueCampaigns.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </datalist>

      {!rules.length ? (
        <Empty>No conditional behavior rules configured yet.</Empty>
      ) : (
        <div className="space-y-4">
          <Select
            aria-label="Select behavior rule"
            className="max-w-xl"
            value={safeIdx}
            onChange={(e) => setSelectedIdx(Number(e.target.value))}
          >
            {rules.map((r, i) => (
              <option key={`${r.id}-${i}`} value={i}>
                {r.enabled ? '[ON]' : '[OFF]'} · P{r.priority} · {r.name} ({r.action.type})
              </option>
            ))}
          </Select>

          {current && (
            <fieldset disabled={lockFields} className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="flex items-center rounded-xl bg-slate-50 px-3 dark:bg-slate-800/60">
                  <Toggle
                    checked={current.enabled}
                    disabled={lockFields}
                    onChange={(enabled) => updateCurrent({ enabled })}
                    label="Rule Enabled"
                  />
                </div>
                <ValidatedField
                  fieldPath={`behaviorRules.${safeIdx}.id`}
                  label="Rule ID"
                  error={fieldErrors[`behaviorRules.${safeIdx}.id`] ?? fieldErrors.behaviorRules}
                >
                  <Input
                    value={current.id}
                    maxLength={80}
                    className="font-mono text-xs"
                    onChange={(e) => updateCurrent({ id: sanitizeId(e.target.value, current.id) })}
                  />
                </ValidatedField>
                <ValidatedField
                  fieldPath={`behaviorRules.${safeIdx}.name`}
                  label="Name"
                  error={fieldErrors[`behaviorRules.${safeIdx}.name`]}
                >
                  <Input
                    value={current.name}
                    maxLength={120}
                    onChange={(e) => updateCurrent({ name: e.target.value })}
                  />
                </ValidatedField>
                <ValidatedField
                  fieldPath={`behaviorRules.${safeIdx}.description`}
                  label="Description"
                  error={fieldErrors[`behaviorRules.${safeIdx}.description`]}
                  className="sm:col-span-2 lg:col-span-3"
                >
                  <Input
                    value={current.description}
                    maxLength={500}
                    onChange={(e) => updateCurrent({ description: e.target.value })}
                  />
                </ValidatedField>
                <ValidatedField
                  fieldPath={`behaviorRules.${safeIdx}.priority`}
                  label="Priority (0–100)"
                  error={fieldErrors[`behaviorRules.${safeIdx}.priority`]}
                >
                  <DraftNumberInput
                    ariaLabel="Behavior rule priority (0 to 100)"
                    value={current.priority}
                    integer
                    min={0}
                    max={100}
                    disabled={lockFields}
                    onCommit={(priority) => updateCurrent({ priority })}
                  />
                </ValidatedField>
                <ValidatedField
                  fieldPath={`behaviorRules.${safeIdx}.cooldownHours`}
                  label="Cooldown (0–168 hours)"
                  error={fieldErrors[`behaviorRules.${safeIdx}.cooldownHours`]}
                >
                  <DraftNumberInput
                    ariaLabel="Behavior rule cooldown in hours (0 to 168)"
                    value={current.cooldownHours}
                    integer
                    min={0}
                    max={168}
                    disabled={lockFields}
                    onCommit={(cooldownHours) => updateCurrent({ cooldownHours })}
                  />
                </ValidatedField>
              </div>

              {/* Rule Conditions */}
              <div className="space-y-4 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                <h3 className="text-sm font-bold">Conditions (When to match)</h3>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <ValidatedField
                    fieldPath={`behaviorRules.${safeIdx}.condition.context.route`}
                    label="Condition: Route Match"
                    hint="Use /path or * for any route"
                  >
                    <Input
                      value={current.condition.context?.route ?? ''}
                      list={routeDatalistId}
                      placeholder="/home"
                      onChange={(e) =>
                        updateCurrent({
                          condition: {
                            ...current.condition,
                            context: compactContext({
                              ...current.condition.context,
                              route: e.target.value.trim() || undefined,
                            }),
                          },
                        })
                      }
                    />
                  </ValidatedField>

                  <ValidatedField
                    fieldPath={`behaviorRules.${safeIdx}.condition.userState.motivationLevel`}
                    label="Condition: Motivation Level"
                  >
                    <Select
                      value={current.condition.userState?.motivationLevel ?? ''}
                      onChange={(e) => {
                        const val = e.target.value as 'low' | 'medium' | 'high' | '';
                        updateCurrent({
                          condition: {
                            ...current.condition,
                            userState: compactUserState({
                              ...current.condition.userState,
                              motivationLevel: val || undefined,
                            }),
                          },
                        });
                      }}
                    >
                      <option value="">Any Motivation</option>
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                    </Select>
                  </ValidatedField>

                  <div className="flex items-center rounded-xl bg-slate-50 px-3 dark:bg-slate-800/60">
                    <Toggle
                      checked={Boolean(timeOfDay)}
                      disabled={lockFields}
                      onChange={(enabled) =>
                        updateCurrent({
                          condition: {
                            ...current.condition,
                            context: compactContext({
                              ...current.condition.context,
                              timeOfDay: enabled ? { min: 8, max: 21 } : undefined,
                            }),
                          },
                        })
                      }
                      label="Restrict by IST Hours"
                    />
                  </div>

                  {timeOfDay && (
                    <>
                      <ValidatedField
                        fieldPath={`behaviorRules.${safeIdx}.condition.context.timeOfDay.min`}
                        label="IST Start Hour (0–23)"
                      >
                        <DraftNumberInput
                          ariaLabel="Condition IST start hour (0 to 23)"
                          value={timeOfDay.min}
                          integer
                          min={0}
                          max={23}
                          disabled={lockFields}
                          onCommit={(min) =>
                            updateCurrent({
                              condition: {
                                ...current.condition,
                                context: compactContext({
                                  ...current.condition.context,
                                  timeOfDay: { min, max: timeOfDay.max },
                                }),
                              },
                            })
                          }
                        />
                      </ValidatedField>
                      <ValidatedField
                        fieldPath={`behaviorRules.${safeIdx}.condition.context.timeOfDay.max`}
                        label="IST End Hour (0–23)"
                        hint="Supports overnight wrap (e.g. 22 to 6)"
                      >
                        <DraftNumberInput
                          ariaLabel="Condition IST end hour (0 to 23)"
                          value={timeOfDay.max}
                          integer
                          min={0}
                          max={23}
                          disabled={lockFields}
                          onCommit={(max) =>
                            updateCurrent({
                              condition: {
                                ...current.condition,
                                context: compactContext({
                                  ...current.condition.context,
                                  timeOfDay: { min: timeOfDay.min, max },
                                }),
                              },
                            })
                          }
                        />
                      </ValidatedField>
                    </>
                  )}

                  <div className="flex items-center rounded-xl bg-slate-50 px-3 dark:bg-slate-800/60">
                    <Toggle
                      checked={Boolean(confRange)}
                      disabled={lockFields}
                      onChange={(enabled) =>
                        updateCurrent({
                          condition: {
                            ...current.condition,
                            userState: compactUserState({
                              ...current.condition.userState,
                              confidenceLevel: enabled ? { min: 0.2, max: 0.8 } : undefined,
                            }),
                          },
                        })
                      }
                      label="Filter by Confidence Level"
                    />
                  </div>

                  {confRange && (
                    <>
                      <ValidatedField
                        fieldPath={`behaviorRules.${safeIdx}.condition.userState.confidenceLevel`}
                        label="Min Confidence (0–1)"
                        error={confRangeError ?? fieldErrors[`behaviorRules.${safeIdx}.condition.userState.confidenceLevel`]}
                      >
                        <DraftNumberInput
                          ariaLabel="Minimum confidence level (0 to 1)"
                          value={confRange.min}
                          min={0}
                          max={1}
                          step={0.05}
                          disabled={lockFields}
                          onCommit={(min) =>
                            updateCurrent({
                              condition: {
                                ...current.condition,
                                userState: compactUserState({
                                  ...current.condition.userState,
                                  confidenceLevel: { min, max: confRange.max },
                                }),
                              },
                            })
                          }
                        />
                      </ValidatedField>
                      <ValidatedField
                        fieldPath={`behaviorRules.${safeIdx}.condition.userState.confidenceLevel.max`}
                        label="Max Confidence (0–1)"
                      >
                        <DraftNumberInput
                          ariaLabel="Maximum confidence level (0 to 1)"
                          value={confRange.max}
                          min={0}
                          max={1}
                          step={0.05}
                          disabled={lockFields}
                          onCommit={(max) =>
                            updateCurrent({
                              condition: {
                                ...current.condition,
                                userState: compactUserState({
                                  ...current.condition.userState,
                                  confidenceLevel: { min: confRange.min, max },
                                }),
                              },
                            })
                          }
                        />
                      </ValidatedField>
                    </>
                  )}
                </div>

                <SegmentSelectorFieldset
                  legend="Condition: Target Segments (empty = all segments)"
                  selected={current.condition.segments ?? []}
                  disabled={lockFields}
                  onToggle={toggleSegment}
                />
              </div>

              {/* Rule Action */}
              <div className="space-y-4 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                <h3 className="text-sm font-bold">Action (What to execute)</h3>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <ValidatedField fieldPath={`behaviorRules.${safeIdx}.action.type`} label="Action Type">
                    <Select
                      value={current.action.type}
                      onChange={(e) =>
                        updateCurrent({
                          action: { ...current.action, type: e.target.value as BehaviorRule['action']['type'] },
                        })
                      }
                    >
                      {BEHAVIOR_ACTIONS.map((a) => (
                        <option key={a} value={a}>
                          {a}
                        </option>
                      ))}
                    </Select>
                  </ValidatedField>
                  <ValidatedField fieldPath={`behaviorRules.${safeIdx}.action.messageTemplateId`} label="Action Template ID">
                    <Input
                      value={current.action.messageTemplateId ?? ''}
                      list={templatesDatalistId}
                      placeholder="tmpl.id"
                      onChange={(e) =>
                        updateCurrent({
                          action: { ...current.action, messageTemplateId: e.target.value.trim() || undefined },
                        })
                      }
                    />
                  </ValidatedField>
                  <ValidatedField fieldPath={`behaviorRules.${safeIdx}.action.campaignId`} label="Action Campaign ID">
                    <Input
                      value={current.action.campaignId ?? ''}
                      list={campaignsDatalistId}
                      placeholder="rev_camp.id"
                      onChange={(e) =>
                        updateCurrent({
                          action: { ...current.action, campaignId: e.target.value.trim() || undefined },
                        })
                      }
                    />
                  </ValidatedField>
                  <AnchorPickerField
                    fieldPath={`behaviorRules.${safeIdx}.action.elementAnchor`}
                    label="Action Element Anchor"
                    value={current.action.elementAnchor ?? ''}
                    disabled={lockFields}
                    onChange={(next) =>
                      updateCurrent({
                        action: { ...current.action, elementAnchor: next.trim() || undefined },
                      })
                    }
                    className="sm:col-span-2"
                  />
                  <ValidatedField
                    fieldPath={`behaviorRules.${safeIdx}.action.route`}
                    label="Action Navigation Route"
                    hint="Optional path such as /wallet or /store"
                  >
                    <Input
                      value={current.action.route ?? ''}
                      list={routeDatalistId}
                      placeholder="/wallet"
                      onChange={(e) => {
                        const clean = sanitizeActionRoute(e.target.value);
                        updateCurrent({
                          action: { ...current.action, route: clean || undefined },
                        });
                      }}
                    />
                  </ValidatedField>
                </div>
              </div>
            </fieldset>
          )}
        </div>
      )}
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/* 5. Psychology Profiling, Segments & Collective Learning ML                  */
/* -------------------------------------------------------------------------- */

interface PsychologySummaryResponse {
  totalProfiles: number;
  segments: Array<{ segment: string; count: number }>;
  personas: Array<{ persona: string; count: number }>;
  averageTraits: Record<TraitKey, number>;
}

const CANONICAL_FUNNELS: ReadonlyArray<{ id: string; label: string; aliases: string[] }> = [
  { id: 'topup', label: 'Top-Up', aliases: ['topup', 'top_up', 'topup_conversion', 'wallet'] },
  { id: 'series', label: 'Series Purchase', aliases: ['series', 'series_purchase', 'premium_series', 'store'] },
  { id: 'duels', label: 'Coin Duels', aliases: ['duel', 'duels', 'coin_duel', 'coin_duels'] },
  { id: 'quiz_battles', label: 'Quiz Battles', aliases: ['quiz_battle', 'quiz_battles', 'battle', 'quiz'] },
  { id: 'contests', label: 'Contests', aliases: ['contest', 'contests', 'tournament', 'tournaments', 'event_promotion'] },
  { id: 'practice', label: 'Practice', aliases: ['practice', 'mock_test', 'attempts', 'test'] },
  { id: 'referrals', label: 'Referrals', aliases: ['referral', 'referrals', 'referral_growth'] },
];

function formatFunnelLabel(rawKey?: string | null): string {
  if (!rawKey) return 'General';
  const normalized = rawKey.trim().toLowerCase().replace(/[\s-]+/g, '_');
  const match = CANONICAL_FUNNELS.find((f) => f.id === normalized || f.aliases.includes(normalized));
  if (match) return match.label;
  return rawKey
    .split(/[_\s.-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function formatIstHour(hour: number): string {
  const safe = ((Math.round(hour) % 24) + 24) % 24;
  return `${String(safe).padStart(2, '0')}:00 IST`;
}

function normalizeFunnelDrivers(
  raw?: CollectiveFunnelDriver[] | Record<string, CollectiveFunnelDriver> | null,
): Array<{
  key: string;
  label: string;
  users: number;
  clicks: number;
  conversions: number;
  conversionRatePct: number;
  revenuePaise: number;
  avgDwellMs: number | null;
  topRoute: string;
}> {
  if (!raw) return [];
  const entries: Array<[string, CollectiveFunnelDriver]> = Array.isArray(raw)
    ? raw.map((item, idx) => [item.funnel || item.name || item.category || item.action || item.label || `funnel_${idx}`, item])
    : Object.entries(raw);

  return entries
    .map(([key, item]) => {
      const conversions = item.conversions ?? item.count ?? 0;
      const clicks = item.clicks ?? 0;
      const users = item.users ?? item.impressions ?? 0;
      const rawRate = item.conversionRate ?? item.ratePct;
      const conversionRatePct =
        typeof rawRate === 'number'
          ? rawRate <= 1 && rawRate > 0
            ? rawRate * 100
            : rawRate
          : users > 0
            ? (conversions / users) * 100
            : clicks > 0
              ? (conversions / clicks) * 100
              : 0;
      return {
        key,
        label: item.label || formatFunnelLabel(item.funnel || item.name || item.category || key),
        users,
        clicks,
        conversions,
        conversionRatePct,
        revenuePaise: item.revenuePaise ?? 0,
        avgDwellMs: typeof item.avgDwellMs === 'number' ? item.avgDwellMs : null,
        topRoute: item.topRoute || '—',
      };
    })
    .sort((a, b) => b.conversions - a.conversions || b.revenuePaise - a.revenuePaise);
}

function normalizeElementDrivers(
  raw?: CollectiveElementDriver[] | Record<string, CollectiveElementDriver> | null,
): Array<{
  key: string;
  elementId: string;
  label: string;
  route: string;
  elementTag: string;
  funnel: string;
  clicks: number;
  conversions: number;
  conversionRatePct: number;
  lift: number | null;
  revenuePaise: number;
}> {
  if (!raw) return [];
  const entries: Array<[string, CollectiveElementDriver]> = Array.isArray(raw)
    ? raw.map((item, idx) => [item.elementId || `el_${idx}`, item])
    : Object.entries(raw);

  return entries
    .map(([key, item]) => {
      const clicks = item.clicks ?? item.clickCount ?? 0;
      const conversions = item.conversions ?? 0;
      const rawRate = item.conversionRate ?? item.ratePct;
      const conversionRatePct =
        typeof rawRate === 'number'
          ? rawRate <= 1 && rawRate > 0
            ? rawRate * 100
            : rawRate
          : clicks > 0
            ? (conversions / clicks) * 100
            : 0;
      return {
        key: `${item.route ?? ''}:${item.elementId || key}`,
        elementId: item.elementId || key,
        label: item.label || item.elementId || key,
        route: item.route || '—',
        elementTag: item.elementTag || 'control',
        funnel: formatFunnelLabel(item.funnel || item.category),
        clicks,
        conversions,
        conversionRatePct,
        lift: typeof item.lift === 'number' ? item.lift : null,
        revenuePaise: item.revenuePaise ?? 0,
      };
    })
    .sort((a, b) => b.conversions - a.conversions || b.clicks - a.clicks);
}

function normalizeOptimalTiming(raw?: CollectiveOptimalTiming | null): {
  peakHoursIst: number[];
  windows: Array<{
    key: string;
    scope: string;
    windowLabel: string;
    conversionRatePct: number | null;
    sampleCount: number | null;
    detail: string;
  }>;
} {
  if (!raw) return { peakHoursIst: [], windows: [] };

  const peakHoursSet = new Set<number>();
  const windows: Array<{
    key: string;
    scope: string;
    windowLabel: string;
    conversionRatePct: number | null;
    sampleCount: number | null;
    detail: string;
  }> = [];

  const pushEntry = (scopeKey: string, val: Record<string, unknown>) => {
    const scope = formatFunnelLabel(
      (typeof val.funnel === 'string' && val.funnel) ||
        (typeof val.segment === 'string' && val.segment) ||
        (typeof val.category === 'string' && val.category) ||
        (typeof val.scope === 'string' && val.scope) ||
        scopeKey,
    );

    const bestHour = typeof val.bestHourIst === 'number' ? val.bestHourIst : typeof val.hourIst === 'number' ? val.hourIst : typeof val.bestHour === 'number' ? val.bestHour : null;
    const startHour = typeof val.startHour === 'number' ? val.startHour : typeof val.startHourIst === 'number' ? val.startHourIst : null;
    const endHour = typeof val.endHour === 'number' ? val.endHour : typeof val.endHourIst === 'number' ? val.endHourIst : null;
    const peakArr = Array.isArray(val.peakHours)
      ? val.peakHours.filter((n): n is number => typeof n === 'number')
      : Array.isArray(val.peakHoursIst)
        ? val.peakHoursIst.filter((n): n is number => typeof n === 'number')
        : [];
    peakArr.forEach((h) => peakHoursSet.add(h));
    if (bestHour !== null) peakHoursSet.add(bestHour);

    const windowLabel =
      (typeof val.windowLabel === 'string' && val.windowLabel) ||
      (typeof val.window === 'string' && val.window) ||
      (startHour !== null && endHour !== null
        ? `${formatIstHour(startHour)} – ${formatIstHour(endHour)}`
        : bestHour !== null
          ? `${formatIstHour(bestHour)} – ${formatIstHour((bestHour + 1) % 24)}`
          : peakArr.length > 0
            ? peakArr.slice(0, 3).map(formatIstHour).join(', ')
            : '—');

    const rawConv =
      typeof val.conversionRate === 'number'
        ? val.conversionRate
        : typeof val.ctrPct === 'number'
          ? val.ctrPct
          : typeof val.liftPct === 'number'
            ? val.liftPct
            : null;
    const conversionRatePct = rawConv === null ? null : rawConv <= 1 && rawConv > 0 ? rawConv * 100 : rawConv;
    const sampleCount =
      typeof val.sampleCount === 'number'
        ? val.sampleCount
        : typeof val.samples === 'number'
          ? val.samples
          : null;
    const detailParts: string[] = [];
    if (typeof val.bestDay === 'string' && val.bestDay) detailParts.push(`Best day: ${val.bestDay}`);
    if (typeof val.route === 'string' && val.route) detailParts.push(`Route: ${val.route}`);
    if (typeof val.reason === 'string' && val.reason) detailParts.push(val.reason);

    windows.push({
      key: `${scopeKey}-${windows.length}`,
      scope,
      windowLabel,
      conversionRatePct,
      sampleCount,
      detail: detailParts.join(' · ') || 'Learned from session dwell & conversion timestamps',
    });
  };

  if (Array.isArray(raw)) {
    raw.forEach((item, idx) => {
      if (item && typeof item === 'object') pushEntry(`window_${idx}`, item);
    });
  } else if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (Array.isArray(obj.peakHoursIst)) {
      obj.peakHoursIst.forEach((h) => {
        if (typeof h === 'number') peakHoursSet.add(h);
      });
    }
    if (Array.isArray(obj.peakHours)) {
      obj.peakHours.forEach((h) => {
        if (typeof h === 'number') peakHoursSet.add(h);
      });
    }
    if (Array.isArray(obj.windows)) {
      obj.windows.forEach((w, idx) => {
        if (w && typeof w === 'object') pushEntry(`window_${idx}`, w as Record<string, unknown>);
      });
    }
    for (const [key, value] of Object.entries(obj)) {
      if (['peakHoursIst', 'peakHours', 'windows'].includes(key)) continue;
      if (Array.isArray(value)) {
        const hours = value.filter((n): n is number => typeof n === 'number');
        if (hours.length > 0) {
          hours.forEach((h) => peakHoursSet.add(h));
          windows.push({
            key,
            scope: formatFunnelLabel(key),
            windowLabel: hours.map(formatIstHour).join(', '),
            conversionRatePct: null,
            sampleCount: null,
            detail: 'Peak IST hours',
          });
        }
      } else if (value && typeof value === 'object') {
        const sub = value as Record<string, unknown>;
        if (
          'bestHourIst' in sub ||
          'hourIst' in sub ||
          'windowLabel' in sub ||
          'window' in sub ||
          'startHour' in sub ||
          'peakHours' in sub ||
          'peakHoursIst' in sub
        ) {
          pushEntry(key, sub);
        } else {
          for (const [nestedKey, nestedVal] of Object.entries(sub)) {
            if (nestedVal && typeof nestedVal === 'object' && !Array.isArray(nestedVal)) {
              pushEntry(`${key} · ${nestedKey}`, nestedVal as Record<string, unknown>);
            }
          }
        }
      } else if (typeof value === 'string' && value.trim()) {
        windows.push({
          key,
          scope: formatFunnelLabel(key),
          windowLabel: value,
          conversionRatePct: null,
          sampleCount: null,
          detail: 'Learned timing window',
        });
      }
    }
  }

  return {
    peakHoursIst: [...peakHoursSet].sort((a, b) => a - b),
    windows,
  };
}

export function PsychologyAndCollectivePanel({
  psychologyProfiling,
  collectiveLearning,
  lockFields,
  writable,
  onChangePsychology,
  onChangeCollective,
  fieldErrors = {},
  focusRequest,
}: {
  psychologyProfiling: PsychologyProfiling;
  collectiveLearning: CollectiveLearningConfig;
  lockFields: boolean;
  writable: boolean;
  onChangePsychology: (next: PsychologyProfiling) => void;
  onChangeCollective: (next: CollectiveLearningConfig) => void;
  fieldErrors?: Record<string, string>;
  focusRequest?: PanelFocusRequest | null;
}) {
  const queryClient = useQueryClient();
  const [selectedSegIdx, setSelectedSegIdx] = useState(0);
  const [retrainNotice, setRetrainNotice] = useState<string | null>(null);
  const [lastTrainedModel, setLastTrainedModel] = useState<{
    model: CollectiveModelResponse;
    previousVersion: number;
  } | null>(null);

  const collectiveModel = useQuery({
    queryKey: ['pet-collective-model'],
    queryFn: () => api<CollectiveModelResponse>('/v1/admin/pet/collective-model'),
    retry: false,
  });

  const psychologySummary = useQuery({
    queryKey: ['pet-psychology-summary'],
    queryFn: () => api<PsychologySummaryResponse>('/v1/admin/pet/psychology-summary'),
    retry: false,
  });

  const retrainMutation = useMutation({
    mutationFn: async () => {
      const previousVersion =
        collectiveModel.data?.version ?? collectiveModel.data?.modelVersion ?? 0;
      const model = await trainPetCollectiveModel();
      return { model, previousVersion };
    },
    onSuccess: ({ model, previousVersion }) => {
      setLastTrainedModel({ model, previousVersion });
      queryClient.setQueryData(['pet-collective-model'], model);
      void queryClient.invalidateQueries({ queryKey: ['pet-collective-model'] });
      void queryClient.invalidateQueries({ queryKey: ['pet-psychology-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['pet-analytics'] });
      const nextVersion = model.version ?? model.modelVersion ?? previousVersion + 1;
      const versionDelta = nextVersion - previousVersion;
      const deltaLabel = versionDelta >= 0 ? `+${versionDelta}` : String(versionDelta);
      setRetrainNotice(
        `Bot model trained: v${previousVersion} → v${nextVersion} (${deltaLabel}) · ${model.sampleCount.toLocaleString('en-IN')} samples processed.`,
      );
    },
  });

  const activeModel = lastTrainedModel?.model ?? collectiveModel.data ?? null;
  const trainingSummary = activeModel?.trainingSummary ?? null;
  const previousVersion =
    lastTrainedModel?.previousVersion ??
    trainingSummary?.previousVersion ??
    null;
  const activeVersion = activeModel?.version ?? activeModel?.modelVersion ?? 0;
  const versionDelta =
    previousVersion !== null ? activeVersion - previousVersion : null;

  const optimalTiming = useMemo(
    () => normalizeOptimalTiming(activeModel?.optimalTiming),
    [activeModel?.optimalTiming],
  );
  const funnelDrivers = useMemo(
    () => normalizeFunnelDrivers(trainingSummary?.topFunnels),
    [trainingSummary?.topFunnels],
  );
  const elementDrivers = useMemo(
    () => normalizeElementDrivers(trainingSummary?.elementConversionDrivers),
    [trainingSummary?.elementConversionDrivers],
  );

  const funnelCoverage = useMemo(() => {
    return CANONICAL_FUNNELS.map((cf) => {
      const matched = funnelDrivers.find((fd) => {
        const keyNorm = fd.key.toLowerCase().replace(/[\s-]+/g, '_');
        const labelNorm = fd.label.toLowerCase().replace(/[\s-]+/g, '_');
        return (
          cf.id === keyNorm ||
          cf.aliases.includes(keyNorm) ||
          cf.aliases.includes(labelNorm) ||
          cf.label.toLowerCase() === fd.label.toLowerCase()
        );
      });
      return {
        ...cf,
        matched,
      };
    });
  }, [funnelDrivers]);

  const segDefs = psychologyProfiling.segmentDefinitions ?? [];
  const safeSegIdx = Math.min(selectedSegIdx, Math.max(0, segDefs.length - 1));
  const currentSeg = segDefs[safeSegIdx];

  useEffect(() => {
    const idx = extractIndexedFocus(focusRequest, 'psychologyProfiling.segmentDefinitions');
    if (idx !== null && idx < segDefs.length) setSelectedSegIdx(idx);
  }, [focusRequest, segDefs.length]);

  const updateSeg = (patch: Partial<PetSegmentDefinition>) => {
    onChangePsychology({
      ...psychologyProfiling,
      segmentDefinitions: segDefs.map((s, i) => (i === safeSegIdx ? { ...s, ...patch } : s)),
    });
  };

  const addSeg = () => {
    const id = nextUniqueId('seg', segDefs);
    const created: PetSegmentDefinition = {
      id,
      nameEn: 'High-Intent Competitor',
      nameHi: 'उच्च प्रतिस्पर्धी शिक्षार्थी',
      descriptionEn: 'Learners motivated by leaderboard battles and timed contests.',
      descriptionHi: 'लीडरबोर्ड और समयबद्ध प्रतियोगिताओं से प्रेरित शिक्षार्थी।',
      traitProfile: {
        openness: 0.4,
        conscientiousness: 0.5,
        extraversion: 0.3,
        agreeableness: 0.2,
        neuroticism: 0.1,
        competitiveness: 0.8,
        lossAversion: 0.4,
        instantGratification: 0.3,
      },
      preferredTemplates: [],
      size: 0,
      lastUpdated: new Date().toISOString(),
    };
    onChangePsychology({
      ...psychologyProfiling,
      segmentDefinitions: [...segDefs, created],
    });
    setSelectedSegIdx(segDefs.length);
  };

  const topArms = Object.entries(activeModel?.arms ?? {})
    .map(([key, val]) => ({ key, ...val }))
    .sort((a, b) => b.pulls - a.pulls || b.revenuePaise - a.revenuePaise)
    .slice(0, 12);

  return (
    <div className="space-y-6">
      <Card
        title="Collective Learning Bandit Model & Full Bot Trainer"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                void collectiveModel.refetch();
                void psychologySummary.refetch();
              }}
            >
              <RefreshCw aria-hidden="true" className={cx('h-3.5 w-3.5', collectiveModel.isFetching && 'animate-spin')} />
              Refresh Model
            </Button>
            <Button
              size="sm"
              disabled={!writable || retrainMutation.isPending}
              onClick={() => {
                setRetrainNotice(null);
                retrainMutation.mutate();
              }}
            >
              <Sparkles aria-hidden="true" className={cx('h-3.5 w-3.5', retrainMutation.isPending && 'animate-pulse')} />
              {retrainMutation.isPending ? 'Training Bot Model…' : 'Train Bot Model Now'}
            </Button>
          </div>
        }
      >
        {retrainMutation.error && <ErrorBox error={retrainMutation.error} />}
        {collectiveModel.error && <ErrorBox error={collectiveModel.error} />}
        {retrainNotice && (
          <div
            role="status"
            className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-900 tabular-nums dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
          >
            {retrainNotice}
          </div>
        )}

        <fieldset disabled={lockFields} className="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex items-center rounded-xl bg-slate-50 px-3 dark:bg-slate-800/60">
            <Toggle
              checked={collectiveLearning.enabled}
              disabled={lockFields}
              onChange={(enabled) => onChangeCollective({ ...collectiveLearning, enabled })}
              label="Collective ML Enabled"
            />
          </div>
          <ValidatedField
            fieldPath="collectiveLearning.explorationRate"
            label="Exploration Rate (epsilon 0–1)"
            error={fieldErrors['collectiveLearning.explorationRate']}
          >
            <DraftNumberInput
              ariaLabel="Collective learning epsilon exploration rate (0 to 1)"
              value={collectiveLearning.explorationRate}
              min={0}
              max={1}
              step={0.05}
              disabled={lockFields}
              onCommit={(explorationRate) => onChangeCollective({ ...collectiveLearning, explorationRate })}
            />
          </ValidatedField>
          <ValidatedField
            fieldPath="collectiveLearning.retrainIntervalHours"
            label="Retrain Interval (hours)"
            error={fieldErrors['collectiveLearning.retrainIntervalHours']}
          >
            <DraftNumberInput
              ariaLabel="Collective learning retrain interval in hours"
              value={collectiveLearning.retrainIntervalHours}
              integer
              min={1}
              max={8760}
              disabled={lockFields}
              onCommit={(retrainIntervalHours) => onChangeCollective({ ...collectiveLearning, retrainIntervalHours })}
            />
          </ValidatedField>
          <ValidatedField
            fieldPath="collectiveLearning.minSamplesForUpdate"
            label="Min Samples For Update"
            error={fieldErrors['collectiveLearning.minSamplesForUpdate']}
          >
            <DraftNumberInput
              ariaLabel="Minimum samples required for collective model update"
              value={collectiveLearning.minSamplesForUpdate}
              integer
              min={100}
              max={100000}
              disabled={lockFields}
              onCommit={(minSamplesForUpdate) => onChangeCollective({ ...collectiveLearning, minSamplesForUpdate })}
            />
          </ValidatedField>
          <div className="flex flex-wrap gap-3 sm:col-span-2 lg:col-span-4">
            <Toggle
              checked={collectiveLearning.featureFlags.realTimePersonalization}
              disabled={lockFields}
              onChange={(realTimePersonalization) =>
                onChangeCollective({
                  ...collectiveLearning,
                  featureFlags: { ...collectiveLearning.featureFlags, realTimePersonalization },
                })
              }
              label="Real-Time Personalization"
            />
            <Toggle
              checked={collectiveLearning.featureFlags.onDeviceInference}
              disabled={lockFields}
              onChange={(onDeviceInference) =>
                onChangeCollective({
                  ...collectiveLearning,
                  featureFlags: { ...collectiveLearning.featureFlags, onDeviceInference },
                })
              }
              label="On-Device Inference"
            />
            <Toggle
              checked={collectiveLearning.featureFlags.federatedLearning}
              disabled={lockFields}
              onChange={(federatedLearning) =>
                onChangeCollective({
                  ...collectiveLearning,
                  featureFlags: { ...collectiveLearning.featureFlags, federatedLearning },
                })
              }
              label="Federated Gradient Sync"
            />
          </div>
        </fieldset>

        {activeModel && (
          <div className="space-y-4 border-t border-slate-100 pt-4 dark:border-slate-700">
            <div className="grid gap-3 text-sm tabular-nums sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
                <div className="text-xs text-slate-600 dark:text-slate-300">Active Model Version</div>
                <div className="flex items-baseline gap-2 font-mono text-lg font-bold">
                  <span>v{activeVersion}</span>
                  {versionDelta !== null && (
                    <Badge tone={versionDelta > 0 ? 'green' : 'gray'}>
                      {previousVersion !== null ? `v${previousVersion} → v${activeVersion}` : `+${versionDelta}`}
                    </Badge>
                  )}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
                <div className="text-xs text-slate-600 dark:text-slate-300">Training Samples</div>
                <div className="font-mono text-lg font-bold">{activeModel.sampleCount.toLocaleString('en-IN')}</div>
              </div>
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
                <div className="text-xs text-slate-600 dark:text-slate-300">Learned Bandit Arms</div>
                <div className="font-mono text-lg font-bold">{Object.keys(activeModel.arms ?? {}).length}</div>
              </div>
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
                <div className="text-xs text-slate-600 dark:text-slate-300">Last Trained</div>
                <div className="mt-1 text-xs font-semibold">{fmtDate(activeModel.trainedAt)}</div>
              </div>
            </div>

            {trainingSummary && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-slate-800/40">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                    Training Telemetry &amp; Reconciliation Summary
                  </h3>
                  {versionDelta !== null && (
                    <Badge tone="green" className="tabular-nums">
                      Version Delta: {versionDelta >= 0 ? `+${versionDelta}` : versionDelta} (v{previousVersion} → v
                      {activeVersion})
                    </Badge>
                  )}
                </div>
                <div className="grid gap-3 text-xs tabular-nums sm:grid-cols-2 lg:grid-cols-5">
                  <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-[#142039]">
                    <p className="text-slate-500 dark:text-slate-400">Users Profiled</p>
                    <p className="mt-1 font-mono text-base font-bold">
                      {(trainingSummary.usersProfiled ?? psychologySummary.data?.totalProfiles ?? 0).toLocaleString(
                        'en-IN',
                      )}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-[#142039]">
                    <p className="text-slate-500 dark:text-slate-400">Telemetry Events Analyzed</p>
                    <p className="mt-1 font-mono text-base font-bold">
                      {(trainingSummary.telemetryEventsProcessed ?? 0).toLocaleString('en-IN')}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-[#142039]">
                    <p className="text-slate-500 dark:text-slate-400">Page Dwell Routes</p>
                    <p className="mt-1 font-mono text-base font-bold">
                      {(trainingSummary.dwellRoutesAnalyzed ?? 0).toLocaleString('en-IN')}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-[#142039]">
                    <p className="text-slate-500 dark:text-slate-400">Element Click Signals</p>
                    <p className="mt-1 font-mono text-base font-bold">
                      {(trainingSummary.elementSignalsAnalyzed ?? 0).toLocaleString('en-IN')}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-[#142039]">
                    <p className="text-slate-500 dark:text-slate-400">Deliveries / Attributions Reconciled</p>
                    <p className="mt-1 font-mono text-base font-bold">
                      {(trainingSummary.deliveriesProcessed ?? 0).toLocaleString('en-IN')} /{' '}
                      {(trainingSummary.attributionsProcessed ?? 0).toLocaleString('en-IN')}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {topArms.length > 0 ? (
              <PetTable
                ariaLabel="Scrollable collective learning bandit arms table"
                head={['Arm Key', 'Context', 'Pulls', 'Impressions', 'Clicks', 'Conversions', 'Avg Reward', 'Revenue']}
              >
                {topArms.map((arm) => (
                  <tr key={arm.key}>
                    <td className="px-4 py-2 font-mono text-xs">{arm.key}</td>
                    <td className="px-4 py-2 font-mono text-xs">{arm.context}</td>
                    <td className="px-4 py-2 font-mono tabular-nums">{arm.pulls}</td>
                    <td className="px-4 py-2 font-mono tabular-nums">{arm.impressions}</td>
                    <td className="px-4 py-2 font-mono tabular-nums">{arm.clicks}</td>
                    <td className="px-4 py-2 font-mono tabular-nums">{arm.conversions}</td>
                    <td className="px-4 py-2 font-mono tabular-nums">{arm.avgReward.toFixed(3)}</td>
                    <td className="px-4 py-2 font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatRupees(arm.revenuePaise)}
                    </td>
                  </tr>
                ))}
              </PetTable>
            ) : (
              <Empty>No bandit arms learned yet. Collect companion events and trigger Train Bot Model Now.</Empty>
            )}
          </div>
        )}
      </Card>

      <Card
        title={
          <span className="inline-flex items-center gap-2">
            <Clock aria-hidden="true" className="h-4 w-4 text-slate-600 dark:text-slate-300" />
            Learned Optimal Timing Windows
          </span>
        }
        actions={
          optimalTiming.peakHoursIst.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Peak IST Hours:</span>
              {optimalTiming.peakHoursIst.slice(0, 6).map((h) => (
                <Badge key={h} tone="amber" className="tabular-nums">
                  {formatIstHour(h)}
                </Badge>
              ))}
            </div>
          ) : undefined
        }
      >
        {!optimalTiming.windows.length && !optimalTiming.peakHoursIst.length ? (
          <Empty>
            No optimal timing windows learned yet. Click Train Bot Model Now to compute IST engagement and conversion windows.
          </Empty>
        ) : !optimalTiming.windows.length ? (
          <div className="flex flex-wrap gap-2">
            {optimalTiming.peakHoursIst.map((h) => (
              <Badge key={h} tone="indigo" className="tabular-nums">
                Peak Window · {formatIstHour(h)}
              </Badge>
            ))}
          </div>
        ) : (
          <PetTable
            ariaLabel="Learned optimal timing windows table"
            head={['Funnel / Segment Scope', 'Optimal Window (IST)', 'Conv. / CTR %', 'Samples', 'Signal Notes']}
          >
            {optimalTiming.windows.map((w) => (
              <tr key={w.key}>
                <td className="px-4 py-2 font-semibold">{w.scope}</td>
                <td className="px-4 py-2 font-mono text-xs font-semibold tabular-nums">{w.windowLabel}</td>
                <td className="px-4 py-2 font-mono tabular-nums">
                  {w.conversionRatePct !== null ? `${w.conversionRatePct.toFixed(1)}%` : '—'}
                </td>
                <td className="px-4 py-2 font-mono tabular-nums">
                  {w.sampleCount !== null ? w.sampleCount.toLocaleString('en-IN') : '—'}
                </td>
                <td className="px-4 py-2 text-xs text-slate-600 dark:text-slate-300">{w.detail}</td>
              </tr>
            ))}
          </PetTable>
        )}
      </Card>

      <Card
        title={
          <span className="inline-flex items-center gap-2">
            <TrendingUp aria-hidden="true" className="h-4 w-4 text-slate-600 dark:text-slate-300" />
            Top Converting Elements &amp; Funnel Drivers
          </span>
        }
      >
        <div className="mb-4 flex flex-wrap items-center gap-2">
          {funnelCoverage.map((fc) => (
            <Badge key={fc.id} tone={fc.matched ? 'green' : 'gray'} className="tabular-nums normal-case">
              {fc.label}
              {fc.matched ? ` · ${fc.matched.conversions} conv.` : ' · no conversions yet'}
            </Badge>
          ))}
        </div>

        <div className="space-y-6">
          <div>
            <h3 className="mb-2 text-sm font-bold">
              Funnel Drivers Across Growth Surfaces ({funnelDrivers.length})
            </h3>
            {!funnelDrivers.length ? (
              <Empty>
                No funnel driver metrics learned yet across Top-Up, Series Purchase, Coin Duels, Quiz Battles, Contests, Practice, and Referrals. Run Train Bot Model Now after telemetry accrues.
              </Empty>
            ) : (
              <PetTable
                ariaLabel="Top funnel conversion drivers table"
                head={['Funnel', 'Users / Impr.', 'Clicks', 'Conversions', 'Conv. Rate %', 'Avg Dwell', 'Top Route', 'Revenue']}
              >
                {funnelDrivers.map((fd) => (
                  <tr key={fd.key}>
                    <td className="px-4 py-2 font-semibold">{fd.label}</td>
                    <td className="px-4 py-2 font-mono tabular-nums">{fd.users.toLocaleString('en-IN')}</td>
                    <td className="px-4 py-2 font-mono tabular-nums">{fd.clicks.toLocaleString('en-IN')}</td>
                    <td className="px-4 py-2 font-mono font-semibold tabular-nums">
                      {fd.conversions.toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-2 font-mono tabular-nums">{fd.conversionRatePct.toFixed(1)}%</td>
                    <td className="px-4 py-2 font-mono tabular-nums">
                      {fd.avgDwellMs !== null ? formatDurationHms(fd.avgDwellMs) : '—'}
                    </td>
                    <td className="px-4 py-2 font-mono text-xs">{fd.topRoute}</td>
                    <td className="px-4 py-2 font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatRupees(fd.revenuePaise)}
                    </td>
                  </tr>
                ))}
              </PetTable>
            )}
          </div>

          <div className="border-t border-slate-100 pt-5 dark:border-slate-700">
            <h3 className="mb-2 text-sm font-bold">
              Top Converting UI Elements ({elementDrivers.length})
            </h3>
            {!elementDrivers.length ? (
              <Empty>
                No element-level conversion drivers learned yet. Element click telemetry linked to downstream conversions will appear here after training.
              </Empty>
            ) : (
              <PetTable
                ariaLabel="Top converting element drivers table"
                head={['Element', 'Element ID', 'Route', 'Funnel', 'Clicks', 'Conversions', 'Conv. Rate %', 'Revenue']}
              >
                {elementDrivers.map((el) => (
                  <tr key={el.key}>
                    <td className="px-4 py-2 font-semibold">{el.label}</td>
                    <td className="px-4 py-2 font-mono text-xs text-slate-600 dark:text-slate-300">
                      {el.elementId}
                    </td>
                    <td className="px-4 py-2 font-mono text-xs">{el.route}</td>
                    <td className="px-4 py-2">
                      <Badge tone="indigo" className="normal-case">
                        {el.funnel}
                      </Badge>
                    </td>
                    <td className="px-4 py-2 font-mono tabular-nums">{el.clicks.toLocaleString('en-IN')}</td>
                    <td className="px-4 py-2 font-mono font-semibold tabular-nums">
                      {el.conversions.toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-2 font-mono tabular-nums">{el.conversionRatePct.toFixed(1)}%</td>
                    <td className="px-4 py-2 font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatRupees(el.revenuePaise)}
                    </td>
                  </tr>
                ))}
              </PetTable>
            )}
          </div>
        </div>
      </Card>

      <Card
        title="Psychology Profiling, Live Persona Distribution & Segment Definitions"
        actions={
          <Button size="sm" variant="secondary" disabled={lockFields} onClick={addSeg}>
            + Add Segment Definition
          </Button>
        }
      >
        <fieldset disabled={lockFields} className="mb-6 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex items-center rounded-xl bg-slate-50 px-3 dark:bg-slate-800/60">
              <Toggle
                checked={psychologyProfiling.enabled}
                disabled={lockFields}
                onChange={(enabled) => onChangePsychology({ ...psychologyProfiling, enabled })}
                label="Psychology Trait Profiling Enabled"
              />
            </div>
            <ValidatedField
              fieldPath="psychologyProfiling.updateIntervalHours"
              label="Recalculation Interval (hours)"
              error={fieldErrors['psychologyProfiling.updateIntervalHours']}
            >
              <DraftNumberInput
                ariaLabel="Psychology trait recalculation interval in hours"
                value={psychologyProfiling.updateIntervalHours}
                integer
                min={1}
                max={168}
                disabled={lockFields}
                onCommit={(updateIntervalHours) => onChangePsychology({ ...psychologyProfiling, updateIntervalHours })}
              />
            </ValidatedField>
          </div>

          <CheckboxGroupFieldset legend="Tracked Psychometric Traits">
            <div className="flex flex-wrap gap-2">
              {TRAIT_KEYS.map((trait) => {
                const active = psychologyProfiling.traits.includes(trait);
                return (
                  <label
                    key={trait}
                    className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-xs dark:border-slate-700"
                  >
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={() =>
                        onChangePsychology({
                          ...psychologyProfiling,
                          traits: active
                            ? psychologyProfiling.traits.filter((t) => t !== trait)
                            : [...psychologyProfiling.traits, trait],
                        })
                      }
                    />
                    {trait}
                  </label>
                );
              })}
            </div>
          </CheckboxGroupFieldset>
        </fieldset>

        {psychologySummary.error && <ErrorBox error={psychologySummary.error} />}
        {psychologySummary.data && (
          <div className="mb-6 grid gap-6 border-t border-slate-100 pt-5 lg:grid-cols-3 dark:border-slate-700">
            <div>
              <h3 className="mb-2 text-sm font-bold">
                Live Segment Distribution ({psychologySummary.data.totalProfiles.toLocaleString('en-IN')} profiled)
              </h3>
              {!psychologySummary.data.segments.length ? (
                <Empty>No psychology segments populated yet.</Empty>
              ) : (
                <div className="space-y-2">
                  {psychologySummary.data.segments.slice(0, 8).map((s) => {
                    const pct = Math.round((s.count / Math.max(1, psychologySummary.data.totalProfiles)) * 100);
                    return (
                      <div key={s.segment} className="space-y-1">
                        <div className="flex justify-between text-xs font-medium">
                          <span>{s.segment}</span>
                          <span className="font-mono tabular-nums">
                            {s.count.toLocaleString('en-IN')} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800">
                          <div
                            className="h-2 rounded-full bg-amber-500 dark:bg-amber-400"
                            style={{ width: `${Math.max(4, pct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div>
              <h3 className="mb-2 text-sm font-bold">
                Live Persona Distribution ({psychologySummary.data.personas.length})
              </h3>
              {!psychologySummary.data.personas.length ? (
                <Empty>No user psychology personas recorded yet.</Empty>
              ) : (
                <div className="space-y-2">
                  {psychologySummary.data.personas.slice(0, 8).map((item) => {
                    const pct = Math.round((item.count / Math.max(1, psychologySummary.data.totalProfiles)) * 100);
                    return (
                      <div key={item.persona} className="space-y-1">
                        <div className="flex justify-between text-xs font-medium">
                          <span>{item.persona}</span>
                          <span className="font-mono tabular-nums">
                            {item.count.toLocaleString('en-IN')} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800">
                          <div
                            className="h-2 rounded-full bg-indigo-600 dark:bg-indigo-400"
                            style={{ width: `${Math.max(4, pct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div>
              <h3 className="mb-2 text-sm font-bold">Population Trait Means</h3>
              <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2 lg:grid-cols-1">
                {TRAIT_KEYS.map((trait) => {
                  const meanVal = psychologySummary.data.averageTraits?.[trait] ?? 0;
                  const pct = Math.max(0, Math.min(100, Math.round(meanVal * 100)));
                  return (
                    <div
                      key={trait}
                      className="space-y-1 rounded-lg border border-slate-100 px-3 py-2 dark:border-slate-700/70"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-slate-600 dark:text-slate-300">{trait}</span>
                        <span className="font-mono font-bold tabular-nums">{meanVal.toFixed(2)}</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          className="h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400"
                          style={{ width: `${Math.max(2, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        <div className="border-t border-slate-100 pt-5 dark:border-slate-700">
          <h3 className="mb-3 text-sm font-bold">Custom ML Segment Definitions ({segDefs.length})</h3>
          {!segDefs.length ? (
            <Empty>No custom ML segment definitions yet.</Empty>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  aria-label="Select custom segment definition"
                  className="max-w-md flex-1"
                  value={safeSegIdx}
                  onChange={(e) => setSelectedSegIdx(Number(e.target.value))}
                >
                  {segDefs.map((s, i) => (
                    <option key={`${s.id}-${i}`} value={i}>
                      {s.id} · {s.nameEn}
                    </option>
                  ))}
                </Select>
                {currentSeg && (
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={lockFields}
                    onClick={() => {
                      onChangePsychology({
                        ...psychologyProfiling,
                        segmentDefinitions: segDefs.filter((_, i) => i !== safeSegIdx),
                      });
                      setSelectedSegIdx(Math.max(0, safeSegIdx - 1));
                    }}
                  >
                    Remove Segment
                  </Button>
                )}
              </div>

              {currentSeg && (
                <fieldset disabled={lockFields} className="grid gap-4 sm:grid-cols-2">
                  <ValidatedField
                    fieldPath={`psychologyProfiling.segmentDefinitions.${safeSegIdx}.id`}
                    label="Segment ID"
                    error={fieldErrors[`psychologyProfiling.segmentDefinitions.${safeSegIdx}.id`]}
                  >
                    <Input
                      value={currentSeg.id}
                      className="font-mono text-xs"
                      onChange={(e) => updateSeg({ id: sanitizeId(e.target.value, currentSeg.id) })}
                    />
                  </ValidatedField>
                  <ValidatedField
                    fieldPath={`psychologyProfiling.segmentDefinitions.${safeSegIdx}.preferredTemplates`}
                    label="Preferred Templates (comma separated)"
                  >
                    <CsvInput
                      ariaLabel="Preferred template IDs for custom segment (comma separated)"
                      values={currentSeg.preferredTemplates ?? []}
                      disabled={lockFields}
                      onChange={(preferredTemplates) => updateSeg({ preferredTemplates })}
                    />
                  </ValidatedField>
                  <ValidatedField
                    fieldPath={`psychologyProfiling.segmentDefinitions.${safeSegIdx}.nameEn`}
                    label="Name (EN)"
                    error={fieldErrors[`psychologyProfiling.segmentDefinitions.${safeSegIdx}.nameEn`]}
                  >
                    <Input value={currentSeg.nameEn} onChange={(e) => updateSeg({ nameEn: e.target.value })} />
                  </ValidatedField>
                  <ValidatedField
                    fieldPath={`psychologyProfiling.segmentDefinitions.${safeSegIdx}.nameHi`}
                    label="Name (HI)"
                    error={fieldErrors[`psychologyProfiling.segmentDefinitions.${safeSegIdx}.nameHi`]}
                  >
                    <Input className="hindi" value={currentSeg.nameHi} onChange={(e) => updateSeg({ nameHi: e.target.value })} />
                  </ValidatedField>
                  <ValidatedField
                    fieldPath={`psychologyProfiling.segmentDefinitions.${safeSegIdx}.descriptionEn`}
                    label="Description (EN)"
                    error={fieldErrors[`psychologyProfiling.segmentDefinitions.${safeSegIdx}.descriptionEn`]}
                  >
                    <Textarea rows={2} value={currentSeg.descriptionEn} onChange={(e) => updateSeg({ descriptionEn: e.target.value })} />
                  </ValidatedField>
                  <ValidatedField
                    fieldPath={`psychologyProfiling.segmentDefinitions.${safeSegIdx}.descriptionHi`}
                    label="Description (HI)"
                    error={fieldErrors[`psychologyProfiling.segmentDefinitions.${safeSegIdx}.descriptionHi`]}
                  >
                    <Textarea
                      rows={2}
                      className="hindi"
                      value={currentSeg.descriptionHi}
                      onChange={(e) => updateSeg({ descriptionHi: e.target.value })}
                    />
                  </ValidatedField>
                </fieldset>
              )}
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
