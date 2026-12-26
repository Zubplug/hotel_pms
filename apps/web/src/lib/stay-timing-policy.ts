export type StayTimingChargeMode = 'PER_HOUR' | 'FLAT' | 'PERCENT_OF_NIGHT';

export interface StayTimingRuleConfig {
  enabled: boolean;
  mode: StayTimingChargeMode;
  /** Rate per hour (NGN), flat fee (NGN), or percentage (0-100) depending on `mode`. */
  value: number;
  /** Free grace period in minutes before fees start accruing. */
  gracePeriodMinutes: number;
  /** For PER_HOUR: round up to next started hour. */
  roundUpHours: boolean;
  /** Cap calculated fee at 100% of the room's nightly rate when known. */
  capAtNightlyRate: boolean;
  /** Optional HH:MM cutoff (early: before cutoff = full night; late: after cutoff = full night). */
  fullNightCutoffTime: string;
}

export interface StayTimingPolicyConfig {
  earlyCheckIn: StayTimingRuleConfig;
  lateCheckOut: StayTimingRuleConfig;
  allowComplimentaryWaiver: boolean;
}

export const DEFAULT_STAY_TIMING_POLICY: StayTimingPolicyConfig = {
  earlyCheckIn: {
    enabled: true,
    mode: 'PER_HOUR',
    value: 5000,
    gracePeriodMinutes: 30,
    roundUpHours: true,
    capAtNightlyRate: true,
    fullNightCutoffTime: '06:00',
  },
  lateCheckOut: {
    enabled: true,
    mode: 'PER_HOUR',
    value: 5000,
    gracePeriodMinutes: 30,
    roundUpHours: true,
    capAtNightlyRate: true,
    fullNightCutoffTime: '18:00',
  },
  allowComplimentaryWaiver: true,
};

function parseRule(raw: any, fallback: StayTimingRuleConfig): StayTimingRuleConfig {
  if (!raw || typeof raw !== 'object') return { ...fallback };
  const mode: StayTimingChargeMode =
    raw.mode === 'FLAT' || raw.mode === 'PERCENT_OF_NIGHT' || raw.mode === 'PER_HOUR'
      ? raw.mode
      : fallback.mode;
  const value = Number(raw.value);
  const grace = Number(raw.gracePeriodMinutes);
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : fallback.enabled,
    mode,
    value: Number.isFinite(value) && value >= 0 ? value : fallback.value,
    gracePeriodMinutes: Number.isFinite(grace) && grace >= 0 ? Math.min(240, Math.round(grace)) : fallback.gracePeriodMinutes,
    roundUpHours: typeof raw.roundUpHours === 'boolean' ? raw.roundUpHours : fallback.roundUpHours,
    capAtNightlyRate: typeof raw.capAtNightlyRate === 'boolean' ? raw.capAtNightlyRate : fallback.capAtNightlyRate,
    fullNightCutoffTime:
      typeof raw.fullNightCutoffTime === 'string' && /^\d{2}:\d{2}$/.test(raw.fullNightCutoffTime)
        ? raw.fullNightCutoffTime
        : fallback.fullNightCutoffTime,
  };
}

export function resolveStayTimingPolicy(propertySettings: Record<string, any> | null | undefined): StayTimingPolicyConfig {
  const raw = propertySettings?.stayTimingPolicy;
  if (!raw || typeof raw !== 'object') {
    return {
      earlyCheckIn: { ...DEFAULT_STAY_TIMING_POLICY.earlyCheckIn },
      lateCheckOut: { ...DEFAULT_STAY_TIMING_POLICY.lateCheckOut },
      allowComplimentaryWaiver: DEFAULT_STAY_TIMING_POLICY.allowComplimentaryWaiver,
    };
  }
  return {
    earlyCheckIn: parseRule(raw.earlyCheckIn, DEFAULT_STAY_TIMING_POLICY.earlyCheckIn),
    lateCheckOut: parseRule(raw.lateCheckOut, DEFAULT_STAY_TIMING_POLICY.lateCheckOut),
    allowComplimentaryWaiver:
      typeof raw.allowComplimentaryWaiver === 'boolean'
        ? raw.allowComplimentaryWaiver
        : DEFAULT_STAY_TIMING_POLICY.allowComplimentaryWaiver,
  };
}

function toMinutesOfDay(hhmm: string): number {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm || '');
  if (!m) return 0;
  return Number(m[1]) * 60 + Number(m[2]);
}

export interface StayTimingCalculation {
  applies: boolean;
  withinGrace: boolean;
  isFullNight: boolean;
  minutesDelta: number;
  billedHours: number;
  suggestedAmount: number;
  explanation: string;
}

export function calculateStayTimingFee(args: {
  kind: 'EARLY_CHECK_IN' | 'LATE_CHECK_OUT';
  /** Actual/planned HH:MM time (24h). */
  timeHHMM: string;
  /** Property standard check-in/out HH:MM time. */
  standardTimeHHMM: string;
  /** Room nightly rate if known (used for % mode, cap, and full-night cutoff). */
  nightlyRate?: number | null;
  policy: StayTimingPolicyConfig;
}): StayTimingCalculation {
  const rule = args.kind === 'EARLY_CHECK_IN' ? args.policy.earlyCheckIn : args.policy.lateCheckOut;
  if (!rule.enabled) {
    return { applies: false, withinGrace: false, isFullNight: false, minutesDelta: 0, billedHours: 0, suggestedAmount: 0, explanation: 'Disabled by property policy.' };
  }

  const targetMin = toMinutesOfDay(args.timeHHMM);
  const stdMin = toMinutesOfDay(args.standardTimeHHMM || (args.kind === 'EARLY_CHECK_IN' ? '14:00' : '12:00'));
  const cutoffMin = toMinutesOfDay(rule.fullNightCutoffTime);
  const nightly = typeof args.nightlyRate === 'number' && Number.isFinite(args.nightlyRate) && args.nightlyRate > 0 ? args.nightlyRate : null;

  const delta = args.kind === 'EARLY_CHECK_IN' ? stdMin - targetMin : targetMin - stdMin;
  if (delta <= 0) {
    return {
      applies: false,
      withinGrace: true,
      isFullNight: false,
      minutesDelta: 0,
      billedHours: 0,
      suggestedAmount: 0,
      explanation: args.kind === 'EARLY_CHECK_IN'
        ? `At or after standard check-in (${args.standardTimeHHMM}).`
        : `At or before standard check-out (${args.standardTimeHHMM}).`,
    };
  }

  if (delta <= rule.gracePeriodMinutes) {
    return {
      applies: false,
      withinGrace: true,
      isFullNight: false,
      minutesDelta: delta,
      billedHours: 0,
      suggestedAmount: 0,
      explanation: `Within ${rule.gracePeriodMinutes}-minute grace period (${delta} min).`,
    };
  }

  const isFullNight =
    (args.kind === 'EARLY_CHECK_IN' && targetMin <= cutoffMin) ||
    (args.kind === 'LATE_CHECK_OUT' && targetMin >= cutoffMin);

  if (isFullNight && nightly) {
    return {
      applies: true,
      withinGrace: false,
      isFullNight: true,
      minutesDelta: delta,
      billedHours: Math.ceil(delta / 60),
      suggestedAmount: Math.round(nightly * 100) / 100,
      explanation: `Past full-night cutoff (${rule.fullNightCutoffTime}) — full nightly rate applies.`,
    };
  }

  const billedHours = rule.roundUpHours ? Math.ceil(delta / 60) : Math.round((delta / 60) * 100) / 100;
  let amount = 0;
  let explanation = '';

  if (rule.mode === 'PER_HOUR') {
    amount = billedHours * rule.value;
    explanation = `${billedHours} hr${billedHours === 1 ? '' : 's'} × ${rule.value.toLocaleString()} (${delta} min ${args.kind === 'EARLY_CHECK_IN' ? 'early' : 'late'})`;
  } else if (rule.mode === 'FLAT') {
    amount = rule.value;
    explanation = `Flat fee (${delta} min ${args.kind === 'EARLY_CHECK_IN' ? 'early' : 'late'})`;
  } else if (rule.mode === 'PERCENT_OF_NIGHT') {
    amount = nightly ? (nightly * rule.value) / 100 : 0;
    explanation = nightly
      ? `${rule.value}% of ${nightly.toLocaleString()} nightly rate`
      : `${rule.value}% of nightly rate (nightly rate unavailable)`;
  }

  if (rule.capAtNightlyRate && nightly && amount > nightly) {
    amount = nightly;
    explanation += ' · capped at 1 night';
  }

  return {
    applies: amount > 0,
    withinGrace: false,
    isFullNight: false,
    minutesDelta: delta,
    billedHours,
    suggestedAmount: Math.round(amount * 100) / 100,
    explanation,
  };
}

export function getCurrentHHMM(timeZone = 'Africa/Lagos'): string {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone,
    }).formatToParts(new Date());
    const hh = parts.find((p) => p.type === 'hour')?.value ?? '12';
    const mm = parts.find((p) => p.type === 'minute')?.value ?? '00';
    return `${hh === '24' ? '00' : hh}:${mm}`;
  } catch {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
}
