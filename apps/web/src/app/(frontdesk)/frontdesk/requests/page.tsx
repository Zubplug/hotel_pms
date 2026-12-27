'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import {
  AlarmClock,
  ArrowLeft,
  Bell,
  Car,
  CheckCircle2,
  Clock,
  Crown,
  Loader2,
  Lock,
  MessageSquare,
  Plus,
  QrCode,
  Send,
  Sparkles,
  Utensils,
  XCircle,
} from 'lucide-react';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { useProperty } from '@/components/PropertyProvider';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { goBack } from '@/lib/frontdesk-navigation';
import {
  FrontDeskEmptyState,
  FrontDeskHeroHeader,
  FrontDeskMetricTile,
  FrontDeskStatusBadge,
} from '@/components/frontdesk/frontdesk-ui';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FrontDeskDropdown } from '@/components/frontdesk/FrontDeskDropdown';
import { AmountInput } from '@/components/ui/amount-input';
import { FrontDeskDateTimePicker } from '@/components/frontdesk/frontdesk-date-time';
import { cn } from '@/lib/utils';
import { DEFAULT_GUEST_SERVICE_CATALOG, type GuestServiceCatalogItem } from '@/lib/guest-service-catalog';
import {
  STAFF_QUICK_REPLIES,
  computeRequestSla,
  guestStatusLabel,
  parseGuestRequestDetails,
} from '@/lib/guest-request-sla';

const REQUEST_TYPES = [
  { value: 'WAKE_UP_CALL', label: 'Wake-Up Call', icon: AlarmClock },
  { value: 'AIRPORT_TRANSFER', label: 'Airport Transfer', icon: Car },
  { value: 'EXTRA_BED', label: 'Extra Bed', icon: Sparkles },
  { value: 'ROOM_SERVICE', label: 'Room Service', icon: Utensils },
  { value: 'LAUNDRY', label: 'Laundry', icon: Sparkles },
  { value: 'SPECIAL_REQUEST', label: 'Special Request', icon: Bell },
  { value: 'OTHER', label: 'Other', icon: Bell },
] as const;

const STATUS_TABS = ['ALL', 'PENDING', 'ACKNOWLEDGED', 'IN_PROGRESS', 'COMPLETED'] as const;

export default function FrontDeskRequestsPage() {
  const router = useRouter();
  const { propertyId } = useProperty();
  const { provider } = useLodgeCoreProvider();
  const queryClient = useQueryClient();

  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [createOpen, setCreateOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [replyTicket, setReplyTicket] = useState<any | null>(null);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  useEffect(() => {
    const tick = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(tick);
  }, []);

  const [form, setForm] = useState({
    catalogItemId: '',
    reservationId: '',
    type: 'WAKE_UP_CALL',
    scheduledFor: '',
    description: '',
    charge: '',
    postChargeToFolio: false,
    pricingMode: 'FULL' as 'FULL' | 'DISCOUNT' | 'WAIVER',
    discountFinalFee: '',
    concessionReason: '',
  });

  const { data: catalogItems = DEFAULT_GUEST_SERVICE_CATALOG } = useQuery<GuestServiceCatalogItem[]>({
    queryKey: ['frontdesk', 'guest-service-catalog', propertyId],
    enabled: !!propertyId && !!provider.guestRequests?.getCatalog,
    queryFn: async () => {
      const res = await provider.guestRequests!.getCatalog!(propertyId!);
      const raw = res?.data?.items ?? res?.items ?? null;
      return Array.isArray(raw) && raw.length > 0 ? raw : DEFAULT_GUEST_SERVICE_CATALOG;
    },
  });

  const activeCatalog = useMemo(
    () => catalogItems.filter((item) => item.active),
    [catalogItems],
  );
  const selectedCatalogItem = useMemo(
    () => activeCatalog.find((item) => item.id === form.catalogItemId) ?? null,
    [activeCatalog, form.catalogItemId],
  );
  const priceLocked = Boolean(selectedCatalogItem && !selectedCatalogItem.allowPriceOverride);

  const { data: requests = [], isLoading } = useQuery({
    queryKey: ['frontdesk', 'guest-requests', propertyId, statusFilter, typeFilter],
    enabled: !!propertyId && !!provider.guestRequests,
    refetchInterval: 20_000,
    queryFn: async () => {
      const res = await provider.guestRequests!.list(propertyId!, {
        status: statusFilter,
        type: typeFilter,
      });
      const list = Array.isArray(res?.data) ? res.data : Array.isArray(res?.data?.data) ? res.data.data : [];
      return list;
    },
  });

  const { data: activeReservations = [] } = useQuery({
    queryKey: ['frontdesk', 'active-res-for-requests', propertyId],
    enabled: !!propertyId && createOpen,
    queryFn: async () => {
      const res = await provider.reservations.list(propertyId!, { status: 'CHECKED_IN', pageSize: '100' });
      const items = res?.data?.data ?? res?.data?.items ?? res?.data ?? [];
      return Array.isArray(items) ? items : [];
    },
  });

  const enrichedRequests = useMemo(() => {
    const list = Array.isArray(requests) ? requests : [];
    const mapped = list.map((r: any) => {
      const meta = parseGuestRequestDetails(r.details, r.type);
      const sla = computeRequestSla({
        status: r.status,
        requestedAt: r.requestedAt || r.createdAt || new Date().toISOString(),
        completedAt: r.completedAt,
        slaMinutes: meta.slaMinutes,
        nowMs,
      });
      return { ...r, _meta: meta, _sla: sla };
    });

    const rank = (item: any) => {
      if (item.status === 'CANCELLED') return 5;
      if (item.status === 'COMPLETED') return 4;
      if (item._sla.state === 'overdue') return 0;
      if (item.status === 'PENDING') return 1;
      if (item._sla.state === 'warning') return 2;
      return 3;
    };

    return mapped.sort((a: any, b: any) => {
      const ra = rank(a);
      const rb = rank(b);
      if (ra !== rb) return ra - rb;
      return new Date(a.requestedAt || a.createdAt || 0).getTime() - new Date(b.requestedAt || b.createdAt || 0).getTime();
    });
  }, [requests, nowMs]);

  const stats = useMemo(() => {
    return {
      total: enrichedRequests.length,
      pending: enrichedRequests.filter((r: any) => r.status === 'PENDING').length,
      overdue: enrichedRequests.filter((r: any) => r._sla.state === 'overdue').length,
      completed: enrichedRequests.filter((r: any) => r.status === 'COMPLETED').length,
    };
  }, [enrichedRequests]);

  const handleSendReply = async (e: React.FormEvent, autoAccept = false) => {
    e.preventDefault();
    if (!replyTicket || !replyText.trim()) return;
    if (!provider.guestRequests?.reply) {
      toast.error('2-way guest replies require an online connection.');
      return;
    }
    setSendingReply(true);
    try {
      const nextStatus = autoAccept && replyTicket.status === 'PENDING' ? 'ACKNOWLEDGED' : undefined;
      const res = await provider.guestRequests.reply(replyTicket.id, replyText.trim(), nextStatus);
      if (res?.error) throw new Error(res.error);
      toast.success(nextStatus ? 'Reply sent & ticket accepted' : 'Reply sent to guest');
      setReplyText('');
      setReplyTicket(null);
      await queryClient.invalidateQueries({ queryKey: ['frontdesk', 'guest-requests', propertyId] });
    } catch (err: any) {
      toast.error(err?.message || 'Failed to send reply');
    } finally {
      setSendingReply(false);
    }
  };

  const handleStatusChange = async (id: string, status: string, req?: any) => {
    if (!provider.guestRequests) return;
    if (status === 'CANCELLED' && Number(req?.charge || 0) > 0) {
      const ok = window.confirm(
        `Cancel this request and automatically reverse the posted folio charge (₦${Number(req.charge).toLocaleString()}, including Net + VAT + Service Charge)?`,
      );
      if (!ok) return;
    }
    setBusyId(id);
    try {
      const res = await provider.guestRequests.updateStatus(id, status);
      if (res?.error) throw new Error(res.error);
      const rev = Number(res?.data?.reversedAmount ?? 0);
      toast.success(
        status === 'CANCELLED' && rev > 0
          ? `Request cancelled & ₦${rev.toLocaleString()} reversed from guest folio`
          : `Request marked ${status.toLowerCase().replace('_', ' ')}`,
      );
      await queryClient.invalidateQueries({ queryKey: ['frontdesk', 'guest-requests', propertyId] });
      await queryClient.invalidateQueries({ queryKey: ['frontdesk', 'dashboard', propertyId] });
    } catch (e: any) {
      toast.error(e?.message || 'Failed to update request');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!propertyId || !provider.guestRequests) return;
    if (!form.reservationId || !form.description.trim()) {
      toast.error('Please select a guest and enter a description.');
      return;
    }

    const isConcession = Boolean(
      selectedCatalogItem && selectedCatalogItem.price > 0 && form.pricingMode !== 'FULL',
    );
    let concessionPayload: {
      catalogItemId: string;
      serviceName: string;
      concessionType: 'WAIVER' | 'DISCOUNT';
      catalogPrice: number;
      finalFee: number;
      reason: string;
    } | null = null;

    if (isConcession && selectedCatalogItem) {
      const reason = form.concessionReason.trim();
      if (reason.length < 3) {
        toast.error('Please enter a reason for Management & Night Audit.');
        return;
      }
      const finalFee = form.pricingMode === 'WAIVER' ? 0 : Number(form.discountFinalFee);
      if (
        form.pricingMode === 'DISCOUNT' &&
        (!Number.isFinite(finalFee) || finalFee <= 0 || finalFee >= selectedCatalogItem.price)
      ) {
        toast.error(`Discounted fee must be between 1 and ${selectedCatalogItem.price - 1}.`);
        return;
      }
      concessionPayload = {
        catalogItemId: selectedCatalogItem.id,
        serviceName: selectedCatalogItem.name,
        concessionType: form.pricingMode === 'DISCOUNT' ? 'DISCOUNT' : 'WAIVER',
        catalogPrice: selectedCatalogItem.price,
        finalFee,
        reason,
      };
    }

    setSubmitting(true);
    try {
      const isLockedFullCatalog = Boolean(
        selectedCatalogItem && selectedCatalogItem.price > 0 && form.pricingMode === 'FULL',
      );
      const isLockedFreeCatalog = Boolean(
        selectedCatalogItem && selectedCatalogItem.price <= 0 && !selectedCatalogItem.allowPriceOverride,
      );
      const chargeNum = isLockedFullCatalog
        ? selectedCatalogItem!.price
        : isLockedFreeCatalog
          ? null
          : form.charge.trim()
            ? Number(form.charge)
            : null;
      const payload = {
        propertyId,
        reservationId: form.reservationId,
        type: form.type,
        description: form.description.trim(),
        scheduledFor: form.scheduledFor ? new Date(form.scheduledFor).toISOString() : null,
        charge: concessionPayload
          ? concessionPayload.finalFee
          : chargeNum !== null && Number.isFinite(chargeNum)
            ? chargeNum
            : null,
        postChargeToFolio: concessionPayload
          ? false
          : form.postChargeToFolio && !!chargeNum && chargeNum > 0,
        ...(concessionPayload ? { concession: concessionPayload } : {}),
      };

      const res = await provider.guestRequests.create(payload);
      if (res?.error) throw new Error(res.error);

      toast.success(
        concessionPayload
          ? `${concessionPayload.concessionType === 'DISCOUNT' ? 'Discount' : 'Waiver'} request saved & queued for Management Approval Center (offline-ready)`
          : 'Guest request logged (offline-ready)',
      );
      setCreateOpen(false);
      setForm({
        catalogItemId: '',
        reservationId: '',
        type: 'WAKE_UP_CALL',
        scheduledFor: '',
        description: '',
        charge: '',
        postChargeToFolio: false,
        pricingMode: 'FULL',
        discountFinalFee: '',
        concessionReason: '',
      });
      await queryClient.invalidateQueries({ queryKey: ['frontdesk', 'guest-requests', propertyId] });
      await queryClient.invalidateQueries({ queryKey: ['frontdesk', 'dashboard', propertyId] });
    } catch (e: any) {
      toast.error(e?.message || 'Failed to create request');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#09090B] text-white px-4 py-6 sm:px-6 lg:px-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => goBack(router, '/frontdesk')}
          className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.07] transition"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Desk
        </button>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-2 rounded-xl bg-[#E5C17B] px-4 py-2 text-xs font-bold text-[#09090B] hover:bg-[#f0cf8c] transition"
        >
          <Plus className="h-4 w-4" /> New Wake-Up / Request
        </button>
      </div>

      <FrontDeskHeroHeader
        eyebrow="Guest Messaging & Services · Live Inbox"
        title="Guest Requests & Messages"
        description="Unified inbox for room QR requests, wake-up calls, airport transfers, and guest messages with live SLA timers and 2-way replies."
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <FrontDeskMetricTile label="Visible Tickets" value={String(stats.total)} icon={<Bell className="h-5 w-5" />} />
        <FrontDeskMetricTile label="New / Pending" value={String(stats.pending)} icon={<AlarmClock className="h-5 w-5" />} tone={stats.pending > 0 ? 'amber' : 'gold'} />
        <FrontDeskMetricTile label="Overdue SLA" value={String(stats.overdue)} icon={<Clock className="h-5 w-5" />} tone={stats.overdue > 0 ? 'amber' : 'gold'} />
        <FrontDeskMetricTile label="Done" value={String(stats.completed)} icon={<CheckCircle2 className="h-5 w-5" />} tone="emerald" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {STATUS_TABS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatusFilter(s)}
              className={cn(
                'rounded-full px-3 py-1.5 text-xs font-semibold transition border',
                statusFilter === s
                  ? 'border-[#E5C17B] bg-[#E5C17B]/15 text-[#E5C17B]'
                  : 'border-white/10 bg-white/[0.02] text-slate-400 hover:text-white',
              )}
            >
              {s === 'ALL' ? 'All' : guestStatusLabel(s)}
            </button>
          ))}
        </div>
        <FrontDeskDropdown
          value={typeFilter}
          onChange={setTypeFilter}
          placeholder="All Types"
          className="w-48"
          options={[
            { value: 'ALL', label: 'All Types' },
            ...REQUEST_TYPES.map((t) => {
              const Icon = t.icon;
              return { value: t.value, label: t.label, icon: <Icon className="h-3.5 w-3.5" /> };
            }),
          ]}
        />
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-16 text-slate-400 text-sm gap-2">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading guest requests…
        </div>
      ) : enrichedRequests.length === 0 ? (
        <FrontDeskEmptyState
          icon={<AlarmClock className="h-6 w-6" />}
          title="No guest requests here"
          description="Requests sent from Room QR codes or logged by Front Desk will appear here with live timers."
        />
      ) : (
        <div className="grid gap-3">
          {enrichedRequests.map((req: any) => {
            const typeMeta = REQUEST_TYPES.find((t) => t.value === req.type) ?? REQUEST_TYPES[REQUEST_TYPES.length - 1];
            const Icon = typeMeta.icon;
            const isDone = req.status === 'COMPLETED' || req.status === 'CANCELLED';
            const meta = req._meta;
            const sla = req._sla;
            const isOverdue = sla.state === 'overdue';
            const isWarning = sla.state === 'warning';
            const lastMsg = meta.messages.length > 0 ? meta.messages[meta.messages.length - 1] : null;
            return (
              <div
                key={req.id}
                className={cn(
                  'rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition',
                  isOverdue
                    ? 'border-rose-500/45 bg-rose-500/[0.06]'
                    : isWarning
                      ? 'border-amber-500/35 bg-amber-500/[0.04]'
                      : 'border-white/[0.08] bg-[#111115]',
                )}
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className={cn(
                    'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border',
                    isOverdue
                      ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                      : req.type === 'WAKE_UP_CALL'
                        ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                        : 'border-[#E5C17B]/25 bg-[#E5C17B]/10 text-[#E5C17B]',
                  )}>
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-white">{meta.categoryLabel || typeMeta.label}</span>
                      <span className="rounded-md bg-white/[0.06] px-2 py-0.5 text-[11px] font-semibold text-slate-200">
                        Room {req.roomNumber || '—'}
                      </span>
                      {meta.source === 'ROOM_QR' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/15 border border-indigo-400/35 px-2 py-0.5 text-[10px] font-bold text-indigo-200">
                          <QrCode className="h-2.5 w-2.5" /> QR
                        </span>
                      )}
                      {meta.source === 'PORTAL' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/15 border border-sky-400/35 px-2 py-0.5 text-[10px] font-bold text-sky-200">
                          PORTAL
                        </span>
                      )}
                      {req.isVip && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#E5C17B]/15 border border-[#E5C17B]/40 px-2 py-0.5 text-[10px] font-bold text-[#E5C17B]">
                          <Crown className="h-2.5 w-2.5" /> VIP
                        </span>
                      )}
                      <FrontDeskStatusBadge status={req.status} />
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold tabular-nums',
                          sla.state === 'overdue'
                            ? 'border-rose-500/50 bg-rose-500/20 text-rose-200'
                            : sla.state === 'warning'
                              ? 'border-amber-500/45 bg-amber-500/15 text-amber-200'
                              : sla.state === 'completed'
                                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                                : 'border-white/10 bg-white/[0.04] text-slate-300',
                        )}
                      >
                        <Clock className="h-2.5 w-2.5" />
                        {sla.label}
                      </span>
                      {req.details?.concessionStatus === 'PENDING' && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                          Approval Pending · {req.details?.concessionType === 'DISCOUNT' ? 'Discount' : 'Waiver'}
                        </span>
                      )}
                      {req.details?.concessionStatus === 'APPROVED' && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                          {req.details?.concessionType === 'DISCOUNT' ? 'Discount' : 'Waiver'} Approved
                        </span>
                      )}
                      {req.details?.concessionStatus === 'REJECTED' && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/35 bg-rose-500/10 px-2 py-0.5 text-[10px] font-bold text-rose-300">
                          {req.details?.concessionType === 'DISCOUNT' ? 'Discount' : 'Waiver'} Rejected
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-300">{req.description}</p>
                    {lastMsg && meta.messages.length > 0 && (
                      <p className="mt-1 text-[11px] text-slate-400 truncate">
                        <span className={lastMsg.sender === 'STAFF' ? 'text-[#E5C17B] font-semibold' : 'text-indigo-300 font-semibold'}>
                          {lastMsg.senderName}:
                        </span>{' '}
                        {lastMsg.text}
                      </p>
                    )}
                    <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                      <span>{req.guestName}</span>
                      {(req.requestedAt || req.createdAt) && (
                        <span>Sent {format(new Date(req.requestedAt || req.createdAt), 'HH:mm')}</span>
                      )}
                      {req.scheduledFor && (
                        <span className="text-amber-300/90 font-medium">
                          Due: {format(new Date(req.scheduledFor), 'EEE d MMM · HH:mm')}
                        </span>
                      )}
                      {req.charge != null && Number(req.charge) > 0 && (
                        <span className="text-emerald-300 font-medium">
                          ₦{Number(req.charge).toLocaleString()}
                          {req.details?.concessionStatus === 'PENDING' ? ' (pending approval)' : ''}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setReplyTicket(req);
                      setReplyText('');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.04] px-3 py-1.5 text-[11px] font-semibold text-slate-200 hover:border-[#E5C17B]/40 hover:text-[#F3DDA8]"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    Reply{meta.messages.length > 0 ? ` (${meta.messages.length})` : ''}
                  </button>
                  {!isDone && (
                    <>
                      {req.status === 'PENDING' && (
                        <button
                          type="button"
                          disabled={busyId === req.id}
                          onClick={() => handleStatusChange(req.id, 'ACKNOWLEDGED')}
                          className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/20 disabled:opacity-50"
                        >
                          Accept
                        </button>
                      )}
                      {req.status === 'ACKNOWLEDGED' && (
                        <button
                          type="button"
                          disabled={busyId === req.id}
                          onClick={() => handleStatusChange(req.id, 'IN_PROGRESS')}
                          className="rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3 py-1.5 text-[11px] font-semibold text-indigo-300 hover:bg-indigo-500/20 disabled:opacity-50"
                        >
                          Start
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => handleStatusChange(req.id, 'COMPLETED')}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 px-3 py-1.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Done
                      </button>
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => handleStatusChange(req.id, 'CANCELLED', req)}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] text-slate-400 hover:text-rose-300 hover:border-rose-500/30 disabled:opacity-50"
                        title="Cancel request"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="bg-[#111115] border border-white/10 text-white max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-white">New Wake-Up Call / Guest Request</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreate} className="space-y-4 mt-2">
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">In-House Guest</label>
              <div className="mt-1">
                <FrontDeskDropdown
                  value={form.reservationId || '__NONE__'}
                  onChange={(v) => setForm((f) => ({ ...f, reservationId: !v || v === '__NONE__' ? '' : v }))}
                  placeholder="Select guest & room…"
                  options={[
                    { value: '__NONE__', label: 'Select guest & room…' },
                    ...activeReservations.map((r: any) => {
                      const roomNo = r.reservationRooms?.[0]?.room?.number || r.roomNumber || '—';
                      const gName = r.primaryGuest ? `${r.primaryGuest.firstName} ${r.primaryGuest.lastName}` : (r.guestName || 'Guest');
                      return {
                        value: r.id,
                        label: `Room ${roomNo} — ${gName}`,
                        sublabel: r.confirmationNumber ? `Ref ${r.confirmationNumber}` : undefined,
                      };
                    }),
                  ]}
                />
              </div>
            </div>
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Service (from Admin catalog)</label>
              <div className="mt-1">
                <FrontDeskDropdown
                  value={form.catalogItemId || '__CUSTOM__'}
                  placeholder="Custom request (manual)"
                  className="border-[#E5C17B]/35"
                  onChange={(v) => {
                    const id = !v || v === '__CUSTOM__' ? '' : v;
                    const found = activeCatalog.find((c) => c.id === id);
                    if (found) {
                      setForm((f) => ({
                        ...f,
                        catalogItemId: id,
                        type: found.type,
                        charge: found.price > 0 ? String(found.price) : '',
                        postChargeToFolio: found.price > 0,
                        description: f.description.trim() ? f.description : found.name,
                        pricingMode: 'FULL',
                        discountFinalFee: '',
                        concessionReason: '',
                      }));
                    } else {
                      setForm((f) => ({
                        ...f,
                        catalogItemId: '',
                        pricingMode: 'FULL',
                        discountFinalFee: '',
                        concessionReason: '',
                      }));
                    }
                  }}
                  options={[
                    { value: '__CUSTOM__', label: 'Custom request (manual)', sublabel: 'Enter type and optional charge manually' },
                    ...activeCatalog.map((item) => ({
                      value: item.id,
                      label: item.name,
                      sublabel: item.unit === 'PER_NIGHT' ? 'Per night' : item.unit === 'PER_GUEST' ? 'Per guest' : 'Per request',
                      badge: item.price > 0 ? `₦${item.price.toLocaleString()}` : 'Free',
                      badgeColor: item.price > 0 ? 'bg-[#E5C17B]/15 text-[#F3DDA8]' : 'bg-emerald-500/15 text-emerald-300',
                    })),
                  ]}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Type</label>
                <div className="mt-1">
                  <FrontDeskDropdown
                    value={form.type}
                    disabled={Boolean(selectedCatalogItem)}
                    placeholder="Type"
                    onChange={(v) => setForm((f) => ({ ...f, type: v }))}
                    options={REQUEST_TYPES.map((t) => {
                      const Icon = t.icon;
                      return { value: t.value, label: t.label, icon: <Icon className="h-3.5 w-3.5" /> };
                    })}
                  />
                </div>
              </div>
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Scheduled For</label>
                <div className="mt-1">
                  <FrontDeskDateTimePicker
                    value={form.scheduledFor}
                    onChange={(next) => setForm((f) => ({ ...f, scheduledFor: next }))}
                    placeholder="Select date & time"
                  />
                </div>
              </div>
            </div>
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Details</label>
              <textarea
                required
                rows={3}
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="e.g., Call at 6:00 AM sharp, or airport pickup for 2 passengers"
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white"
              />
            </div>
            {selectedCatalogItem && selectedCatalogItem.price > 0 && (
              <div className="space-y-2.5 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-200">Pricing</span>
                  <span className="text-[11px] text-amber-200/80">
                    Catalog: ₦{selectedCatalogItem.price.toLocaleString()}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {([
                    { value: 'FULL', label: 'Full Price' },
                    { value: 'DISCOUNT', label: 'Discount' },
                    { value: 'WAIVER', label: 'Waive (Comp)' },
                  ] as const).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() =>
                        setForm((f) => ({
                          ...f,
                          pricingMode: opt.value,
                          charge: opt.value === 'FULL' ? String(selectedCatalogItem.price) : f.charge,
                          postChargeToFolio: opt.value === 'FULL',
                        }))
                      }
                      className={cn(
                        'rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition',
                        form.pricingMode === opt.value
                          ? opt.value === 'FULL'
                            ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                            : opt.value === 'DISCOUNT'
                              ? 'border-sky-400/60 bg-sky-500/20 text-sky-200'
                              : 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                          : 'border-white/10 bg-[#09090B] text-slate-400 hover:text-white',
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {form.pricingMode === 'DISCOUNT' && (
                  <AmountInput
                    required
                    value={form.discountFinalFee}
                    onValueChange={(raw) => setForm((f) => ({ ...f, discountFinalFee: raw }))}
                    decimals={2}
                    currency="₦"
                    placeholder={`Discounted final fee (< ₦${selectedCatalogItem.price.toLocaleString()})`}
                    className="h-9 rounded-lg border-white/15 bg-[#09090B] pr-2.5 text-xs font-mono text-white placeholder:text-slate-500"
                  />
                )}
                {form.pricingMode !== 'FULL' && (
                  <>
                    <input
                      required
                      value={form.concessionReason}
                      onChange={(e) => setForm((f) => ({ ...f, concessionReason: e.target.value }))}
                      placeholder={`Reason for ${form.pricingMode === 'DISCOUNT' ? 'discount' : 'waiver'} (required — sent to Management & Auditor)`}
                      className="w-full rounded-lg border border-white/15 bg-[#09090B] px-2.5 py-1.5 text-xs text-white"
                    />
                    <p className="text-[10px] text-amber-200/80 leading-relaxed">
                      Creates an approval request in the <strong>Management Approval Center</strong> and appears as a blocker in the <strong>Night Audit Wizard</strong> until reviewed. No folio charge is posted until approved.
                    </p>
                  </>
                )}
              </div>
            )}
            {selectedCatalogItem && selectedCatalogItem.price > 0 && form.pricingMode === 'FULL' && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.06] px-3.5 py-2.5">
                  <div className="min-w-0">
                    <p className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                      <Lock className="h-3 w-3" />
                      Full Price · Locked
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Use Discount or Waive above to request a price change.
                    </p>
                  </div>
                  <p className="shrink-0 font-mono text-base font-bold text-emerald-200 tabular-nums">
                    ₦{selectedCatalogItem.price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.postChargeToFolio}
                    onChange={(e) => setForm((f) => ({ ...f, postChargeToFolio: e.target.checked }))}
                    className="rounded border-white/20"
                  />
                  Post to guest folio
                </label>
                <p className="text-[11px] text-slate-400">
                  Posted charges are tax-inclusive and automatically split into <strong className="text-slate-200">Net + VAT + Service Charge</strong>. Cancelling a request automatically voids its posted charge lines.
                </p>
              </div>
            )}
            {selectedCatalogItem && selectedCatalogItem.price <= 0 && !selectedCatalogItem.allowPriceOverride && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.05] px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                    <Lock className="h-3 w-3" />
                    Complimentary · Locked
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    No charge applies to this catalog service.
                  </p>
                </div>
                <p className="shrink-0 font-mono text-base font-bold text-emerald-200 tabular-nums">
                  ₦0.00
                </p>
              </div>
            )}
            {(!selectedCatalogItem || (selectedCatalogItem.price <= 0 && selectedCatalogItem.allowPriceOverride)) && (
              <>
                <div className="grid grid-cols-2 gap-3 items-end">
                  <div>
                    <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Charge (optional)
                    </label>
                    <div className="mt-1">
                      <AmountInput
                        value={form.charge}
                        onValueChange={(raw) => setForm((f) => ({ ...f, charge: raw }))}
                        decimals={2}
                        currency="₦"
                        placeholder="0.00"
                        className="h-9 rounded-xl border-white/10 bg-[#09090B] pr-3 text-xs font-mono text-white placeholder:text-slate-500"
                      />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-slate-300 pb-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.postChargeToFolio}
                      onChange={(e) => setForm((f) => ({ ...f, postChargeToFolio: e.target.checked }))}
                      className="rounded border-white/20"
                    />
                    Post to guest folio
                  </label>
                </div>
                <p className="text-[11px] text-slate-400 -mt-2">
                  Posted charges are tax-inclusive and automatically split into <strong className="text-slate-200">Net + VAT + Service Charge</strong>. Cancelling a request automatically voids its posted charge lines.
                </p>
              </>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-xl border border-white/10 px-4 py-2 text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-[#E5C17B] px-4 py-2 text-xs font-bold text-[#09090B] disabled:opacity-50"
              >
                {submitting
                  ? 'Saving…'
                  : selectedCatalogItem && selectedCatalogItem.price > 0 && form.pricingMode !== 'FULL'
                    ? 'Submit Approval Request'
                    : 'Save Request'}
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* 2-Way Guest Message & Reply Dialog */}
      <Dialog open={Boolean(replyTicket)} onOpenChange={(o) => { if (!o) { setReplyTicket(null); setReplyText(''); } }}>
        <DialogContent className="bg-[#111115] border border-white/10 text-white max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-white">
              <MessageSquare className="h-4 w-4 text-[#E5C17B]" />
              Room {replyTicket?.roomNumber || '—'} · {replyTicket?._meta?.categoryLabel || replyTicket?.type?.replace(/_/g, ' ')}
            </DialogTitle>
          </DialogHeader>
          {replyTicket && (
            <div className="space-y-4 mt-1">
              <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                <span>{replyTicket.guestName}</span>
                <span className="tabular-nums font-semibold text-amber-300">{replyTicket._sla?.label}</span>
              </div>

              <div className="max-h-56 overflow-y-auto space-y-2 rounded-xl border border-white/[0.08] bg-[#09090B] p-3">
                {(!replyTicket._meta?.messages || replyTicket._meta.messages.length === 0) ? (
                  <p className="text-xs text-slate-300">{replyTicket.description}</p>
                ) : (
                  replyTicket._meta.messages.map((m: any) => (
                    <div key={m.id} className={cn('flex flex-col', m.sender === 'STAFF' ? 'items-end' : 'items-start')}>
                      <div
                        className={cn(
                          'max-w-[85%] rounded-xl px-3 py-2 text-xs',
                          m.sender === 'STAFF'
                            ? 'bg-[#E5C17B]/15 border border-[#E5C17B]/35 text-[#F3DDA8]'
                            : 'bg-white/[0.06] border border-white/10 text-white',
                        )}
                      >
                        <p className="text-[10px] font-bold opacity-65 mb-0.5">{m.senderName}</p>
                        <p>{m.text}</p>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="space-y-1.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Quick Replies</p>
                <div className="flex flex-wrap gap-1.5">
                  {STAFF_QUICK_REPLIES.map((qr) => (
                    <button
                      key={qr}
                      type="button"
                      onClick={() => setReplyText(qr)}
                      className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] text-slate-300 hover:border-[#E5C17B]/40 hover:text-[#F3DDA8] text-left"
                    >
                      {qr}
                    </button>
                  ))}
                </div>
              </div>

              <form onSubmit={(e) => void handleSendReply(e, false)} className="space-y-3">
                <textarea
                  rows={2}
                  required
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Write a message to the guest…"
                  className="w-full resize-none rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white focus:border-[#E5C17B]/60 focus:outline-none"
                />
                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => { setReplyTicket(null); setReplyText(''); }}
                    className="rounded-xl border border-white/10 px-3.5 py-2 text-xs text-slate-300"
                  >
                    Close
                  </button>
                  {replyTicket.status === 'PENDING' && (
                    <button
                      type="button"
                      disabled={sendingReply || !replyText.trim()}
                      onClick={(e) => void handleSendReply(e as any, true)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 px-3.5 py-2 text-xs font-bold text-sky-200 hover:bg-sky-500/25 disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" /> Reply &amp; Accept
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={sendingReply || !replyText.trim()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#E5C17B] px-4 py-2 text-xs font-bold text-[#09090B] hover:bg-[#f0cf8c] disabled:opacity-50"
                  >
                    {sendingReply ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                    Send Reply
                  </button>
                </div>
              </form>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
