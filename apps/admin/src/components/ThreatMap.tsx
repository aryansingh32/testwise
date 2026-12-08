import { useMemo, useState } from 'react';
import { MapPin, AlertTriangle, Shield, Activity, X, type LucideIcon } from 'lucide-react';
import { cx } from './ui';

export interface ThreatPoint {
  id: string;
  lat: number;
  lng?: number;
  lon?: number;
  severity: 'low' | 'medium' | 'high' | 'critical' | string;
  type: string;
  count: number;
  country: string;
  city: string;
  ip?: string;
  lastSeen?: number | string;
  details?: string[];
}

const SEVERITY_COLORS: Record<string, string> = {
  low: '#10b981',
  medium: '#f59e0b',
  high: '#ef4444',
  critical: '#be123c',
};

const SEVERITY_RADIUS: Record<string, number> = {
  low: 5,
  medium: 6.5,
  high: 8,
  critical: 9.5,
};

const ICON_MAP: Record<string, LucideIcon> = {
  blocked_ip: Shield,
  fraud_attempt: AlertTriangle,
  bot_attack: Activity,
  geo_anomaly: MapPin,
  rate_limit: Activity,
};

// Lightweight geographic landmass polygons (lon, lat pairs) for crisp world dot-matrix rendering
const CONTINENT_BOXES: Array<[number, number, number, number]> = [
  // North America
  [-165, 58, -130, 70],
  [-135, 45, -58, 66],
  [-125, 25, -75, 48],
  [-110, 14, -82, 27],
  // Greenland
  [-56, 60, -18, 78],
  // South America
  [-81, -4, -35, 11],
  [-76, -24, -38, -4],
  [-72, -52, -55, -24],
  // Europe
  [-10, 36, 32, 60],
  [5, 55, 32, 70],
  // Africa
  [-17, 5, 49, 36],
  [9, -18, 42, 6],
  [15, -34, 34, -18],
  // Asia
  [33, 14, 62, 42],
  [33, 42, 138, 70],
  [62, 20, 122, 44],
  [68, 7, 92, 32], // India & South Asia
  [94, 5, 108, 22], // SE Asia
  [128, 31, 145, 44], // Japan / Korea
  // Oceania
  [113, -38, 153, -12],
  [166, -46, 178, -35],
];

function isLandCoordinate(lon: number, lat: number): boolean {
  for (const [minLon, minLat, maxLon, maxLat] of CONTINENT_BOXES) {
    if (lon >= minLon && lon <= maxLon && lat >= minLat && lat <= maxLat) {
      return true;
    }
  }
  return false;
}

function projectCoord(lat: number, lng: number, width: number, height: number) {
  const clampedLng = Math.max(-180, Math.min(180, Number.isFinite(lng) ? lng : 0));
  const clampedLat = Math.max(-80, Math.min(80, Number.isFinite(lat) ? lat : 0));
  const x = ((clampedLng + 180) / 360) * width;
  const latRad = (clampedLat * Math.PI) / 180;
  const mercN = Math.log(Math.tan(Math.PI / 4 + latRad / 2));
  const maxMerc = Math.log(Math.tan(Math.PI / 4 + ((80 * Math.PI) / 180) / 2));
  const y = height / 2 - (mercN / maxMerc) * (height * 0.46);
  return {
    x: Math.max(12, Math.min(width - 12, x)),
    y: Math.max(12, Math.min(height - 12, y)),
  };
}

export function ThreatMap({
  threats = [],
  width = '100%',
  height = 380,
  onThreatClick,
}: {
  threats?: ThreatPoint[];
  width?: string | number;
  height?: number;
  onThreatClick?: (threat: ThreatPoint) => void;
}) {
  const [hoveredThreat, setHoveredThreat] = useState<ThreatPoint | null>(null);
  const [selectedThreat, setSelectedThreat] = useState<ThreatPoint | null>(null);

  const svgWidth = 800;
  const svgHeight = 400;

  const landDots = useMemo(() => {
    const dots: Array<{ x: number; y: number; isIndia: boolean }> = [];
    for (let lon = -172; lon <= 176; lon += 6) {
      for (let lat = -54; lat <= 74; lat += 6) {
        if (isLandCoordinate(lon, lat)) {
          const { x, y } = projectCoord(lat, lon, svgWidth, svgHeight);
          const isIndia = lon >= 68 && lon <= 92 && lat >= 7 && lat <= 32;
          dots.push({ x, y, isIndia });
        }
      }
    }
    return dots;
  }, []);

  const activeThreat = selectedThreat || hoveredThreat;

  return (
    <div
      className="relative overflow-hidden rounded-2xl border border-slate-200/80 bg-slate-50 dark:border-slate-700 dark:bg-[#0f172a]"
      style={{ width: typeof width === 'number' ? `${width}px` : width, height: `${height}px` }}
    >
      <svg
        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={`Global threat distribution map showing ${threats.length} active security signals`}
        className="h-full w-full"
        onClick={() => setSelectedThreat(null)}
      >
        <rect width={svgWidth} height={svgHeight} className="fill-slate-50 dark:fill-[#0f172a]" />

        {/* Subtle graticule */}
        <g className="stroke-slate-200/70 dark:stroke-slate-800" strokeWidth="0.6" fill="none">
          {[-120, -60, 0, 60, 120].map((lng) => {
            const p1 = projectCoord(78, lng, svgWidth, svgHeight);
            const p2 = projectCoord(-58, lng, svgWidth, svgHeight);
            return <line key={`m-${lng}`} x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} />;
          })}
          {[-40, 0, 40].map((lat) => {
            const p1 = projectCoord(lat, -180, svgWidth, svgHeight);
            const p2 = projectCoord(lat, 180, svgWidth, svgHeight);
            return <line key={`p-${lat}`} x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} />;
          })}
        </g>

        {/* World dot-matrix projection */}
        <g aria-hidden="true">
          {landDots.map((dot, idx) => (
            <circle
              key={idx}
              cx={dot.x}
              cy={dot.y}
              r={dot.isIndia ? 2.4 : 1.9}
              className={
                dot.isIndia
                  ? 'fill-indigo-300 dark:fill-indigo-700/80'
                  : 'fill-slate-300 dark:fill-slate-700'
              }
            />
          ))}
        </g>

        {/* Threat markers */}
        <g>
          {threats.map((threat, idx) => {
            const lng = threat.lng ?? threat.lon ?? 77.2;
            const { x, y } = projectCoord(threat.lat, lng, svgWidth, svgHeight);
            const sev = threat.severity in SEVERITY_COLORS ? threat.severity : 'medium';
            const color = SEVERITY_COLORS[sev];
            const radius = SEVERITY_RADIUS[sev] ?? 6;
            const isActive = activeThreat?.id === threat.id;
            const offsetX = idx > 0 ? ((idx % 5) - 2) * 4 : 0;
            const offsetY = idx > 0 ? (Math.floor(idx / 5) % 3 - 1) * 4 : 0;
            const px = Math.max(14, Math.min(svgWidth - 14, x + offsetX));
            const py = Math.max(14, Math.min(svgHeight - 14, y + offsetY));

            return (
              <g
                key={threat.id}
                role="button"
                tabIndex={0}
                aria-label={`${sev} severity ${threat.type} in ${threat.city}, ${threat.country}, count ${threat.count}`}
                onMouseEnter={() => setHoveredThreat(threat)}
                onMouseLeave={() => setHoveredThreat((curr) => (curr?.id === threat.id ? null : curr))}
                onFocus={() => setHoveredThreat(threat)}
                onBlur={() => setHoveredThreat((curr) => (curr?.id === threat.id ? null : curr))}
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedThreat(threat);
                  onThreatClick?.(threat);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedThreat(threat);
                    onThreatClick?.(threat);
                  } else if (e.key === 'Escape') {
                    setSelectedThreat(null);
                  }
                }}
                className="cursor-pointer outline-none"
              >
                {(sev === 'critical' || sev === 'high') && (
                  <circle
                    cx={px}
                    cy={py}
                    r={radius * 1.9}
                    fill={color}
                    fillOpacity={0.18}
                    className="motion-safe:animate-pulse"
                  />
                )}
                <circle
                  cx={px}
                  cy={py}
                  r={isActive ? radius * 1.35 : radius}
                  fill={color}
                  fillOpacity={0.92}
                  stroke={isActive ? '#ffffff' : '#0f172a'}
                  strokeWidth={isActive ? 2.5 : 1.2}
                />
              </g>
            );
          })}
        </g>
      </svg>

      {threats.length === 0 && (
        <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-center px-4">
          <div className="rounded-full border border-emerald-200 bg-white/95 px-3 py-1 text-xs font-medium text-emerald-800 shadow-sm dark:border-emerald-800 dark:bg-[#143b35] dark:text-[#8ee5c0]">
            No active geo-threats detected in the current 24h window
          </div>
        </div>
      )}

      {/* Legend */}
      <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-xs text-slate-700 shadow-sm dark:border-slate-700 dark:bg-[#142039]/95 dark:text-slate-200">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-semibold">Severity:</span>
          {(['critical', 'high', 'medium', 'low'] as const).map((sev) => (
            <span key={sev} className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: SEVERITY_COLORS[sev] }}
              />
              <span className="capitalize">{sev}</span>
            </span>
          ))}
        </div>
        <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
          {threats.length} signal{threats.length === 1 ? '' : 's'}
        </span>
      </div>

      {/* Tooltip / Inspector */}
      {activeThreat && (
        <ThreatTooltip
          threat={activeThreat}
          onClose={() => {
            setSelectedThreat(null);
            setHoveredThreat(null);
          }}
        />
      )}
    </div>
  );
}

function ThreatTooltip({ threat, onClose }: { threat: ThreatPoint; onClose: () => void }) {
  const sev = threat.severity in SEVERITY_COLORS ? threat.severity : 'medium';
  const color = SEVERITY_COLORS[sev];
  const Icon = ICON_MAP[threat.type] ?? Shield;

  return (
    <div
      role="status"
      className="tw-motion-feedback absolute right-3 top-3 z-20 w-72 max-w-[calc(100%-1.5rem)] rounded-xl border border-slate-200 bg-white p-3.5 shadow-lg dark:border-slate-600 dark:bg-[#142039]"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <div
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
            style={{ backgroundColor: `${color}20` }}
          >
            <Icon className="h-4 w-4" style={{ color }} />
          </div>
          <div className="min-w-0">
            <p className="truncate text-xs font-bold capitalize text-slate-900 dark:text-slate-100">
              {threat.type.replace(/_/g, ' ')}
            </p>
            <p className="truncate text-xs text-slate-500 dark:text-slate-400">
              {threat.city}, {threat.country}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close threat details"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mt-2.5 grid gap-1.5 text-xs">
        {threat.ip && (
          <div className="flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">Source</span>
            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{threat.ip}</span>
          </div>
        )}
        <div className="flex items-center justify-between">
          <span className="text-slate-500 dark:text-slate-400">Severity</span>
          <span
            className="rounded px-1.5 py-0.5 text-[10px] font-bold uppercase text-white"
            style={{ backgroundColor: color }}
          >
            {sev}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-500 dark:text-slate-400">Events</span>
          <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">{threat.count}</span>
        </div>
        {threat.lastSeen && (
          <div className="flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">Last seen</span>
            <span className="text-slate-700 dark:text-slate-300">{new Date(threat.lastSeen).toLocaleString()}</span>
          </div>
        )}
      </div>

      {threat.details && threat.details.length > 0 && (
        <ul className="mt-2 space-y-1 border-t border-slate-100 pt-2 text-[11px] text-slate-600 dark:border-slate-700 dark:text-slate-300">
          {threat.details.map((detail, i) => (
            <li key={i} className="truncate">
              • {detail}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
