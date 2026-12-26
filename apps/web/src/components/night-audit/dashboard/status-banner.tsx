'use client';
import React from 'react';
import { format } from 'date-fns';
import { useSession } from 'next-auth/react';
import { NightAuditData } from '@/types/night-audit';
import {
  CheckCircle2, Clock3, Loader2, MoonStar, Play, AlertTriangle, FileCheck2,
  CalendarDays, ChevronRight, ShieldCheck, FileText, Lock, BarChart2, Zap,
  UserRound, History, Timer, ShieldAlert,
} from 'lucide-react';
import { PulsingBadge, GlowButton, TONE_HEX } from './ui';
import { cn } from '@/lib/utils';

interface StatusBannerProps {
  data: NightAuditData;
  isAuditInProgress: boolean;
  onOpenWizard: () => void;
  refreshing: boolean;
  managerMode?: boolean;
}

const AUDIT_STEPS = [
  { id: 1, label: 'Pre-check',    icon: ShieldCheck },
  { id: 2, label: 'Post charges', icon: Zap },
  { id: 3, label: 'Reconcile',    icon: BarChart2 },
  { id: 4, label: 'Roll date',    icon: Lock },
  { id: 5, label: 'Reports',      icon: FileText },
];

function getActiveStep(auditState: string): number {
  if (auditState === 'COMPLETED' || auditState === 'COMPLETED_WITH_EXCEPTIONS') return 5;
  if (auditState === 'IN_PROGRESS' || auditState === 'POSTING') return 2;
  return 1;
}

type Tone = 'amber' | 'emerald' | 'sky' | 'rose' | 'indigo';

const TONE_MAP: Record<Tone, { iconBox: string; accent: string }> = {
  amber:   { iconBox: 'border-amber-200 bg-amber-50 text-amber-700', accent: '#d97706' },
  emerald: { iconBox: 'border-emerald-200 bg-emerald-50 text-emerald-700', accent: '#059669' },
  sky:     { iconBox: 'border-sky-200 bg-sky-50 text-sky-700', accent: '#0284c7' },
  rose:    { iconBox: 'border-rose-200 bg-rose-50 text-rose-700', accent: '#e11d48' },
  indigo:  { iconBox: 'border-indigo-200 bg-indigo-50 text-indigo-700', accent: '#4f46e5' },
};

function AuditStepper({ auditState, tone }: { auditState: string; tone: Tone }) {
  const activeStep = getActiveStep(auditState);
  const isCompleted = auditState === 'COMPLETED' || auditState === 'COMPLETED_WITH_EXCEPTIONS';
  const running = auditState === 'IN_PROGRESS' || auditState === 'POSTING';
  const accent = TONE_MAP[tone].accent;

  return (
    <ol className="flex min-w-0 flex-1 items-center gap-1" aria-label="Audit progress">
      {AUDIT_STEPS.map((step, i) => {
        const done = isCompleted || step.id < activeStep;
        const active = !isCompleted && step.id === activeStep;
        const Icon = step.icon;
        return (
          <li key={step.id} className="flex min-w-0 flex-1 items-center gap-1">
            <div
              className={cn(
                'flex min-w-0 items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors',
                active ? 'border-slate-300 bg-white text-slate-900 shadow-xs' : 'border-transparent',
              )}
              aria-current={active ? 'step' : undefined}
            >
              <span
                className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full"
                style={{ background: done ? accent : active ? `${accent}18` : '#e2e8f0' }}
              >
                {done ? (
                  <CheckCircle2 className="h-3 w-3 text-white" strokeWidth={2.5} />
                ) : active && running ? (
                  <Loader2 className="h-2.5 w-2.5 animate-spin" style={{ color: accent }} />
                ) : (
                  <Icon className="h-2.5 w-2.5" style={{ color: active ? accent : '#64748b' }} />
                )}
              </span>
              <span className={cn('hidden truncate md:inline', active ? 'text-slate-900' : done ? 'text-slate-700' : 'text-slate-400')}>
                {step.label}
              </span>
            </div>
            {i < AUDIT_STEPS.length - 1 && (
              <span className="h-px min-w-[6px] flex-1 rounded-full" style={{ background: done ? accent : '#e2e8f0' }} />
            )}
          </li>
        );
      })}
    </ol>
  );
}

function MetaChip({ icon: Icon, label, value }: { icon: React.ElementType; label: string; value: string }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-1.5">
      <Icon className="h-3.5 w-3.5 shrink-0 text-slate-400" />
      <div className="leading-tight">
        <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-slate-400">{label}</p>
        <p className="text-[11.5px] font-semibold text-slate-800">{value}</p>
      </div>
    </div>
  );
}

export function StatusBanner({
  data, isAuditInProgress, onOpenWizard, managerMode = false,
}: StatusBannerProps) {
  const { data: session } = useSession();
  const businessDate = data.businessDate ? new Date(data.businessDate) : new Date();
  const isReady = data.summary.blockers === 0 && data.canStartAudit && !isAuditInProgress;
  const auditRecord = data.activeAudit || data.currentAudit;
  const lastCompleted =
    data.lastCompletedAudit ||
    (['COMPLETED', 'COMPLETED_WITH_EXCEPTIONS'].includes(data.currentAudit?.status || '')
      ? data.currentAudit
      : null);
  const owner = auditRecord?.runByStaff;
  const currentUserName = session?.user?.name || session?.user?.email || '';
  const ownerName = owner
    ? `${owner.firstName || ''} ${owner.lastName || ''}`.trim()
    : auditRecord?.runBy
    ? currentUserName || 'Assigned auditor'
    : ['COMPLETED', 'COMPLETED_WITH_EXCEPTIONS'].includes(auditRecord?.status || '')
    ? 'System'
    : currentUserName || 'Current auditor';

  let tone: Tone = 'amber';
  let statusText = 'Pending';
  let statusSub = 'Awaiting daily close';
  let pulse = false;

  if (data.auditState === 'COMPLETED') {
    tone = 'emerald'; statusText = 'Closed'; statusSub = 'Business day closed';
  } else if (data.auditState === 'COMPLETED_WITH_EXCEPTIONS') {
    tone = 'amber'; statusText = 'Closed w/ exceptions'; statusSub = 'Review reconciliation';
  } else if (isAuditInProgress) {
    tone = 'sky'; statusText = 'In Progress'; statusSub = 'Posting charges…'; pulse = true;
  } else if (data.auditState === 'OVERDUE') {
    tone = 'rose'; statusText = 'Overdue'; statusSub = 'Close immediately'; pulse = true;
  } else if (isReady) {
    tone = 'indigo'; statusText = 'Ready'; statusSub = 'All clear to run';
  }

  const ctaLabel =
    isAuditInProgress ? (data.auditRecoveryAvailable ? 'Recover & Retry' : 'View Audit Progress') :
    ['COMPLETED', 'COMPLETED_WITH_EXCEPTIONS'].includes(data.auditState) ? 'View Report' :
    data.auditState === 'OVERDUE' ? 'Run Audit Now' :
    'Begin Audit';
  const startDisabled = !(data.canStartAudit || data.canResumeAudit);

  return (
    <section
      aria-labelledby="night-audit-heading"
      className="overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-xs"
    >
      <div className="flex flex-col gap-4 px-5 py-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex items-start gap-3.5">
          <div className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border', TONE_MAP[tone].iconBox)}>
            <MoonStar className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 id="night-audit-heading" className="text-lg font-semibold tracking-tight text-slate-900">
                Night Audit
              </h1>
              <PulsingBadge tone={tone} label={statusText} animate={pulse} />
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
              <CalendarDays className="h-3.5 w-3.5 text-slate-400" />
              <span className="font-semibold text-slate-800">{format(businessDate, 'EEEE, dd MMM yyyy')}</span>
              <span className="text-slate-300">·</span>
              <span className="truncate">{data.property.name || 'Property'}</span>
              <span className="text-slate-300">·</span>
              <span className={tone === 'rose' ? 'font-medium text-rose-700' : 'text-slate-500'}>{statusSub}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-3 lg:items-end">
          <div className="hidden items-center gap-2 xl:flex">
            <MetaChip icon={UserRound} label="Auditor" value={ownerName} />
            <MetaChip
              icon={Timer}
              label="Started"
              value={auditRecord?.startedAt ? format(new Date(auditRecord.startedAt), 'dd MMM, HH:mm') : 'Not started'}
            />
            <MetaChip
              icon={History}
              label="Last Closed"
              value={lastCompleted?.completedAt ? format(new Date(lastCompleted.completedAt), 'dd MMM, HH:mm') : '—'}
            />
          </div>

          {!managerMode && (
            <GlowButton
              onClick={onOpenWizard}
              disabled={startDisabled}
              variant={
                tone === 'rose' ? 'danger' :
                tone === 'emerald' ? 'success' :
                tone === 'amber' ? 'warning' : 'primary'
              }
              size="md"
            >
              {isAuditInProgress ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5 fill-current" />}
              {ctaLabel}
              <ChevronRight className="h-3.5 w-3.5 opacity-80" />
            </GlowButton>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-3 border-t border-slate-200/80 bg-slate-50/70 px-5 py-3 md:flex-row md:items-center md:gap-6">
        <AuditStepper auditState={data.auditState} tone={tone} />
        <div className="flex shrink-0 items-center gap-2">
          <div
            className={cn(
              'flex items-center gap-2 rounded-xl border px-3 py-1.5',
              data.summary.blockers > 0 ? 'border-rose-200 bg-rose-50' : 'border-emerald-200 bg-emerald-50',
            )}
          >
            <ShieldAlert className="h-3.5 w-3.5" style={{ color: data.summary.blockers > 0 ? TONE_HEX.rose : TONE_HEX.emerald }} />
            <span className="font-mono text-sm font-bold tabular-nums" style={{ color: data.summary.blockers > 0 ? TONE_HEX.rose : TONE_HEX.emerald }}>
              {data.summary.blockers}
            </span>
            <span className="text-[11px] font-medium text-slate-600">Blockers</span>
          </div>
          <div
            className={cn(
              'flex items-center gap-2 rounded-xl border px-3 py-1.5',
              data.summary.warnings > 0 ? 'border-amber-200 bg-amber-50' : 'border-emerald-200 bg-emerald-50',
            )}
          >
            <AlertTriangle className="h-3.5 w-3.5" style={{ color: data.summary.warnings > 0 ? TONE_HEX.amber : TONE_HEX.emerald }} />
            <span className="font-mono text-sm font-bold tabular-nums" style={{ color: data.summary.warnings > 0 ? TONE_HEX.amber : TONE_HEX.emerald }}>
              {data.summary.warnings}
            </span>
            <span className="text-[11px] font-medium text-slate-600">Warnings</span>
          </div>
        </div>
      </div>
    </section>
  );
}
