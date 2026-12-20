import { X } from 'lucide-react';
import {
  cloneElement,
  forwardRef,
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { ApiError } from '../lib/api';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button({
  variant = 'primary',
  size = 'md',
  type = 'button',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' }) {
  return (
    <button
      type={type}
      {...props}
      className={cx(
        'tw-action inline-flex items-center justify-center gap-2 rounded-xl font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 disabled:cursor-not-allowed disabled:opacity-50',
        size === 'sm' ? 'min-h-11 px-3 py-2 text-xs' : 'min-h-12 px-4 py-2 text-sm',
        variant === 'primary' && 'bg-brand-500 text-slate-950 hover:bg-brand-600 dark:text-slate-950',
        variant === 'secondary' && 'border border-slate-200 bg-white text-slate-900 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700',
        variant === 'ghost' && 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800',
        variant === 'danger' && 'bg-rose-600 text-white hover:bg-rose-700 dark:bg-rose-600 dark:hover:bg-rose-500',
        className,
      )}
    />
  );
}

const SINGLE_FIELD_CONTROLS = new Set<unknown>(['input', 'select', 'textarea']);

export function Field({ label, hint, error, children, className }: { label: string; hint?: string; error?: string; children: ReactNode; className?: string }) {
  const id = useId();
  const message = error || hint;
  const isSingleControl =
    isValidElement<{ id?: string; 'aria-describedby'?: string; 'aria-labelledby'?: string; 'aria-invalid'?: boolean }>(children) &&
    (children.type === Input || children.type === Select || children.type === Textarea || children.type === DraftNumberInput || SINGLE_FIELD_CONTROLS.has(children.type));

  const controlId = isSingleControl ? children.props.id ?? `${id}-control` : undefined;
  const control = isSingleControl
    ? cloneElement(children, {
        id: controlId,
        'aria-describedby': cx(children.props['aria-describedby'], message && `${id}-message`) || undefined,
        'aria-invalid': error ? true : children.props['aria-invalid'],
      })
    : children;

  if (isSingleControl) {
    return (
      <div className={cx('block min-w-0', className)}>
        <label htmlFor={controlId} id={`${id}-label`} className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
          {label}
        </label>
        {control}
        {message && (
          <span id={`${id}-message`} aria-live={error ? 'polite' : undefined} className={cx('mt-1 block text-xs', error ? 'text-rose-700 dark:text-rose-300' : 'text-slate-600 dark:text-slate-300')}>
            {message}
          </span>
        )}
      </div>
    );
  }

  return (
    <div role="group" aria-labelledby={`${id}-label`} className={cx('block min-w-0', className)}>
      <span id={`${id}-label`} className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
        {label}
      </span>
      {control}
      {message && (
        <span id={`${id}-message`} aria-live={error ? 'polite' : undefined} className={cx('mt-1 block text-xs', error ? 'text-rose-700 dark:text-rose-300' : 'text-slate-600 dark:text-slate-300')}>
          {message}
        </span>
      )}
    </div>
  );
}

const inputCls =
  'min-h-12 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-600 outline-none focus:border-brand-500 focus:ring-2 focus:ring-amber-200 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-700 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:opacity-60 dark:border-slate-600 dark:bg-[#142039] dark:text-slate-100 dark:placeholder:text-slate-300 dark:focus:ring-amber-500/30 dark:focus-visible:outline-amber-400 dark:disabled:bg-slate-800/60';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...p }, ref) {
  return <input ref={ref} {...p} className={cx(inputCls, className)} />;
});

export function Textarea({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...p} className={cx(inputCls, 'min-h-[80px]', className)} />;
}

export function Select({ className, children, style, ...p }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...p}
      style={{ backgroundPosition: 'right 0.75rem center', ...style }}
      className={cx(
        inputCls,
        'appearance-none bg-[url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2712%27 height=%2712%27 viewBox=%270 0 12 12%27%3E%3Cpath fill=%27%2364748b%27 d=%27M6 8.5L1.5 4h9z%27/%3E%3C/svg%3E")] bg-no-repeat pr-9',
        className,
      )}
    >
      {children}
    </select>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  ariaLabel,
  disabled,
  className,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: string;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={!label ? ariaLabel ?? 'Toggle setting' : ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx('inline-flex min-h-12 items-center gap-2 text-sm disabled:cursor-not-allowed disabled:opacity-50', className)}
    >
      <span className={cx('tw-action relative h-6 w-11 shrink-0 rounded-full', checked ? 'bg-brand-500' : 'bg-gray-300 dark:bg-slate-600')}>
        <span className="tw-switch-thumb absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow" />
      </span>
      {label && <span>{label}</span>}
    </button>
  );
}

export function Card({ children, className, title, actions, hover }: { children: ReactNode; className?: string; title?: ReactNode; actions?: ReactNode; hover?: boolean }) {
  return (
    <section className={cx('min-w-0 rounded-2xl border border-gray-100 bg-white p-5 shadow-sm transition-shadow duration-200', hover && 'hover:shadow-md hover:border-gray-200', className)}>
      {(title || actions) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          {title && <h2 className="min-w-0 break-words text-base font-bold">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

const badgeTones: Record<string, string> = {
  gray: 'bg-slate-100 text-slate-800 dark:bg-slate-700 dark:text-slate-100',
  amber: 'bg-amber-100 text-amber-800 dark:bg-[#3b301e] dark:text-[#fbd38d]',
  green: 'bg-emerald-100 text-emerald-800 dark:bg-[#143b35] dark:text-[#8ee5c0]',
  emerald: 'bg-emerald-100 text-emerald-800 dark:bg-[#143b35] dark:text-[#8ee5c0]',
  blue: 'bg-indigo-100 text-indigo-800 dark:bg-[#19355e] dark:text-[#9ec5ff]',
  indigo: 'bg-indigo-100 text-indigo-800 dark:bg-[#19355e] dark:text-[#9ec5ff]',
  red: 'bg-rose-100 text-rose-800 dark:bg-[#44242c] dark:text-[#ffb4bd]',
  rose: 'bg-rose-100 text-rose-800 dark:bg-[#44242c] dark:text-[#ffb4bd]',
  violet: 'bg-violet-100 text-violet-800 dark:bg-[#2f2057] dark:text-[#d3bfff]',
};

export function Badge({ tone = 'gray', children, className }: { tone?: keyof typeof badgeTones; children: ReactNode; className?: string }) {
  return <span className={cx('inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide transition-colors duration-150', badgeTones[tone], className)}>{children}</span>;
}

export const statusTone = (s: string): keyof typeof badgeTones =>
  ({
    DRAFT: 'gray', IN_REVIEW: 'amber', APPROVED: 'green', REJECTED: 'red', RETIRED: 'gray',
    SCHEDULED: 'blue', REG_OPEN: 'green', REG_CLOSED: 'amber', LIVE: 'red',
    FINAL: 'violet', REWARDS_APPROVED: 'violet', CLOSED: 'gray', CANCELLED: 'red',
    VALIDATED: 'amber', IMPORTED: 'green', ROLLED_BACK: 'gray', ACTIVE: 'green', SUSPENDED: 'red',
  })[s] ?? 'gray';

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 tw-motion-feedback">
      <div className="w-full min-w-0 lg:w-auto lg:flex-1">
        <h1 className="break-words text-2xl font-extrabold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-gray-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const titleId = useId();
  const dialog = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const previous = document.activeElement as HTMLElement | null;
    const element = dialog.current;
    const selector = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [contenteditable]:not([contenteditable="false"]), [tabindex]:not([tabindex="-1"])';
    const focusable = () => Array.from(element?.querySelectorAll<HTMLElement>(selector) ?? []).filter((item) => item.getClientRects().length > 0);
    (focusable()[0] ?? element)?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); close.current(); }
      if (event.key === 'Tab') {
        const items = focusable();
        const first = items[0]; const last = items.at(-1);
        if (!first) { event.preventDefault(); element?.focus(); }
        else if (event.shiftKey && (document.activeElement === first || document.activeElement === element)) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', keydown);
    return () => {
      document.removeEventListener('keydown', keydown);
      document.body.style.overflow = prevOverflow;
      if (previous?.isConnected) previous.focus();
    };
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-3 pt-3 sm:p-4 sm:pt-16" onMouseDown={onClose}>
      <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className={cx('tw-motion-panel max-h-[calc(100dvh-1.5rem)] w-full min-w-0 overflow-y-auto overscroll-contain rounded-2xl bg-white p-4 shadow-xl sm:max-h-[calc(100dvh-8rem)] sm:p-6', wide ? 'max-w-3xl' : 'max-w-lg')} onMouseDown={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 id={titleId} className="min-w-0 break-words text-lg font-bold">{title}</h2>
          <button type="button" onClick={onClose} className="flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100" aria-label="Close">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function extractErrorDetails(error: unknown): { message: string; details: string[]; requestId?: string } {
  if (!error) return { message: '', details: [] };
  if (typeof error === 'string') return { message: error, details: [] };
  if (error instanceof ApiError) {
    return { message: error.message || 'Request failed', details: error.details, requestId: error.requestId };
  }
  const e = error as { message?: unknown; issues?: { path?: (string | number)[]; message?: string }[] };
  if (Array.isArray(e?.issues)) {
    return {
      message: 'Please review the highlighted validation errors:',
      details: e.issues.map((i) => `${i.path?.length ? `${i.path.join('.')}: ` : ''}${String(i.message ?? 'Invalid value')}`),
    };
  }
  const rawMsg = typeof e?.message === 'string' ? e.message : '';
  if (rawMsg.startsWith('[') && rawMsg.endsWith(']')) {
    try {
      const parsed = JSON.parse(rawMsg) as { path?: (string | number)[]; message?: string }[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return {
          message: 'Please review the validation errors:',
          details: parsed.map((i) => `${i.path?.length ? `${i.path.join('.')}: ` : ''}${String(i.message ?? 'Invalid value')}`),
        };
      }
    } catch {
      /* not JSON */
    }
  }
  return { message: rawMsg || 'An unexpected error occurred.', details: [] };
}

export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null;
  const { message, details, requestId } = extractErrorDetails(error);
  return (
    <div role="alert" className="tw-motion-feedback rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 flex-1 break-words font-semibold">{message}</p>
        {requestId && <span className="max-w-full break-all font-mono text-xs opacity-90">ref {requestId}</span>}
      </div>
      {details.length > 0 && (
        <ul className="mt-1 list-disc space-y-0.5 pl-5">
          {details.map((d, i) => (
            <li key={`${i}-${d}`}>{d}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function QueryNotice({ error, onRetry, loadingLabel }: { error: unknown; onRetry: () => void; loadingLabel: string }) {
  if (!error) {
    return (
      <div role="status" aria-busy="true" aria-label={loadingLabel} className="space-y-4 py-2">
        <div className="tw-shimmer h-6 w-56 rounded-lg" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="tw-shimmer h-24 rounded-2xl" />
          <div className="tw-shimmer h-24 rounded-2xl" />
          <div className="tw-shimmer h-24 rounded-2xl" />
          <div className="tw-shimmer h-24 rounded-2xl" />
        </div>
        <div className="tw-shimmer h-48 rounded-2xl" />
        <span className="sr-only">{loadingLabel}</span>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <ErrorBox error={error} />
      <Button type="button" variant="secondary" onClick={onRetry}>Try again</Button>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-2xl border border-dashed border-gray-200 px-4 py-8 text-center sm:px-8 sm:py-10 text-sm text-gray-600">{children}</div>;
}

export function Table({ head, children, striped = true }: { head: ReactNode[]; children: ReactNode; striped?: boolean }) {
  return (
    <div className="data-table-scroll w-full min-w-0 overflow-x-auto overscroll-x-contain rounded-2xl border border-slate-200/90 bg-white shadow-sm dark:border-slate-700 dark:bg-[#142039]" role="region" tabIndex={0} aria-label="Scrollable data table">
      <table className="min-w-max w-full text-left text-sm tabular-nums">
        <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300">
          <tr>
            {head.map((h, i) => (
              <th key={i} scope="col" className="px-4 py-3 whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className={cx('divide-y divide-slate-100 dark:divide-slate-700/70', striped && '[&>tr:nth-child(even)]:bg-slate-50/50 dark:[&>tr:nth-child(even)]:bg-slate-800/35')}>{children}</tbody>
      </table>
    </div>
  );
}

export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const safeSize = Math.max(1, pageSize || 1);
  const pages = Math.max(1, Math.ceil((total || 0) / safeSize));
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm text-gray-600">
      <span className="min-w-0">
        {total} total · page {page} of {pages}
      </span>
      <div className="flex gap-2">
        <Button type="button" variant="secondary" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <Button type="button" variant="secondary" size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}

export function TabBar<T extends string>({
  tabs,
  value,
  onChange,
  label,
}: {
  tabs: { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="mb-4 inline-flex flex-wrap gap-1 rounded-xl bg-gray-100 p-1 dark:bg-slate-800/80">
      {tabs.map((t) => {
        const active = value === t.id;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.id)}
            className={cx(
              'min-h-11 rounded-lg px-3.5 py-2 text-sm font-semibold transition-all duration-200',
              active
                ? 'bg-white text-ink shadow-sm dark:bg-brand-500 dark:text-ink'
                : 'text-gray-600 hover:text-ink hover:bg-white/50 dark:text-slate-300 dark:hover:text-white dark:hover:bg-slate-700/50',
            )}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

export function SearchBar({
  value,
  onSubmit,
  placeholder,
  ariaLabel,
  className,
}: {
  value: string;
  onSubmit: (next: string) => void;
  placeholder: string;
  ariaLabel?: string;
  className?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(inputRef.current?.value ?? value);
      }}
      className={cx('flex flex-wrap items-center gap-2', className)}
    >
      <Input
        ref={inputRef}
        key={value}
        defaultValue={value}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
        className="min-w-0 flex-1"
      />
      <Button type="submit" variant="secondary" size="sm">
        Search
      </Button>
      {value && (
        <Button type="button" variant="ghost" size="sm" onClick={() => onSubmit('')}>
          Clear
        </Button>
      )}
    </form>
  );
}

/** Numeric input buffered as string while focused so backspacing or clearing does not snap to 0 mid-keystroke. */
export function DraftNumberInput({
  value,
  onCommit,
  integer,
  min,
  max,
  step,
  allowEmpty,
  emptyValue = 0,
  disabled,
  className,
  ariaLabel,
  placeholder,
  id,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
}: {
  value: number | null | undefined;
  onCommit: (next: number) => void;
  integer?: boolean;
  min?: number;
  max?: number;
  step?: number | 'any';
  allowEmpty?: boolean;
  emptyValue?: number;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
  placeholder?: string;
  id?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
}) {
  const formatted = value === null || value === undefined || !Number.isFinite(value) ? '' : String(value);
  const [text, setText] = useState(formatted);
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setText(formatted);
  }, [formatted]);

  const parseNum = (raw: string): number | null => {
    const trimmed = raw.trim();
    if (!trimmed) return allowEmpty ? emptyValue : null;
    const n = Number(trimmed);
    if (!Number.isFinite(n)) return null;
    let clamped = integer ? Math.round(n) : n;
    if (min !== undefined) clamped = Math.max(min, clamped);
    if (max !== undefined) clamped = Math.min(max, clamped);
    return clamped;
  };

  return (
    <Input
      id={id}
      type="number"
      step={step ?? (integer ? 1 : 'any')}
      min={min}
      max={max}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-describedby={ariaDescribedBy}
      aria-invalid={ariaInvalid}
      placeholder={placeholder}
      className={className}
      value={text}
      onFocus={() => {
        focused.current = true;
      }}
      onChange={(e) => {
        const nextRaw = e.target.value;
        setText(nextRaw);
        const parsed = parseNum(nextRaw);
        if (parsed !== null && nextRaw.trim() !== '-' && !nextRaw.endsWith('.')) onCommit(parsed);
      }}
      onBlur={() => {
        focused.current = false;
        const parsed = parseNum(text);
        if (parsed !== null) {
          onCommit(parsed);
          setText(String(parsed));
        } else {
          setText(formatted);
        }
      }}
    />
  );
}

/** Comma-separated string array input that preserves trailing commas/whitespace while typing. */
export function CsvInput({
  values,
  onChange,
  disabled,
  placeholder,
  ariaLabel,
  className,
}: {
  values: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
}) {
  const joined = values.join(', ');
  const [text, setText] = useState(joined);
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setText(joined);
  }, [joined]);

  const commit = (raw: string) => {
    const list = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    onChange(list);
  };

  return (
    <Input
      disabled={disabled}
      placeholder={placeholder}
      aria-label={ariaLabel}
      className={className}
      value={text}
      onFocus={() => {
        focused.current = true;
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        if (!raw.trimEnd().endsWith(',')) commit(raw);
      }}
      onBlur={() => {
        focused.current = false;
        commit(text);
      }}
    />
  );
}

export const fmtDate = (d: string | Date | null | undefined) => {
  if (!d) return '—';
  const date = new Date(d);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
};

/** ISO string ↔ value for <input type="datetime-local"> in local time. */
export const toLocalInput = (iso: string | null | undefined) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 16);
};

export const fromLocalInput = (v: string) => {
  if (!v) return '';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
};
