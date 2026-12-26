'use client';
import React from 'react';

/* ─────────────────────────────────────────────────────────────────────────────
 * Night Audit — Enterprise Control Center Design System
 * Clean light-neutral surfaces, crisp borders, restrained semantic accents
 * ──────────────────────────────────────────────────────────────────────────── */

export type Tone = 'neutral' | 'gold' | 'indigo' | 'emerald' | 'amber' | 'rose' | 'sky' | 'violet' | 'cyan' | 'neonViolet';

export const TONE_HEX: Record<Tone, string> = {
  neutral:    '#64748b',
  gold:       '#b45309',
  indigo:     '#4f46e5',
  emerald:    '#059669',
  amber:      '#d97706',
  rose:       '#e11d48',
  sky:        '#0284c7',
  violet:     '#7c3aed',
  cyan:       '#0891b2',
  neonViolet: '#4f46e5',
};

export const TONE_TEXT: Record<Tone, string> = {
  neutral:    'text-slate-700',
  gold:       'text-amber-800',
  indigo:     'text-indigo-700',
  emerald:    'text-emerald-700',
  amber:      'text-amber-700',
  rose:       'text-rose-700',
  sky:        'text-sky-700',
  violet:     'text-violet-700',
  cyan:       'text-cyan-700',
  neonViolet: 'text-indigo-700',
};

const BADGE: Record<Tone, string> = {
  neutral:    'border-slate-200 bg-slate-100 text-slate-700',
  gold:       'border-amber-200 bg-amber-50 text-amber-800',
  indigo:     'border-indigo-200 bg-indigo-50 text-indigo-700',
  emerald:    'border-emerald-200 bg-emerald-50 text-emerald-700',
  amber:      'border-amber-200 bg-amber-50 text-amber-800',
  rose:       'border-rose-200 bg-rose-50 text-rose-700',
  sky:        'border-sky-200 bg-sky-50 text-sky-700',
  violet:     'border-violet-200 bg-violet-50 text-violet-700',
  cyan:       'border-cyan-200 bg-cyan-50 text-cyan-700',
  neonViolet: 'border-indigo-200 bg-indigo-50 text-indigo-700',
};

const SOFT_BG: Record<Tone, string> = {
  neutral:    'bg-slate-100 border-slate-200',
  gold:       'bg-amber-50 border-amber-200',
  indigo:     'bg-indigo-50 border-indigo-200',
  emerald:    'bg-emerald-50 border-emerald-200',
  amber:      'bg-amber-50 border-amber-200',
  rose:       'bg-rose-50 border-rose-200',
  sky:        'bg-sky-50 border-sky-200',
  violet:     'bg-violet-50 border-violet-200',
  cyan:       'bg-cyan-50 border-cyan-200',
  neonViolet: 'bg-indigo-50 border-indigo-200',
};

/* ── Utilities ──────────────────────────────────────────────────────────────── */
export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ');
}

/* ── Base surface tokens ─────────────────────────────────────────────────────── */
export const SURFACE = [
  'rounded-2xl',
  'border border-slate-200/85 bg-white',
  'shadow-xs',
].join(' ');

/* ── Panel ───────────────────────────────────────────────────────────────────── */
export function Panel({
  className, children, as: As = 'section', style, ...rest
}: React.HTMLAttributes<HTMLElement> & { as?: any }) {
  return (
    <As
      className={cx(SURFACE, 'flex flex-col overflow-hidden', className)}
      style={style}
      {...rest}
    >
      {children}
    </As>
  );
}

/* ── GlassPanel (semantic border accent panel) ───────────────────────────────── */
export function GlassPanel({
  children, className, glow = 'none', as: As = 'section', style, ...rest
}: React.HTMLAttributes<HTMLElement> & {
  glow?: 'violet' | 'cyan' | 'amber' | 'rose' | 'emerald' | 'none';
  as?: any;
}) {
  const borderClass: Record<string, string> = {
    violet: 'border-violet-200',
    cyan: 'border-cyan-200',
    amber: 'border-amber-200',
    rose: 'border-rose-200',
    emerald: 'border-emerald-200',
    none: 'border-slate-200/85',
  };
  return (
    <As
      className={cx(
        'relative flex flex-col overflow-hidden rounded-2xl border bg-white shadow-xs',
        borderClass[glow],
        className,
      )}
      style={style}
      {...rest}
    >
      {children}
    </As>
  );
}

/* ── PanelHeader ─────────────────────────────────────────────────────────────── */
export function PanelHeader({
  icon: Icon, title, subtitle, actions, tone = 'neutral', count,
}: {
  icon?: React.ElementType; title: string; subtitle?: string;
  actions?: React.ReactNode; tone?: Tone; count?: number;
}) {
  const accentColor = TONE_HEX[tone];
  return (
    <header className="flex items-center justify-between gap-3 border-b border-slate-200/80 bg-slate-50/50 px-4 py-3">
      <div className="flex min-w-0 items-center gap-2.5">
        {Icon && (
          <span
            className={cx(
              'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border',
              SOFT_BG[tone],
            )}
          >
            <Icon className="h-4 w-4" style={{ color: accentColor }} />
          </span>
        )}
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-[13px] font-semibold text-slate-900">
            <span className="truncate">{title}</span>
            {count !== undefined && (
              <span className="rounded-md border border-slate-200 bg-white px-1.5 py-px font-mono text-[10px] font-semibold tabular-nums text-slate-600">
                {count}
              </span>
            )}
          </h2>
          {subtitle && (
            <p className="truncate text-[11px] text-slate-500">{subtitle}</p>
          )}
        </div>
      </div>
      {actions && (
        <div className="flex shrink-0 items-center gap-1.5">{actions}</div>
      )}
    </header>
  );
}

/* ── Badge ───────────────────────────────────────────────────────────────────── */
export function Badge({
  tone = 'neutral', children, className, dot,
}: {
  tone?: Tone; children: React.ReactNode; className?: string; dot?: boolean;
}) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold',
        BADGE[tone],
        className,
      )}
    >
      {dot && (
        <span
          className="h-1.5 w-1.5 rounded-full"
          style={{ background: TONE_HEX[tone] }}
        />
      )}
      {children}
    </span>
  );
}

/* ── PulsingBadge ────────────────────────────────────────────────────────────── */
export function PulsingBadge({
  tone, label, animate = false,
}: {
  tone: Tone; label: string; animate?: boolean;
}) {
  const color = TONE_HEX[tone];
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold',
        BADGE[tone],
      )}
    >
      <span className="relative flex h-2 w-2">
        {animate && (
          <span
            className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-50"
            style={{ background: color }}
          />
        )}
        <span
          className="relative inline-flex h-2 w-2 rounded-full"
          style={{ background: color }}
        />
      </span>
      {label}
    </span>
  );
}

/* ── Tabs ────────────────────────────────────────────────────────────────────── */
export function Tabs<T extends string>({
  value, onChange, items,
}: {
  value: T; onChange: (v: T) => void;
  items: { key: T; label: string; count?: number; tone?: Tone }[];
}) {
  return (
    <div
      role="tablist"
      className="flex flex-wrap items-center gap-0.5 rounded-xl border border-slate-200 bg-slate-100/80 p-0.5"
    >
      {items.map((it) => {
        const active = it.key === value;
        const accentColor = it.tone ? TONE_HEX[it.tone] : undefined;
        return (
          <button
            key={it.key}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(it.key)}
            className={cx(
              'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-all',
              active
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-500 hover:text-slate-800',
            )}
          >
            {it.label}
            {it.count !== undefined && it.count > 0 && (
              <span
                className="font-mono text-[10px] tabular-nums"
                style={{ color: accentColor || TONE_HEX.neutral }}
              >
                {it.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ── EmptyState ──────────────────────────────────────────────────────────────── */
export function EmptyState({
  icon: Icon, title, hint, tone = 'emerald',
}: {
  icon: React.ElementType; title: string; hint?: string; tone?: Tone;
}) {
  const color = TONE_HEX[tone];
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center">
      <span
        className={cx(
          'flex h-11 w-11 items-center justify-center rounded-2xl border',
          SOFT_BG[tone],
        )}
      >
        <Icon className="h-5 w-5" style={{ color }} />
      </span>
      <div>
        <p className="text-[13px] font-semibold text-slate-900">{title}</p>
        {hint && (
          <p className="mt-1 max-w-xs text-[11.5px] leading-relaxed text-slate-500">
            {hint}
          </p>
        )}
      </div>
    </div>
  );
}

/* ── CircularProgress ────────────────────────────────────────────────────────── */
export function CircularProgress({
  value, max, size = 120, strokeWidth = 10, color, label, sublabel,
}: {
  value: number; max: number; size?: number; strokeWidth?: number;
  color: string; label?: string; sublabel?: string;
}) {
  const r = (size - strokeWidth) / 2;
  const circ = 2 * Math.PI * r;
  const pct = max > 0 ? Math.min(value / max, 1) : 0;
  const dash = pct * circ;
  const cx2 = size / 2;
  const cy2 = size / 2;
  return (
    <svg width={size} height={size} className="-rotate-90" aria-label={label}>
      <circle
        cx={cx2} cy={cy2} r={r}
        fill="none"
        stroke="#e2e8f0"
        strokeWidth={strokeWidth}
      />
      <circle
        cx={cx2} cy={cy2} r={r}
        fill="none"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeDasharray={`${dash} ${circ}`}
        strokeLinecap="round"
        style={{
          transition: 'stroke-dasharray 0.7s cubic-bezier(0.4,0,0.2,1)',
        }}
      />
      {label && (
        <g transform={`rotate(90 ${cx2} ${cy2})`}>
          <text
            x={cx2} y={cy2 - (sublabel ? 6 : 0)}
            textAnchor="middle" dominantBaseline="middle"
            fill="#0f172a"
            fontSize={Math.round(size * 0.18)}
            fontWeight="700"
            fontFamily="ui-monospace, monospace"
          >
            {label}
          </text>
          {sublabel && (
            <text
              x={cx2} y={cy2 + Math.round(size * 0.14)}
              textAnchor="middle" dominantBaseline="middle"
              fill="#64748b"
              fontSize={Math.round(size * 0.09)}
              fontWeight="600"
              letterSpacing="0.08em"
              fontFamily="system-ui, sans-serif"
            >
              {sublabel}
            </text>
          )}
        </g>
      )}
    </svg>
  );
}

/* ── GlowButton (solid enterprise action button) ─────────────────────────────── */
export function GlowButton({
  onClick, disabled, children, variant = 'primary', size = 'md', className,
}: {
  onClick?: () => void; disabled?: boolean; children: React.ReactNode;
  variant?: 'primary' | 'danger' | 'success' | 'warning';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const styles: Record<string, string> = {
    primary: 'bg-slate-900 text-white hover:bg-slate-800 focus-visible:ring-slate-900/20',
    danger: 'bg-rose-600 text-white hover:bg-rose-700 focus-visible:ring-rose-500/30',
    success: 'bg-emerald-600 text-white hover:bg-emerald-700 focus-visible:ring-emerald-500/30',
    warning: 'bg-amber-600 text-white hover:bg-amber-700 focus-visible:ring-amber-500/30',
  };
  const heights: Record<string, string> = {
    sm: 'h-8 px-3 text-xs',
    md: 'h-9 px-4 text-[13px]',
    lg: 'h-10 px-5 text-sm',
  };
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-xl font-semibold shadow-xs transition-colors',
        'focus-visible:outline-none focus-visible:ring-2',
        'disabled:cursor-not-allowed disabled:opacity-50',
        heights[size],
        styles[variant],
        className,
      )}
    >
      {children}
    </button>
  );
}

/* ── SectionDivider ──────────────────────────────────────────────────────────── */
export function SectionDivider({ label }: { label?: string }) {
  return (
    <div className="flex items-center gap-3 px-4 py-2">
      <div className="h-px flex-1 bg-slate-200" />
      {label && (
        <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
          {label}
        </span>
      )}
      <div className="h-px flex-1 bg-slate-200" />
    </div>
  );
}

/* ── CommandCard ─────────────────────────────────────────────────────────────── */
export function CommandCard({
  label, value, sub, trend, sparkData, icon: Icon, accentColor,
  children,
}: {
  label: string; value: string; sub?: string; trend?: number | null;
  sparkData?: number[]; icon: React.ElementType; accentColor: string;
  glowColor?: string; children?: React.ReactNode;
}) {
  return (
    <div className="relative flex flex-col gap-2 overflow-hidden rounded-2xl border border-slate-200/85 bg-white p-4 shadow-xs transition-shadow hover:shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-slate-500">
          {label}
        </span>
        <span
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border"
          style={{ background: `${accentColor}12`, borderColor: `${accentColor}28` }}
        >
          <Icon className="h-4 w-4" style={{ color: accentColor }} />
        </span>
      </div>
      <div>
        <p className="font-mono text-2xl font-bold leading-none tabular-nums text-slate-900">
          {value}
        </p>
        {sub && <p className="mt-1.5 text-[11px] text-slate-500">{sub}</p>}
        {trend !== undefined && trend !== null && <div className="mt-1.5"><Delta value={trend} /></div>}
      </div>
      {sparkData && sparkData.length > 2 && (
        <div className="mt-auto pt-1">
          <Sparkline data={sparkData} color={accentColor} width={120} height={28} />
        </div>
      )}
      {children}
    </div>
  );
}

/* ── Sparkline ───────────────────────────────────────────────────────────────── */
export function Sparkline({
  data, color, width = 72, height = 24,
}: {
  data: number[]; color: string; width?: number; height?: number;
}) {
  if (data.length < 2) return null;
  const min = Math.min(...data);
  const max = Math.max(...data, min + 1);
  const pts = data.map((v, i) => [
    (i / (data.length - 1)) * width,
    height - ((v - min) / (max - min)) * (height - 4) - 2,
  ]);
  const d = `M ${pts.map((p) => p.join(',')).join(' L ')}`;
  const id = `sp-${color.replace('#', '')}-${width}`;
  const last = pts[pts.length - 1];
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.2" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${d} L ${width},${height} L 0,${height} Z`} fill={`url(#${id})`} />
      <path d={d} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last[0]} cy={last[1]} r="2.5" fill={color} />
    </svg>
  );
}

/* ── Delta ───────────────────────────────────────────────────────────────────── */
export function Delta({
  value, suffix = 'vs prior',
}: {
  value?: number | null; suffix?: string;
}) {
  if (value === undefined || value === null || !isFinite(value)) {
    return <span className="text-[10.5px] text-slate-400">—</span>;
  }
  const up = value > 0;
  const flat = Math.abs(value) < 0.05;
  return (
    <span className="inline-flex items-center gap-1 text-[11px]">
      <span
        className={cx(
          'font-semibold tabular-nums',
          flat ? 'text-slate-500' : up ? 'text-emerald-700' : 'text-rose-700',
        )}
      >
        {flat ? '0.0%' : `${up ? '▲' : '▼'} ${Math.abs(value).toFixed(1)}%`}
      </span>
      <span className="text-slate-400">{suffix}</span>
    </span>
  );
}

/* ── money ───────────────────────────────────────────────────────────────────── */
export const money = (n: number, code = 'NGN', compact = false) =>
  new Intl.NumberFormat('en', {
    style: 'currency',
    currency: code || 'NGN',
    notation: compact ? 'compact' : 'standard',
    maximumFractionDigits: compact ? 1 : 0,
  }).format(Number.isFinite(n) ? n : 0);
