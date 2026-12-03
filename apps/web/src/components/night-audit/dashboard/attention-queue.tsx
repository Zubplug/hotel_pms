'use client';
import React, { useMemo, useState } from 'react';
import {
  AlertTriangle, ChevronRight, XCircle, Info, Inbox,
  MonitorDot, Banknote, Users, Shield, Activity, Search,
  Clock3, ArrowUpRight, Zap, Eye,
} from 'lucide-react';
import { NightAuditData } from '@/types/night-audit';

/* ─────────────────────────────────────────────────────────────────
 * Colour palette
 * ───────────────────────────────────────────────────────────────── */
const PALETTE = {
  rose:    { hex: '#f43f5e', light: '#fda4af', bg: 'rgba(244,63,94,0.08)',   border: 'rgba(244,63,94,0.18)',   glow: 'rgba(244,63,94,0.30)'   },
  amber:   { hex: '#f59e0b', light: '#fcd34d', bg: 'rgba(245,158,11,0.08)',  border: 'rgba(245,158,11,0.18)',  glow: 'rgba(245,158,11,0.30)'  },
  sky:     { hex: '#0ea5e9', light: '#7dd3fc', bg: 'rgba(14,165,233,0.08)',  border: 'rgba(14,165,233,0.18)',  glow: 'rgba(14,165,233,0.30)'  },
  emerald: { hex: '#10b981', light: '#6ee7b7', bg: 'rgba(16,185,129,0.08)', border: 'rgba(16,185,129,0.18)', glow: 'rgba(16,185,129,0.30)' },
  violet:  { hex: '#8b5cf6', light: '#c4b5fd', bg: 'rgba(139,92,246,0.08)', border: 'rgba(139,92,246,0.18)', glow: 'rgba(139,92,246,0.30)' },
  slate:   { hex: '#64748b', light: '#94a3b8', bg: 'rgba(100,116,139,0.08)',border: 'rgba(100,116,139,0.18)',glow: 'rgba(100,116,139,0.20)' },
  indigo:  { hex: '#6366f1', light: '#a5b4fc', bg: 'rgba(99,102,241,0.08)', border: 'rgba(99,102,241,0.18)', glow: 'rgba(99,102,241,0.30)' },
};

type PaletteKey = keyof typeof PALETTE;

/* ─────────────────────────────────────────────────────────────────
 * Types
 * ───────────────────────────────────────────────────────────────── */
type QueueItem = {
  id: string; label: string; description: string;
  type: 'blocker' | 'warning' | 'info'; category: 'system' | 'financial' | 'cash' | 'operations';
  actionType: string; payload: Record<string, unknown> | null;
};

type Cat = 'all' | 'system' | 'financial' | 'cash' | 'operations';

const CAT_META: Record<Exclude<Cat, 'all'>, { icon: React.ElementType; color: PaletteKey; label: string }> = {
  system:     { icon: MonitorDot,  color: 'rose',    label: 'System'      },
  financial:  { icon: Banknote,    color: 'amber',   label: 'Financial'   },
  cash:       { icon: Shield,      color: 'violet',  label: 'Cash'        },
  operations: { icon: Users,       color: 'sky',     label: 'Operations'  },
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

/* ─────────────────────────────────────────────────────────────────
 * Item builder
 * ───────────────────────────────────────────────────────────────── */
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
      type: 'blocker',
      category: 'system',
      actionType: 'POS_SESSION',
      payload: it,
    }));
  (data.system.openFrontdeskSessions || []).forEach((it: any) =>
    push({
      id: stableId('fd', it),
      label: 'Open Front Desk Shift',
      description: `Shift ${String(it.shiftReference ?? 'Front Desk')} · Ask ${String(it.staff ? `${it.staff.firstName ?? ''} ${it.staff.lastName ?? ''}`.trim() : 'the responsible Front Desk operator')} to close and reconcile this shift`,
      type: 'blocker',
      category: 'system',
      actionType: 'FRONTDESK_SHIFT',
      payload: it,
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
      type: 'blocker',
      category: 'financial',
      actionType: 'TRANSACTION_VERIFICATION',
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
  (data.financial.emergencyFrontdeskOperations || []).forEach((it: any) =>
    push({ id: stableId('emergency-fd', it), label: 'Emergency Front Desk', description: String(it.operationType ?? 'Emergency operation'), type: 'blocker', category: 'financial', actionType: 'EMERGENCY_FRONTDESK_OPERATION', payload: it }));

  const eventHall = data.financial.eventHall;
  if (eventHall) {
    const reviewById = new Map(
      (eventHall.reviewInvoices || []).map((inv: Record<string, unknown>) => [String(inv.id), inv]),
    );
    const seenInvoiceIds = new Set<string>();
    const businessDateStr = data.property.businessDate ? String(data.property.businessDate) : '';

    (eventHall.pendingBillingPeriods || []).forEach((period: Record<string, unknown>) =>
      push({
        id: stableId('event-schedule', period),
        label: 'Recurring Hall Invoice Pending',
        description: `${String(period.customer ?? 'Lease client')} · ${String(period.hallName ?? 'Hall')} · Generate & issue or reject for today`,
        type: 'blocker',
        category: 'financial',
        actionType: 'EVENT_INVOICE_REVIEW',
        payload: {
          propertyId: data.property.id,
          businessDate: businessDateStr,
          currency: data.property.baseCurrency,
          kind: 'SCHEDULE',
          record: period,
        },
      }));

    (eventHall.unbilledEvents || []).forEach((ev: Record<string, unknown>) =>
      push({
        id: stableId('event-unbilled', ev),
        label: 'Unbilled Business-Day Event',
        description: `${String(ev.name ?? ev.customer ?? 'Event')} · ${String(ev.hallNames ?? 'Hall')} · Generate & issue or cancel today`,
        type: 'blocker',
        category: 'financial',
        actionType: 'EVENT_INVOICE_REVIEW',
        payload: {
          propertyId: data.property.id,
          businessDate: businessDateStr,
          currency: data.property.baseCurrency,
          kind: 'EVENT',
          record: ev,
        },
      }));

    const pushInvoiceControl = (it: Record<string, unknown>, label: string, description: string) => {
      const id = String(it.id);
      if (seenInvoiceIds.has(id)) return;
      seenInvoiceIds.add(id);
      push({
        id: stableId('event-inv', it),
        label,
        description,
        type: 'blocker',
        category: 'financial',
        actionType: 'EVENT_INVOICE_REVIEW',
        payload: {
          propertyId: data.property.id,
          businessDate: businessDateStr,
          currency: data.property.baseCurrency,
          kind: 'INVOICE',
          record: reviewById.get(id) || it,
        },
      });
    };

    (eventHall.awaitingApproval || []).forEach((inv: Record<string, unknown>) =>
      pushInvoiceControl(
        inv,
        'Event Invoice Awaiting Approval & Issue',
        `${String(inv.customer ?? 'Event client')} · Approve & issue to capture revenue or reject to cancel day`,
      ));
    (eventHall.approvedAwaitingIssue || []).forEach((inv: Record<string, unknown>) =>
      pushInvoiceControl(
        inv,
        'Event Invoice Ready to Issue',
        `${String(inv.customer ?? 'Event client')} · Issue to post revenue or reject to cancel day`,
      ));
    (eventHall.missingRevenuePosting || []).forEach((inv: Record<string, unknown>) =>
      pushInvoiceControl(
        inv,
        'Event Revenue Not Yet Posted',
        `${String(inv.customer ?? 'Event client')} · Post GL recognition for audited business day`,
      ));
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

/* ─────────────────────────────────────────────────────────────────
 * Main component
 * ───────────────────────────────────────────────────────────────── */
export function AttentionQueue({
  data, onResolveItem,
}: {
  data: NightAuditData;
  onResolveItem?: (action: string, item: Record<string, unknown> | null) => void;
}) {
  const [cat,      setCat]      = useState<Cat>('all');
  const [query,    setQuery]    = useState('');
  const [priority, setPriority] = useState<'all' | 'blocker' | 'warning'>('all');

  const queue = useMemo(() => buildQueue(data), [data]);

  const blockers = queue.filter(i => i.type === 'blocker');
  const warnings = queue.filter(i => i.type === 'warning');
  const infos    = queue.filter(i => i.type === 'info');

  const catCounts: Record<Cat, number> = {
    all:        queue.length,
    system:     queue.filter(i => i.category === 'system').length,
    financial:  queue.filter(i => i.category === 'financial').length,
    cash:       queue.filter(i => i.category === 'cash').length,
    operations: queue.filter(i => i.category === 'operations').length,
  };

  const filtered = queue.filter(i => {
    if (cat !== 'all' && i.category !== cat) return false;
    if (priority !== 'all' && i.type !== priority) return false;
    if (query) {
      const q = query.toLowerCase();
      if (!i.label.toLowerCase().includes(q) && !i.description.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Stat strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatPill label="Blockers"     count={blockers.length} color={blockers.length > 0 ? 'rose'    : 'emerald'} icon={XCircle}       active={priority === 'blocker'} onClick={() => setPriority(p => p === 'blocker'  ? 'all' : 'blocker')}  />
        <StatPill label="Warnings"     count={warnings.length} color={warnings.length > 0 ? 'amber'   : 'emerald'} icon={AlertTriangle}  active={priority === 'warning'} onClick={() => setPriority(p => p === 'warning'  ? 'all' : 'warning')}  />
        <StatPill label="Info"         count={infos.length}    color="sky"                                          icon={Info}           active={false}                  onClick={() => {}}                                                      />
        <StatPill label="Total Items"  count={queue.length}    color={queue.length === 0 ? 'emerald' : 'violet'}   icon={Activity}       active={false}                  onClick={() => { setCat('all'); setPriority('all'); setQuery(''); }}     />
      </div>

      {/* Filter bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search items…"
            className="w-full rounded-xl border border-white/[0.09] bg-[#14161D] py-2.5 pl-9 pr-4 text-sm text-[#F8F6F0] placeholder-zinc-500 outline-none transition-all focus:border-[#E5C17B]/50 focus:bg-[#171922] focus:ring-1 focus:ring-[#E5C17B]/20"
          />
        </div>
        <div className="flex gap-1.5 flex-wrap">
          {(['all', 'system', 'financial', 'cash', 'operations'] as Cat[]).map(c => {
            const meta   = c === 'all' ? null : CAT_META[c];
            const Icon   = meta?.icon;
            const col    = meta ? PALETTE[meta.color] : null;
            const active = cat === c;
            return (
              <button
                key={c}
                onClick={() => setCat(c)}
                className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide transition-all"
                style={{
                  borderColor: active ? (col?.border ?? 'rgba(99,102,241,0.3)') : 'rgba(255,255,255,0.07)',
                  background:  active ? (col?.bg    ?? 'rgba(99,102,241,0.1)')  : 'rgba(255,255,255,0.03)',
                  color:       active ? (col?.light ?? '#c7d2fe')               : '#475569',
                  boxShadow:   active ? `0 0 12px -4px ${col?.glow ?? 'rgba(99,102,241,0.3)'}` : 'none',
                }}
              >
                {Icon && <Icon className="h-3 w-3" />}
                {c === 'all' ? 'All' : meta!.label}
                {catCounts[c] > 0 && (
                  <span className="rounded-full px-1.5 py-px text-[9px] font-bold" style={{ background: active ? (col?.border ?? 'rgba(99,102,241,0.3)') : 'rgba(255,255,255,0.07)', color: active ? (col?.light ?? '#c7d2fe') : '#64748b' }}>
                    {catCounts[c]}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Queue list */}
      {queue.length === 0 ? (
        <AllClearCard />
      ) : filtered.length === 0 ? (
        <EmptyFilter onReset={() => { setCat('all'); setPriority('all'); setQuery(''); }} />
      ) : (
        <div className="space-y-5">
          {(['blocker', 'warning', 'info'] as const).map(sev => {
            const sevItems = filtered.filter(i => i.type === sev);
            if (!sevItems.length) return null;
            const sevColor = sev === 'blocker' ? 'rose' : sev === 'warning' ? 'amber' : 'sky';
            const SevIcon  = sev === 'blocker' ? XCircle : sev === 'warning' ? AlertTriangle : Info;
            const sevLabel = sev === 'blocker' ? 'Critical Blockers' : sev === 'warning' ? 'Warnings' : 'Informational';
            return (
              <div key={sev} className="space-y-2">
                <div className="flex items-center gap-2 px-1">
                  <SevIcon className="h-3 w-3" style={{ color: PALETTE[sevColor].hex }} />
                  <span className="text-[10px] font-bold uppercase tracking-[0.18em]" style={{ color: PALETTE[sevColor].hex }}>{sevLabel}</span>
                  <span className="rounded-full px-2 py-px text-[9px] font-bold" style={{ background: PALETTE[sevColor].bg, color: PALETTE[sevColor].light, border: `1px solid ${PALETTE[sevColor].border}` }}>{sevItems.length}</span>
                  <div className="h-px flex-1 rounded" style={{ background: `linear-gradient(90deg, ${PALETTE[sevColor].border}, transparent)` }} />
                </div>
                <div className="space-y-2">
                  {sevItems.map(item => <QueueItemRow key={item.id} item={item} onResolveItem={onResolveItem} />)}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────
 * Sub-components
 * ───────────────────────────────────────────────────────────────── */
function StatPill({ label, count, color, icon: Icon, active, onClick }: { label: string; count: number; color: PaletteKey; icon: React.ElementType; active: boolean; onClick: () => void }) {
  const col = PALETTE[color];
  return (
    <button onClick={onClick} className="relative overflow-hidden rounded-2xl border p-4 text-left transition-all hover:scale-[1.02] active:scale-[0.98]"
      style={{ borderColor: active ? col.border : 'rgba(255,255,255,0.07)', background: active ? col.bg : 'rgba(255,255,255,0.025)', boxShadow: active ? `0 0 24px -8px ${col.glow}` : 'none' }}>
      <div className="pointer-events-none absolute -right-4 -top-4 h-16 w-16 rounded-full blur-2xl" style={{ background: `${col.hex}20` }} />
      <div className="relative">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-[9.5px] font-bold uppercase tracking-[0.18em] text-slate-500">{label}</span>
          <span className="flex h-6 w-6 items-center justify-center rounded-lg" style={{ background: `${col.hex}18` }}>
            <Icon className="h-3 w-3" style={{ color: col.hex }} />
          </span>
        </div>
        <p className="font-mono text-3xl font-bold leading-none tabular-nums text-white">{count}</p>
      </div>
      {active && <div className="pointer-events-none absolute bottom-0 inset-x-0 h-[2px] rounded-b-2xl" style={{ background: `linear-gradient(90deg, ${col.hex}80, transparent)` }} />}
    </button>
  );
}

function QueueItemRow({ item, onResolveItem }: { item: QueueItem; onResolveItem?: (action: string, payload: Record<string, unknown> | null) => void }) {
  const sevColor    = item.type === 'blocker' ? 'rose' : item.type === 'info' ? 'sky' : 'amber';
  const col         = PALETTE[sevColor];
  const catMeta     = CAT_META[item.category] ?? CAT_META.system;
  const CatIcon     = catMeta.icon;
  const catCol      = PALETTE[catMeta.color];
  const SevIcon     = item.type === 'blocker' ? XCircle : item.type === 'info' ? Info : AlertTriangle;
  const actionLabel = ACTION_LABELS[item.actionType] ?? 'Resolve';
  const posSessionOwned = item.actionType === 'POS_SESSION';
  const frontDeskShiftOwned = item.actionType === 'FRONTDESK_SHIFT';
  const frontDeskOwned = ['ARRIVALS', 'DEPARTURES'].includes(item.actionType);
  const guidanceOnly   = ['EVENT_HALL_BLOCKER', 'GUEST_AMENITY_BLOCKER'].includes(item.actionType);

  return (
    <div className="group relative flex items-center gap-4 overflow-hidden rounded-2xl border p-4 transition-all hover:translate-x-0.5"
      style={{ borderColor: col.border, background: `linear-gradient(135deg, ${col.bg}, rgba(255,255,255,0.01))`, boxShadow: `inset 3px 0 0 ${col.hex}60, 0 2px 8px rgba(0,0,0,0.3)` }}>
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ background: `${col.hex}18`, border: `1px solid ${col.border}` }}>
        <SevIcon className="h-4 w-4" style={{ color: col.hex }} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-semibold text-white leading-tight">{item.label}</p>
          <span className="rounded-md border px-1.5 py-px text-[9px] font-bold uppercase tracking-wide" style={{ borderColor: col.border, background: col.bg, color: col.light }}>{item.type}</span>
        </div>
        <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
          <CatIcon className="h-3 w-3 shrink-0" style={{ color: catCol.hex }} />
          <span style={{ color: catCol.hex }} className="font-medium">{catMeta.label}</span>
          <span className="text-slate-700">·</span>
          {item.description}
        </p>
      </div>
      <div className="shrink-0">
        {posSessionOwned ? <OwnerTag color="rose" label="Waiter / waitress action" /> :
         frontDeskShiftOwned ? <OwnerTag color="sky" label="Front Desk operator action" /> :
         frontDeskOwned ? <OwnerTag color="sky"    label="Front Desk only" /> :
         guidanceOnly   ? <OwnerTag color="amber"  label="Audit controls"  /> :
         onResolveItem  ? <ActionBtn label={actionLabel} color={sevColor} onClick={() => onResolveItem(item.actionType, item.payload)} /> : null}
      </div>
    </div>
  );
}

function OwnerTag({ color, label }: { color: PaletteKey; label: string }) {
  const col = PALETTE[color];
  return (
    <span className="inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-[11px] font-semibold"
      style={{ borderColor: col.border, background: col.bg, color: col.light }}>
      <Eye className="h-3 w-3" />{label}
    </span>
  );
}

function ActionBtn({ label, color, onClick }: { label: string; color: PaletteKey; onClick: () => void }) {
  const col = PALETTE[color];
  return (
    <button onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-[11px] font-bold transition-all hover:scale-105 active:scale-95"
      style={{ borderColor: col.border, background: col.bg, color: col.light }}
      onMouseEnter={e => { (e.currentTarget as HTMLElement).style.boxShadow = `0 0 16px -4px ${col.glow}`; }}
      onMouseLeave={e => { (e.currentTarget as HTMLElement).style.boxShadow = 'none'; }}>
      {label}<ArrowUpRight className="h-3 w-3" />
    </button>
  );
}

function AllClearCard() {
  return (
    <div className="relative overflow-hidden rounded-3xl border p-10 text-center"
      style={{ borderColor: 'rgba(16,185,129,0.2)', background: 'linear-gradient(135deg, rgba(16,185,129,0.06), rgba(5,10,20,0.95))', boxShadow: '0 0 60px -20px rgba(16,185,129,0.25)' }}>
      <div className="pointer-events-none absolute inset-0 rounded-3xl" style={{ background: 'radial-gradient(ellipse 60% 50% at 50% 0%, rgba(16,185,129,0.12), transparent)' }} />
      <div className="relative">
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl" style={{ background: 'rgba(16,185,129,0.12)', border: '1px solid rgba(16,185,129,0.25)', boxShadow: '0 0 32px -8px rgba(16,185,129,0.4)' }}>
          <Zap className="h-7 w-7 text-emerald-400" />
        </div>
        <h3 className="text-xl font-bold text-white">All Clear</h3>
        <p className="mt-2 text-sm text-slate-500">No blockers or warnings. The audit is ready to close.</p>
      </div>
    </div>
  );
}

function EmptyFilter({ onReset }: { onReset: () => void }) {
  return (
    <div className="flex flex-col items-center gap-4 rounded-2xl border border-white/[0.06] bg-white/[0.02] py-14 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-white/[0.08] bg-white/[0.03]">
        <Inbox className="h-5 w-5 text-slate-600" />
      </div>
      <div>
        <p className="text-sm font-semibold text-slate-400">No items match your filters</p>
        <p className="mt-1 text-xs text-slate-600">Adjust your search, category or priority filter</p>
      </div>
      <button onClick={onReset} className="rounded-xl border border-white/[0.08] bg-white/[0.04] px-5 py-2 text-xs font-semibold text-slate-400 transition-all hover:bg-white/[0.07] hover:text-slate-200">
        Reset filters
      </button>
    </div>
  );
}
