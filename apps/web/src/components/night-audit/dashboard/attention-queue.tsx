'use client';
import React, { useMemo, useState } from 'react';
import {
  AlertTriangle, ChevronRight, XCircle, Info, Inbox,
  MonitorDot, Banknote, Users, Shield, Activity, Search, SlidersHorizontal,
  Clock3, ArrowUpRight, ListFilter,
} from 'lucide-react';
import { NightAuditData } from '@/types/night-audit';
import { Panel, PanelHeader, Tabs, EmptyState, Badge, cx, TONE_HEX } from './ui';

type QueueItem = {
  id: string; label: string; description: string;
  type: 'blocker' | 'warning' | 'info'; category: 'system' | 'financial' | 'cash' | 'operations';
  actionType: string; payload: Record<string, unknown> | null;
};

const stableId = (prefix: string, item: Record<string, unknown>) => {
  const id = item.id ?? item.folioId ?? item.roomId ?? item.reservationId ?? item.drawerName ?? item.shiftReference ?? item.outlet;
  return `${prefix}-${id !== undefined ? String(id) : JSON.stringify(item).slice(0, 60)}`;
};

type Cat = 'all' | 'system' | 'financial' | 'cash' | 'operations';

const CAT_META: Record<Exclude<Cat, 'all'>, { icon: React.ElementType; color: string }> = {
  system:     { icon: MonitorDot, color: TONE_HEX.rose },
  financial:  { icon: Banknote,   color: TONE_HEX.amber },
  cash:       { icon: Shield,     color: TONE_HEX.amber },
  operations: { icon: Users,      color: TONE_HEX.sky },
};

const ACTION_LABELS: Record<string, string> = {
  POS_SESSION:                 'Cashier action required',
  FRONTDESK_SHIFT:             'Cashier action required',
  SHIFT_REVIEW:                'Review shift',
  CITY_LEDGER_APPROVAL:        'Review & approve',
  PAYMENT_CORRECTION:          'Review correction',
  EVENT_HALL_BLOCKER:          'Review required',
  GUEST_AMENITY_BLOCKER:       'Review required',
  EVENT_INVOICE_REVIEW:        'Review invoice',
  SYNC_CONFLICT:               'View Conflict',
  COMPLIMENTARY_VERIFICATION:  'Verify Comp',
  CHECKIN_BYPASS:              'Review Bypass',
  TRANSACTION_VERIFICATION:    'Verify Transaction',
  CASH_HANDOVER:               'Complete Handover',
  ARRIVALS:                    'Front Desk action required',
  DEPARTURES:                  'Front Desk action required',
  ROOM_DISCREPANCY:            'Resolve Room',
  FOLIO_PREVIEW:               'View Folio',
  DISCOUNT_APPROVAL:           'Approve Discount',
  EMERGENCY_FRONTDESK_OPERATION: 'Review emergency front desk',
  REINSTATEMENT_APPROVAL:       'Open approval center',
};

export function AttentionQueue({
  data, onResolveItem,
}: {
  data: NightAuditData;
  onResolveItem?: (action: string, item: Record<string, unknown> | null) => void;
}) {
  const [cat, setCat] = useState<Cat>('all');
  const [query, setQuery] = useState('');
  const [priority, setPriority] = useState<'all' | 'blocker' | 'warning'>('all');

  const queue = useMemo<QueueItem[]>(() => {
    const items: QueueItem[] = [];

    (data.system.openPosSessions || []).forEach((item: any) =>
      items.push({ id: stableId('pos', item), label: 'Open POS Session', description: String(item.outlet?.name ?? 'Register'), type: 'blocker', category: 'system', actionType: 'POS_SESSION', payload: item }));
    (data.system.openFrontdeskSessions || []).forEach((item: any) =>
      items.push({ id: stableId('fd', item), label: 'Open Cashier Shift', description: String(item.shiftReference ?? 'Front desk'), type: 'blocker', category: 'system', actionType: 'FRONTDESK_SHIFT', payload: item }));
    (data.system.shiftReviews || []).forEach((item: any) =>
      items.push({ id: stableId('shift-review', item), label: 'Cashier Shift Awaiting Review', description: `${String(item.displayName ?? item.shiftReference ?? 'Cashier shift')} · submitted by ${String(item.operatorName ?? 'cashier')}`, type: 'blocker', category: 'cash', actionType: 'SHIFT_REVIEW', payload: item }));
    (data.system.financialSyncConflicts || []).forEach((item: any) =>
      items.push({ id: stableId('sync', item), label: 'Financial Sync Conflict', description: `Review ${String(item.hotelEvent?.eventType ?? 'transaction')} · Front Desk remains operational`, type: 'blocker', category: 'financial', actionType: 'SYNC_CONFLICT', payload: item }));
    (data.financial.unverifiedComplimentary || []).forEach((item: any) => {
      const g = item.reservationRoom?.reservation?.primaryGuest;
      const name = g ? `${g.firstName ?? ''} ${g.lastName ?? ''}`.trim() : 'Guest';
      items.push({ id: stableId('comp', item), label: 'Unverified Complimentary', description: `${name} · Room ${item.reservationRoom?.room?.number ?? '—'}`, type: 'blocker', category: 'financial', actionType: 'COMPLIMENTARY_VERIFICATION', payload: { propertyId: data.property.id, records: data.financial.unverifiedComplimentary } as any });
    });
    (data.financial.pendingCheckInBypasses || []).forEach((item: any) =>
      items.push({ id: stableId('bypass', item), label: 'Check-In Bypass', description: `Res: ${item.reservation?.confirmationNumber ?? ''}`, type: 'blocker', category: 'financial', actionType: 'CHECKIN_BYPASS', payload: { ...item, propertyId: data.property.id } as any }));
    (data.financial.pendingCityLedgerApprovals || []).forEach((item: any) =>
      items.push({ id: stableId('city-ledger', item), label: 'City Ledger Approval Required', description: `${String(item.details?.guestName ?? 'Guest')} · unpaid checkout`, type: 'blocker', category: 'financial', actionType: 'CITY_LEDGER_APPROVAL', payload: { ...item, propertyId: data.property.id } as any }));
    (data.financial.pendingGuestFolioTransfers || []).forEach((item: any) =>
      items.push({ id: stableId('guest-folio-transfer', item), label: 'Guest Folio Transfer Approval', description: `${String(item.details?.sourceGuestName ?? 'Source guest')} → ${String(item.details?.targetGuestName ?? 'Target guest')}`, type: 'blocker', category: 'financial', actionType: 'GUEST_FOLIO_TRANSFER_APPROVAL', payload: { ...item, propertyId: data.property.id } as any }));
    (data.financial.pendingGuestCreditApplications || []).forEach((item: any) =>
      items.push({ id: stableId('guest-credit-application', item), label: 'Guest-Credit Application Approval', description: `${String(item.amount ?? 0)} ${String(item.currency ?? data.property.baseCurrency ?? 'NGN')} → receiving folio`, type: 'blocker', category: 'financial', actionType: 'GUEST_CREDIT_APPLICATION_APPROVAL', payload: { ...item, propertyId: data.property.id } as any }));
    (data.financial.pendingReinstatementApprovals || []).forEach((item: any) =>
      items.push({ id: stableId('reinstatement', item), label: 'Reservation Reinstatement Approval', description: `Res: ${item.details?.confirmationNumber ?? item.details?.reservationId ?? ''} · approval center`, type: 'blocker', category: 'financial', actionType: 'REINSTATEMENT_APPROVAL', payload: { ...item, propertyId: data.property.id } as any }));
    (data.financial.paymentCorrections || []).forEach((item: any) =>
      items.push({ id: stableId('payment-correction', item), label: 'Payment Correction Approval', description: `${String(item.originalMethod ?? 'Payment')} → ${String(item.correctedMethod ?? 'corrected method')}`, type: 'blocker', category: 'financial', actionType: 'PAYMENT_CORRECTION', payload: item }));
    (data.financial.emergencyFrontdeskOperations || []).forEach((item: any) =>
      items.push({ id: stableId('emergency-frontdesk', item), label: 'Emergency Front Desk Operation', description: `${item.operationType === 'CHECK_IN' ? 'Check-in' : 'Checkout'} · physical card review`, type: 'blocker', category: 'financial', actionType: 'EMERGENCY_FRONTDESK_OPERATION', payload: { ...item, propertyId: data.property.id } as any }));
    if (Number(data.financial.eventHall?.blockers || 0) > 0) {
      items.push({ id: 'event-hall-blockers', label: 'Event & Hall Revenue Blocker', description: `${data.financial.eventHall?.blockers} event or hall revenue control item(s) require review`, type: 'blocker', category: 'financial', actionType: 'EVENT_HALL_BLOCKER', payload: null });
    }
    (data.financial.eventHall?.pendingBillingPeriods || []).forEach((period: any) =>
      items.push({ id: stableId('event-billing', period), label: 'Event/Hall Invoice Generation Due', description: `${String(period.customer ?? 'Customer')} · ${Number(period.amount || 0).toLocaleString('en-NG', { style: 'currency', currency: data.property.baseCurrency || 'NGN' })}`, type: 'warning', category: 'financial', actionType: 'EVENT_HALL_BLOCKER', payload: null }));
    (data.financial.eventHall?.reviewInvoices || []).forEach((invoice: any) => {
      const name = invoice.event?.name || invoice.event?.corporateAccount?.name || invoice.leaseBillingSchedule?.leaseContract?.corporateAccount?.name || 'Event/Hall invoice';
      items.push({ id: stableId('event-invoice', invoice), label: 'Event/Hall Invoice Review', description: `${name} · ${String(invoice.workflowStatus || 'DRAFT')} · ${Number(invoice.totalAmount || 0).toLocaleString('en-NG', { style: 'currency', currency: invoice.currency || data.property.baseCurrency || 'NGN' })}`, type: 'warning', category: 'financial', actionType: 'EVENT_INVOICE_REVIEW', payload: invoice } as any);
    });
    if ((data.financial.guestAmenity?.blockers?.length || 0) > 0) {
      items.push({ id: 'guest-amenity-blockers', label: 'Guest Amenity Inventory Blocker', description: `${data.financial.guestAmenity?.blockers.length} amenity inventory control item(s) cannot be posted`, type: 'blocker', category: 'financial', actionType: 'GUEST_AMENITY_BLOCKER', payload: null });
    }
    (data.cash.unverifiedTransactions || []).forEach((item: any) =>
      items.push({ id: stableId('trans', item), label: 'Unverified Transaction', description: `${item.method === 'BANK_TRANSFER' ? 'Transfer' : 'POS'} — ${item.amount ?? ''}`, type: 'blocker', category: 'cash', actionType: 'TRANSACTION_VERIFICATION', payload: { unverifiedTransactions: [item], propertyId: data.property.id } as any }));
    (data.cash.cashHandovers || []).forEach((item: any) =>
      items.push({ id: stableId('handover', item), label: 'Pending Cash Handover', description: `${item.drawerName ?? 'Drawer'} · GM action`, type: 'warning', category: 'cash', actionType: 'CASH_HANDOVER', payload: { ...item, propertyId: data.property.id } as any }));
    (data.operational.arrivals || []).forEach((item: any) => {
      const g = item.primaryGuest;
      items.push({ id: stableId('arr', item), label: 'Pending Arrival', description: g ? `${g.firstName ?? 'Guest'} ${g.lastName ?? ''}`.trim() : 'Guest', type: 'blocker', category: 'operations', actionType: 'ARRIVALS', payload: item });
    });
    (data.operational.departures || []).forEach((item: any) => {
      const g = item.primaryGuest;
      items.push({ id: stableId('dep', item), label: 'Pending Departure', description: g ? `${g.firstName ?? 'Guest'} ${g.lastName ?? ''}`.trim() : 'Guest', type: 'blocker', category: 'operations', actionType: 'DEPARTURES', payload: item });
    });
    (data.operational.roomReconciliation?.filter((r: any) => r.issue) || []).forEach((item: any) =>
      items.push({ id: stableId('room', item), label: 'Room Discrepancy', description: `Room ${item.roomNumber ?? ''}`, type: 'warning', category: 'operations', actionType: 'ROOM_DISCREPANCY', payload: item }));
    (data.financial.highBalances || []).forEach((item: any) =>
      items.push({ id: stableId('hb', item), label: 'High Balance Alert', description: `Folio #${item.folioNumber ?? String(item.id ?? '').split('-')[0] ?? ''}`, type: 'warning', category: 'financial', actionType: 'FOLIO_PREVIEW', payload: item }));
    (data.financial.rateVariances || []).forEach((item: any) =>
      items.push({ id: stableId('rv', item), label: 'Rate Variance', description: `Res #${String(item.folio?.reservationId ?? '').slice(0, 8)}`, type: 'warning', category: 'financial', actionType: 'FOLIO_PREVIEW', payload: { id: item.folioId, folioNumber: item.folioNumber, balance: item.varianceAmount } as any }));
    (data.financial.pendingDiscounts || []).forEach((item: any) => {
      const g = item.reservationRoom?.reservation?.primaryGuest;
      const name = g ? `${g.firstName ?? ''} ${g.lastName ?? ''}`.trim() : 'Guest';
      items.push({ id: stableId('disc', item), label: 'Pending Discount', description: `${name} · Room ${item.reservationRoom?.room?.number ?? 'pending'}`, type: 'warning', category: 'financial', actionType: 'DISCOUNT_APPROVAL', payload: item });
    });

    return items;
  }, [data]);

  const catCounts: Record<Cat, number> = {
    all: queue.length,
    system: queue.filter((i) => i.category === 'system').length,
    financial: queue.filter((i) => i.category === 'financial').length,
    cash: queue.filter((i) => i.category === 'cash').length,
    operations: queue.filter((i) => i.category === 'operations').length,
  };

  const visible = queue.filter((item) => {
    const matchesCategory = cat === 'all' || item.category === cat;
    const matchesPriority = priority === 'all' || item.type === priority;
    const haystack = `${item.label} ${item.description} ${item.category}`.toLowerCase();
    return matchesCategory && matchesPriority && haystack.includes(query.trim().toLowerCase());
  });
  const blockerCount = queue.filter((i) => i.type === 'blocker').length;
  const warningCount = queue.filter((i) => i.type === 'warning').length;

  const filteredBlockers = visible.filter((i) => i.type === 'blocker');
  const filteredWarnings = visible.filter((i) => i.type !== 'blocker');

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <QueueMetric label="Requires action" value={blockerCount} detail="Blocks Night Audit close" tone="rose" icon={XCircle} />
        <QueueMetric label="Review queue" value={warningCount} detail="Does not block close" tone="amber" icon={AlertTriangle} />
        <QueueMetric label="Open exceptions" value={queue.length} detail="Across all controls" tone="indigo" icon={ListFilter} />
        <QueueMetric label="Control mode" value="Live" detail="Refreshes every 5 seconds" tone="emerald" icon={Clock3} />
      </div>

      <Panel>
        <PanelHeader
          icon={Activity}
          title="Operations exception queue"
          subtitle={blockerCount > 0 ? 'Resolve Night Audit blockers first; Front Desk operations remain available.' : warningCount > 0 ? 'No Night Audit blockers remain. Review the outstanding warnings.' : 'All controls are clear for close.'}
          tone={blockerCount > 0 ? 'rose' : warningCount > 0 ? 'amber' : 'emerald'}
          actions={<Badge tone={blockerCount > 0 ? 'rose' : 'emerald'} dot>{blockerCount > 0 ? 'Night Audit review required' : 'Ready to proceed'}</Badge>}
        />

        <div className="flex flex-col gap-3 border-b p-3 sm:flex-row sm:items-center" style={{ borderColor: 'rgba(255,255,255,0.05)' }}>
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-600" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search guest, room, register, or exception…" className="h-9 w-full rounded-lg border border-white/[0.08] bg-black/20 pl-9 pr-3 text-xs text-slate-200 outline-none placeholder:text-slate-600 focus:border-indigo-400/40" />
          </div>
          <div className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-black/20 p-1">
            <SlidersHorizontal className="ml-1.5 h-3.5 w-3.5 text-slate-600" />
            {(['all', 'blocker', 'warning'] as const).map((value) => (
              <button key={value} onClick={() => setPriority(value)} className={cx('rounded-md px-2.5 py-1.5 text-[10px] font-semibold capitalize transition', priority === value ? 'bg-white/[0.1] text-white' : 'text-slate-500 hover:text-slate-300')}>
                {value === 'all' ? 'All priorities' : `${value}s`}
              </button>
            ))}
          </div>
        </div>

        {queue.length > 0 && (
          <div className="overflow-x-auto border-b px-3 py-2.5" style={{ borderColor: 'rgba(255,255,255,0.05)' }}>
            <Tabs value={cat} onChange={setCat} items={[
              { key: 'all', label: 'All controls', count: catCounts.all },
              { key: 'system', label: 'System', count: catCounts.system, tone: catCounts.system > 0 ? 'rose' : 'neutral' },
              { key: 'financial', label: 'Financial', count: catCounts.financial, tone: catCounts.financial > 0 ? 'amber' : 'neutral' },
              { key: 'cash', label: 'Cash', count: catCounts.cash, tone: catCounts.cash > 0 ? 'amber' : 'neutral' },
              { key: 'operations', label: 'Operations', count: catCounts.operations, tone: catCounts.operations > 0 ? 'sky' : 'neutral' },
            ] as any} />
          </div>
        )}

        <div className="grid min-h-[280px] lg:grid-cols-[minmax(0,1fr)_260px]">
          <div className="min-w-0 border-b lg:border-b-0 lg:border-r" style={{ borderColor: 'rgba(255,255,255,0.05)' }}>
            {visible.length === 0 ? <EmptyState icon={Inbox} title={queue.length === 0 ? 'No exceptions detected' : 'No matching exceptions'} hint={queue.length === 0 ? "You're clear to proceed with the business-day close." : 'Try another search or filter.'} tone="emerald" /> : <div className="p-3">
              {filteredBlockers.length > 0 && <QueueSection title="Blockers" count={filteredBlockers.length} tone="rose" items={filteredBlockers} onResolveItem={onResolveItem} />}
              {filteredWarnings.length > 0 && <QueueSection title="Warnings" count={filteredWarnings.length} tone="amber" items={filteredWarnings} onResolveItem={onResolveItem} />}
            </div>}
          </div>
          <aside className="bg-white/[0.015] p-4">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-indigo-300/70">Resolution protocol</p>
            <h3 className="mt-2 text-sm font-semibold text-white">Work from impact to detail</h3>
            <div className="mt-4 space-y-3 text-[11px] leading-relaxed text-slate-500">
              <ProtocolStep number="01" title="Review blockers" detail="These items prevent Night Audit close, not Front Desk work." tone="rose" />
              <ProtocolStep number="02" title="Review warnings" detail="Confirm the exception is understood or resolve it." tone="amber" />
              <ProtocolStep number="03" title="Recheck status" detail="The queue refreshes automatically as controls change." tone="emerald" />
            </div>
            <div className="mt-5 rounded-xl border border-indigo-400/15 bg-indigo-400/[0.05] p-3">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold text-indigo-200"><ArrowUpRight className="h-3.5 w-3.5" />Operator guidance</p>
              <p className="mt-1.5 text-[10.5px] leading-relaxed text-slate-500">Each action opens the existing resolution workflow. Changes remain auditable and are reflected here after refresh.</p>
            </div>
          </aside>
        </div>
      </Panel>
    </div>
  );
}

function QueueMetric({ label, value, detail, tone, icon: Icon }: { label: string; value: number | string; detail: string; tone: 'rose' | 'amber' | 'indigo' | 'emerald'; icon: React.ElementType }) {
  const color = TONE_HEX[tone];
  return <div className="relative overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.025] p-3.5"><div className="flex items-start justify-between"><p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">{label}</p><Icon className="h-4 w-4" style={{ color }} /></div><p className="mt-2 font-mono text-2xl font-bold tabular-nums text-white">{value}</p><p className="mt-1 text-[10px] text-slate-600">{detail}</p><div className="absolute inset-x-0 bottom-0 h-px" style={{ background: `linear-gradient(90deg, ${color}70, transparent)` }} /></div>;
}

function QueueSection({ title, count, tone, items, onResolveItem }: { title: string; count: number; tone: 'rose' | 'amber'; items: QueueItem[]; onResolveItem?: (action: string, payload: Record<string, unknown> | null) => void }) {
  return <section className="mb-4 last:mb-0"><div className="mb-2 flex items-center justify-between"><p className="text-[10px] font-bold uppercase tracking-[0.16em]" style={{ color: TONE_HEX[tone] }}>{title}</p><Badge tone={tone}>{count}</Badge></div><ul className="space-y-2">{items.map((item) => <QueueItemCard key={item.id} item={item} onResolveItem={onResolveItem} />)}</ul></section>;
}

function ProtocolStep({ number, title, detail, tone }: { number: string; title: string; detail: string; tone: 'rose' | 'amber' | 'emerald' }) {
  return <div className="flex gap-2.5"><span className="font-mono text-[10px]" style={{ color: TONE_HEX[tone] }}>{number}</span><div><p className="font-semibold text-slate-300">{title}</p><p className="mt-0.5">{detail}</p></div></div>;
}

function QueueItemCard({
  item, onResolveItem,
}: {
  item: QueueItem;
  onResolveItem?: (action: string, payload: Record<string, unknown> | null) => void;
}) {
  const isBlocker = item.type === 'blocker';
  const SevIcon = isBlocker ? XCircle : item.type === 'info' ? Info : AlertTriangle;
  const sevColor = isBlocker ? TONE_HEX.rose : TONE_HEX.amber;
  const catMeta = item.category !== undefined ? CAT_META[item.category] : CAT_META.system;
  const CatIcon = catMeta.icon;
  const actionLabel = ACTION_LABELS[item.actionType] ?? 'Resolve';
  const cashierOwned = item.actionType === 'POS_SESSION' || item.actionType === 'FRONTDESK_SHIFT';
  const frontDeskOwned = item.actionType === 'ARRIVALS' || item.actionType === 'DEPARTURES';
  const guidanceOnly = item.actionType === 'EVENT_HALL_BLOCKER' || item.actionType === 'GUEST_AMENITY_BLOCKER';

  return (
    <li
      className="group relative flex items-start gap-3 overflow-hidden rounded-xl border p-3 transition-all hover:border-opacity-60"
      style={{
        borderColor: `${sevColor}20`,
        background: `${sevColor}06`,
        borderLeft: `3px solid ${sevColor}60`,
        boxShadow: `inset 3px 0 0 ${sevColor}20`,
      }}
    >
      {/* Severity icon */}
      <span
        className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
        style={{
          background: `${sevColor}15`,
          border: `1px solid ${sevColor}25`,
        }}
      >
        <SevIcon className="h-3.5 w-3.5" style={{ color: sevColor }} />
      </span>

      {/* Content */}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 flex-wrap">
          <p className="text-[12.5px] font-semibold text-white">{item.label}</p>
          <span
            className="rounded border px-1 py-px text-[9px] font-bold uppercase tracking-wide"
            style={{
              borderColor: `${sevColor}30`,
              background: `${sevColor}10`,
              color: sevColor,
            }}
          >
            {item.type}
          </span>
        </div>
        <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500">
          <CatIcon className="h-3 w-3 shrink-0" style={{ color: catMeta.color }} />
          {item.description}
        </p>
      </div>

      {/* Resolve button */}
      {cashierOwned ? (
        <span className="shrink-0 rounded-lg border border-rose-400/25 bg-rose-400/10 px-2.5 py-1.5 text-[11px] font-semibold text-rose-200">
          Cashier action only
        </span>
      ) : frontDeskOwned ? (
        <span className="shrink-0 rounded-lg border border-sky-400/25 bg-sky-400/10 px-2.5 py-1.5 text-[11px] font-semibold text-sky-200">
          Front Desk action only
        </span>
      ) : guidanceOnly ? (
        <span className="shrink-0 rounded-lg border border-rose-400/25 bg-rose-400/10 px-2.5 py-1.5 text-[11px] font-semibold text-rose-200">
          Review in audit controls
        </span>
      ) : onResolveItem && (
        <button
          onClick={() => onResolveItem(item.actionType, item.payload)}
          className={cx(
            'shrink-0 inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-all',
            'hover:scale-[1.03] active:scale-[0.98]',
          )}
          style={{
            borderColor: `${sevColor}30`,
            background: `${sevColor}10`,
            color: sevColor,
            boxShadow: `0 0 0 0 ${sevColor}00`,
          }}
          onMouseEnter={(e) => {
            (e.currentTarget as HTMLButtonElement).style.boxShadow = `0 0 12px -4px ${sevColor}60`;
            (e.currentTarget as HTMLButtonElement).style.background = `${sevColor}18`;
          }}
          onMouseLeave={(e) => {
            (e.currentTarget as HTMLButtonElement).style.boxShadow = 'none';
            (e.currentTarget as HTMLButtonElement).style.background = `${sevColor}10`;
          }}
        >
          {actionLabel}
          <ChevronRight className="h-3 w-3" />
        </button>
      )}
    </li>
  );
}
