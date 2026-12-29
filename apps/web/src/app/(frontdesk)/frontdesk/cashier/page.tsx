'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useProperty } from '@/components/PropertyProvider';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { AmountInput } from '@/components/ui/amount-input';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import {
  AlertTriangle,
  ArrowRightLeft,
  Banknote,
  Check,
  CheckCircle2,
  ChevronDown,
  FileText,
  Loader2,
  LockKeyhole,
  PlayCircle,
  Printer,
  ShieldCheck,
  WalletCards,
} from 'lucide-react';
import { useLogout } from '@/hooks/useLogout';
import { formatRoomNumber } from '@/lib/format-room';
import {
  FrontDeskHeroHeader,
  FrontDeskMetricTile,
  FrontDeskPanel,
  FrontDeskStatusBadge,
} from '@/components/frontdesk/frontdesk-ui';
import {
  FRONTDESK_DIALOG_CLASS,
  FRONTDESK_INPUT_CLASS,
  FrontDeskModalCallout,
  FrontDeskModalHeader,
} from '@/components/frontdesk/frontdesk-modal-shell';
import { cn } from '@/lib/utils';

type FrontdeskSession = {
  id: string;
  shiftReference: string;
  status: string;
  controlStatus?: string;
  openingFloat: number;
  systemExpectedCash: number;
  cashAccount?: { id: string; name: string };
};

type CashAccount = { id: string; name: string; type: string; balance: number };

type ShiftRow = {
  date: string;
  kind: string;
  category?: string;
  amount: number;
  method?: string;
  description?: string;
  reference?: string;
  guest?: string;
  room?: string;
  rooms?: string[];
  confirmationNumber?: string;
  type?: string;
  source?: string;
  roomNumber?: string;
  guestName?: string;
};

type DailyReportCheckIn = {
  confirmationNumber?: string;
  roomNumber?: string;
  guestName?: string;
  grossAmount?: number;
  discountAmount?: number;
  netAmount?: number;
};

type DailyReportData = {
  property?: ShiftSummary['property'];
  startDate?: string;
  checkIns?: DailyReportCheckIn[];
  paymentSummary?: Array<{ method: string; count: number; amount: number }>;
  rows?: ShiftRow[];
  totals?: { sessions?: number; net?: number };
};

type ShiftSummary = {
  property?: {
    name?: string;
    address?: string;
    city?: string;
    state?: string;
    phone?: string;
    email?: string;
    baseCurrency?: string;
  } | null;
  session: {
    shiftReference: string;
    status: string;
    staffName: string;
    till: string;
    businessDate?: string;
    openingFloat: number;
    expectedCash: number;
    declaredCash?: number | null;
    variance?: number | null;
    openedAt: string;
    closedAt?: string | null;
  };
  payments: {
    count: number;
    cash: number;
    card: number;
    bankTransfer: number;
    other: number;
    total: number;
  };
  charges: { count: number; room: number; laundry: number; other: number; total: number };
  cash: {
    openingFloat: number;
    cashIn: number;
    cashDrops: number;
    paidOuts: number;
    transfersOut: number;
    refunds: number;
    expected: number;
    declared?: number | null;
    variance?: number | null;
  };
  exceptions: { pendingSync: number; failedSync: number; pendingArrivals?: number; pendingDepartures?: number };
  rows: ShiftRow[];
};

const money = (value: unknown) =>
  `₦${Number(value || 0).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const dateTime = (value?: string | null) => (value ? new Date(value).toLocaleString() : '—');
const businessDateLabel = (value?: string | null) =>
  value
    ? new Date(value).toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : 'Current business date';

const formatRooms = (value: unknown) =>
  String(value ?? '')
    .split(',')
    .map((room) => formatRoomNumber(room.trim()))
    .filter(Boolean)
    .join(', ');

const compactReference = (value: unknown) => {
  const reference = String(value ?? '').trim();
  if (!reference) return '—';
  return reference.length > 18 ? `${reference.slice(0, 8)}…${reference.slice(-6)}` : reference;
};

const transactionLocation = (row: { category?: string; room?: string; rooms?: string[] }) =>
  row.category === 'CITY_LEDGER'
    ? 'City Ledger'
    : row.category === 'EVENT_INVOICE'
    ? 'Event Invoice'
    : formatRooms(row.room || row.rooms?.join(', ')) || '—';

export default function FrontdeskCashierPage() {
  const { propertyId } = useProperty();
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const logout = useLogout();
  const [accounts, setAccounts] = useState<CashAccount[]>([]);
  const [current, setCurrent] = useState<FrontdeskSession | null>(null);
  const [summary, setSummary] = useState<ShiftSummary | null>(null);
  const [accountId, setAccountId] = useState('');
  const [declaredCash, setDeclaredCash] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [operationsBlocker, setOperationsBlocker] = useState<string | null>(null);
  const [showCloseConfirm, setShowCloseConfirm] = useState(false);
  const [showOpenSuccess, setShowOpenSuccess] = useState(false);
  const [showCloseSuccess, setShowCloseSuccess] = useState(false);
  const [showHandoverSuccess, setShowHandoverSuccess] = useState(false);
  const [dailyReport, setDailyReport] = useState<DailyReportData | null>(null);
  const [showDailyReport, setShowDailyReport] = useState(false);
  const [showShiftReport, setShowShiftReport] = useState(false);
  const [printTarget, setPrintTarget] = useState<'daily' | 'shift' | null>(null);

  const effectiveControlStatus =
    current?.controlStatus || (current?.status === 'CLOSED' ? 'SUBMITTED' : current?.status || '');
  const canSubmitShift = effectiveControlStatus === 'OPEN' || effectiveControlStatus === 'RETURNED';

  const load = async () => {
    if (!propertyId) return;
    setLoading(true);
    const [accountData, sessionData] = isDesktopMode
      ? await Promise.all([
          provider.frontdesk.listCashAccounts(propertyId),
          provider.frontdesk.getSession(propertyId),
        ])
      : await Promise.all([
          fetch(`/api/v1/frontdesk/cash-accounts?propertyId=${propertyId}`).then((r) => r.json()),
          fetch(`/api/v1/frontdesk/sessions?propertyId=${propertyId}`).then((r) => r.json()),
        ]);

    const nextAccounts = (accountData.data || []) as CashAccount[];
    const sessionRows = Array.isArray(sessionData.data?.sessions)
      ? (sessionData.data.sessions as FrontdeskSession[])
      : [];
    const isLiveSession = (session: FrontdeskSession) =>
      session.status === 'OPEN' ||
      session.status === 'CLOSING' ||
      session.controlStatus === 'OPEN' ||
      session.controlStatus === 'RETURNED';
    const rawNextSession = (sessionRows.find(isLiveSession) ||
      sessionRows[0] ||
      sessionData.data?.session ||
      null) as FrontdeskSession | null;

    const isConcluded =
      rawNextSession &&
      (rawNextSession.status === 'RECONCILED' ||
        [
          'HANDED_OVER',
          'HANDOVER_PENDING',
          'DEPOSIT_PENDING',
          'DEPOSITED',
          'RECONCILED',
        ].includes(rawNextSession.controlStatus || ''));
    const nextSession = isConcluded ? null : rawNextSession;

    setAccounts(nextAccounts);
    setAccountId((value) => value || nextAccounts[0]?.id || '');
    setCurrent(nextSession);

    if (nextSession && provider.frontdesk.getSessionSummary) {
      const summaryData = await provider.frontdesk.getSessionSummary(nextSession.id);
      const fetchedSummary = (summaryData.data || null) as ShiftSummary | null;
      setSummary(
        fetchedSummary
          ? {
              ...fetchedSummary,
              rows: Array.isArray(fetchedSummary.rows) ? fetchedSummary.rows : [],
            }
          : null
      );
      if (fetchedSummary && fetchedSummary.cash.expected === 0) {
        setDeclaredCash('0');
      }
    } else {
      setSummary(null);
    }
    setLoading(false);
  };

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(async () => {
      if (!cancelled) await load();
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propertyId, isDesktopMode, provider.frontdesk]);

  const run = async (operation: () => Promise<unknown>) => {
    setBusy(true);
    setMessage('');
    try {
      const result = await operation();
      if (result && typeof result === 'object' && 'error' in result && result.error) {
        const error = result.error;
        throw new Error(typeof error === 'string' ? error : JSON.stringify(error));
      }
      setMessage('Operation completed successfully.');
      await load();
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : 'Operation failed';
      let displayMessage = rawMessage;
      try {
        const parsed = JSON.parse(rawMessage) as {
          error?: { code?: string; message?: string };
          message?: string;
        };
        displayMessage = parsed?.error?.message || parsed?.message || rawMessage;
        if (parsed?.error?.code === 'FRONTDESK_OPERATIONS_PENDING') {
          setOperationsBlocker(displayMessage);
          setMessage('');
          return;
        }
      } catch {
        // Desktop mode returns plain string message
      }
      if (/pending arrival|pending departure/i.test(displayMessage)) {
        setOperationsBlocker(displayMessage);
        setMessage('');
      } else {
        setMessage(displayMessage);
      }
    } finally {
      setBusy(false);
    }
  };

  const isCashlessSummary = (() => {
    if (!summary) return false;
    if (typeof (summary.cash as any)?.isCashlessShift === 'boolean') {
      return (summary.cash as any).isCashlessShift;
    }
    const touched =
      Boolean((summary.cash as any)?.cashTouched) ||
      Number(summary.cash?.openingFloat || 0) > 0 ||
      Number(summary.payments?.cash || 0) > 0 ||
      Number((summary.payments as any)?.cashCount || 0) > 0 ||
      Number(summary.cash?.cashIn || 0) > 0 ||
      Number(summary.cash?.cashDrops || 0) > 0 ||
      Number(summary.cash?.paidOuts || 0) > 0 ||
      Number(summary.cash?.transfersOut || 0) > 0 ||
      Number(summary.cash?.refunds || 0) > 0;
    return !touched && Math.abs(Number(summary.cash?.expected || 0)) < 0.005;
  })();

  const closeSession = () =>
    run(async () => {
      if (!summary) {
        throw new Error('Shift summary has not loaded yet. Please refresh before closing this shift.');
      }
      const normalizedDeclaredCash = declaredCash.trim();
      const cashlessShift = isCashlessSummary;
      if (!normalizedDeclaredCash && !cashlessShift) {
        throw new Error('Count and enter the physical cash in your drawer before submitting. Enter 0 if the drawer is empty.');
      }
      const parsedDeclaredCash = cashlessShift && !normalizedDeclaredCash ? 0 : Number(normalizedDeclaredCash);
      if (!Number.isFinite(parsedDeclaredCash) || parsedDeclaredCash < 0) {
        throw new Error('Enter a valid non-negative cash amount.');
      }
      const result = await (isDesktopMode
        ? provider.frontdesk.closeSession(current!.id, parsedDeclaredCash)
        : fetch(`/api/v1/frontdesk/sessions/${current!.id}/close`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ declaredCash: parsedDeclaredCash }),
          }).then((response) => response.json()));
      if (result && typeof result === 'object' && 'error' in result && result.error) {
        throw new Error(
          typeof result.error === 'string' ? result.error : JSON.stringify(result.error)
        );
      }
      setShowCloseConfirm(false);
      setShowCloseSuccess(true);
      return result;
    });

  const openSession = () =>
    run(async () => {
      const result = await (isDesktopMode
        ? provider.frontdesk.openSession({ propertyId, cashAccountId: accountId, openingFloat: 0 })
        : fetch('/api/v1/frontdesk/sessions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ propertyId, cashAccountId: accountId, openingFloat: 0 }),
          }).then((response) => response.json()));
      if (result && typeof result === 'object' && 'error' in result && result.error) {
        throw new Error(
          typeof result.error === 'string' ? result.error : JSON.stringify(result.error)
        );
      }
      setShowOpenSuccess(true);
      return result;
    });

  const initiateHandover = () =>
    run(async () => {
      if (!propertyId || !current?.id) return;
      if (!provider.frontdesk.initiateHandover) {
        throw new Error('Cash handover is unavailable in this client.');
      }
      const result = await provider.frontdesk.initiateHandover(propertyId, [current.id]);
      if (result?.error) {
        throw new Error(
          typeof result.error === 'string' ? result.error : JSON.stringify(result.error)
        );
      }
      setMessage('Handover initiated successfully. Deliver physical cash to General Cashier.');
      setShowHandoverSuccess(true);
      return true;
    });

  const printA4Report = (target: 'daily' | 'shift') => {
    if ((target === 'daily' && !dailyReport) || (target === 'shift' && !summary)) return;
    setPrintTarget(target);
    if (target === 'daily') setShowDailyReport(false);
    setTimeout(() => window.print(), 120);
  };

  const varianceTone = useMemo(() => {
    const variance = Number(summary?.cash.variance ?? 0);
    return variance === 0 ? 'text-emerald-300' : variance > 0 ? 'text-cyan-300' : 'text-rose-300';
  }, [summary]);

  const declaredCashReady = declaredCash.trim() !== ''
    && Number.isFinite(Number(declaredCash))
    && Number(declaredCash) >= 0;

  const shiftReadiness = useMemo(() => {
    if (!summary) {
      return { blockers: 0, warnings: 0, checks: [] as Array<{ label: string; detail: string; tone: 'ok' | 'warning' | 'blocked' }> };
    }
    const checks: Array<{ label: string; detail: string; tone: 'ok' | 'warning' | 'blocked' }> = [];
    const failedSync = Number(summary.exceptions.failedSync || 0);
    const pendingSync = Number(summary.exceptions.pendingSync || 0);
    const cashDeclared = Number(summary.cash.expected || 0) === 0 || declaredCash.trim() !== '';
    const variance = summary.cash.variance == null ? null : Number(summary.cash.variance);

    checks.push(failedSync > 0
      ? { label: 'Failed synchronization', detail: `${failedSync} local event${failedSync === 1 ? '' : 's'} require resolution`, tone: 'blocked' }
      : { label: 'Synchronization health', detail: pendingSync > 0 ? `${pendingSync} event${pendingSync === 1 ? '' : 's'} queued locally` : 'No failed events in this shift', tone: pendingSync > 0 ? 'warning' : 'ok' });
    const pendingArrivals = Number(summary.exceptions.pendingArrivals || 0);
    const pendingDepartures = Number(summary.exceptions.pendingDepartures || 0);
    const pendingOperations = pendingArrivals + pendingDepartures;
    checks.push(pendingOperations > 0
      ? { label: 'Front Desk operations', detail: `${pendingArrivals ? `${pendingArrivals} pending arrival${pendingArrivals === 1 ? '' : 's'}` : ''}${pendingArrivals && pendingDepartures ? ' and ' : ''}${pendingDepartures ? `${pendingDepartures} pending departure${pendingDepartures === 1 ? '' : 's'}` : ''} require resolution`, tone: 'blocked' }
      : { label: 'Front Desk operations', detail: "Today's arrivals and departures are resolved", tone: 'ok' });
    checks.push(cashDeclared
      ? { label: 'Physical cash count', detail: `Declared ${money(Number(declaredCash))}`, tone: 'ok' }
      : { label: 'Physical cash count', detail: 'Enter the amount counted in the till before submission', tone: 'blocked' });
    checks.push(variance == null
      ? { label: 'Cash reconciliation', detail: 'Complete the physical count to calculate variance', tone: 'warning' }
      : variance === 0
      ? { label: 'Cash reconciliation', detail: 'Declared cash matches expected cash', tone: 'ok' }
      : { label: 'Cash reconciliation', detail: `${variance > 0 ? 'Overage' : 'Shortage'} of ${money(Math.abs(variance))} will be recorded for review`, tone: 'warning' });
    checks.push(canSubmitShift
      ? { label: 'Shift control state', detail: effectiveControlStatus === 'RETURNED' ? 'Returned shift can be corrected and resubmitted' : 'Shift is open for submission', tone: 'ok' }
      : { label: 'Shift control state', detail: 'This shift is already submitted or under financial control', tone: 'blocked' });

    return {
      checks,
      blockers: checks.filter((check) => check.tone === 'blocked').length,
      warnings: checks.filter((check) => check.tone === 'warning').length,
    };
  }, [canSubmitShift, declaredCash, effectiveControlStatus, summary]);

  if (loading) {
    return (
      <div className="flex min-h-[75vh] items-center justify-center bg-[#09090B]">
        <div className="flex flex-col items-center gap-3 text-zinc-400">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#E5C17B]/30 bg-[#E5C17B]/12 text-[#E5C17B]">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
          <span className="text-xs font-semibold uppercase tracking-[0.14em]">
            Preparing cashier shift workspace…
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-full bg-[#09090B] text-[#F8F6F0]">
      {/* Hidden A4 printable sheet */}
      {dailyReport && (
        <div
          id="frontdesk-a4-report"
          className="frontdesk-a4-paper hidden bg-white text-slate-900 print:block"
        >
          <div className="border-b-2 border-slate-900 pb-5">
            <p className="text-xs font-bold uppercase tracking-[.22em] text-indigo-700">
              {dailyReport.property?.name || 'LodgeCore Front Desk'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {dailyReport.property?.address || ''}
              {dailyReport.property?.city ? ` · ${dailyReport.property.city}` : ''}
              {dailyReport.property?.phone ? ` · ${dailyReport.property.phone}` : ''}
            </p>
            <h1 className="mt-3 text-3xl font-bold">Front Desk Daily Control Sheet</h1>
            <p className="mt-2 text-sm text-slate-500">
              Business date:{' '}
              {dailyReport.startDate ||
                summary?.session?.businessDate ||
                new Date().toISOString().slice(0, 10)}{' '}
              · Prepared by Front Desk
            </p>
          </div>
          <div className="mt-6 grid grid-cols-3 gap-3">
            <div className="rounded-lg border p-4">
              <p className="text-xs uppercase text-slate-500">Check-ins</p>
              <p className="mt-2 text-xl font-bold">{dailyReport.checkIns?.length || 0}</p>
            </div>
            <div className="rounded-lg border p-4">
              <p className="text-xs uppercase text-slate-500">Gross room charges</p>
              <p className="mt-2 text-xl font-bold">
                {money(
                  (dailyReport.checkIns || []).reduce(
                    (sum, item) => sum + Number(item.grossAmount || 0),
                    0
                  )
                )}
              </p>
            </div>
            <div className="rounded-lg border p-4">
              <p className="text-xs uppercase text-slate-500">Discounts</p>
              <p className="mt-2 text-xl font-bold">
                -
                {money(
                  (dailyReport.checkIns || []).reduce(
                    (sum, item) => sum + Number(item.discountAmount || 0),
                    0
                  )
                )}
              </p>
            </div>
          </div>
          <h2 className="mt-8 border-b pb-2 text-lg font-bold">
            Today&apos;s Check-ins and Room Charges
          </h2>
          <table className="mt-3 w-full border-collapse text-sm">
            <thead>
              <tr className="border-b-2 border-slate-800 text-left">
                <th className="py-2">Room</th>
                <th className="py-2">Guest</th>
                <th className="py-2">Confirmation</th>
                <th className="py-2 text-right">Gross</th>
                <th className="py-2 text-right">Discount</th>
                <th className="py-2 text-right">Net</th>
              </tr>
            </thead>
            <tbody>
              {(dailyReport.checkIns || []).map((item) => (
                <tr key={`print-${item.confirmationNumber}-${item.roomNumber}`} className="border-b">
                  <td className="py-2">{formatRooms(item.roomNumber) || '—'}</td>
                  <td className="py-2">{item.guestName}</td>
                  <td className="py-2">{item.confirmationNumber || '—'}</td>
                  <td className="py-2 text-right">{money(item.grossAmount)}</td>
                  <td className="py-2 text-right">
                    {item.discountAmount ? `-${money(item.discountAmount)}` : '—'}
                  </td>
                  <td className="py-2 text-right font-semibold">{money(item.netAmount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-8 grid grid-cols-2 gap-8">
            <div>
              <h2 className="border-b pb-2 text-lg font-bold">Payment Type Summary</h2>
              <div className="mt-3 space-y-2">
                {(dailyReport.paymentSummary || []).map((item) => (
                  <SummaryRow
                    key={`print-payment-${item.method}`}
                    label={`${item.method} (${item.count})`}
                    value={money(item.amount)}
                  />
                ))}
              </div>
            </div>
            <div>
              <h2 className="border-b pb-2 text-lg font-bold">Report Control</h2>
              <div className="mt-3 space-y-2">
                <SummaryRow label="Sessions" value={String(dailyReport.totals?.sessions || 0)} />
                <SummaryRow label="Report rows" value={String(dailyReport.rows?.length || 0)} />
                <SummaryRow label="Net movement" value={money(dailyReport.totals?.net || 0)} strong />
              </div>
            </div>
          </div>
          <h2 className="mt-8 border-b pb-2 text-lg font-bold">Folio Payments</h2>
          <table className="mt-3 w-full border-collapse text-sm">
            <thead>
              <tr className="border-b-2 border-slate-800 text-left">
                <th className="py-2">Room</th>
                <th className="py-2">Guest Name</th>
                <th className="py-2 text-right">Amount / Deposit</th>
                <th className="py-2">Method</th>
              </tr>
            </thead>
            <tbody>
              {(dailyReport.rows || [])
                .filter((row) => row.kind === 'PAYMENT')
                .map((row, index) => (
                  <tr key={`daily-folio-payment-${row.date}-${index}`} className="border-b">
                    <td className="py-2">
                      {formatRooms(row.roomNumber || row.room || row.rooms?.join(', ')) || '—'}
                    </td>
                    <td className="py-2">{row.guestName || row.guest || '—'}</td>
                    <td className="py-2 text-right font-semibold">{money(row.amount)}</td>
                    <td className="py-2">{row.method || 'Payment'}</td>
                  </tr>
                ))}
              <tr className="bg-slate-50">
                <td colSpan={2} className="px-2 py-3 text-right font-bold">
                  Total Folio Payments
                </td>
                <td className="px-2 py-3 text-right font-bold">
                  {money(
                    (dailyReport.rows || [])
                      .filter((row) => row.kind === 'PAYMENT')
                      .reduce((sum, row) => sum + Number(row.amount || 0), 0)
                  )}
                </td>
                <td />
              </tr>
            </tbody>
          </table>
          <div className="mt-14 grid grid-cols-3 gap-8 text-xs text-slate-500">
            <div className="border-t pt-2">Front Desk signature</div>
            <div className="border-t pt-2">Auditor signature</div>
            <div className="border-t pt-2">General Cashier signature</div>
          </div>
          <p className="mt-10 text-center text-[10px] text-slate-400">
            Generated from the terminal&apos;s offline transaction ledger ·{' '}
            {new Date().toLocaleString()}
          </p>
        </div>
      )}

      <style jsx global>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 0;
          }
          html,
          body,
          body > *,
          [data-slot='dialog-content'] {
            height: auto !important;
            min-height: 0 !important;
            max-height: none !important;
            overflow: visible !important;
          }
          body * {
            visibility: hidden !important;
          }
          #frontdesk-${printTarget || 'shift'}-a4-report,
          #frontdesk-${printTarget || 'shift'}-a4-report * {
            visibility: visible !important;
          }
          #frontdesk-${printTarget || 'shift'}-a4-report {
            display: block !important;
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            box-sizing: border-box !important;
            width: 210mm !important;
            min-width: 210mm !important;
            height: auto !important;
            min-height: 297mm !important;
            padding: 12mm !important;
            background: #fff !important;
            color: #0f172a !important;
            box-shadow: none !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          #frontdesk-${printTarget || 'shift'}-a4-report table {
            page-break-inside: auto;
          }
          #frontdesk-${printTarget || 'shift'}-a4-report thead {
            display: table-header-group;
          }
          #frontdesk-${printTarget || 'shift'}-a4-report tr {
            break-inside: avoid;
            page-break-inside: avoid;
          }
        }
        .frontdesk-a4-paper {
          font-family: Arial, Helvetica, sans-serif;
          font-size: 10.5pt;
          line-height: 1.4;
          letter-spacing: 0.005em;
        }
        .frontdesk-a4-paper table {
          font-variant-numeric: tabular-nums;
        }
        .frontdesk-a4-paper th {
          font-size: 8.5pt;
          letter-spacing: 0.06em;
          text-transform: uppercase;
        }
      `}</style>

      {/* Print Preview Modal (A4 Sheet) */}
      <Dialog open={showShiftReport} onOpenChange={setShowShiftReport}>
        <DialogContent
          showCloseButton={false}
          className={cn(
            FRONTDESK_DIALOG_CLASS,
            'flex h-[95vh] w-[96vw] max-w-[1200px] flex-col sm:max-w-[1200px]'
          )}
        >
          <div className="flex shrink-0 items-center justify-between border-b border-white/[0.08] bg-[#0b1120] px-6 py-4">
            <div>
              <DialogTitle className="text-base font-bold text-white">
                Print Preview · A4 Control Sheet
              </DialogTitle>
              <DialogDescription className="mt-0.5 text-xs text-slate-400">
                Front Office Deposit Control Sheet (210mm × 297mm)
              </DialogDescription>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setShowShiftReport(false)}
                className="inline-flex h-9 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-300 hover:bg-white/[0.09]"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => printA4Report('shift')}
                disabled={!summary}
                className="inline-flex h-9 items-center justify-center gap-2 rounded-xl bg-[#E5C17B] px-4 text-xs font-bold text-[#09090B] shadow-[0_8px_20px_rgba(229,193,123,0.28)] hover:bg-[#F3DDA8] disabled:opacity-50"
              >
                <Printer className="h-4 w-4" />
                Print A4
              </button>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-auto bg-[#090e1a] p-4 sm:p-8">
            {summary && (
              <div
                id="frontdesk-shift-a4-report"
                className="frontdesk-a4-paper mx-auto box-border min-h-[297mm] w-[210mm] min-w-[210mm] shrink-0 bg-white p-[12mm] text-slate-900 shadow-2xl print:h-auto print:min-h-[270mm] print:w-full print:min-w-0 print:p-0 print:shadow-none"
              >
                <ControlSheetHeader
                  property={summary.property}
                  title="Front Office Deposit Control Sheet"
                  subtitle={`Business date: ${businessDateLabel(
                    summary.session.businessDate
                  )} · Prepared from the cashier shift ledger`}
                  reference={summary.session.shiftReference}
                  status={effectiveControlStatus}
                />
                <div className="mt-6 grid grid-cols-4 gap-3">
                  <div className="rounded-lg border p-3">
                    <p className="text-[10px] uppercase text-slate-500">Cashier</p>
                    <p className="mt-1 font-bold">{summary.session.staffName}</p>
                  </div>
                  <div className="rounded-lg border p-3">
                    <p className="text-[10px] uppercase text-slate-500">Till</p>
                    <p className="mt-1 font-bold">{summary.session.till}</p>
                  </div>
                  <div className="rounded-lg border p-3">
                    <p className="text-[10px] uppercase text-slate-500">Status</p>
                    <p className="mt-1 font-bold">{effectiveControlStatus.replaceAll('_', ' ')}</p>
                  </div>
                  <div className="rounded-lg border p-3">
                    <p className="text-[10px] uppercase text-slate-500">Transactions</p>
                    <p className="mt-1 font-bold">{summary.payments.count}</p>
                  </div>
                </div>
                <div className="mt-7 grid grid-cols-2 gap-8">
                  <div>
                    <h2 className="border-b pb-2 text-lg font-bold">Payment capture</h2>
                    <div className="mt-3 space-y-2">
                      <SummaryRow label="Cash" value={money(summary.payments.cash)} light />
                      <SummaryRow label="Card / POS" value={money(summary.payments.card)} light />
                      <SummaryRow
                        label="Bank transfer"
                        value={money(summary.payments.bankTransfer)}
                        light
                      />
                      <SummaryRow label="Other" value={money(summary.payments.other)} light />
                      <SummaryRow
                        label="Total payments"
                        value={money(summary.payments.total)}
                        strong
                        light
                      />
                    </div>
                  </div>
                  <div>
                    <h2 className="border-b pb-2 text-lg font-bold">Shift analysis</h2>
                    <div className="mt-3 space-y-2">
                      <SummaryRow label="Room charges" value={money(summary.charges.room)} light />
                      <SummaryRow
                        label="Other charges"
                        value={money(summary.charges.laundry + summary.charges.other)}
                        light
                      />
                      <SummaryRow
                        label="Total charges"
                        value={money(summary.charges.total)}
                        strong
                        light
                      />
                      <SummaryRow
                        label="Net movement"
                        value={money(summary.payments.total - summary.charges.total)}
                        strong
                        light
                      />
                    </div>
                  </div>
                </div>
                <h2 className="mt-7 border-b pb-2 text-lg font-bold">Cash reconciliation</h2>
                <div className="mt-3 grid grid-cols-2 gap-x-12 gap-y-2">
                  <SummaryRow label="Opening float" value={money(summary.cash.openingFloat)} light />
                  <SummaryRow label="Cash received" value={money(summary.payments.cash)} light />
                  <SummaryRow label="Cash in" value={money(summary.cash.cashIn)} light />
                  <SummaryRow
                    label="Drops / paid out / refunds"
                    value={money(
                      summary.cash.refunds +
                        summary.cash.cashDrops +
                        summary.cash.paidOuts +
                        summary.cash.transfersOut
                    )}
                    light
                  />
                  <SummaryRow label="Expected cash" value={money(summary.cash.expected)} strong light />
                  <SummaryRow
                    label="Declared cash"
                    value={
                      summary.cash.declared == null ? 'Not declared' : money(summary.cash.declared)
                    }
                    light
                  />
                  <SummaryRow
                    label="Variance"
                    value={
                      summary.cash.variance == null ? 'Not declared' : money(summary.cash.variance)
                    }
                    strong
                    light
                  />
                </div>
                <h2 className="mt-7 border-b pb-2 text-lg font-bold">Folio Payments</h2>
                <table className="mt-3 w-full table-fixed border-collapse text-[10px]">
                  <colgroup>
                    <col className="w-[22%]" />
                    <col className="w-[27%]" />
                    <col className="w-[21%]" />
                    <col className="w-[15%]" />
                    <col className="w-[15%]" />
                  </colgroup>
                  <thead>
                    <tr className="border-b-2 border-slate-800 text-left">
                      <th className="py-2">Room / source</th>
                      <th className="py-2">Guest</th>
                      <th className="py-2">Receipt Ref</th>
                      <th className="py-2">Method</th>
                      <th className="py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.rows
                      .filter((r) => r.kind === 'PAYMENT' || (r.amount > 0 && Boolean(r.method)))
                      .map((row, index) => (
                        <tr key={`shift-print-${row.date}-${index}`} className="border-b border-slate-200">
                          <td className="max-w-0 truncate py-2 font-medium">
                            {transactionLocation(row)}
                          </td>
                          <td className="max-w-0 truncate py-2">{row.guest || '—'}</td>
                          <td
                            className="max-w-0 truncate py-2 font-mono text-[9px]"
                            title={row.reference || undefined}
                          >
                            {compactReference(row.reference)}
                          </td>
                          <td className="max-w-0 truncate py-2">{row.method || 'Payment'}</td>
                          <td className="py-2 text-right font-semibold">{money(row.amount)}</td>
                        </tr>
                      ))}
                    <tr className="bg-slate-50">
                      <td colSpan={4} className="px-2 py-3 text-right text-xs font-bold">
                        Total Payments Collected:
                      </td>
                      <td className="px-2 py-3 text-right text-xs font-bold">
                        {money(
                          summary.rows
                            .filter((r) => r.kind === 'PAYMENT' || (r.amount > 0 && Boolean(r.method)))
                            .reduce((acc, curr) => acc + Number(curr.amount || 0), 0)
                        )}
                      </td>
                    </tr>
                  </tbody>
                </table>
                <div className="mt-12 grid grid-cols-3 gap-8 text-xs text-slate-500">
                  <div className="border-t border-slate-800 pt-2 font-bold text-slate-900">
                    Cashier signature
                  </div>
                  <div className="border-t border-slate-800 pt-2 font-bold text-slate-900">
                    Night Auditor signature
                  </div>
                  <div className="border-t border-slate-800 pt-2 font-bold text-slate-900">
                    General Cashier signature
                  </div>
                </div>
                <p className="mt-8 text-center text-[10px] text-slate-400">
                  Generated from the cashier shift ledger · {new Date().toLocaleString()}
                </p>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Daily End-of-Day Control Sheet Preview */}
      <Dialog open={showDailyReport} onOpenChange={setShowDailyReport}>
        <DialogContent
          showCloseButton={false}
          className={cn(FRONTDESK_DIALOG_CLASS, 'max-h-[92vh] max-w-6xl overflow-y-auto')}
        >
          <FrontDeskModalHeader
            icon={<FileText className="h-5 w-5" />}
            eyebrow="Front Office Finance Control"
            title="End-of-Day Control Sheet"
            subtitle="Review today's room activity, payment capture, and cashier controls prior to handover."
            tone="indigo"
            onClose={() => setShowDailyReport(false)}
          />
          {dailyReport && (
            <div className="space-y-5 px-6 py-6 text-xs">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-4">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Check-ins
                  </p>
                  <p className="mt-1.5 text-2xl font-black text-white tabular-nums">
                    {dailyReport.checkIns?.length || 0}
                  </p>
                </div>
                <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-4">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Gross Room Charges
                  </p>
                  <p className="mt-1.5 text-2xl font-black text-white tabular-nums">
                    {money(
                      (dailyReport.checkIns || []).reduce(
                        (sum, item) => sum + Number(item.grossAmount || 0),
                        0
                      )
                    )}
                  </p>
                </div>
                <div className="rounded-xl border border-amber-400/20 bg-amber-500/[0.08] p-4">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                    Discounts
                  </p>
                  <p className="mt-1.5 text-2xl font-black text-amber-200 tabular-nums">
                    -
                    {money(
                      (dailyReport.checkIns || []).reduce(
                        (sum, item) => sum + Number(item.discountAmount || 0),
                        0
                      )
                    )}
                  </p>
                </div>
              </div>
              {summary && (
                <div className="rounded-xl border border-[#E5C17B]/25 bg-[#E5C17B]/[0.07] p-4">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">Cashier Control Summary</span>
                    <span className="font-mono text-xs text-indigo-200">
                      {summary.session.shiftReference}
                    </span>
                  </div>
                  <div className="mt-3 grid gap-3 sm:grid-cols-3">
                    <SummaryRow label="Expected cash" value={money(summary.cash.expected)} strong />
                    <SummaryRow
                      label="Declared cash"
                      value={
                        summary.cash.declared == null ? 'Not declared' : money(summary.cash.declared)
                      }
                    />
                    <SummaryRow
                      label="Variance"
                      value={
                        summary.cash.variance == null ? 'Not declared' : money(summary.cash.variance)
                      }
                      strong
                      valueClass={varianceTone}
                    />
                  </div>
                </div>
              )}
            </div>
          )}
          <div className="flex items-center justify-end gap-2.5 border-t border-white/[0.08] bg-[#0a101d] px-6 py-4">
            <button
              type="button"
              onClick={() => setShowDailyReport(false)}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-300 hover:bg-white/[0.09]"
            >
              Close
            </button>
            <button
              type="button"
              onClick={() => printA4Report('shift')}
              disabled={!summary}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[#E5C17B] px-4 text-xs font-bold text-[#09090B] hover:bg-[#F3DDA8] disabled:opacity-50"
            >
              <Printer className="h-4 w-4" />
              Print A4 Control Sheet
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Confirm Shift Close Modal */}
      <Dialog open={showCloseConfirm} onOpenChange={(next) => !busy && setShowCloseConfirm(next)}>
        <DialogContent showCloseButton={false} className={cn(FRONTDESK_DIALOG_CLASS, 'sm:max-w-md')}>
          <FrontDeskModalHeader
            icon={<LockKeyhole className="h-5 w-5" />}
            eyebrow="Shift Closure"
            title="Confirm Shift Submission"
            subtitle="Lock till activity and submit physical cash declaration for verification."
            tone="indigo"
            onClose={() => !busy && setShowCloseConfirm(false)}
          />
          <div className="space-y-4 px-6 py-5">
            <div className="space-y-2 rounded-xl border border-white/[0.08] bg-white/[0.03] p-4 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-400">Expected cash</span>
                <span className="font-bold text-white tabular-nums">
                  {money(summary?.cash.expected || 0)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Counted cash</span>
                <span className="font-bold text-white tabular-nums">
                  {money(Number(declaredCash) || 0)}
                </span>
              </div>
              <div className="flex justify-between border-t border-white/[0.07] pt-2">
                <span className="text-slate-400">Variance</span>
                <span
                  className={cn(
                    'font-black tabular-nums',
                    Number(declaredCash) - Number(summary?.cash.expected || 0) === 0
                      ? 'text-emerald-300'
                      : 'text-rose-300'
                  )}
                >
                  {money((Number(declaredCash) || 0) - Number(summary?.cash.expected || 0))}
                </span>
              </div>
            </div>
            <FrontDeskModalCallout tone="warning">
              Submitting locks this Front Desk till until General Cashier reviews the declaration.
            </FrontDeskModalCallout>
          </div>
          <div className="flex items-center justify-end gap-2.5 border-t border-white/[0.08] bg-[#0a101d] px-6 py-4">
            <button
              type="button"
              onClick={() => setShowCloseConfirm(false)}
              disabled={busy}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-300 hover:bg-white/[0.09]"
            >
              Go Back
            </button>
            <button
              type="button"
              onClick={closeSession}
              disabled={busy}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[#E5C17B] px-4 text-xs font-bold text-[#09090B] hover:bg-[#F3DDA8] disabled:opacity-50"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Confirm & Submit
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Operations Blocker Modal */}
      <Dialog
        open={Boolean(operationsBlocker)}
        onOpenChange={(open) => !open && setOperationsBlocker(null)}
      >
        <DialogContent showCloseButton={false} className={cn(FRONTDESK_DIALOG_CLASS, 'sm:max-w-lg')}>
          <FrontDeskModalHeader
            icon={<AlertTriangle className="h-5 w-5" />}
            eyebrow="Pending Operations"
            title="Shift Cannot Be Submitted Yet"
            subtitle="Front Desk arrivals and departures must be resolved prior to closing the till."
            tone="amber"
            onClose={() => setOperationsBlocker(null)}
          />
          <div className="space-y-4 px-6 py-5">
            <FrontDeskModalCallout
              tone="warning"
              icon={<AlertTriangle className="h-4 w-4 text-amber-300" />}
              title="Action Required"
            >
              {operationsBlocker}
            </FrontDeskModalCallout>
            <div className="space-y-1.5 rounded-xl border border-white/[0.08] bg-white/[0.03] p-4 text-xs leading-relaxed text-slate-300">
              <p>• Complete any due departure checkouts from Front Desk.</p>
              <p>• Record late arrivals, no-shows, or cancellations for unseated bookings.</p>
              <p>• Return here to submit your till declaration once cleared.</p>
            </div>
          </div>
          <div className="flex items-center justify-end border-t border-white/[0.08] bg-[#0a101d] px-6 py-4">
            <button
              type="button"
              onClick={() => setOperationsBlocker(null)}
              className="inline-flex h-10 items-center justify-center rounded-xl bg-amber-600 px-5 text-xs font-semibold text-white hover:bg-amber-500"
            >
              Return to Shift
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Shift Submitted Success Modal */}
      <Dialog open={showCloseSuccess} onOpenChange={setShowCloseSuccess}>
        <DialogContent showCloseButton={false} className={cn(FRONTDESK_DIALOG_CLASS, 'sm:max-w-md')}>
          <FrontDeskModalHeader
            icon={<CheckCircle2 className="h-5 w-5" />}
            eyebrow="Shift Submitted"
            title="Front Desk Shift Closed"
            subtitle="Routed to General Cashier & Finance review queue."
            tone="emerald"
            onClose={() => setShowCloseSuccess(false)}
          />
          <div className="space-y-3 px-6 py-5">
            <FrontDeskModalCallout tone="success" icon={<CheckCircle2 className="h-4 w-4 text-emerald-300" />}>
              <div className="flex justify-between">
                <span>Shift reference</span>
                <span className="font-mono font-bold text-white">{current?.shiftReference}</span>
              </div>
              <div className="mt-1 flex justify-between">
                <span>Control status</span>
                <span className="font-semibold text-emerald-200">SUBMITTED — Awaiting review</span>
              </div>
            </FrontDeskModalCallout>
          </div>
          <div className="flex items-center justify-end border-t border-white/[0.08] bg-[#0a101d] px-6 py-4">
            <button
              type="button"
              onClick={() => setShowCloseSuccess(false)}
              className="inline-flex h-10 items-center justify-center rounded-xl bg-emerald-600 px-5 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              Continue
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Shift Opened Success Modal */}
      <Dialog open={showOpenSuccess} onOpenChange={setShowOpenSuccess}>
        <DialogContent showCloseButton={false} className={cn(FRONTDESK_DIALOG_CLASS, 'sm:max-w-md')}>
          <FrontDeskModalHeader
            icon={<CheckCircle2 className="h-5 w-5" />}
            eyebrow="Till Active"
            title="Front Desk Shift Opened"
            subtitle="Your assigned till is ready for collections and check-ins."
            tone="emerald"
            onClose={() => setShowOpenSuccess(false)}
          />
          <div className="px-6 py-5">
            <FrontDeskModalCallout tone="success" icon={<CheckCircle2 className="h-4 w-4 text-emerald-300" />}>
              <div className="flex justify-between">
                <span>Assigned till</span>
                <span className="font-bold text-white">
                  {accounts.find((account) => account.id === accountId)?.name || 'Selected till'}
                </span>
              </div>
              <div className="mt-1 flex justify-between">
                <span>Opening float</span>
                <span className="font-semibold text-white tabular-nums">₦0.00</span>
              </div>
            </FrontDeskModalCallout>
          </div>
          <div className="flex items-center justify-end border-t border-white/[0.08] bg-[#0a101d] px-6 py-4">
            <button
              type="button"
              onClick={() => setShowOpenSuccess(false)}
              className="inline-flex h-10 items-center justify-center rounded-xl bg-emerald-600 px-5 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              Start Operations
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Handover Initiated Success Modal */}
      <Dialog open={showHandoverSuccess} onOpenChange={setShowHandoverSuccess}>
        <DialogContent showCloseButton={false} className={cn(FRONTDESK_DIALOG_CLASS, 'sm:max-w-md')}>
          <FrontDeskModalHeader
            icon={<ArrowRightLeft className="h-5 w-5" />}
            eyebrow="Custody Transfer"
            title="Handover Initiated"
            subtitle="Physical cash custody is queued for General Cashier receipt confirmation."
            tone="emerald"
            onClose={() => setShowHandoverSuccess(false)}
          />
          <div className="px-6 py-5">
            <FrontDeskModalCallout tone="success" icon={<CheckCircle2 className="h-4 w-4 text-emerald-300" />}>
              <div className="flex justify-between">
                <span>Shift reference</span>
                <span className="font-mono font-bold text-white">{current?.shiftReference}</span>
              </div>
              <div className="mt-1 flex justify-between">
                <span>Next status</span>
                <span className="font-semibold text-emerald-200">HANDOVER PENDING</span>
              </div>
            </FrontDeskModalCallout>
          </div>
          <div className="flex items-center justify-end border-t border-white/[0.08] bg-[#0a101d] px-6 py-4">
            <button
              type="button"
              onClick={() => logout()}
              className="inline-flex h-10 items-center justify-center rounded-xl bg-[#E5C17B] px-5 text-xs font-bold text-[#09090B] hover:bg-[#F3DDA8]"
            >
              Sign Out & Hand Over
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <div className="print:hidden">
        <FrontDeskHeroHeader
          eyebrow="Front Desk Operations · Cashier Control"
          title="Cashier Shift Workspace"
          description="Operate your till drawer, track real-time receipts, and close out with a verified cash handover."
          pulseTone={current ? 'emerald' : 'amber'}
          statusBadge={
            <FrontDeskStatusBadge
              status={current ? effectiveControlStatus : 'PENDING'}
              label={current ? effectiveControlStatus.replaceAll('_', ' ') : 'No Active Shift'}
            />
          }
          metaStrip={
            <>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-xs text-slate-300">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-300" />
                Signed accountability trail
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-xs text-slate-300">
                <LockKeyhole className="h-3.5 w-3.5 text-indigo-300" />
                Till control enabled
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-xs text-slate-300">
                <Banknote className="h-3.5 w-3.5 text-amber-300" />
                Offline-ready collections
              </span>
            </>
          }
          actions={
            <button
              type="button"
              onClick={() => setShowShiftReport(true)}
              disabled={busy || !summary}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#E5C17B]/35 bg-[#E5C17B]/12 px-4 text-xs font-semibold text-[#F6DFB0] transition hover:bg-[#E5C17B]/20 disabled:opacity-45"
            >
              <Printer className="h-4 w-4" />
              Print A4 Control Sheet
            </button>
          }
        />

        <div className="mx-auto max-w-[1520px] space-y-6 px-4 py-6 sm:px-8 sm:py-8">
          {message && (
            <div className="flex items-center gap-2.5 rounded-xl border border-[#E5C17B]/25 bg-[#E5C17B]/10 px-4 py-3 text-xs font-medium text-[#F6DFB0]">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#E5C17B]" />
              <span>{message}</span>
            </div>
          )}

          {!current ? (
            <div className="overflow-hidden rounded-3xl border border-white/[0.08] bg-[#111216] shadow-[inset_0_1px_0_rgba(255,255,255,0.03),0_24px_70px_rgba(0,0,0,0.65)]">
              <div className="grid lg:grid-cols-[0.85fr_1.15fr]">
                <div className="relative overflow-hidden border-b border-white/[0.08] bg-gradient-to-br from-[#E5C17B]/[0.1] via-[#13141B] to-[#0D0E12] px-6 py-8 lg:border-b-0 lg:border-r sm:px-8 sm:py-10">
                  <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-[#E5C17B]/15 blur-3xl" />
                  <div className="relative">
                    <span className="mb-6 flex h-14 w-14 items-center justify-center rounded-2xl border border-[#E5C17B]/35 bg-[#E5C17B]/14 text-[#F3DDA8]">
                      <PlayCircle className="h-6 w-6" />
                    </span>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#E5C17B]">
                      New Shift Setup
                    </p>
                    <h2 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">
                      Ready for today&apos;s collections?
                    </h2>
                    <p className="mt-3 max-w-sm text-xs leading-6 text-slate-400">
                      Select an available Front Desk till assigned to your desk. Opening floats start cleanly at ₦0.00.
                    </p>
                    <div className="mt-7 space-y-2.5 text-xs text-slate-300">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-6 w-6 items-center justify-center rounded-lg border border-emerald-400/25 bg-emerald-500/15 text-emerald-300">
                          ✓
                        </span>
                        Offline transactions queue automatically
                      </div>
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-6 w-6 items-center justify-center rounded-lg border border-emerald-400/25 bg-emerald-500/15 text-emerald-300">
                          ✓
                        </span>
                        Every receipt is bound to your till ledger
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col justify-center px-6 py-8 sm:px-10 sm:py-10">
                  <div className="mb-6">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#E5C17B]">
                      Till Assignment
                    </p>
                    <h3 className="mt-1.5 text-xl font-bold tracking-tight text-white">
                      Select Your Cashier Till
                    </h3>
                    <p className="mt-1 text-xs text-slate-400">
                      Only unassigned tills available for this shift can be opened.
                    </p>
                  </div>

                  <label className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-300">
                    Cashier Till
                  </label>
                  <div className="mt-2">
                    <TillDropdown accounts={accounts} value={accountId} onChange={setAccountId} />
                  </div>

                  {accountId && (
                    <div className="mt-3 flex items-center gap-3 rounded-2xl border border-[#E5C17B]/25 bg-[#E5C17B]/[0.07] px-4 py-3">
                      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E5C17B] text-[#09090B]">
                        <Banknote className="h-4 w-4" />
                      </span>
                      <div>
                        <p className="text-xs font-bold text-[#F8F6F0]">
                          {accounts.find((account) => account.id === accountId)?.name || 'Selected till'}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#F3DDA8]/80">
                          Opening float: ₦0.00 · Ready to open
                        </p>
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    className="mt-7 inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#E5C17B] text-sm font-bold text-[#09090B] shadow-[0_12px_28px_rgba(229,193,123,0.3)] transition hover:bg-[#F3DDA8] disabled:opacity-45"
                    disabled={busy || !accountId}
                    onClick={openSession}
                  >
                    <PlayCircle className="h-5 w-5" />
                    Open Front Desk Shift
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* Active Shift Session Strip */}
              <FrontDeskPanel
                className="border-[#E5C17B]/25 bg-gradient-to-br from-[#E5C17B]/[0.1] via-[#111216] to-[#0D0E12]"
                bodyClassName="p-5 sm:p-7"
              >
                <div className="flex flex-col justify-between gap-5 md:flex-row md:items-center">
                  <div>
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-300">
                        <ShieldCheck className="h-4 w-4" /> Active Till Session
                      </span>
                      <FrontDeskStatusBadge
                        status={effectiveControlStatus}
                        label={effectiveControlStatus.replaceAll('_', ' ')}
                      />
                    </div>
                    <h2 className="font-mono text-2xl font-bold tracking-tight text-white sm:text-3xl">
                      {summary?.session.shiftReference || current.shiftReference}
                    </h2>
                    <p className="mt-1.5 text-xs text-slate-300">
                      {summary?.session.staffName || 'Assigned receptionist'} ·{' '}
                      <span className="text-indigo-200">
                        {summary?.session.till || current.cashAccount?.name || 'Assigned till'}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-4 rounded-2xl border border-white/[0.08] bg-black/25 px-5 py-3.5">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                        Session Opened
                      </p>
                      <p className="mt-1 text-xs font-semibold text-white tabular-nums">
                        {dateTime(summary?.session.openedAt)}
                      </p>
                    </div>
                  </div>
                </div>
              </FrontDeskPanel>

              {summary && (
                <>
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <FrontDeskMetricTile
                      label="Total Payments"
                      value={money(summary.payments.total)}
                      helper={`${summary.payments.count} transactions captured`}
                      icon={<WalletCards className="h-5 w-5" />}
                      tone="emerald"
                    />
                    <FrontDeskMetricTile
                      label="Total Charges"
                      value={money(summary.charges.total)}
                      helper={`${summary.charges.count} folio charges`}
                      icon={<FileText className="h-5 w-5" />}
                      tone="indigo"
                    />
                    <FrontDeskMetricTile
                      label="Expected Cash"
                      value={money(summary.cash.expected)}
                      helper={`Opening float ${money(summary.cash.openingFloat)}`}
                      icon={<Banknote className="h-5 w-5" />}
                      tone="cyan"
                    />
                    <FrontDeskMetricTile
                      label="Variance"
                      value={
                        summary.cash.variance == null ? 'Not Declared' : money(summary.cash.variance)
                      }
                      helper={
                        summary.cash.variance == null
                          ? 'Count physical drawer below'
                          : summary.cash.variance === 0
                          ? 'Till balances cleanly'
                          : summary.cash.variance > 0
                          ? 'Cash overage'
                          : 'Cash shortage'
                      }
                      icon={
                        summary.cash.variance === 0 ? (
                          <CheckCircle2 className="h-5 w-5" />
                        ) : (
                          <AlertTriangle className="h-5 w-5" />
                        )
                      }
                      tone={
                        summary.cash.variance == null
                          ? 'amber'
                          : summary.cash.variance === 0
                          ? 'emerald'
                          : 'rose'
                      }
                    />
                  </div>

                  <div className="grid gap-6 lg:grid-cols-2">
                    <FrontDeskPanel
                      eyebrow="Settlement Methods"
                      title="Payment Breakdown"
                      icon={<WalletCards className="h-4 w-4" />}
                      tone="emerald"
                      bodyClassName="space-y-3.5 p-5 sm:p-6"
                    >
                      {[
                        ['Cash', summary.payments.cash],
                        ['Card / POS', summary.payments.card],
                        ['Bank Transfer', summary.payments.bankTransfer],
                        ['Other', summary.payments.other],
                      ].map(([label, value]) => (
                        <SummaryRow key={String(label)} label={String(label)} value={money(value)} />
                      ))}
                      <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/[0.08] px-4 py-3">
                        <SummaryRow
                          label="Total Collected"
                          value={money(summary.payments.total)}
                          strong
                          valueClass="text-emerald-300"
                        />
                      </div>
                    </FrontDeskPanel>

                    <FrontDeskPanel
                      eyebrow="Folio Revenue"
                      title="Charge Breakdown"
                      icon={<FileText className="h-4 w-4" />}
                      tone="indigo"
                      bodyClassName="space-y-3.5 p-5 sm:p-6"
                    >
                      {[
                        ['Room Charges', summary.charges.room],
                        ['Laundry', summary.charges.laundry],
                        ['Other Front Desk', summary.charges.other],
                      ].map(([label, value]) => (
                        <SummaryRow key={String(label)} label={String(label)} value={money(value)} />
                      ))}
                      <div className="rounded-xl border border-[#E5C17B]/25 bg-[#E5C17B]/[0.07] px-4 py-3">
                        <SummaryRow
                          label="Total Charges"
                          value={money(summary.charges.total)}
                          strong
                          valueClass="text-indigo-200"
                        />
                      </div>
                    </FrontDeskPanel>
                  </div>

                  <FrontDeskPanel
                    eyebrow="Till Proof"
                    title="Cash Reconciliation"
                    icon={<Banknote className="h-4 w-4" />}
                    tone="amber"
                    bodyClassName="grid gap-x-8 gap-y-4 p-5 sm:grid-cols-2 sm:p-6 lg:grid-cols-4"
                  >
                    <SummaryRow label="Opening float" value={money(summary.cash.openingFloat)} />
                    <SummaryRow label="Cash received" value={money(summary.payments.cash)} />
                    <SummaryRow label="Cash in" value={money(summary.cash.cashIn)} />
                    <SummaryRow
                      label="Drops / paid out / refunds"
                      value={money(
                        summary.cash.refunds +
                          summary.cash.cashDrops +
                          summary.cash.paidOuts +
                          summary.cash.transfersOut
                      )}
                    />
                    <SummaryRow label="Expected cash" value={money(summary.cash.expected)} strong />
                    <SummaryRow
                      label="Declared cash"
                      value={
                        summary.cash.declared == null ? 'Not declared' : money(summary.cash.declared)
                      }
                    />
                    <SummaryRow
                      label="Variance"
                      value={summary.cash.variance == null ? '—' : money(summary.cash.variance)}
                      strong
                      valueClass={varianceTone}
                    />
                  </FrontDeskPanel>

                  <FrontDeskPanel
                    eyebrow="Pre-submit control"
                    title="Shift Readiness"
                    icon={<ShieldCheck className="h-4 w-4" />}
                    tone={shiftReadiness.blockers > 0 ? 'rose' : shiftReadiness.warnings > 0 ? 'amber' : 'emerald'}
                    action={
                      <span className={cn(
                        'rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em]',
                        shiftReadiness.blockers > 0
                          ? 'border-rose-400/25 bg-rose-500/10 text-rose-200'
                          : shiftReadiness.warnings > 0
                          ? 'border-amber-400/25 bg-amber-500/10 text-amber-200'
                          : 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200'
                      )}>
                        {shiftReadiness.blockers > 0 ? `${shiftReadiness.blockers} blocker${shiftReadiness.blockers === 1 ? '' : 's'}` : shiftReadiness.warnings > 0 ? `${shiftReadiness.warnings} review item${shiftReadiness.warnings === 1 ? '' : 's'}` : 'Ready to submit'}
                      </span>
                    }
                    bodyClassName="space-y-3 p-5 sm:p-6"
                  >
                    <p className="max-w-3xl text-xs leading-5 text-slate-400">
                      Local checks are calculated from this desktop&apos;s shift ledger and outbox. Queued offline events remain visible for follow-up; they do not disappear when the terminal is offline.
                    </p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {shiftReadiness.checks.map((check) => {
                        const blocked = check.tone === 'blocked';
                        const warning = check.tone === 'warning';
                        return (
                          <div key={check.label} className={cn(
                            'flex items-start gap-3 rounded-xl border px-3.5 py-3',
                            blocked ? 'border-rose-400/20 bg-rose-500/[0.07]' : warning ? 'border-amber-400/20 bg-amber-500/[0.06]' : 'border-emerald-400/15 bg-emerald-500/[0.05]'
                          )}>
                            {blocked ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" /> : warning ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />}
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-white">{check.label}</p>
                              <p className="mt-0.5 text-[11px] leading-4 text-slate-400">{check.detail}</p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </FrontDeskPanel>

                  <FrontDeskPanel
                    eyebrow="End of Shift"
                    title="Close & Submit Shift"
                    icon={<LockKeyhole className="h-4 w-4" />}
                    tone="indigo"
                    action={
                      <FrontDeskStatusBadge
                        status={summary.exceptions.failedSync ? 'EXCEPTION' : 'APPROVED'}
                        label={
                          summary.exceptions.failedSync
                            ? `${summary.exceptions.failedSync} Failed Sync`
                            : 'Sync Healthy'
                        }
                      />
                    }
                    bodyClassName="space-y-4 p-5 sm:p-6"
                  >
                    <p className="max-w-2xl text-xs leading-relaxed text-slate-400">
                      Count physical cash inside the till, enter the exact declared balance, and submit. The shift locks immediately for General Cashier verification.
                    </p>
                    {summary.exceptions.failedSync > 0 && (
                      <FrontDeskModalCallout tone="warning">
                        Resolve failed synchronization events before closing and submitting this shift.
                      </FrontDeskModalCallout>
                    )}
                    {isCashlessSummary && (
                      <FrontDeskModalCallout
                        tone="success"
                        icon={<CheckCircle2 className="h-4 w-4 text-emerald-300" />}
                      >
                        <strong className="text-white">Cashless Shift Confirmed:</strong> No cash float, payments, or movements were recorded during this shift.
                      </FrontDeskModalCallout>
                    )}
                    <div className="flex flex-col gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 sm:flex-row sm:items-end sm:justify-between">
                      <div className="sm:w-72">
                        {!isCashlessSummary && (
                          <label className="block text-[11px] font-bold uppercase tracking-[0.12em] text-slate-300">
                            Physical Cash Counted (NGN)
                          </label>
                        )}
                        {!isCashlessSummary && <AmountInput
                          value={declaredCash}
                          onValueChange={setDeclaredCash}
                          placeholder="0.00"
                          className={cn(FRONTDESK_INPUT_CLASS, 'mt-2 h-11 font-bold tabular-nums')}
                        />}
                      </div>
                      <button
                        type="button"
                        disabled={
                          busy || (!isCashlessSummary && !declaredCashReady) || !canSubmitShift || summary.exceptions.failedSync > 0
                        }
                        onClick={() => setShowCloseConfirm(true)}
                        className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#E5C17B] px-6 text-xs font-bold text-[#09090B] shadow-[0_8px_24px_rgba(229,193,123,0.28)] transition hover:bg-[#F3DDA8] disabled:opacity-45"
                      >
                        <LockKeyhole className="h-4 w-4" />
                        {effectiveControlStatus === 'RETURNED'
                          ? 'Correct & Resubmit Shift'
                          : isCashlessSummary
                          ? 'Submit Cashless Shift'
                          : 'Close & Submit Shift'}
                      </button>
                    </div>
                  </FrontDeskPanel>

                  <FrontDeskPanel
                    eyebrow="Transaction Journal"
                    title="All Session Activity"
                    icon={<FileText className="h-4 w-4" />}
                    tone="cyan"
                    action={
                      <span className="rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-0.5 text-[11px] font-bold text-slate-300 tabular-nums">
                        {Array.isArray(summary.rows) ? summary.rows.length : 0} entries
                      </span>
                    }
                  >
                    <div className="max-h-[520px] divide-y divide-white/[0.06] overflow-y-auto px-6 py-2">
                      {(Array.isArray(summary.rows) ? summary.rows : []).map((row, index) => (
                        <div
                          key={`${row.date}-${row.reference || index}`}
                          className="flex items-center justify-between gap-4 py-3.5 text-sm"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-slate-400">
                              <FileText className="h-3.5 w-3.5" />
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-xs font-semibold text-white">
                                {row.description || row.kind}
                              </p>
                              <p className="mt-0.5 truncate text-[11px] text-slate-400">
                                {row.guest && row.guest !== '—' ? `${row.guest} · ` : ''}
                                {transactionLocation(row)}
                              </p>
                              <p className="mt-0.5 text-[10px] text-slate-500">
                                {dateTime(row.date)} · {row.method || '—'}
                              </p>
                            </div>
                          </div>
                          <span className="shrink-0 text-sm font-bold text-white tabular-nums">
                            {money(row.amount)}
                          </span>
                        </div>
                      ))}
                      {(!Array.isArray(summary.rows) || summary.rows.length === 0) && (
                        <p className="py-10 text-center text-xs text-slate-500">
                          No session activity recorded yet.
                        </p>
                      )}
                    </div>
                  </FrontDeskPanel>
                </>
              )}
            </>
          )}

          {current?.status === 'CLOSED' &&
            ['SUBMITTED', 'UNDER_REVIEW'].includes(effectiveControlStatus) && (
              <FrontDeskModalCallout
                tone="warning"
                icon={<AlertTriangle className="h-4 w-4 text-amber-300" />}
                title="Awaiting Management Review"
              >
                This shift is locked and submitted. General Cashier or Finance must verify before handover; reception staff cannot approve their own shift.
              </FrontDeskModalCallout>
            )}

          {current?.status === 'CLOSED' &&
            (effectiveControlStatus === 'APPROVED' ||
              effectiveControlStatus === 'APPROVED_WITH_VARIANCE') && (
              <FrontDeskPanel
                eyebrow="Ready for Transfer"
                title="Initiate Cash Handover"
                icon={<ArrowRightLeft className="h-4 w-4" />}
                tone="indigo"
                bodyClassName="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6"
              >
                <p className="text-xs leading-relaxed text-slate-300">
                  Your shift has been approved by management. Initiate the formal custody handover to deliver physical cash to the General Cashier.
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={initiateHandover}
                  className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#E5C17B] px-5 text-xs font-bold text-[#09090B] hover:bg-[#F3DDA8] disabled:opacity-50"
                >
                  <ArrowRightLeft className="h-4 w-4" />
                  Initiate Handover
                </button>
              </FrontDeskPanel>
            )}
        </div>
      </div>
    </div>
  );
}

function TillDropdown({
  accounts,
  value,
  onChange,
}: {
  accounts: CashAccount[];
  value: string;
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const selected = accounts.find((a) => a.id === value);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const typeLabel = (type: string) => {
    const map: Record<string, string> = {
      CASH: 'Cash till',
      BANK: 'Bank account',
      SAFE: 'Safe',
      OTHER: 'Other',
    };
    return map[type?.toUpperCase()] ?? type;
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          'flex h-14 w-full items-center justify-between gap-3 rounded-2xl border px-4 text-left text-sm font-semibold transition-all duration-200',
          open
            ? 'border-[#E5C17B]/60 bg-[#14161D] ring-2 ring-[#E5C17B]/20'
            : 'border-white/[0.1] bg-[#0a1120] hover:border-white/[0.2]'
        )}
      >
        {selected ? (
          <span className="flex min-w-0 items-center gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#E5C17B] text-[#09090B]">
              <Banknote className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-white">{selected.name}</span>
              <span className="mt-0.5 inline-flex items-center rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-300">
                {typeLabel(selected.type)}
              </span>
            </span>
          </span>
        ) : (
          <span className="font-normal text-slate-400">Choose an available till…</span>
        )}
        <ChevronDown
          className={cn(
            'h-5 w-5 shrink-0 text-slate-400 transition-transform duration-200',
            open && 'rotate-180'
          )}
        />
      </button>

      {open && (
        <div className="absolute left-0 right-0 top-[calc(100%+8px)] z-50 overflow-hidden rounded-2xl border border-white/[0.12] bg-[#111216] shadow-2xl">
          <div className="max-h-72 overflow-y-auto p-2">
            {accounts.length === 0 && (
              <p className="px-4 py-8 text-center text-xs text-slate-400">No tills available.</p>
            )}
            {accounts.map((account) => {
              const isSelected = account.id === value;
              return (
                <button
                  key={account.id}
                  type="button"
                  onClick={() => {
                    onChange(account.id);
                    setOpen(false);
                  }}
                  className={cn(
                    'group flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-all',
                    isSelected
                      ? 'bg-[#E5C17B]/12 text-[#F8F6F0]'
                      : 'text-slate-300 hover:bg-white/[0.05] hover:text-white'
                  )}
                >
                  <span
                    className={cn(
                      'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors',
                      isSelected
                        ? 'bg-[#E5C17B] text-[#09090B]'
                        : 'bg-white/[0.06] text-zinc-400 group-hover:bg-[#E5C17B]/20 group-hover:text-[#F3DDA8]'
                    )}
                  >
                    <Banknote className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{account.name}</span>
                    <span className="mt-0.5 block text-[11px] text-slate-400">
                      {typeLabel(account.type)}
                    </span>
                  </span>
                  {isSelected && <Check className="h-4 w-4 shrink-0 text-[#E5C17B]" />}
                </button>
              );
            })}
          </div>
          <div className="border-t border-white/[0.08] bg-white/[0.02] px-4 py-2.5">
            <p className="text-[11px] text-slate-400">
              Opening float is fixed at ₦0.00 for Front Desk shifts.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function ControlSheetHeader({
  property,
  title,
  subtitle,
  reference,
  status,
}: {
  property?: ShiftSummary['property'];
  title: string;
  subtitle: string;
  reference?: string;
  status?: string;
}) {
  const propertyName = property?.name || 'LodgeCore Front Desk';
  const contactLine = [property?.address, property?.city, property?.state]
    .filter(Boolean)
    .join(' · ');
  const phoneEmail = [property?.phone, property?.email].filter(Boolean).join('  •  ');
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="flex items-start justify-between gap-6 bg-[#0b1730] px-7 py-6 text-white">
        <div className="flex min-w-0 items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white text-lg font-black tracking-tight text-indigo-700 shadow-sm">
            {propertyName.slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0">
            <p className="truncate text-lg font-bold tracking-tight">{propertyName}</p>
            <p className="mt-1 text-[10px] font-semibold uppercase tracking-[.2em] text-indigo-200">
              Front Office · Finance Control
            </p>
          </div>
        </div>
        <div className="shrink-0 text-right text-[10px] leading-5 text-slate-300">
          <p>{contactLine || 'Property address not provided'}</p>
          <p>{phoneEmail || 'Property contact details not provided'}</p>
        </div>
      </div>
      <div className="flex items-end justify-between gap-6 px-7 py-6">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.22em] text-indigo-600">
            Official control document
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-950">{title}</h1>
          <p className="mt-2 text-sm text-slate-500">{subtitle}</p>
        </div>
        <div className="text-right">
          {status && (
            <span className="inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-emerald-700">
              {status.replaceAll('_', ' ')}
            </span>
          )}
          {reference && <p className="mt-3 text-xs font-semibold text-slate-500">{reference}</p>}
        </div>
      </div>
    </div>
  );
}

function SummaryRow({
  label,
  value,
  strong = false,
  valueClass = '',
  light = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
  valueClass?: string;
  light?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span
        className={
          strong
            ? cn('text-xs font-semibold', light ? 'text-slate-900' : 'text-white')
            : cn('text-xs', light ? 'text-slate-600' : 'text-slate-400')
        }
      >
        {label}
      </span>
      <span
        className={cn(
          'tabular-nums text-xs',
          strong ? 'font-bold' : 'font-medium',
          valueClass || (light ? 'text-slate-900' : 'text-slate-100')
        )}
      >
        {value}
      </span>
    </div>
  );
}
