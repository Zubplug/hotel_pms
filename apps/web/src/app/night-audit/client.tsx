'use client';

import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useProperty } from '@/components/PropertyProvider';
import { NightAuditData } from '@/types/night-audit';
import {
  executeAndPollNightAudit,
  type NightAuditExecutionPhase,
  type NightAuditExecutionResult,
} from '@/lib/night-audit-execution';
import {
  Loader2, MoonStar, XCircle, AlertTriangle, CheckCircle2, Hotel,
} from 'lucide-react';

import { NightAuditOverview } from '@/components/night-audit/dashboard/night-audit-overview';
import { AuditWizard } from '@/components/night-audit/audit-wizard';
import { AuditSuccessModal } from '@/components/night-audit/audit-success-modal';
import { AuditFailureModal } from '@/components/night-audit/audit-failure-modal';

function CenteredShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center bg-[#f6f7f9] p-6">
      {children}
    </div>
  );
}

function Spinner({ label }: { label: string }) {
  return (
    <CenteredShell>
      <div className="flex flex-col items-center gap-4">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-200 bg-white shadow-xs">
          <MoonStar className="h-5 w-5 text-indigo-600" />
        </span>
        <div className="flex items-center gap-2 text-sm font-medium text-slate-600">
          <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
          {label}
        </div>
      </div>
    </CenteredShell>
  );
}

function AlertStrip({
  variant, icon: Icon, message, action,
}: {
  variant: 'error' | 'success' | 'warning';
  icon: React.ElementType;
  message: string;
  action?: React.ReactNode;
}) {
  const styles = {
    error:   'border-rose-200 bg-rose-50 text-rose-800',
    success: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    warning: 'border-amber-200 bg-amber-50 text-amber-900',
  }[variant];
  return (
    <div className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-[12.5px] font-medium ${styles}`}>
      <div className="flex items-center gap-2">
        <Icon className="h-4 w-4 shrink-0" />
        <span>{message}</span>
      </div>
      {action}
    </div>
  );
}

async function readApiJson(response: Response, context: string): Promise<any> {
  const raw = await response.text();
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    const contentType = response.headers.get('content-type') || 'unknown content type';
    const preview = raw.replace(/\s+/g, ' ').trim().slice(0, 120);
    throw new Error(
      `${context} returned an invalid response (HTTP ${response.status}, ${contentType}).` +
      (preview ? ` ${preview}` : ' Please retry.')
    );
  }
}

export default function NightAuditDashboard({ managerMode = false }: { managerMode?: boolean }) {
  const { propertyId, isLoading: propertyLoading } = useProperty();
  const [data, setData] = useState<NightAuditData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);

  const [wizardOpen, setWizardOpen] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [executionPhase, setExecutionPhase] = useState<NightAuditExecutionPhase | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [successResult, setSuccessResult] = useState<NightAuditExecutionResult | null>(null);
  const [successBusinessDate, setSuccessBusinessDate] = useState<string | null>(null);
  const [failureMessage, setFailureMessage] = useState<string | null>(null);
  const [backgroundRunning, setBackgroundRunning] = useState(false);
  const executionAbortRef = useRef<AbortController | null>(null);

  const load = useCallback(async (quiet = false) => {
    if (!propertyId) return;
    quiet ? setRefreshing(true) : setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/night-audit/status?propertyId=${propertyId}`, { cache: 'no-store' });
      const json = await readApiJson(res, 'Night Audit status service');
      if (!res.ok) throw new Error(json.error?.message || 'Unable to load audit status');
      setData(json.data);
      if (backgroundRunning && !json.data.activeAudit) setBackgroundRunning(false);
      setLastRefresh(new Date());

      const blockers = [
        ...(json.data.system?.openPosSessions || []),
        ...(json.data.system?.openFrontdeskSessions || []),
        ...(json.data.system?.financialSyncConflicts || []),
        ...(json.data.financial?.unverifiedComplimentary || []),
        ...(json.data.financial?.pendingCheckInBypasses || []),
        ...(json.data.cash?.unverifiedTransactions || []),
      ].length + Number(json.data.financial?.eventHall?.blockers || 0);
      const warnings = (json.data.cash?.cashHandovers || []).length + (json.data.operational?.arrivals || []).length;
      window.dispatchEvent(new CustomEvent('night-audit:queue-counts', {
        detail: {
          '/night-audit': blockers + warnings,
          '/night-audit/ar-ledger': (json.data.financial?.highBalances || []).length,
        },
      }));

      if (json.data.auditState === 'OVERDUE' && json.data.canStartAudit && !quiet && !managerMode) {
        setWizardOpen(true);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [propertyId, managerMode, backgroundRunning]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (executing || (!data?.activeAudit && !backgroundRunning)) return;
    const timer = window.setInterval(() => { void load(true); }, 30000);
    return () => window.clearInterval(timer);
  }, [executing, data?.activeAudit, backgroundRunning, load]);
  useEffect(() => {
    const refresh = () => void load(true);
    window.addEventListener('night-audit:refresh', refresh);
    return () => window.removeEventListener('night-audit:refresh', refresh);
  }, [load]);
  useEffect(() => () => {
    executionAbortRef.current?.abort();
  }, []);

  const execute = async () => {
    if (!propertyId) return;
    executionAbortRef.current?.abort();
    const controller = new AbortController();
    executionAbortRef.current = controller;

    const closedDate = data?.businessDate;
    setExecuting(true);
    setExecutionPhase('STARTING');
    setError(null);
    setMessage(null);
    setFailureMessage(null);
    try {
      const result = await executeAndPollNightAudit({
        propertyId,
        expectedBusinessDate: closedDate,
        signal: controller.signal,
        onPhaseChange: setExecutionPhase,
      });
      setBackgroundRunning(false);
      await load(true);
      setWizardOpen(false);
      setSuccessBusinessDate(result.businessDate || closedDate || null);
      setSuccessResult(result);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      const errMessage = err instanceof Error ? err.message : 'The Night Audit could not be completed.';
      setBackgroundRunning(false);
      await load(true);
      setWizardOpen(false);
      setError(errMessage);
      setFailureMessage(errMessage);
    } finally {
      if (executionAbortRef.current === controller) {
        executionAbortRef.current = null;
      }
      setExecuting(false);
      setExecutionPhase(null);
    }
  };

  if (propertyLoading) return <Spinner label="Loading workspace…" />;
  if (!propertyId) return (
    <CenteredShell>
      <div className="flex flex-col items-center gap-4 text-center px-6">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-slate-200 bg-white shadow-xs">
          <Hotel className="h-6 w-6 text-indigo-600" />
        </span>
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Select a Property</h2>
          <p className="mt-1 max-w-[280px] text-sm text-slate-500">
            Choose a property from the selector above to open the night audit workspace.
          </p>
        </div>
      </div>
    </CenteredShell>
  );
  if (loading || !data) return <Spinner label="Loading audit status…" />;

  return (
    <div className="min-h-full bg-[#f6f7f9] px-4 py-5 sm:px-6 pb-12">
      <div className="mx-auto max-w-[1600px] space-y-4">
        {(data.auditState === 'FAILED' || data.auditState === 'COMPLETED_WITH_EXCEPTIONS' || error || message) && (
          <div className="space-y-2">
            {data.auditState === 'FAILED' && (
              <AlertStrip
                variant="error"
                icon={AlertTriangle}
                message="Last audit failed — review the audit log and retry."
                action={
                  <button
                    type="button"
                    onClick={() => load(true)}
                    className="shrink-0 rounded-lg border border-rose-300 bg-white px-3 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                  >
                    Retry
                  </button>
                }
              />
            )}
            {data.auditState === 'COMPLETED_WITH_EXCEPTIONS' && !error && (
              <AlertStrip variant="warning" icon={AlertTriangle} message="Audit closed with exceptions — review the reconciliation before handover." />
            )}
            {error && <AlertStrip variant="error" icon={XCircle} message={error} />}
            {message && <AlertStrip variant="success" icon={CheckCircle2} message={message} />}
          </div>
        )}

        <NightAuditOverview
          data={data}
          managerMode={managerMode}
          onOpenWizard={() => { if (data.canStartAudit || data.canResumeAudit) setWizardOpen(true); }}
        />

        <div className="flex items-center justify-between border-t border-slate-200 pt-3 text-[11px] text-slate-500">
          <span>
            {refreshing ? 'Refreshing status…' : lastRefresh
              ? `Refreshed at ${lastRefresh.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
              : 'Awaiting first load'}
            {error && <span className="ml-2 text-rose-600">· refresh failed, data may be stale</span>}
          </span>
          <button
            type="button"
            onClick={() => void load(true)}
            disabled={refreshing}
            className="font-medium text-indigo-700 hover:text-indigo-800 disabled:opacity-50"
          >
            Refresh
          </button>
        </div>
      </div>

      {!managerMode && (
        <AuditWizard
          open={wizardOpen}
          onOpenChange={setWizardOpen}
          data={data}
          onExecute={execute}
          executing={executing}
          executionPhase={executionPhase}
          onRefresh={() => load(true)}
        />
      )}
      <AuditSuccessModal
        open={!!successResult}
        onOpenChange={(open) => {
          if (!open) {
            setSuccessResult(null);
            setSuccessBusinessDate(null);
          }
        }}
        result={successResult}
        businessDate={successBusinessDate || data.businessDate}
      />
      <AuditFailureModal
        open={!!failureMessage}
        onOpenChange={(open) => !open && setFailureMessage(null)}
        message={failureMessage || ''}
        onRetry={() => {
          setFailureMessage(null);
          setWizardOpen(true);
          void execute();
        }}
      />
    </div>
  );
}
