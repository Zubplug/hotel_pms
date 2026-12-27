'use client';
import React, { useMemo, useState } from 'react';
import {
  AlertTriangle, XCircle, Info, Inbox,
  MonitorDot, Banknote, Users, Shield, Activity, Search,
  ArrowUpRight, Zap, Eye,
} from 'lucide-react';
import { NightAuditData } from '@/types/night-audit';
import { cn } from '@/lib/utils';

const PALETTE = {
  rose:    { badge: 'border-rose-200 bg-rose-50 text-rose-700',       card: 'border-rose-200 bg-white border-l-rose-500',       iconBg: 'border-rose-200 bg-rose-50 text-rose-600',       active: 'border-rose-300 bg-rose-50 text-rose-900',       btn: 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100' },
  amber:   { badge: 'border-amber-200 bg-amber-50 text-amber-800',    card: 'border-amber-200 bg-white border-l-amber-500',     iconBg: 'border-amber-200 bg-amber-50 text-amber-600',    active: 'border-amber-300 bg-amber-50 text-amber-900',    btn: 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100' },
  sky:     { badge: 'border-sky-200 bg-sky-50 text-sky-700',          card: 'border-sky-200 bg-white border-l-sky-500',         iconBg: 'border-sky-200 bg-sky-50 text-sky-600',          active: 'border-sky-300 bg-sky-50 text-sky-900',          btn: 'border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100' },
  emerald: { badge: 'border-emerald-200 bg-emerald-50 text-emerald-700', card: 'border-emerald-200 bg-white border-l-emerald-500', iconBg: 'border-emerald-200 bg-emerald-50 text-emerald-600', active: 'border-emerald-300 bg-emerald-50 text-emerald-900', btn: 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100' },
  violet:  { badge: 'border-violet-200 bg-violet-50 text-violet-700', card: 'border-violet-200 bg-white border-l-violet-500',   iconBg: 'border-violet-200 bg-violet-50 text-violet-600', active: 'border-violet-300 bg-violet-50 text-violet-900', btn: 'border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100' },
  slate:   { badge: 'border-slate-200 bg-slate-100 text-slate-700',   card: 'border-slate-200 bg-white border-l-slate-400',     iconBg: 'border-slate-200 bg-slate-50 text-slate-600',    active: 'border-slate-400 bg-slate-100 text-slate-900',   btn: 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100' },
  indigo:  { badge: 'border-indigo-200 bg-indigo-50 text-indigo-700', card: 'border-indigo-200 bg-white border-l-indigo-500',   iconBg: 'border-indigo-200 bg-indigo-50 text-indigo-600', active: 'border-indigo-300 bg-indigo-50 text-indigo-900', btn: 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100' },
};

type PaletteKey = keyof typeof PALETTE;

type QueueItem = {
  id: string; label: string; description: string;
  type: 'blocker' | 'warning' | 'info'; category: 'system' | 'financial' | 'cash' | 'operations';
  actionType: string; payload: Record<string, unknown> | null;
};

type Cat = 'all' | 'system' | 'financial' | 'cash' | 'operations';

const CAT_META: Record<Exclude<Cat, 'all'>, { icon: React.ElementType; color: PaletteKey; label: string }> = {
  system:     { icon: MonitorDot, color: 'rose',   label: 'System' },
  financial:  { icon: Banknote,   color: 'amber',  label: 'Financial' },
  cash:       { icon: Shield,     color: 'violet', label: 'Cash' },
  operations: { icon: Users,      color: 'sky',    label: 'Operations' },
};

const ACTION_LABELS: Record<string, string> = {
  POS_SESSION:                   'Close session',
  FRONTDESK_SHIFT:               'Close shift',
  SHIFT_REVIEW:                  'Review shift',
  CITY_LEDGER_APPROVAL:          'Review & approve',
  PAYMENT_CORRECTION:            'Review correction',
  EVENT_HALL_BLOCKER:            'Requires audit controls',
  GUEST_AMENITY_BLOCKER:         'Requires audit controls',
  EVENT_INVOICE_REVIEW:          'Approve / Issue / Reject',
  SYNC_CONFLICT:                 'View conflict',
  COMPLIMENTARY_VERIFICATION:    'Verify comp',
  CHECKIN_BYPASS:                'Review bypass',
  TRANSACTION_VERIFICATION:      'Verify transaction',
  CASH_HANDOVER:                 'Complete handover',
  ARRIVALS:                      'Front Desk required',
  DEPARTURES:                    'Front Desk required',
  ROOM_DISCREPANCY:              'Resolve room',
  FOLIO_PREVIEW:                 'View folio',
  DISCOUNT_APPROVAL:             'Approve discount',
  EMERGENCY_FRONTDESK_OPERATION: 'Review emergency ops',
  REINSTATEMENT_APPROVAL:        'Open approval center',
};

function stableId(prefix: string, item: Record<string, unknown>) {
  const id = item.id ?? item.folioId ?? item.roomId ?? item.reservationId ?? item.drawerName ?? item.shiftReference ?? item.outlet;
  return `${prefix}-${id !== undefined ? String(id) : JSON.stringify(item).slice(0, 60)}`;
}

function buildQueue(data: NightAuditData): QueueItem[] {
  const items: QueueItem[] = [];
  const push = (item: QueueItem) => items.push(item);

  (data.system.openPosSessions || []).forEach((it: any) =>
    push({
      id: stableId('pos', it),
      label: 'Open POS Session',
      description: `${String(it.outlet?.name ?? 'Register')} · Ask ${String(it.openedByName ?? 'the responsible waiter or waitress')} to close and reconcile this session on the POS terminal`,
      type: 'blocker', category: 'system', actionType: 'POS_SESSION', payload: it,
    }));
  (data.system.openFrontdeskSessions || []).forEach((it: any) =>
    push({
      id: stableId('fd', it),
      label: 'Open Front Desk Shift',
      description: `Shift ${String(it.shiftReference ?? 'Front Desk')} · Ask ${String(it.staff ? `${it.staff.firstName ?? ''} ${it.staff.lastName ?? ''}`.trim() : 'the responsible Front Desk operator')} to close and reconcile this shift`,
      type: 'blocker', category: 'system', actionType: 'FRONTDESK_SHIFT', payload: it,
    }));
  (data.system.shiftReviews || []).forEach((it: any) =>
    push({ id: stableId('shift-review', it), label: 'Cashier Shift Awaiting Review', description: `${String(it.displayName ?? it.shiftReference ?? 'Cashier shift')} · by ${String(it.operatorName ?? 'cashier')}`, type: 'blocker', category: 'cash', actionType: 'SHIFT_REVIEW', payload: it }));
  (data.system.financialSyncConflicts || []).forEach((it: any) =>
    push({ id: stableId('sync', it), label: 'Financial Sync Conflict', description: `Review ${String(it.hotelEvent?.eventType ?? 'transaction')} · Front Desk remains operational`, type: 'blocker', category: 'financial', actionType: 'SYNC_CONFLICT', payload: it }));
  (data.financial.unverifiedComplimentary || []).forEach((it: any) => {
    const g = it.reservationRoom?.reservation?.primaryGuest;
    const name = g ? `${g.firstName ?? ''} ${g.lastName ?? ''}`.trim() : 'Guest';
    push({ id: stableId('comp', it), label: 'Unverified Complimentary', description: `${name} · Room ${it.reservationRoom?.room?.number ?? '—'}`, type: 'blocker', category: 'financial', actionType: 'COMPLIMENTARY_VERIFICATION', payload: { propertyId: data.property.id, records: data.financial.unverifiedComplimentary } as any });
  });
  (data.financial.pendingCityLedgerApprovals || []).forEach((it: any) =>
    push({ id: stableId('cl', it), label: 'Pending City Ledger', description: String(it.accountName ?? it.companyName ?? 'Account'), type: 'warning', category: 'financial', actionType: 'CITY_LEDGER_APPROVAL', payload: it }));
  (data.financial.paymentCorrections || []).forEach((it: any) =>
    push({ id: stableId('pc', it), label: 'Payment Correction Required', description: String(it.description ?? 'Folio correction'), type: 'warning', category: 'financial', actionType: 'PAYMENT_CORRECTION', payload: it }));
  (data.cash.unverifiedTransactions || []).forEach((it: any) =>
    push({
      id: stableId('tv', it),
      label: 'Transaction Verification',
      description: String(it.description ?? it.reference ?? 'Transaction'),
      type: 'blocker', category: 'financial', actionType: 'TRANSACTION_VERIFICATION',
      payload: { propertyId: data.property.id, unverifiedTransactions: data.cash.unverifiedTransactions },
    }));
  (data.financial.pendingDiscounts || []).forEach((it: any) =>
    push({ id: stableId('da', it), label: 'Discount Approval Pending', description: String(it.guestName ?? it.roomNumber ?? 'Guest'), type: 'warning', category: 'financial', actionType: 'DISCOUNT_APPROVAL', payload: it }));
  (data.financial.pendingCheckInBypasses || []).forEach((it: any) =>
    push({ id: stableId('bypass', it), label: 'Check-in Bypass', description: String(it.guestName ?? it.roomNumber ?? 'Guest'), type: 'warning', category: 'financial', actionType: 'CHECKIN_BYPASS', payload: it }));
  (data.financial.pendingGuestCreditApplications || []).forEach((it: any) =>
    push({ id: stableId('guest-credit', it), label: 'Guest Credit Approval', description: String(it.reason ?? it.details?.targetFolioId ?? 'Guest credit request'), type: 'blocker', category: 'financial', actionType: 'GUEST_CREDIT_APPLICATION_APPROVAL', payload: it }));
  (data.financial.pendingReinstatementApprovals || []).forEach((it: any) =>
    push({ id: stableId('reinstatement', it), label: 'Reinstatement Approval', description: String(it.details?.guestName ?? it.reason ?? 'Reservation reinstatement'), type: 'blocker', category: 'financial', actionType: 'REINSTATEMENT_APPROVAL', payload: it }));
  (data.financial.pendingStayTimingConcessions || []).forEach((it: any) =>
    push({ id: stableId('stay-timing-conc', it), label: `${it.details?.kind === 'LATE_CHECK_OUT' ? 'Late Check-Out' : 'Early Check-In'} ${it.details?.concessionType === 'DISCOUNT' ? 'Discount' : 'Waiver'}`, description: String(it.details?.guestName ?? it.reason ?? 'Fee concession pending approval'), type: 'blocker', category: 'financial', actionType: 'REINSTATEMENT_APPROVAL', payload: it }));
  (data.financial.pendingGuestServiceConcessions || []).forEach((it: any) =>
    push({ id: stableId('guest-svc-conc', it), label: `${it.details?.serviceName || 'Guest Service'} ${it.details?.concessionType === 'DISCOUNT' ? 'Discount' : 'Waiver'}`, description: String(it.details?.guestName ?? it.reason ?? 'Guest service concession pending approval'), type: 'blocker', category: 'financial', actionType: 'REINSTATEMENT_APPROVAL', payload: it }));
  (data.financial.emergencyFrontdeskOperations || []).forEach((it: any) =>
    push({ id: stableId('emergency-fd', it), label: 'Emergency Front Desk', description: String(it.operationType ?? 'Emergency operation'), type: 'blocker', category: 'financial', actionType: 'EMERGENCY_FRONTDESK_OPERATION', payload: it }));

  const eventHall = data.financial.eventHall;
  if (eventHall) {
    const reviewById = new Map((eventHall.reviewInvoices || []).map((inv: Record<string, unknown>) => [String(inv.id), inv]));
    const seenInvoiceIds = new Set<string>();
    const businessDateStr = data.property.businessDate ? String(data.property.businessDate) : '';

    (eventHall.pendingBillingPeriods || []).forEach((period: Record<string, unknown>) =>
      push({
        id: stableId('event-schedule', period), label: 'Recurring Hall Invoice Pending',
        description: `${String(period.customer ?? 'Lease client')} · ${String(period.hallName ?? 'Hall')} · Generate & issue or reject for today`,
        type: 'blocker', category: 'financial', actionType: 'EVENT_INVOICE_REVIEW',
        payload: { propertyId: data.property.id, businessDate: businessDateStr, currency: data.property.baseCurrency, kind: 'SCHEDULE', record: period },
      }));

    (eventHall.unbilledEvents || []).forEach((ev: Record<string, unknown>) =>
      push({
        id: stableId('event-unbilled', ev), label: 'Unbilled Business-Day Event',
        description: `${String(ev.name ?? ev.customer ?? 'Event')} · ${String(ev.hallNames ?? 'Hall')} · Generate & issue or cancel today`,
        type: 'blocker', category: 'financial', actionType: 'EVENT_INVOICE_REVIEW',
        payload: { propertyId: data.property.id, businessDate: businessDateStr, currency: data.property.baseCurrency, kind: 'EVENT', record: ev },
      }));

    const pushInvoiceControl = (it: Record<string, unknown>, label: string, description: string) => {
      const id = String(it.id);
      if (seenInvoiceIds.has(id)) return;
      seenInvoiceIds.add(id);
      push({
        id: stableId('event-inv', it), label, description,
        type: 'blocker', category: 'financial', actionType: 'EVENT_INVOICE_REVIEW',
        payload: { propertyId: data.property.id, businessDate: businessDateStr, currency: data.property.baseCurrency, kind: 'INVOICE', record: reviewById.get(id) || it },
      });
    };

    (eventHall.awaitingApproval || []).forEach((inv: Record<string, unknown>) =>
      pushInvoiceControl(inv, 'Event Invoice Awaiting Approval & Issue', `${String(inv.customer ?? 'Event client')} · Approve & issue to capture revenue or reject to cancel day`));
    (eventHall.approvedAwaitingIssue || []).forEach((inv: Record<string, unknown>) =>
      pushInvoiceControl(inv, 'Event Invoice Ready to Issue', `${String(inv.customer ?? 'Event client')} · Issue to post revenue or reject to cancel day`));
    (eventHall.missingRevenuePosting || []).forEach((inv: Record<string, unknown>) =>
      pushInvoiceControl(inv, 'Event Revenue Not Yet Posted', `${String(inv.customer ?? 'Event client')} · Post GL recognition for audited business day`));
  }

  (data.cash.cashHandovers || []).forEach((it: any) =>
    push({ id: stableId('cash', it), label: 'Cash Handover Pending', description: String(it.handedOverBy ? `${it.handedOverBy.firstName ?? ''} ${it.handedOverBy.lastName ?? ''}`.trim() : 'Cash handover'), type: 'blocker', category: 'cash', actionType: 'CASH_HANDOVER', payload: it }));
  (data.operational.arrivals || []).forEach((it: any) =>
    push({ id: stableId('arr', it), label: 'Pending Arrival', description: String(it.guestName ?? it.reservationNumber ?? 'Guest'), type: 'warning', category: 'operations', actionType: 'ARRIVALS', payload: it }));
  (data.operational.departures || []).forEach((it: any) =>
    push({ id: stableId('dep', it), label: 'Pending Departure', description: String(it.guestName ?? it.roomNumber ?? 'Guest'), type: 'warning', category: 'operations', actionType: 'DEPARTURES', payload: it }));
  (data.operational.roomReconciliation || []).filter((it: any) => it.issue).forEach((it: any) =>
    push({ id: stableId('room', it), label: 'Room Discrepancy', description: `Room ${String(it.roomNumber ?? '—')} · ${String(it.discrepancyType ?? 'Status mismatch')}`, type: 'warning', category: 'operations', actionType: 'ROOM_DISCREPANCY', payload: it }));

  return items;
}

export function AttentionQueue({
  data, onResolveItem,
}: {
  data: NightAuditData;
  onResolveItem?: (action: string, item: Record<string, unknown> | null) => void;
}) {
  const [cat, setCat] = useState<Cat>('all');
  const [query, setQuery] = useState('');
  const [priority, setPriority] = useState<'all' | 'blocker' | 'warning'>('all');

  const queue = useMemo(() => buildQueue(data), [data]);
  const blockers = queue.filter((i) => i.type === 'blocker');
  const warnings = queue.filter((i) => i.type === 'warning');
  const infos = queue.filter((i) => i.type === 'info');

  const catCounts: Record<Cat, number> = {
    all: queue.length,
    system: queue.filter((i) => i.category === 'system').length,
    financial: queue.filter((i) => i.category === 'financial').length,
    cash: queue.filter((i) => i.category === 'cash').length,
    operations: queue.filter((i) => i.category === 'operations').length,
  };

  const filtered = queue.filter((i) => {
    if (cat !== 'all' && i.category !== cat) return false;
    if (priority !== 'all' && i.type !== priority) return false;
    if (query) {
      const q = query.toLowerCase();
      if (!i.label.toLowerCase().includes(q) && !i.description.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatPill label="Blockers" count={blockers.length} color={blockers.length > 0 ? 'rose' : 'emerald'} icon={XCircle} active={priority === 'blocker'} onClick={() => setPriority((p) => (p === 'blocker' ? 'all' : 'blocker'))} />
        <StatPill label="Warnings" count={warnings.length} color={warnings.length > 0 ? 'amber' : 'emerald'} icon={AlertTriangle} active={priority === 'warning'} onClick={() => setPriority((p) => (p === 'warning' ? 'all' : 'warning'))} />
        <StatPill label="Info" count={infos.length} color="sky" icon={Info} active={false} onClick={() => {}} />
        <StatPill label="Total Items" count={queue.length} color={queue.length === 0 ? 'emerald' : 'indigo'} icon={Activity} active={false} onClick={() => { setCat('all'); setPriority('all'); setQuery(''); }} />
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search blockers, warnings, or accounts…"
            className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 shadow-xs outline-none transition focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(['all', 'system', 'financial', 'cash', 'operations'] as Cat[]).map((c) => {
            const meta = c === 'all' ? null : CAT_META[c];
            const Icon = meta?.icon;
            const active = cat === c;
            return (
              <button
                key={c}
                type="button"
                onClick={() => setCat(c)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors',
                  active
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900',
                )}
              >
                {Icon && <Icon className="h-3.5 w-3.5" />}
                {c === 'all' ? 'All' : meta!.label}
                {catCounts[c] > 0 && (
                  <span
                    className={cn(
                      'rounded-full px-1.5 py-px text-[10px] font-bold tabular-nums',
                      active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600',
                    )}
                  >
                    {catCounts[c]}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {queue.length === 0 ? (
        <AllClearCard />
      ) : filtered.length === 0 ? (
        <EmptyFilter onReset={() => { setCat('all'); setPriority('all'); setQuery(''); }} />
      ) : (
        <div className="space-y-5">
          {(['blocker', 'warning', 'info'] as const).map((sev) => {
            const sevItems = filtered.filter((i) => i.type === sev);
            if (!sevItems.length) return null;
            const sevColor: PaletteKey = sev === 'blocker' ? 'rose' : sev === 'warning' ? 'amber' : 'sky';
            const SevIcon = sev === 'blocker' ? XCircle : sev === 'warning' ? AlertTriangle : Info;
            const sevLabel = sev === 'blocker' ? 'Critical Blockers' : sev === 'warning' ? 'Warnings' : 'Informational';
            return (
              <div key={sev} className="space-y-2">
                <div className="flex items-center gap-2 px-1">
                  <SevIcon className={cn('h-3.5 w-3.5', sev === 'blocker' ? 'text-rose-600' : sev === 'warning' ? 'text-amber-600' : 'text-sky-600')} />
                  <span className={cn('text-[11px] font-semibold uppercase tracking-[0.12em]', sev === 'blocker' ? 'text-rose-700' : sev === 'warning' ? 'text-amber-800' : 'text-sky-700')}>
                    {sevLabel}
                  </span>
                  <span className={cn('rounded-full border px-2 py-px text-[10px] font-bold tabular-nums', PALETTE[sevColor].badge)}>
                    {sevItems.length}
                  </span>
                  <div className="h-px flex-1 bg-slate-200" />
                </div>
                <div className="space-y-2">
                  {sevItems.map((item) => <QueueItemRow key={item.id} item={item} onResolveItem={onResolveItem} />)}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function StatPill({ label, count, color, icon: Icon, active, onClick }: { label: string; count: number; color: PaletteKey; icon: React.ElementType; active: boolean; onClick: () => void }) {
  const col = PALETTE[color];
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'rounded-2xl border p-4 text-left shadow-xs transition-all hover:shadow-sm',
        active ? col.active : 'border-slate-200/85 bg-white hover:border-slate-300',
      )}
    >
      <div className="mb-3 flex items-center justify-between">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-slate-500">{label}</span>
        <span className={cn('flex h-7 w-7 items-center justify-center rounded-lg border', col.iconBg)}>
          <Icon className="h-3.5 w-3.5" />
        </span>
      </div>
      <p className="font-mono text-2xl font-bold leading-none tabular-nums text-slate-900">{count}</p>
    </button>
  );
}

function QueueItemRow({ item, onResolveItem }: { item: QueueItem; onResolveItem?: (action: string, payload: Record<string, unknown> | null) => void }) {
  const sevColor: PaletteKey = item.type === 'blocker' ? 'rose' : item.type === 'info' ? 'sky' : 'amber';
  const col = PALETTE[sevColor];
  const catMeta = CAT_META[item.category] ?? CAT_META.system;
  const CatIcon = catMeta.icon;
  const SevIcon = item.type === 'blocker' ? XCircle : item.type === 'info' ? Info : AlertTriangle;
  const actionLabel = ACTION_LABELS[item.actionType] ?? 'Resolve';
  const posSessionOwned = item.actionType === 'POS_SESSION';
  const frontDeskShiftOwned = item.actionType === 'FRONTDESK_SHIFT';
  const frontDeskOwned = ['ARRIVALS', 'DEPARTURES'].includes(item.actionType);
  const guidanceOnly = ['EVENT_HALL_BLOCKER', 'GUEST_AMENITY_BLOCKER'].includes(item.actionType);

  return (
    <div className={cn('flex flex-col gap-3 rounded-2xl border border-l-4 p-4 shadow-xs sm:flex-row sm:items-center', col.card)}>
      <div className="flex min-w-0 flex-1 items-start gap-3.5">
        <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border', col.iconBg)}>
          <SevIcon className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold leading-tight text-slate-900">{item.label}</p>
            <span className={cn('rounded-full border px-2 py-px text-[9.5px] font-semibold uppercase tracking-wide', col.badge)}>
              {item.type}
            </span>
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
            <CatIcon className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span className="font-medium text-slate-700">{catMeta.label}</span>
            <span className="text-slate-300">·</span>
            <span>{item.description}</span>
          </p>
        </div>
      </div>
      <div className="shrink-0">
        {posSessionOwned ? <OwnerTag color="rose" label="Waiter / waitress action" /> :
         frontDeskShiftOwned ? <OwnerTag color="sky" label="Front Desk operator action" /> :
         frontDeskOwned ? <OwnerTag color="sky" label="Front Desk only" /> :
         guidanceOnly ? <OwnerTag color="amber" label="Audit controls" /> :
         onResolveItem ? <ActionBtn label={actionLabel} color={sevColor} onClick={() => onResolveItem(item.actionType, item.payload)} /> : null}
      </div>
    </div>
  );
}

function OwnerTag({ color, label }: { color: PaletteKey; label: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold', PALETTE[color].badge)}>
      <Eye className="h-3.5 w-3.5" />{label}
    </span>
  );
}

function ActionBtn({ label, color, onClick }: { label: string; color: PaletteKey; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn('inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition-colors', PALETTE[color].btn)}
    >
      {label}<ArrowUpRight className="h-3.5 w-3.5" />
    </button>
  );
}

function AllClearCard() {
  return (
    <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-10 text-center shadow-xs">
      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-200 bg-white text-emerald-600 shadow-xs">
        <Zap className="h-6 w-6" />
      </div>
      <h3 className="text-lg font-semibold text-emerald-950">All Clear</h3>
      <p className="mt-1 text-sm text-emerald-800/80">No blockers or warnings. The audit is ready to close.</p>
    </div>
  );
}

function EmptyFilter({ onReset }: { onReset: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-slate-200 bg-white py-14 text-center shadow-xs">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50">
        <Inbox className="h-5 w-5 text-slate-400" />
      </div>
      <div>
        <p className="text-sm font-semibold text-slate-800">No items match your filters</p>
        <p className="mt-1 text-xs text-slate-500">Adjust your search, category or priority filter</p>
      </div>
      <button
        type="button"
        onClick={onReset}
        className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
      >
        Reset filters
      </button>
    </div>
  );
}
