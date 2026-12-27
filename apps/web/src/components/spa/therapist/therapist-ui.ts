export function formatDurationHuman(totalMinutes: number): string {
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function formatTimeLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-NG', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDateShort(iso: string): string {
  return new Date(iso).toLocaleDateString('en-NG', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export function formatDateLong(iso: string): string {
  return new Date(iso).toLocaleDateString('en-NG', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  if (hh > 0) {
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  }
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export function computeElapsedSeconds(
  startedAt: string | null,
  pausedAt: string | null,
  totalPausedSeconds: number,
  nowMs: number,
): number {
  if (!startedAt) return 0;
  const endMs = pausedAt ? new Date(pausedAt).getTime() : nowMs;
  const raw = Math.floor((endMs - new Date(startedAt).getTime()) / 1000);
  return Math.max(0, raw - (totalPausedSeconds || 0));
}

export function therapistStatusBadge(status: string): string {
  switch (String(status || '').toUpperCase()) {
    case 'COMPLETED':
      return 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300';
    case 'IN_PROGRESS':
      return 'border-teal-400/35 bg-teal-500/15 text-teal-200';
    case 'PAUSED':
      return 'border-amber-400/35 bg-amber-500/15 text-amber-200';
    case 'CHECKED_IN':
      return 'border-sky-400/35 bg-sky-500/15 text-sky-200';
    case 'CONFIRMED':
      return 'border-[#d894a3]/30 bg-[#d894a3]/10 text-[#ecc0ca]';
    case 'PENDING':
      return 'border-amber-400/25 bg-amber-500/10 text-amber-300';
    case 'CANCELLED':
      return 'border-rose-400/30 bg-rose-500/10 text-rose-300';
    case 'NO_SHOW':
      return 'border-orange-400/30 bg-orange-500/10 text-orange-300';
    default:
      return 'border-white/15 bg-white/[0.05] text-slate-300';
  }
}

export function therapistStatusLabel(status: string): string {
  return String(status || 'UNKNOWN')
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
