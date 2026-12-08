import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle,
  Clock,
  User,
  Bot,
  Zap,
  MessageSquare,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  type LucideIcon,
} from 'lucide-react';
import { cx, Button, Card, ErrorBox } from './ui';

export interface TimelineEvent {
  id?: string;
  incidentId?: string;
  type: 'created' | 'acknowledged' | 'status_change' | 'comment' | 'action_taken' | 'runbook_step' | 'escalation' | 'resolved' | 'closed';
  description: string;
  actor: string;
  actorType: 'admin' | 'system' | 'external';
  metadata?: Record<string, unknown>;
  createdAt: string | Date;
}

type EventStyleKey = 'blue' | 'amber' | 'violet' | 'gray' | 'green' | 'red';

const STYLE_MAP: Record<
  EventStyleKey,
  { dot: string; ring: string; iconWrap: string; badge: string }
> = {
  blue: {
    dot: 'bg-indigo-500 border-indigo-100 dark:border-indigo-900',
    ring: 'ring-indigo-200 dark:ring-indigo-700',
    iconWrap: 'bg-indigo-100 text-indigo-700 dark:bg-[#19355e] dark:text-[#9ec5ff]',
    badge: 'bg-indigo-100 text-indigo-800 dark:bg-[#19355e] dark:text-[#9ec5ff]',
  },
  amber: {
    dot: 'bg-amber-500 border-amber-100 dark:border-amber-900',
    ring: 'ring-amber-200 dark:ring-amber-700',
    iconWrap: 'bg-amber-100 text-amber-800 dark:bg-[#3b301e] dark:text-[#fbd38d]',
    badge: 'bg-amber-100 text-amber-800 dark:bg-[#3b301e] dark:text-[#fbd38d]',
  },
  violet: {
    dot: 'bg-violet-500 border-violet-100 dark:border-violet-900',
    ring: 'ring-violet-200 dark:ring-violet-700',
    iconWrap: 'bg-violet-100 text-violet-800 dark:bg-[#2f2057] dark:text-[#d3bfff]',
    badge: 'bg-violet-100 text-violet-800 dark:bg-[#2f2057] dark:text-[#d3bfff]',
  },
  gray: {
    dot: 'bg-slate-500 border-slate-100 dark:border-slate-800',
    ring: 'ring-slate-200 dark:ring-slate-700',
    iconWrap: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200',
    badge: 'bg-slate-100 text-slate-800 dark:bg-slate-700 dark:text-slate-100',
  },
  green: {
    dot: 'bg-emerald-500 border-emerald-100 dark:border-emerald-900',
    ring: 'ring-emerald-200 dark:ring-emerald-700',
    iconWrap: 'bg-emerald-100 text-emerald-800 dark:bg-[#143b35] dark:text-[#8ee5c0]',
    badge: 'bg-emerald-100 text-emerald-800 dark:bg-[#143b35] dark:text-[#8ee5c0]',
  },
  red: {
    dot: 'bg-rose-500 border-rose-100 dark:border-rose-900',
    ring: 'ring-rose-200 dark:ring-rose-700',
    iconWrap: 'bg-rose-100 text-rose-800 dark:bg-[#44242c] dark:text-[#ffb4bd]',
    badge: 'bg-rose-100 text-rose-800 dark:bg-[#44242c] dark:text-[#ffb4bd]',
  },
};

const TYPE_CONFIG: Record<TimelineEvent['type'], { icon: LucideIcon; tone: EventStyleKey; label: string }> = {
  created: { icon: Zap, tone: 'blue', label: 'Created' },
  acknowledged: { icon: CheckCircle, tone: 'amber', label: 'Acknowledged' },
  status_change: { icon: AlertCircle, tone: 'violet', label: 'Status Change' },
  comment: { icon: MessageSquare, tone: 'gray', label: 'Comment' },
  action_taken: { icon: Bot, tone: 'green', label: 'Action' },
  runbook_step: { icon: Clock, tone: 'amber', label: 'Runbook' },
  escalation: { icon: AlertCircle, tone: 'red', label: 'Escalation' },
  resolved: { icon: CheckCircle, tone: 'green', label: 'Resolved' },
  closed: { icon: CheckCircle, tone: 'gray', label: 'Closed' },
};

const ACTOR_ICONS: Record<TimelineEvent['actorType'], LucideIcon> = {
  admin: User,
  system: Bot,
  external: ExternalLink,
};

export function IncidentTimeline({
  events = [],
  onAddEvent,
  onRunbookStep,
}: {
  events?: TimelineEvent[];
  onAddEvent?: (event: Omit<TimelineEvent, 'id' | 'incidentId' | 'createdAt'>) => Promise<void> | void;
  onRunbookStep?: (stepId: string, success: boolean) => void;
}) {
  const [expandedEvents, setExpandedEvents] = useState<Set<string>>(new Set());
  const [newComment, setNewComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [commentError, setCommentError] = useState<unknown>(null);

  const sortedEvents = [...events].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );

  async function handleAddComment() {
    const trimmed = newComment.trim();
    if (!trimmed || !onAddEvent || submitting) return;
    setSubmitting(true);
    setCommentError(null);
    try {
      await onAddEvent({
        type: 'comment',
        description: trimmed,
        actor: 'Current Admin',
        actorType: 'admin',
      });
      setNewComment('');
    } catch (err) {
      setCommentError(err);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card title="Timeline & Activity">
      {sortedEvents.length === 0 ? (
        <div className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
          <Clock className="mx-auto h-10 w-10 text-slate-300 dark:text-slate-600" />
          <p className="mt-3">No timeline events recorded yet.</p>
        </div>
      ) : (
        <div className="relative">
          <div className="absolute bottom-0 left-5 top-0 w-0.5 bg-slate-200 dark:bg-slate-700" />

          {sortedEvents.map((event, index) => {
            const eventKey = event.id ?? `${event.type}-${index}-${String(event.createdAt)}`;
            const config = TYPE_CONFIG[event.type] ?? TYPE_CONFIG.comment;
            const toneStyles = STYLE_MAP[config.tone];
            const Icon = config.icon;
            const ActorIcon = ACTOR_ICONS[event.actorType] ?? User;
            const isExpanded = expandedEvents.has(eventKey);
            const date = new Date(event.createdAt);

            return (
              <div key={eventKey} className="relative pb-6 pl-12 last:pb-0">
                <div className="absolute left-5 top-2 -translate-x-1/2">
                  <div
                    className={cx(
                      'h-3 w-3 rounded-full border-2 transition-all',
                      toneStyles.dot,
                      isExpanded && cx('ring-2 ring-offset-2 dark:ring-offset-[#142039]', toneStyles.ring),
                    )}
                  />
                </div>

                <div
                  className={cx(
                    'rounded-xl border transition-colors',
                    isExpanded
                      ? 'border-indigo-200 bg-indigo-50/60 dark:border-indigo-700 dark:bg-indigo-950/30'
                      : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800/50',
                  )}
                >
                  <div className="p-3.5">
                    <div className="flex items-start gap-3">
                      <div className={cx('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', toneStyles.iconWrap)}>
                        <Icon className="h-4 w-4" />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={cx('rounded px-2 py-0.5 text-xs font-semibold', toneStyles.badge)}>
                            {config.label}
                          </span>
                          <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                            {Number.isNaN(date.getTime()) ? '—' : date.toLocaleString()}
                          </span>
                          <span
                            className={cx(
                              'inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium',
                              event.actorType === 'admin'
                                ? STYLE_MAP.green.badge
                                : event.actorType === 'system'
                                  ? STYLE_MAP.blue.badge
                                  : STYLE_MAP.amber.badge,
                            )}
                          >
                            <ActorIcon className="h-3 w-3" />
                            {event.actorType}
                          </span>
                        </div>

                        <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-800 dark:text-slate-100">
                          {event.description}
                        </p>

                        {event.actor && (
                          <p className="mt-1 flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                            <ActorIcon className="h-3 w-3" />
                            By: {event.actor}
                          </p>
                        )}

                        {isExpanded && event.metadata && Object.keys(event.metadata).length > 0 && (
                          <pre className="mt-3 overflow-x-auto rounded-lg bg-slate-100 p-2.5 font-mono text-xs text-slate-800 dark:bg-slate-900 dark:text-slate-200">
                            {JSON.stringify(event.metadata, null, 2)}
                          </pre>
                        )}
                      </div>

                      {event.metadata && Object.keys(event.metadata).length > 0 && (
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={isExpanded ? 'Hide metadata' : 'Show metadata'}
                          onClick={() =>
                            setExpandedEvents((prev) => {
                              const next = new Set(prev);
                              if (next.has(eventKey)) next.delete(eventKey);
                              else next.add(eventKey);
                              return next;
                            })
                          }
                          className="shrink-0"
                        >
                          {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {onAddEvent && (
        <div className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-700">
          {Boolean(commentError) && (
            <div className="mb-3">
              <ErrorBox error={commentError} />
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleAddComment();
            }}
            className="flex flex-wrap items-center gap-2 sm:flex-nowrap"
          >
            <div className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 sm:flex">
              <MessageSquare className="h-4 w-4" />
            </div>
            <input
              type="text"
              value={newComment}
              onChange={(e) => setNewComment(e.target.value)}
              disabled={submitting}
              aria-label="Add incident comment or update"
              placeholder="Add an incident comment, investigation note, or status update..."
              className="min-h-11 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 disabled:opacity-60 dark:border-slate-600 dark:bg-[#142039] dark:text-slate-100"
            />
            <Button type="submit" size="sm" disabled={!newComment.trim() || submitting}>
              {submitting ? 'Posting…' : 'Post Comment'}
            </Button>
          </form>
        </div>
      )}

      {onRunbookStep && sortedEvents.some((e) => e.type === 'runbook_step') && (
        <RunbookStepsPanel
          events={sortedEvents.filter((e) => e.type === 'runbook_step')}
          onStepComplete={onRunbookStep}
        />
      )}
    </Card>
  );
}

function RunbookStepsPanel({
  events,
  onStepComplete,
}: {
  events: TimelineEvent[];
  onStepComplete: (stepId: string, success: boolean) => void;
}) {
  return (
    <div className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-700">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
        <Clock className="h-4 w-4" />
        Runbook Progress
      </h3>
      <div className="space-y-2">
        {events.map((event, idx) => {
          const stepId = (event.metadata?.stepId as string) || event.id || String(idx);
          const isCompleted = event.metadata?.completed === true;
          const isFailed = event.metadata?.failed === true;

          return (
            <div key={stepId} className="flex flex-wrap items-center gap-3 rounded-lg bg-slate-50 p-3 dark:bg-slate-800/70">
              <div
                className={cx(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-full',
                  isCompleted ? STYLE_MAP.green.iconWrap : isFailed ? STYLE_MAP.red.iconWrap : STYLE_MAP.amber.iconWrap,
                )}
              >
                {isCompleted ? (
                  <CheckCircle className="h-4 w-4" />
                ) : isFailed ? (
                  <AlertCircle className="h-4 w-4" />
                ) : (
                  <Clock className="h-4 w-4" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{event.description}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {event.actor} · {new Date(event.createdAt).toLocaleTimeString()}
                </p>
              </div>
              {!isCompleted && !isFailed && (
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" onClick={() => onStepComplete(stepId, false)}>
                    Fail
                  </Button>
                  <Button size="sm" onClick={() => onStepComplete(stepId, true)}>
                    Complete
                  </Button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
