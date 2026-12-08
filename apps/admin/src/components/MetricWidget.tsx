import { useCallback, useEffect, useRef, useState } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Minus,
  RefreshCw,
  Maximize2,
} from 'lucide-react';
import { cx, Badge, Button } from './ui';

interface MetricDataPoint {
  timestamp: number;
  value: number;
  label?: string;
}

export type MetricStatus = 'ok' | 'warning' | 'critical' | 'unknown';

interface MetricWidgetProps {
  title: string;
  subtitle?: string;
  value: number | string;
  previousValue?: number;
  unit?: string;
  precision?: number;
  trend?: MetricDataPoint[];
  status?: MetricStatus;
  statusLabel?: string;
  sparkline?: boolean;
  sparklineColor?: string;
  onRefresh?: () => Promise<void> | void;
  onExpand?: () => void;
  actions?: React.ReactNode;
  className?: string;
  loading?: boolean;
  error?: string;
}

const STATUS_BADGE_TONE: Record<MetricStatus, 'green' | 'amber' | 'red' | 'gray'> = {
  ok: 'green',
  warning: 'amber',
  critical: 'red',
  unknown: 'gray',
};

const GRID_COLUMNS: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: 'lg:grid-cols-1',
  2: 'lg:grid-cols-2',
  3: 'lg:grid-cols-3',
  4: 'lg:grid-cols-4',
  5: 'lg:grid-cols-5',
};

const GRID_GAPS: Record<4 | 6, string> = {
  4: 'gap-4',
  6: 'gap-6',
};

export function MetricWidget({
  title,
  subtitle,
  value,
  previousValue,
  unit = '',
  precision = 2,
  trend,
  status = 'unknown',
  statusLabel,
  sparkline = true,
  sparklineColor = '#4f46e5',
  onRefresh,
  onExpand,
  actions,
  className,
  loading = false,
  error,
}: MetricWidgetProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const changePercent =
    previousValue !== undefined && typeof value === 'number' && previousValue !== 0
      ? ((value - previousValue) / Math.abs(previousValue)) * 100
      : null;

  const changeDirection =
    changePercent !== null
      ? changePercent > 0
        ? 'up'
        : changePercent < 0
          ? 'down'
          : 'neutral'
      : 'neutral';

  const drawSparkline = useCallback(() => {
    if (!sparkline || !trend?.length || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const width = rect.width;
    const height = rect.height;
    const padding = 3;

    const values = trend.map((d) => d.value);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || 1;
    const denom = Math.max(1, trend.length - 1);

    ctx.clearRect(0, 0, width, height);

    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, `${sparklineColor}38`);
    gradient.addColorStop(1, `${sparklineColor}00`);

    ctx.beginPath();
    ctx.moveTo(padding, height - padding);
    trend.forEach((point, i) => {
      const x = padding + (i / denom) * (width - 2 * padding);
      const y = height - padding - ((point.value - min) / range) * (height - 2 * padding);
      ctx.lineTo(x, y);
    });
    ctx.lineTo(width - padding, height - padding);
    ctx.closePath();
    ctx.fillStyle = gradient;
    ctx.fill();

    ctx.beginPath();
    ctx.strokeStyle = sparklineColor;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    trend.forEach((point, i) => {
      const x = padding + (i / denom) * (width - 2 * padding);
      const y = height - padding - ((point.value - min) / range) * (height - 2 * padding);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    const last = trend[trend.length - 1];
    const lx = padding + ((trend.length - 1) / denom) * (width - 2 * padding);
    const ly = height - padding - ((last.value - min) / range) * (height - 2 * padding);
    ctx.beginPath();
    ctx.arc(lx, ly, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(lx, ly, 2.2, 0, Math.PI * 2);
    ctx.fillStyle = sparklineColor;
    ctx.fill();
  }, [sparkline, trend, sparklineColor]);

  useEffect(() => {
    drawSparkline();
    const canvas = canvasRef.current;
    if (!canvas || !sparkline || !trend?.length) return;

    const handleResize = () => drawSparkline();
    window.addEventListener('resize', handleResize);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(handleResize);
      observer.observe(canvas);
    }
    return () => {
      window.removeEventListener('resize', handleResize);
      observer?.disconnect();
    };
  }, [drawSparkline, sparkline, trend?.length]);

  const formatValue = (val: number | string) => {
    if (typeof val === 'string') return val;
    if (Math.abs(val) >= 1e9) return `${(val / 1e9).toFixed(precision)}B`;
    if (Math.abs(val) >= 1e6) return `${(val / 1e6).toFixed(precision)}M`;
    if (Math.abs(val) >= 1e3) return `${(val / 1e3).toFixed(precision)}K`;
    return val.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: precision });
  };

  const canExpand = Boolean(onExpand || (trend && trend.length > 0) || error);

  return (
    <div
      className={cx(
        'rounded-2xl border border-slate-200/90 bg-white transition-colors tw-motion-feedback dark:border-slate-700 dark:bg-[#142039]',
        className,
      )}
    >
      <div className="p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="truncate text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                {title}
              </h3>
              {status !== 'unknown' && (
                <Badge tone={STATUS_BADGE_TONE[status]} className="text-[10px]">
                  {statusLabel || status}
                </Badge>
              )}
              {error && (
                <Badge tone="red" className="text-[10px]">
                  Error
                </Badge>
              )}
            </div>
            {subtitle && <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {actions}
            {onRefresh && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void onRefresh()}
                disabled={loading}
                aria-label={`Refresh ${title}`}
              >
                <RefreshCw className={cx('h-4 w-4', loading && 'animate-spin')} />
              </Button>
            )}
            {canExpand && onExpand && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setIsExpanded((prev) => !prev);
                  onExpand();
                }}
                aria-expanded={isExpanded}
                aria-label={isExpanded ? `Collapse ${title}` : `Expand ${title}`}
              >
                <Maximize2 className="h-4 w-4" />
              </Button>
            )}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div className="flex min-w-0 items-baseline gap-1.5">
            <span
              className={cx(
                'truncate text-2xl font-extrabold tracking-tight tabular-nums transition-colors duration-150 sm:text-3xl',
                loading ? 'text-slate-400 dark:text-slate-500' : 'text-slate-900 dark:text-slate-100',
              )}
              title={typeof value === 'string' ? value : undefined}
            >
              {loading ? '—' : formatValue(value)}
            </span>
            {unit && <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{unit}</span>}
            {changePercent !== null && (
              <span
                className={cx(
                  'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums',
                  changeDirection === 'up'
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-[#143b35] dark:text-[#8ee5c0]'
                    : changeDirection === 'down'
                      ? 'bg-rose-100 text-rose-800 dark:bg-[#44242c] dark:text-[#ffb4bd]'
                      : 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200',
                )}
              >
                {changeDirection === 'up' && <TrendingUp className="h-3 w-3" />}
                {changeDirection === 'down' && <TrendingDown className="h-3 w-3" />}
                {changeDirection === 'neutral' && <Minus className="h-3 w-3" />}
                {changePercent >= 0 ? '+' : ''}
                {changePercent.toFixed(1)}%
              </span>
            )}
          </div>

          {sparkline && trend && trend.length > 0 && (
            <div className="relative h-14 min-w-[110px] flex-1">
              <canvas ref={canvasRef} className="h-full w-full" aria-label={`${title} trend`} />
            </div>
          )}
        </div>

        {isExpanded && (
          <div className="mt-4 space-y-3 border-t border-slate-100 pt-4 tw-motion-panel dark:border-slate-700">
            {trend && trend.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-medium text-slate-500 dark:text-slate-400">Recent values</p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {trend.slice(-8).map((point, i) => (
                    <div
                      key={`${point.timestamp}-${i}`}
                      className="rounded-lg bg-slate-50 p-2 text-center dark:bg-slate-800/70"
                    >
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {new Date(point.timestamp).toLocaleTimeString()}
                      </p>
                      <p className="font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatValue(point.value)}
                        {unit}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {error && (
              <div role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800 dark:bg-[#44242c] dark:text-[#ffb4bd]">
                {error}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function MetricGrid({
  children,
  columns = 4,
  gap = 4,
}: {
  children: React.ReactNode;
  columns?: 1 | 2 | 3 | 4 | 5;
  gap?: 4 | 6;
}) {
  return (
    <div className={cx('grid grid-cols-1 sm:grid-cols-2', GRID_GAPS[gap], GRID_COLUMNS[columns])}>
      {children}
    </div>
  );
}

export function LatencyMetricWidget(
  props: Omit<MetricWidgetProps, 'title' | 'unit'> & { p95?: number; p99?: number },
) {
  return (
    <MetricWidget
      {...props}
      title="API Latency"
      subtitle={props.subtitle ?? 'p95 / p99 percentiles'}
      unit="ms"
      precision={props.precision ?? 0}
    />
  );
}

export function ErrorRateMetricWidget(props: Omit<MetricWidgetProps, 'title' | 'unit' | 'precision'>) {
  return (
    <MetricWidget
      {...props}
      title="Error Rate"
      subtitle={props.subtitle ?? 'Percentage of failed requests'}
      unit="%"
      precision={2}
    />
  );
}

export function ThroughputMetricWidget(props: Omit<MetricWidgetProps, 'title' | 'unit'>) {
  return (
    <MetricWidget
      {...props}
      title="Throughput"
      subtitle={props.subtitle ?? 'Requests per second'}
      unit="rps"
      precision={props.precision ?? 1}
    />
  );
}

export function BusinessMetricWidget(props: MetricWidgetProps & { subtitle?: string }) {
  return <MetricWidget {...props} precision={props.precision ?? 0} />;
}
