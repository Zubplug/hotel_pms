'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  ArrowRight,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  Clock,
  CreditCard,
  DoorOpen,
  MessageCircle,
  RefreshCw,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import { resolveSpaWorkspaceAccess } from '@/lib/spa/workspace-access';
import {
  SpaEmptyState,
  SpaKpiCard,
  SpaPageHeader,
  SpaSectionCard,
} from '@/components/spa/admin/SpaAdminPrimitives';
import { PosWalkInGuestModal } from '@/components/spa/pos/PosWalkInGuestModal';

export default function SpaReceptionDashboardPage() {
  const { provider } = useLodgeCoreProvider();
  const { data: session } = useLodgeCoreSession();
  const access = useMemo(
    () => resolveSpaWorkspaceAccess(session?.user as any),
    [session?.user],
  );

  const [loading, setLoading] = useState(true);
  const [branchName, setBranchName] = useState('Spa Reception');
  const [appointments, setAppointments] = useState<any[]>([]);
  const [therapists, setTherapists] = useState<any[]>([]);
  const [rooms, setRooms] = useState<any[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [walkInOpen, setWalkInOpen] = useState(false);

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    try {
      const today = new Date().toISOString().slice(0, 10);
      const res = await provider.spa.getSnapshot({ date: today });
      if (res.error) toast.error(res.error);
      const snap = res.data ?? {};
      if (snap.locations?.[0]?.name) setBranchName(snap.locations[0].name);
      setAppointments(Array.isArray(snap.appointments) ? snap.appointments : []);
      setTherapists(Array.isArray(snap.therapists) ? snap.therapists : []);
      setRooms(Array.isArray(snap.rooms) ? snap.rooms : []);
    } finally {
      setLoading(false);
    }
  }, [provider.spa]);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  const counts = useMemo(() => {
    let expected = 0;
    let checkedIn = 0;
    let inProgress = 0;
    let completed = 0;
    let checkoutReady = 0;
    let walkIns = 0;

    for (const a of appointments) {
      const st = String(a.status || '').toUpperCase();
      if (['BOOKED', 'CONFIRMED', 'PENDING', 'SCHEDULED'].includes(st)) expected++;
      else if (st === 'CHECKED_IN' || st === 'WAITING') checkedIn++;
      else if (st === 'IN_PROGRESS') inProgress++;
      else if (st === 'COMPLETED') {
        completed++;
        if (!a.posOrderId && String(a.posOrder?.paymentStatus || '').toUpperCase() !== 'PAID') {
          checkoutReady++;
        }
      }
      if (a.customerType === 'WALK_IN' || a.isWalkIn) walkIns++;
    }

    const availableRooms = rooms.filter(
      (r) => String(r.status || 'AVAILABLE').toUpperCase() === 'AVAILABLE',
    ).length;
    const activeTherapists = therapists.filter((t) => t.isActive !== false).length;

    return {
      total: appointments.length,
      expected,
      checkedIn,
      inProgress,
      completed,
      checkoutReady,
      walkIns,
      availableRooms,
      activeTherapists,
    };
  }, [appointments, rooms, therapists]);

  const arrivalsQueue = useMemo(
    () =>
      appointments.filter((a) =>
        ['BOOKED', 'CONFIRMED', 'PENDING', 'SCHEDULED', 'CHECKED_IN', 'WAITING'].includes(
          String(a.status || '').toUpperCase(),
        ),
      ),
    [appointments],
  );

  const checkoutQueue = useMemo(
    () =>
      appointments.filter(
        (a) =>
          String(a.status || '').toUpperCase() === 'COMPLETED' &&
          String(a.posOrder?.paymentStatus || '').toUpperCase() !== 'PAID',
      ),
    [appointments],
  );

  const handleCheckIn = async (appointmentId: string) => {
    setBusyId(appointmentId);
    const res = await provider.spa.updateAppointmentStatus(appointmentId, 'CHECK_IN');
    setBusyId(null);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Guest checked in and added to live queue');
    await loadSnapshot();
  };

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5 overflow-x-hidden">
      <SpaPageHeader
        eyebrow="Front Desk Operations"
        title={branchName}
        description="Coordinate guest arrivals, check-ins, therapist assignments, treatment rooms, and checkout handoffs."
        actions={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <button
              type="button"
              onClick={() => void loadSnapshot()}
              disabled={loading}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3.5 text-xs font-semibold text-slate-200 hover:bg-white/[0.09]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => setWalkInOpen(true)}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[#d894a3]/35 bg-[#d894a3]/10 px-3.5 text-xs font-semibold text-[#f1c7d0] hover:bg-[#d894a3]/20"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Walk-in
            </button>
            <Link
              href="/spa-desk/calendar"
              className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-4 text-xs font-bold text-[#15080d] sm:flex-none"
            >
              <CalendarPlus className="h-4 w-4" />
              New Booking
            </Link>
          </div>
        }
      />

      {/* Quick Reception Actions */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        {[
          {
            label: 'New Booking',
            href: '/spa-desk/calendar',
            icon: CalendarPlus,
            cls: 'border-[#d894a3]/35 bg-[#d894a3]/[0.1] text-[#f1c7d0] hover:bg-[#d894a3]/20',
          },
          {
            label: 'Live Floor Board',
            href: '/spa-desk/live',
            icon: Activity,
            cls: 'border-teal-400/30 bg-teal-500/[0.09] text-teal-200 hover:bg-teal-500/15',
          },
          {
            label: 'Consultations',
            href: '/spa-desk/consultations',
            icon: MessageCircle,
            cls: 'border-sky-400/30 bg-sky-500/[0.09] text-sky-200 hover:bg-sky-500/15',
          },
          {
            label: 'Find Guest',
            href: '/spa-desk/customers',
            icon: Users,
            cls: 'border-white/[0.1] bg-[#0c1624] text-slate-100 hover:border-white/[0.2]',
          },
          {
            label: 'View Schedule',
            href: '/spa-desk/calendar',
            icon: CalendarDays,
            cls: 'border-white/[0.1] bg-[#0c1624] text-slate-100 hover:border-white/[0.2]',
          },
          ...(access.canAccessPos
            ? [
                {
                  label: 'Open POS',
                  href: '/spa-pos',
                  icon: CreditCard,
                  cls: 'border-emerald-400/35 bg-emerald-500/[0.12] text-emerald-200 hover:bg-emerald-500/20',
                },
              ]
            : [
                {
                  label: 'Ready Queue',
                  href: '/spa-desk/live',
                  icon: CheckCircle2,
                  cls: 'border-amber-400/30 bg-amber-500/[0.09] text-amber-200 hover:bg-amber-500/15',
                },
              ]),
        ].map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.label}
              href={item.href}
              className={`flex min-h-[58px] flex-col items-center justify-center gap-1.5 rounded-2xl border px-3 py-3 text-center text-xs font-semibold transition ${item.cls}`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <SpaKpiCard
          label="Today's Appointments"
          value={loading ? '—' : counts.total}
          sublabel={`${counts.expected} expected · ${counts.walkIns} walk-in`}
          icon={CalendarDays}
          tone="rose"
          href="/spa-desk/calendar"
        />
        <SpaKpiCard
          label="Waiting / Checked-in"
          value={loading ? '—' : counts.checkedIn}
          sublabel={`${counts.inProgress} in progress now`}
          icon={Clock}
          tone="amber"
          href="/spa-desk/live"
        />
        <SpaKpiCard
          label="Ready for Checkout"
          value={loading ? '—' : counts.checkoutReady}
          sublabel={`${counts.completed} completed today`}
          icon={CheckCircle2}
          tone="teal"
          href={access.canAccessPos ? '/spa-pos' : '/spa-desk/live'}
        />
        <SpaKpiCard
          label="Rooms & Staff"
          value={loading ? '—' : `${counts.availableRooms}/${rooms.length}`}
          sublabel={`${counts.activeTherapists} specialist(s) active`}
          icon={DoorOpen}
          tone="sky"
        />
      </div>

      {/* Main Split: Arrivals & Ready for Checkout */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <SpaSectionCard
          title={`Arrivals & Waiting Queue (${arrivalsQueue.length})`}
          subtitle="Check guests in on arrival so therapists see them immediately on the Live Floor Board."
          icon={Users}
          className="lg:col-span-2"
          action={
            <Link
              href="/spa-desk/live"
              className="text-xs font-semibold text-[#e5aeb9] hover:underline"
            >
              Live Floor →
            </Link>
          }
        >
          {arrivalsQueue.length === 0 ? (
            <SpaEmptyState
              compact
              icon={CalendarDays}
              title="No guests currently waiting or expected"
              description="Book a walk-in or scheduled appointment from the calendar."
              action={
                <Link
                  href="/spa-desk/calendar"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-4 text-xs font-bold text-[#15080d]"
                >
                  Open Calendar
                </Link>
              }
            />
          ) : (
            <div className="space-y-2.5">
              {arrivalsQueue.slice(0, 8).map((a) => {
                const st = String(a.status || '').toUpperCase();
                const isWaiting = st === 'CHECKED_IN' || st === 'WAITING';
                return (
                  <div
                    key={a.id}
                    className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-white/[0.07] bg-[#08111e] p-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-semibold text-white">
                          {a.customerName || 'Guest'}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                            isWaiting
                              ? 'border-amber-400/35 bg-amber-500/10 text-amber-200'
                              : 'border-sky-400/30 bg-sky-500/10 text-sky-200'
                          }`}
                        >
                          {st.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-xs text-slate-400">
                        {a.scheduledStart
                          ? new Date(a.scheduledStart).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : 'Walk-in'}{' '}
                        ·{' '}
                        {Array.isArray(a.items) && a.items.length > 0
                          ? a.items
                              .map((i: any) => i.serviceNameSnapshot || i.service?.name || 'Service')
                              .join(', ')
                          : 'Scheduled visit'}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {!isWaiting ? (
                        <button
                          type="button"
                          disabled={busyId === a.id}
                          onClick={() => void handleCheckIn(a.id)}
                          className="inline-flex h-9 items-center gap-1 rounded-xl bg-teal-500 px-3.5 text-xs font-bold text-slate-950 hover:bg-teal-400 disabled:opacity-50"
                        >
                          {busyId === a.id ? 'Checking in…' : 'Check In'}
                        </button>
                      ) : (
                        <Link
                          href="/spa-desk/live"
                          className="inline-flex h-9 items-center gap-1 rounded-xl border border-amber-400/35 bg-amber-500/10 px-3 text-xs font-semibold text-amber-200"
                        >
                          Assign & Start
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </SpaSectionCard>

        {/* Right Column: Checkout Handoff + Therapists */}
        <div className="min-w-0 space-y-4">
          <SpaSectionCard
            title={`Checkout Handoff (${checkoutQueue.length})`}
            icon={CreditCard}
          >
            {checkoutQueue.length === 0 ? (
              <p className="text-xs text-slate-400">
                All completed treatments are settled.
              </p>
            ) : (
              <div className="space-y-2">
                {checkoutQueue.slice(0, 5).map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#08111e] p-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-white">
                        {a.customerName || 'Guest'}
                      </p>
                      <p className="truncate text-[10px] text-slate-400">
                        {a.appointmentNumber || String(a.id).slice(0, 8)}
                      </p>
                    </div>
                    {access.canAccessPos ? (
                      <Link
                        href={`/spa-pos/register?appointmentId=${encodeURIComponent(a.id)}`}
                        className="shrink-0 rounded-lg bg-emerald-500 px-2.5 py-1.5 text-[11px] font-bold text-[#041410]"
                      >
                        POS →
                      </Link>
                    ) : (
                      <span className="shrink-0 rounded-lg border border-amber-400/30 bg-amber-500/10 px-2 py-1 text-[10px] font-semibold text-amber-200">
                        Sent to Cashier
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </SpaSectionCard>

          <SpaSectionCard title="Specialists On Roster" icon={UserCheck}>
            {therapists.length === 0 ? (
              <p className="text-xs text-slate-400">No specialists found.</p>
            ) : (
              <div className="space-y-2">
                {therapists.slice(0, 6).map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="truncate font-medium text-white">
                      {t.displayName || t.name || 'Specialist'}
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        t.isActive === false
                          ? 'bg-white/[0.06] text-slate-400'
                          : 'bg-emerald-500/15 text-emerald-300'
                      }`}
                    >
                      {t.isActive === false ? 'Off' : 'Available'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </SpaSectionCard>
        </div>
      </div>

      <PosWalkInGuestModal
        open={walkInOpen}
        onClose={() => setWalkInOpen(false)}
        onCreated={() => void loadSnapshot()}
      />
    </div>
  );
}
