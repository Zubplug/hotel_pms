'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import { AmountInput } from '@/components/ui/amount-input';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  FRONTDESK_DIALOG_CLASS,
  FRONTDESK_INPUT_CLASS,
  FRONTDESK_SELECT_CONTENT_CLASS,
  FRONTDESK_SELECT_TRIGGER_CLASS,
  FrontDeskModalCallout,
  FrontDeskModalField,
  FrontDeskModalHeader,
} from '@/components/frontdesk/frontdesk-modal-shell';
import { Button } from '@/components/ui/button';
import { useProperty } from '@/components/PropertyProvider';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { FrontDeskCheckInDialog } from '@/components/frontdesk/FrontDeskCheckInDialog';
import { FrontDeskQuickCheckoutDialog } from '@/components/frontdesk/FrontDeskQuickCheckoutDialog';
import { FrontDeskReadCardDialog } from '@/components/frontdesk/FrontDeskReadCardDialog';
import { FrontDeskReencodeCardDialog } from '@/components/frontdesk/FrontDeskReencodeCardDialog';
import { ClientOnlyDate } from '@/components/ClientOnlyDate';
import { formatCurrency } from '@/lib/utils';
import { formatRoomNumber } from '@/lib/format-room';
import { PRIORITY_META, type GuestAlertInfo, type ReservationPriorityTypeValue } from '@/lib/guest-alerts';
import {
  UserPlus,
  CalendarPlus,
  CalendarRange,
  PackageSearch,
  Search,
  LogIn,
  LogOut,
  Users,
  Key,
  Hotel,
  CheckCircle2,
  AlertCircle,
  CreditCard,
  Ban,
  Clock,
  Briefcase,
  ArrowRight,
  Info,
  KeySquare,
  Shirt,
  ChevronRight,
  Wifi,
  TrendingUp,
  DoorOpen,
  BedDouble,
  Landmark,
  Wallet,
  ReceiptText,
  AlarmClock,
  ClipboardList,
  Crown,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useNavigationModules } from '@/lib/auth/useNavigationModules';
import { useGuestAccessMode } from '@/components/frontdesk/useGuestAccessMode';

// ─── Colour palette token helpers ──────────────────────────────────────────
const STATUS_CLASSES: Record<string, string> = {
  AVAILABLE:   'bg-emerald-500/12 text-emerald-300 border border-emerald-400/25',
  CLEAN:       'bg-emerald-500/12 text-emerald-300 border border-emerald-400/25',
  DIRTY:       'bg-amber-500/12 text-amber-300 border border-amber-400/25',
  OUT_OF_ORDER:'bg-rose-500/12 text-rose-300 border border-rose-400/25',
  MAINTENANCE: 'bg-rose-500/12 text-rose-300 border border-rose-400/25',
  OCCUPIED:    'bg-[#E5C17B]/12 text-[#F3DDA8] border border-[#E5C17B]/30',
  TURNOVER_TODAY: 'bg-amber-500/12 text-amber-300 border border-amber-400/25',
  RESERVED:    'bg-sky-500/12 text-sky-300 border border-sky-400/25',
  BLOCKED:     'bg-zinc-500/12 text-zinc-400 border border-zinc-500/20',
};

const STATUS_LABEL: Record<string, string> = {
  AVAILABLE:    'Ready',
  CLEAN:        'Ready',
  DIRTY:        'Housekeeping',
  OUT_OF_ORDER: 'Out of Order',
  MAINTENANCE:  'Maintenance',
  OCCUPIED:     'Occupied',
  TURNOVER_TODAY: 'Turnover today',
  RESERVED:     'Reserved',
  BLOCKED:      'Blocked',
};

// Animated counter hook
function useCountUp(target: number, duration = 800) {
  const [value, setValue] = useState(0);
  const raf = useRef<number>(0);
  useEffect(() => {
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min((now - start) / duration, 1);
      setValue(Math.floor(p * target));
      if (p < 1) raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [target, duration]);
  return value;
}

// ─── Sub-components ─────────────────────────────────────────────────────────

function StatCard({ label, value, icon: Icon, accent, glowColor, sub }: {
  label: string; value: number; icon: React.ElementType; accent: string; glowColor: string; sub?: string;
}) {
  const displayed = useCountUp(value);
  return (
    <div className={cn('relative overflow-hidden rounded-2xl p-6 border bg-[#111216] border-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.04),0_18px_40px_rgba(0,0,0,0.45)] flex flex-col gap-5 group cursor-default transition-all duration-300 hover:-translate-y-0.5 hover:border-[#E5C17B]/30', accent)}>
      {/* Corner glow */}
      <div className={cn('absolute -top-8 -right-8 w-32 h-32 rounded-full blur-2xl opacity-15 group-hover:opacity-25 transition-opacity pointer-events-none', glowColor)} />
      {/* Top row */}
      <div className="flex items-center justify-between relative z-10">
        <span className="text-[10px] font-semibold uppercase tracking-[0.22em] text-zinc-400">{label}</span>
        <div className={cn('w-9 h-9 rounded-xl flex items-center justify-center border', accent.includes('indigo') || accent.includes('#E5C17B') ? 'bg-[#E5C17B]/12 border-[#E5C17B]/25 text-[#F3DDA8]' : accent.includes('amber') ? 'bg-amber-500/10 border-amber-400/25 text-amber-300' : accent.includes('emerald') ? 'bg-emerald-500/10 border-emerald-400/25 text-emerald-300' : 'bg-sky-500/10 border-sky-400/25 text-sky-300')}>
          <Icon className="w-4.5 h-4.5" />
        </div>
      </div>
      {/* Value */}
      <div className="relative z-10">
        <span className="text-5xl font-bold tracking-tight text-[#F8F6F0] leading-none tabular-nums">{displayed}</span>
        {sub && <p className="mt-2 text-[11px] text-zinc-500 font-semibold">{sub}</p>}
      </div>
    </div>
  );
}

function ActionBtn({ icon: Icon, label, sub, onClick, color }: {
  icon: React.ElementType; label: string; sub?: string; onClick: () => void; color: string;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'group relative flex flex-col items-start gap-2 p-5 rounded-2xl border text-left transition-all duration-200',
        'hover:-translate-y-0.5 hover:shadow-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30',
        color,
      )}
    >
      <div className="absolute top-3 right-3 opacity-0 group-hover:opacity-100 transition-opacity">
        <ChevronRight className="w-4 h-4" />
      </div>
      <div className="w-10 h-10 rounded-xl bg-current/10 flex items-center justify-center">
        <Icon className="w-5 h-5" />
      </div>
      <div>
        <p className="font-bold text-sm leading-tight">{label}</p>
        {sub && <p className="text-[11px] opacity-60 mt-0.5">{sub}</p>}
      </div>
    </button>
  );
}

function ProgressRing({ value, label }: { value: number; label: string }) {
  const safeValue = Math.max(0, Math.min(100, value));
  const radius = 37;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (safeValue / 100) * circumference;

  return (
    <div className="relative flex h-[112px] w-[112px] items-center justify-center shrink-0">
      <svg className="absolute inset-0 h-full w-full -rotate-90" viewBox="0 0 92 92" aria-hidden="true">
        <circle cx="46" cy="46" r={radius} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="7" />
        <circle
          cx="46"
          cy="46"
          r={radius}
          fill="none"
          stroke="url(#occupancy-gradient)"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
        />
        <defs>
          <linearGradient id="occupancy-gradient" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#E5C17B" />
            <stop offset="100%" stopColor="#F6DFB0" />
          </linearGradient>
        </defs>
      </svg>
      <div className="relative text-center">
        <p className="text-2xl font-black tracking-tight text-white">{Math.round(safeValue)}%</p>
        <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500">{label}</p>
      </div>
    </div>
  );
}

function PulseItem({ icon: Icon, label, value, tone = 'indigo', onClick }: {
  icon: React.ElementType; label: string; value: string; tone?: 'indigo' | 'amber' | 'emerald' | 'rose'; onClick?: () => void;
}) {
  const tones = {
    indigo: 'text-[#E5C17B] bg-[#E5C17B]/10 border-[#E5C17B]/20',
    amber: 'text-amber-300 bg-amber-500/10 border-amber-500/15',
    emerald: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/15',
    rose: 'text-rose-300 bg-rose-500/10 border-rose-500/15',
  };
  const content = (
    <>
      <span className={cn('flex h-9 w-9 items-center justify-center rounded-xl border', tones[tone])}>
        <Icon className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-semibold text-slate-400">{label}</span>
        <span className="mt-0.5 block text-sm font-bold text-white">{value}</span>
      </span>
      {onClick && <ArrowRight className="h-4 w-4 text-slate-700 transition-all group-hover:translate-x-0.5 group-hover:text-slate-400" />}
    </>
  );

  const className = 'group flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left transition-colors';
  return onClick ? (
    <button onClick={onClick} className={`${className} hover:bg-white/[0.045]`}>
      {content}
    </button>
  ) : (
    <div className={className}>
      {content}
    </div>
  );
}

function GuestRow({ name, room, balance, billingLabel, availableCredit, roomStatus, status, checkOutTime, extensionCharge, amountDue, extensionNights, isVip, guestAlert, priorities, mode, onAction, onViewFolio }: {
  name: string; room: string; balance: number | null; availableCredit?: number;
  billingLabel?: string | null;
  roomStatus?: string; status: string; checkOutTime?: string; extensionCharge?: number; amountDue?: number; extensionNights?: number;
  isVip?: boolean;
  guestAlert?: GuestAlertInfo | null;
  priorities?: Array<{ type: string; level?: number; reason?: string | null }> | null;
  mode: 'arrival' | 'departure' | 'payment';
  onAction: () => void; onViewFolio: () => void;
}) {
  const initials = name.split(' ').map((n: string) => n[0] ?? '').join('').substring(0, 2).toUpperCase();
  const isPaid = balance !== null && balance <= 0;
  const creditBalance = balance !== null ? Math.max(0, -Number(balance)) : 0;
  const isSettled = balance !== null && Math.abs(Number(balance)) <= 0.01;
  const isArrival = mode === 'arrival';
  const isPaymentRequired = mode === 'payment';
  const isRoomReady = roomStatus === 'AVAILABLE' || roomStatus === 'CLEAN';
  const canAct = isArrival
    ? isPaid && isRoomReady && status === 'CONFIRMED'
    : isSettled && status === 'CHECKED_IN';

  const hue = name.charCodeAt(0) % 6;
  const avatarColors = [
    'bg-[#E5C17B]/18 text-[#F3DDA8]', 'bg-emerald-500/18 text-emerald-300',
    'bg-violet-500/20 text-violet-300', 'bg-amber-500/20 text-amber-300',
    'bg-cyan-500/20 text-cyan-300', 'bg-rose-500/20 text-rose-300',
  ];

  const isDoNotRent = guestAlert?.level === 'DO_NOT_RENT';
  const priorityBadges = (priorities || []).filter(
    (p) => p?.type && PRIORITY_META[p.type as ReservationPriorityTypeValue] && !(p.type === 'VIP' && isVip),
  );

  return (
    <div className={cn(
      'group flex items-center gap-4 px-5 py-4 rounded-2xl bg-[#111216] hover:bg-[#161820] border shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] transition-all duration-200',
      isDoNotRent
        ? 'border-rose-500/45 bg-rose-950/15 hover:border-rose-400/60'
        : 'border-white/[0.07] hover:border-[#E5C17B]/25',
    )}>
      {/* Avatar */}
      <div className={cn('w-10 h-10 shrink-0 rounded-full flex items-center justify-center font-bold text-sm', avatarColors[hue])}>
        {initials}
      </div>

      {/* Info */}
      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-center gap-2 mb-1">
          <h3 className="font-bold text-white text-sm truncate">{name}</h3>
          <span className="font-mono text-[10px] text-slate-500 shrink-0 bg-white/5 px-1.5 py-0.5 rounded">{formatRoomNumber(room)}</span>
          {guestAlert?.hasAlert && (
            <span
              title={guestAlert.reason || guestAlert.level}
              className={cn(
                'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide shrink-0',
                guestAlert.level === 'DO_NOT_RENT'
                  ? 'border-rose-500/60 bg-rose-500/20 text-rose-200'
                  : guestAlert.level === 'CAUTION'
                    ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                    : 'border-sky-500/40 bg-sky-500/15 text-sky-200',
              )}
            >
              {guestAlert.level === 'DO_NOT_RENT' ? 'Do Not Rent' : guestAlert.level}
            </span>
          )}
          {isVip && (
            <span className="inline-flex items-center gap-1 rounded-full border border-[#E5C17B]/45 bg-[#E5C17B]/15 px-2 py-0.5 text-[10px] font-bold text-[#F3DDA8] shrink-0">
              <Crown className="h-2.5 w-2.5" /> VIP
            </span>
          )}
          {priorityBadges.map((p) => {
            const meta = PRIORITY_META[p.type as ReservationPriorityTypeValue];
            return (
              <span
                key={p.type}
                title={p.reason || meta.label}
                className={cn('inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold shrink-0', meta.className)}
              >
                {meta.shortLabel}
              </span>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Balance */}
          {balance === null ? (
            <span className={cn('text-[11px] flex items-center gap-1 font-semibold', billingLabel ? 'text-cyan-300' : 'text-slate-500')}>
              {billingLabel ? <Landmark className="w-3 h-3" /> : <Info className="w-3 h-3" />}
              {billingLabel || 'Unknown'}
            </span>
          ) : isPaid && creditBalance <= 0.01 ? (
            <span className="text-[11px] text-emerald-400 flex items-center gap-1 font-semibold"><CheckCircle2 className="w-3 h-3" />Settled</span>
          ) : isPaid ? (
            <span className="text-[11px] text-sky-400 flex items-center gap-1 font-semibold"><Wallet className="w-3 h-3" />{formatCurrency(creditBalance)} Credit</span>
          ) : (
            <span className="text-[11px] text-rose-400 flex items-center gap-1 font-semibold"><CreditCard className="w-3 h-3" />{formatCurrency(balance)} Due</span>
          )}

          {Number(availableCredit ?? 0) > 0 && creditBalance <= 0.01 && (
            <span className="text-[11px] text-[#E5C17B] font-semibold">{formatCurrency(Number(availableCredit))} Credit</span>
          )}

          {isPaymentRequired && (
            <span className="text-[11px] text-rose-400 flex items-center gap-1 font-semibold">
              <AlertCircle className="w-3 h-3" />
              {extensionNights
                ? `Extension payment pending · ${extensionNights} additional ${extensionNights === 1 ? 'night' : 'nights'} · ${formatCurrency(Number(amountDue || extensionCharge || 0))} outstanding`
                : `Outstanding folio balance · ${formatCurrency(Number(amountDue || extensionCharge || 0))} required`}
            </span>
          )}

          {/* Room status (arrivals) */}
          {isArrival && roomStatus && (
            <span className={cn('text-[10px] font-bold px-2 py-0.5 rounded-full', STATUS_CLASSES[roomStatus] || 'bg-white/10 text-slate-400')}>
              {STATUS_LABEL[roomStatus] ?? roomStatus}
            </span>
          )}

          {/* Checkout time (departures) */}
          {!isArrival && !isPaymentRequired && checkOutTime && status === 'CHECKED_IN' && (
            <span className="text-[11px] text-amber-400 flex items-center gap-1 font-semibold"><Clock className="w-3 h-3" />By {checkOutTime}</span>
          )}
        </div>
      </div>

      {/* Action */}
      <div className="shrink-0">
        {!isPaymentRequired && (isArrival ? status === 'CONFIRMED' : status === 'CHECKED_IN') ? (
          <button
            onClick={canAct ? onAction : onViewFolio}
            className={cn(
              'h-9 px-4 rounded-xl text-xs font-bold transition-all duration-200 border',
              canAct
                ? isArrival
                  ? 'bg-[#E5C17B] hover:bg-[#F3DDA8] text-[#09090B] border-[#E5C17B] shadow-[0_8px_22px_-6px_rgba(229,193,123,0.55)]'
                  : 'bg-emerald-500 hover:bg-emerald-400 text-[#09090B] border-emerald-400 shadow-[0_8px_20px_-6px_rgba(52,211,153,0.45)]'
                : 'bg-white/[0.04] text-zinc-400 border-white/10 hover:bg-white/[0.09] hover:text-[#F8F6F0]',
            )}
          >
            {canAct ? (isArrival ? 'Check In' : 'Check Out') : 'View Folio'}
          </button>
        ) : isPaymentRequired ? (
          <button
            onClick={onViewFolio}
            className="h-9 px-4 rounded-xl text-xs font-bold border border-rose-400/20 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 transition-all duration-200"
          >
            Post Payment
          </button>
        ) : status === 'CHECKED_OUT' ? (
          <span className="text-[11px] font-semibold text-slate-600 px-3 py-1.5 rounded-xl bg-white/5 border border-white/5">Departed</span>
        ) : (
          <button
            onClick={onViewFolio}
            className="h-9 px-4 rounded-xl text-xs font-bold border border-white/10 bg-white/5 text-slate-400 hover:bg-white/10 hover:text-slate-200 transition-all duration-200"
          >
            Manage
          </button>
        )}
      </div>
    </div>
  );
}

// ─── Main Page ───────────────────────────────────────────────────────────────

export default function ReceptionistDashboardPage() {
  const router = useRouter();
  const { propertyId } = useProperty();
  const { isManualKeyMode } = useGuestAccessMode(propertyId);
  const { data: enabledModules = [] } = useNavigationModules(propertyId);
  const corporateModuleEnabled = enabledModules.includes('MODULE_CORPORATE');
  const { data: session } = useLodgeCoreSession();
  const { provider, syncStatus } = useLodgeCoreProvider();
  const queryClient = useQueryClient();

  const [checkInReservationId, setCheckInReservationId] = useState<string | null>(null);
  const [checkOutReservation, setCheckOutReservation] = useState<any | null>(null);
  const [quickCheckoutOpen, setQuickCheckoutOpen] = useState(false);
  const [reencodeCardOpen, setReencodeCardOpen] = useState(false);
  const [readCardOpen, setReadCardOpen] = useState(false);
  const [showStartShift, setShowStartShift] = useState(false);
  const [restoredCheckout, setRestoredCheckout] = useState<{ reservationId: string; reason: string } | null>(null);
  const [cashAccounts, setCashAccounts] = useState<any[]>([]);
  const [cashAccountId, setCashAccountId] = useState('');
  const [openingFloat, setOpeningFloat] = useState('0');
  const [startingShift, setStartingShift] = useState(false);
  const [shiftError, setShiftError] = useState('');
  const [activeTab, setActiveTab] = useState<'arrivals' | 'lateArrivals' | 'departures' | 'paymentRequired'>('arrivals');
  const [searchQuery, setSearchQuery] = useState('');

  const { data: res, isLoading } = useQuery({
    queryKey: ['frontdesk', 'dashboard', propertyId],
    queryFn: async () => {
      if (!propertyId) return null;
      return provider.dashboard.get(propertyId);
    },
    enabled: !!propertyId,
    refetchInterval: 10000,
  });

  const { data: cashierSession } = useQuery({
    queryKey: ['frontdesk', 'cashier-session', propertyId],
    queryFn: () => provider.frontdesk.getSession(propertyId!),
    enabled: !!propertyId,
    refetchInterval: 10000,
  });

  const userRole = String((session?.user as any)?.role || '').toUpperCase();
  const currentCashierSession = cashierSession?.data?.sessions?.[0] || cashierSession?.data?.session || null;

  useEffect(() => {
    if (userRole === 'RECEPTIONIST' && cashierSession && !currentCashierSession) setShowStartShift(true);
  }, [userRole, cashierSession, currentCashierSession]);

  useEffect(() => {
    if (!showStartShift || !propertyId) return;
    void provider.frontdesk.listCashAccounts(propertyId).then(result => {
      const accounts = result?.data || result || [];
      setCashAccounts(accounts);
      setCashAccountId(v => v || accounts[0]?.id || '');
    }).catch(e => setShiftError(e instanceof Error ? e.message : 'Unable to load tills'));
  }, [showStartShift, propertyId, provider.frontdesk]);

  useEffect(() => {
    const handleCheckoutRestored = (event: Event) => {
      const detail = (event as CustomEvent<{ reservationId?: string; reason?: string }>).detail;
      if (!detail?.reservationId) return;
      setRestoredCheckout({
        reservationId: detail.reservationId,
        reason: detail.reason || 'The cloud could not approve the checkout because payment validation was not satisfied.',
      });
      void queryClient.invalidateQueries({ refetchType: 'active' });
    };
    window.addEventListener('checkout.restored', handleCheckoutRestored);
    return () => window.removeEventListener('checkout.restored', handleCheckoutRestored);
  }, [queryClient]);

  const startShift = async () => {
    if (!propertyId || !cashAccountId) return;
    setStartingShift(true); setShiftError('');
    try {
      const result = await provider.frontdesk.openSession({ propertyId, cashAccountId, openingFloat: Number(openingFloat) || 0 });
      if (result?.error) throw new Error(typeof result.error === 'string' ? result.error : JSON.stringify(result.error));
      setShowStartShift(false);
      router.push('/frontdesk/cashier');
    } catch (e) {
      setShiftError(e instanceof Error ? e.message : 'Unable to start cashier shift');
    } finally {
      setStartingShift(false);
    }
  };

  if (!propertyId) {
    return (
      <div className="min-h-screen bg-[#09090B] flex flex-col items-center justify-center gap-6">
        <div className="w-20 h-20 rounded-2xl bg-[#E5C17B]/12 border border-[#E5C17B]/30 flex items-center justify-center shadow-[0_0_40px_rgba(229,193,123,0.12)]">
          <Hotel className="w-10 h-10 text-[#E5C17B]" />
        </div>
        <div className="text-center">
          <h2 className="text-2xl font-bold text-white mb-2">No Property Selected</h2>
          <p className="text-slate-400">Select a property from the header to begin your shift.</p>
        </div>
      </div>
    );
  }

  const dashboardData = res?.data || res;

  if (isLoading || !dashboardData?.kpis) {
    return (
      <div className="min-h-screen bg-[#09090B] flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="w-12 h-12 rounded-full border-2 border-[#E5C17B] border-t-transparent animate-spin" />
          <p className="text-slate-400 text-sm font-medium">Loading operational dashboard…</p>
        </div>
      </div>
    );
  }

  const { kpis, hardware, arrivals, lateArrivals = [], departures, paymentRequired = [], businessDate } = dashboardData;
  const bDate = new Date(businessDate);
  const firstName = session?.user?.name?.split(' ')[0] || session?.user?.email?.split('@')[0] || 'Staff';
  const greeting = new Date().getHours() < 12 ? 'Good Morning' : new Date().getHours() < 17 ? 'Good Afternoon' : 'Good Evening';

  const filteredArrivals = arrivals.filter((a: any) =>
    a.guestName.toLowerCase().includes(searchQuery.toLowerCase()) ||
    formatRoomNumber(a.roomName).toLowerCase().includes(searchQuery.toLowerCase())
  );
  const filteredDepartures = departures.filter((d: any) =>
    d.guestName.toLowerCase().includes(searchQuery.toLowerCase()) ||
    formatRoomNumber(d.roomName).toLowerCase().includes(searchQuery.toLowerCase())
  );
  const filteredLateArrivals = lateArrivals.filter((item: any) =>
    item.guestName.toLowerCase().includes(searchQuery.toLowerCase()) ||
    formatRoomNumber(item.roomName).toLowerCase().includes(searchQuery.toLowerCase())
  );
  const filteredPaymentRequired = paymentRequired.filter((item: any) =>
    item.guestName.toLowerCase().includes(searchQuery.toLowerCase()) ||
    formatRoomNumber(item.roomName).toLowerCase().includes(searchQuery.toLowerCase())
  );

  const activeList = activeTab === 'arrivals'
    ? filteredArrivals
    : activeTab === 'lateArrivals' ? filteredLateArrivals
      : activeTab === 'departures' ? filteredDepartures : filteredPaymentRequired;
  const occupancyRate = kpis.roomsTotal > 0 ? (kpis.inHouse / kpis.roomsTotal) * 100 : 0;
  const readyRate = kpis.roomsTotal > 0 ? (kpis.roomsAvailable / kpis.roomsTotal) * 100 : 0;
  const unsettledArrivals = arrivals.filter((item: any) => item.balance !== null && Number(item.balance) > 0).length;
  const roomsNeedingAttention = Math.max(0, Number(kpis.roomsTotal || 0) - Number(kpis.roomsAvailable || 0) - Number(kpis.inHouse || 0));

  return (
    <div className="min-h-screen bg-[#09090B] text-[#F8F6F0]">
      {/* ── Background decorative glows ───────────────────────────────── */}
      <div className="fixed pointer-events-none inset-0 overflow-hidden">
        <div className="absolute -top-1/3 -left-1/4 w-[700px] h-[700px] bg-[#E5C17B]/[0.045] rounded-full blur-[130px]" />
        <div className="absolute -bottom-1/4 -right-1/4 w-[500px] h-[500px] bg-violet-600/6 rounded-full blur-[100px]" />
      </div>

      {/* ── Start shift dialog ────────────────────────────────────────── */}
      <Dialog open={showStartShift} onOpenChange={(next) => !startingShift && setShowStartShift(next)}>
        <DialogContent showCloseButton={false} className={cn(FRONTDESK_DIALOG_CLASS, 'sm:max-w-md')}>
          <FrontDeskModalHeader
            icon={<Wallet className="h-5 w-5" />}
            eyebrow="Cashier Shift Onboarding"
            title="Start Your Cashier Shift"
            subtitle="No active till session detected. Assign a till and opening float to begin operations."
            tone="indigo"
            onClose={() => !startingShift && setShowStartShift(false)}
          />
          <div className="space-y-4 px-6 py-5">
            {shiftError && (
              <FrontDeskModalCallout tone="danger" icon={<AlertCircle className="h-4 w-4 text-rose-300" />}>
                {shiftError}
              </FrontDeskModalCallout>
            )}
            <FrontDeskModalField label="Cashier Till" required>
              <Select value={cashAccountId} onValueChange={(val) => setCashAccountId(val ?? '')}>
                <SelectTrigger className={FRONTDESK_SELECT_TRIGGER_CLASS}>
                  <SelectValue placeholder="Select a cashier till">{(value) => cashAccounts.find((account) => account.id === value) ? `${cashAccounts.find((account) => account.id === value).name} · ${cashAccounts.find((account) => account.id === value).type}` : 'Select a cashier till'}</SelectValue>
                </SelectTrigger>
                <SelectContent className={FRONTDESK_SELECT_CONTENT_CLASS}>
                  {cashAccounts.map((a) => (
                    <SelectItem
                      key={a.id}
                      value={a.id}
                      className="focus:bg-white/[0.08] focus:text-white"
                    >
                      {a.name} · {a.type}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FrontDeskModalField>
            <FrontDeskModalField label="Opening Float" hint="NGN">
              <AmountInput
                min="0"
                value={openingFloat}
                onValueChange={setOpeningFloat}
                placeholder="0.00"
                className={cn(FRONTDESK_INPUT_CLASS, 'font-bold tabular-nums')}
              />
            </FrontDeskModalField>
          </div>
          <div className="flex items-center justify-end gap-2.5 border-t border-white/[0.08] bg-[#111216] px-6 py-4">
            <button
              type="button"
              onClick={() => setShowStartShift(false)}
              disabled={startingShift}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.09] hover:text-white disabled:opacity-50"
            >
              Later
            </button>
            <button
              type="button"
              onClick={startShift}
              disabled={startingShift || !cashAccountId}
              className="inline-flex h-10 items-center justify-center rounded-xl bg-[#E5C17B] px-5 text-xs font-bold text-[#09090B] shadow-[0_8px_22px_rgba(229,193,123,0.3)] transition hover:bg-[#F3DDA8] disabled:opacity-50"
            >
              {startingShift ? 'Starting…' : 'Start Shift'}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(restoredCheckout)} onOpenChange={(open) => !open && setRestoredCheckout(null)}>
        <DialogContent showCloseButton={false} className={cn(FRONTDESK_DIALOG_CLASS, 'sm:max-w-lg')}>
          <FrontDeskModalHeader
            icon={<AlertCircle className="h-5 w-5" />}
            eyebrow="Sync Safeguard"
            title="Checkout Restored to In-House"
            subtitle="Reservation remains checked in because cloud settlement validation was not satisfied."
            tone="amber"
            onClose={() => setRestoredCheckout(null)}
          />
          <div className="space-y-3 px-6 py-5">
            <FrontDeskModalCallout
              tone="warning"
              icon={<AlertCircle className="h-4 w-4 text-amber-300" />}
              title="Restored Reason"
            >
              {restoredCheckout?.reason}
            </FrontDeskModalCallout>
            <p className="text-xs leading-relaxed text-slate-400">
              Review the guest folio, post or settle the remaining balance, and retry checkout once verified.
            </p>
          </div>
          <div className="flex items-center justify-end gap-2.5 border-t border-white/[0.08] bg-[#111216] px-6 py-4">
            <button
              type="button"
              onClick={() => setRestoredCheckout(null)}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.09] hover:text-white"
            >
              Acknowledge
            </button>
            <button
              type="button"
              onClick={() => {
                const id = restoredCheckout?.reservationId;
                setRestoredCheckout(null);
                if (id) router.push(`/frontdesk/reservations/detail?id=${id}`);
              }}
              className="inline-flex h-10 items-center justify-center rounded-xl bg-amber-600 px-5 text-xs font-semibold text-white shadow-[0_8px_20px_rgba(217,119,6,0.3)] transition hover:bg-amber-500"
            >
              Review Folio
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <div className="relative z-10 max-w-[1440px] mx-auto px-5 md:px-8 lg:px-10 py-8 space-y-8">

        {/* ── Sync Error Banner ─────────────────────────────────────────── */}
        {syncStatus === 'error' && (
          <div className="flex items-center gap-3 px-5 py-3.5 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-400">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <div>
              <p className="font-bold text-sm text-red-300">Sync Error Detected</p>
              <p className="text-sm opacity-80">The desktop agent is failing to push data. Use the Push Queue button to view details.</p>
            </div>
          </div>
        )}

        {/* ── Command hero ──────────────────────────────────────────────── */}
        <section className="relative overflow-hidden rounded-[28px] border border-white/[0.09] bg-gradient-to-br from-[#16171F] via-[#111216] to-[#0B0C10] p-6 md:p-8 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_28px_80px_-32px_rgba(0,0,0,0.85)]">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#E5C17B]/55 to-transparent" />
          <div className="pointer-events-none absolute -right-24 -top-32 h-80 w-80 rounded-full bg-[#E5C17B]/10 blur-[80px]" />
          <div className="pointer-events-none absolute bottom-[-140px] left-1/3 h-72 w-72 rounded-full bg-violet-500/10 blur-[80px]" />
          <div className="relative flex flex-col gap-8 xl:flex-row xl:items-center xl:justify-between">
            <div className="flex items-center gap-5">
              <ProgressRing value={occupancyRate} label="occupied" />
              <div>
                <div className="mb-2 flex items-center gap-2">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.8)]" />
                  <span className="text-[10px] font-black uppercase tracking-[0.22em] text-emerald-300">Live operations</span>
                </div>
                <h1 className="text-3xl font-black tracking-tight text-white md:text-4xl">{greeting}, {firstName}</h1>
                <p className="mt-2 text-sm font-medium text-slate-400"><ClientOnlyDate date={bDate} format="date" locale="en-GB" options={{ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }} /></p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:w-[560px]">
              <ActionBtn icon={UserPlus} label="Walk-In" sub="Instant stay" onClick={() => router.push('/frontdesk/reservations/walk-in')} color="bg-emerald-500/10 border-emerald-400/25 text-emerald-300 hover:bg-emerald-500/15 hover:border-emerald-400/45" />
              <ActionBtn icon={CalendarPlus} label="New booking" sub="Reservation" onClick={() => router.push('/frontdesk/reservations/new')} color="bg-[#E5C17B]/12 border-[#E5C17B]/30 text-[#F6DFB0] hover:bg-[#E5C17B]/18 hover:border-[#E5C17B]/50" />
              <ActionBtn icon={Search} label="Find guest" sub="Search desk" onClick={() => router.push('/frontdesk/reservations')} color="bg-white/[0.04] border-white/10 text-zinc-200 hover:bg-white/[0.08] hover:border-[#E5C17B]/25" />
              {!isManualKeyMode && <ActionBtn icon={CreditCard} label="Read key" sub="Card tools" onClick={() => setReadCardOpen(true)} color="bg-sky-500/10 border-sky-400/25 text-sky-300 hover:bg-sky-500/15 hover:border-sky-400/45" />}
            </div>
          </div>
        </section>

        {/* ── KPI Stats ─────────────────────────────────────────────────── */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Arrivals Today"  value={kpis.arrivals}       icon={LogIn}     accent="bg-[#E5C17B]/12 border-[#E5C17B]/25 text-[#F3DDA8]"  glowColor="bg-[#E5C17B]" />
          <StatCard label="Departures"      value={kpis.departures}     icon={LogOut}    accent="bg-amber-500/10 border-amber-400/25 text-amber-300"    glowColor="bg-amber-400" />
          <StatCard label="In-House Guests" value={kpis.inHouse}        icon={Users}     accent="bg-emerald-500/10 border-emerald-400/25 text-emerald-300" glowColor="bg-emerald-400" />
          <StatCard label="Rooms Available" value={kpis.roomsAvailable} icon={BedDouble} accent="bg-sky-500/10 border-sky-400/25 text-sky-300"      glowColor="bg-sky-400" sub={`of ${kpis.roomsTotal} sellable`} />
        </div>

        {/* ── Main workspace ────────────────────────────────────────────── */}
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_330px]">
        <div className="rounded-3xl border border-white/[0.08] bg-[#111216]/95 shadow-[inset_0_1px_0_rgba(255,255,255,0.03),0_24px_60px_rgba(0,0,0,0.45)] overflow-hidden">
          {/* Tabs + Search */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 px-6 pt-5 pb-4 border-b border-white/[0.07]">
            <div className="w-full overflow-x-auto rounded-full scrollbar-none sm:w-auto">
            <div className="flex min-w-max items-center gap-1 bg-[#09090B] p-1 rounded-full border border-white/[0.08]">
              <button
                onClick={() => setActiveTab('arrivals')}
                className={cn(
                  'flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold transition-all duration-200 sm:gap-2 sm:px-5 sm:text-sm',
                  activeTab === 'arrivals'
                    ? 'bg-[#E5C17B] text-[#09090B] shadow-[0_4px_16px_-4px_rgba(229,193,123,0.6)]'
                    : 'text-slate-400 hover:text-slate-300',
                )}
              >
                <DoorOpen className="w-4 h-4" />
                Arrivals
                <span className={cn('text-[10px] font-black px-1.5 py-0.5 rounded-full', activeTab === 'arrivals' ? 'bg-white/20' : 'bg-white/10 text-slate-500')}>
                  {arrivals.length}
                </span>
              </button>
              <button
                onClick={() => setActiveTab('lateArrivals')}
                className={cn(
                  'flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold transition-all duration-200 sm:gap-2 sm:px-5 sm:text-sm',
                  activeTab === 'lateArrivals'
                    ? 'bg-amber-600 text-white shadow-[0_0_20px_-5px_rgba(217,119,6,0.55)]'
                    : 'text-slate-400 hover:text-slate-300',
                )}
              >
                <Clock className="w-4 h-4" />
                Late arrivals
                <span className={cn('text-[10px] font-black px-1.5 py-0.5 rounded-full', activeTab === 'lateArrivals' ? 'bg-white/20' : 'bg-white/10 text-slate-500')}>
                  {lateArrivals.length}
                </span>
              </button>
              <button
                onClick={() => setActiveTab('paymentRequired')}
                className={cn(
                  'flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold transition-all duration-200 sm:gap-2 sm:px-5 sm:text-sm',
                  activeTab === 'paymentRequired'
                    ? 'bg-rose-600 text-white shadow-[0_0_20px_-5px_rgba(225,29,72,0.55)]'
                    : 'text-slate-400 hover:text-slate-300',
                )}
              >
                <CreditCard className="w-4 h-4" />
                Payment required
                <span className={cn('text-[10px] font-black px-1.5 py-0.5 rounded-full', activeTab === 'paymentRequired' ? 'bg-white/20' : 'bg-white/10 text-slate-500')}>
                  {paymentRequired.length}
                </span>
              </button>
              <button
                onClick={() => setActiveTab('departures')}
                className={cn(
                  'flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold transition-all duration-200 sm:gap-2 sm:px-5 sm:text-sm',
                  activeTab === 'departures'
                    ? 'bg-amber-600 text-white shadow-[0_0_20px_-5px_rgba(217,119,6,0.5)]'
                    : 'text-slate-400 hover:text-slate-300',
                )}
              >
                <LogOut className="w-4 h-4" />
                Departures
                <span className={cn('text-[10px] font-black px-1.5 py-0.5 rounded-full', activeTab === 'departures' ? 'bg-white/20' : 'bg-white/10 text-slate-500')}>
                  {departures.length}
                </span>
              </button>
            </div>
            </div>

            {/* Search */}
            <div className="relative w-full sm:w-72">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
              <input
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search guest or room…"
                className="w-full h-10 pl-10 pr-4 rounded-xl bg-[#09090B] border border-white/[0.09] text-sm text-[#F8F6F0] placeholder:text-zinc-500 outline-none focus:border-[#E5C17B]/50 focus:ring-2 focus:ring-[#E5C17B]/15 transition-all"
              />
            </div>
          </div>

          {/* List */}
          <div className="p-5 space-y-2.5 min-h-[400px] max-h-[600px] overflow-y-auto scrollbar-thin scrollbar-thumb-white/10 scrollbar-track-transparent">
            {activeList.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-64 gap-4 text-slate-600">
                <Briefcase className="w-12 h-12 opacity-30" />
                <p className="text-sm font-semibold">
                  {searchQuery ? 'No results for your search.' : activeTab === 'paymentRequired' ? 'No extended stays require payment.' : activeTab === 'lateArrivals' ? 'No authorised late arrivals are currently open.' : `No ${activeTab} today.`}
                </p>
              </div>
            ) : (
              activeList.map((item: any) => (
                <GuestRow
                  key={item.id}
                  name={item.guestName}
                  room={item.roomName}
                  balance={item.balance}
                  billingLabel={item.billingLabel}
                  availableCredit={item.availableCredit}
                  roomStatus={item.roomStatus}
                  status={item.status}
                  checkOutTime={item.checkOutTime}
                  extensionCharge={item.extensionCharge}
                  amountDue={item.amountDue}
                  extensionNights={item.extensionNights}
                  isVip={item.isVip}
                  guestAlert={item.guestAlert}
                  priorities={item.priorities}
                  mode={activeTab === 'arrivals' || activeTab === 'lateArrivals' ? 'arrival' : activeTab === 'departures' ? 'departure' : 'payment'}
                  onAction={() => {
                    if (activeTab === 'arrivals' || activeTab === 'lateArrivals') {
                      setCheckInReservationId(item.id);
                    } else if (activeTab === 'departures') {
                      setCheckOutReservation({ id: item.id, folios: [{ balance: item.balance }] });
                    }
                  }}
                  onViewFolio={() => router.push(`/frontdesk/reservations/detail?id=${item.id}`)}
                />
              ))
            )}
          </div>
        </div>

        <aside className="space-y-5">
          <div className="rounded-3xl border border-white/[0.08] bg-[#111216] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
            <div className="mb-4 flex items-start justify-between">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#E5C17B]">Property pulse</p>
                <h2 className="mt-1 text-lg font-bold text-white">Today at a glance</h2>
              </div>
              <Wifi className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="space-y-1">
              <PulseItem icon={LogIn} label="Guests arriving" value={`${arrivals.length} scheduled today`} onClick={() => setActiveTab('arrivals')} />
              <PulseItem icon={Crown} label="Priority / VIP arrivals" value={`${Number((dashboardData as any)?.briefing?.priorityArrivals ?? (dashboardData as any)?.briefing?.vipArrivals ?? arrivals.filter((a: any) => a?.isVip || (a?.priorities?.length || 0) > 0).length)} flagged`} tone="amber" onClick={() => setActiveTab('arrivals')} />
              <PulseItem icon={AlertCircle} label="Guest alerts / DNR" value={`${Number((dashboardData as any)?.briefing?.alertArrivals ?? arrivals.filter((a: any) => a?.guestAlert?.hasAlert).length)} arriving`} tone={Number((dashboardData as any)?.briefing?.alertArrivals ?? arrivals.filter((a: any) => a?.guestAlert?.hasAlert).length) > 0 ? 'rose' : 'emerald'} onClick={() => setActiveTab('arrivals')} />
              <PulseItem icon={AlarmClock} label="Wake-ups & requests" value={`${Number((dashboardData as any)?.briefing?.pendingRequests ?? 0)} open`} tone={Number((dashboardData as any)?.briefing?.wakeUpsDue ?? 0) > 0 ? 'amber' : 'emerald'} onClick={() => router.push('/frontdesk/requests')} />
              <PulseItem icon={ClipboardList} label="Shift logbook" value={`${Number((dashboardData as any)?.briefing?.unacknowledgedLogs ?? 0)} awaiting ack`} tone={Number((dashboardData as any)?.briefing?.pinnedLogs ?? 0) > 0 ? 'rose' : 'emerald'} onClick={() => router.push('/frontdesk/logbook')} />
              <PulseItem icon={LogOut} label="Guests departing" value={`${departures.length} due out`} tone="amber" onClick={() => setActiveTab('departures')} />
              <PulseItem icon={CheckCircle2} label="Rooms ready" value={`${kpis.roomsAvailable} of ${kpis.roomsTotal} sellable`} tone="emerald" onClick={() => router.push('/frontdesk/rooms')} />
              <PulseItem icon={AlertCircle} label="Needs attention" value={`${roomsNeedingAttention + unsettledArrivals + paymentRequired.length} open items`} tone={roomsNeedingAttention + unsettledArrivals + paymentRequired.length > 0 ? 'rose' : 'emerald'} />
            </div>
          </div>

          <div className="rounded-3xl border border-white/[0.08] bg-[#111216] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500">Room readiness</p>
                <p className="mt-1 text-2xl font-black text-white">{Math.round(readyRate)}%</p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-300">
                <BedDouble className="h-5 w-5" />
              </div>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-white/10">
              <div className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-300 transition-all" style={{ width: `${Math.min(100, readyRate)}%` }} />
            </div>
            <div className="mt-3 flex items-center justify-between text-[11px] font-semibold text-slate-500">
              <span>{kpis.roomsAvailable} ready to sell</span>
              <span>{Math.max(0, Number(kpis.roomsTotal || 0) - Number(kpis.roomsAvailable || 0))} in use / service</span>
            </div>
          </div>

          <button onClick={() => router.push('/frontdesk/cashier')} className="group flex w-full items-center gap-3 rounded-3xl border border-[#E5C17B]/25 bg-gradient-to-br from-[#E5C17B]/12 via-[#15171F] to-[#111216] p-5 text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] transition-all hover:border-[#E5C17B]/45 hover:from-[#E5C17B]/18">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl border border-[#E5C17B]/30 bg-[#E5C17B]/15 text-[#E5C17B]"><TrendingUp className="h-5 w-5" /></span>
            <span className="flex-1"><span className="block text-sm font-bold text-[#F8F6F0]">Keep the desk moving</span><span className="mt-1 block text-xs text-[#F3DDA8]/70">Review your cashier shift</span></span>
            <ArrowRight className="h-4 w-4 text-[#E5C17B] transition-transform group-hover:translate-x-1" />
          </button>
        </aside>
        </div>

        {/* ── Bottom quick links strip ───────────────────────────────────── */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { label: 'Room Status',    icon: Key,         action: () => router.push('/frontdesk/rooms'),        color: 'text-[#E5C17B]' },
            { label: 'Tape Chart',     icon: CalendarRange, action: () => router.push('/frontdesk/timeline'),   color: 'text-emerald-300' },
            { label: 'Wake-Ups',       icon: AlarmClock,  action: () => router.push('/frontdesk/requests'),     color: 'text-amber-300' },
            { label: 'Shift Logbook',  icon: ClipboardList, action: () => router.push('/frontdesk/logbook'),        color: 'text-sky-300' },
            { label: 'Lost & Found',   icon: PackageSearch, action: () => router.push('/frontdesk/lost-and-found'), color: 'text-amber-300' },
            { label: 'City Ledger',    icon: Landmark,    action: () => router.push('/frontdesk/city-ledger'), color: 'text-emerald-400' },
            { label: 'Guest Credit',   icon: Wallet,      action: () => router.push('/frontdesk/guest-credits'), color: 'text-amber-400' },
            ...(!isManualKeyMode ? [{ label: 'Re-Encode Card', icon: KeySquare, action: () => setReencodeCardOpen(true), color: 'text-rose-400' }] : []),
            { label: 'Quick Checkout', icon: KeySquare,   action: () => setQuickCheckoutOpen(true),            color: 'text-violet-400' },
            ...(corporateModuleEnabled ? [
              { label: 'Event Invoice', icon: ReceiptText, action: () => router.push('/frontdesk/event-invoices'), color: 'text-cyan-400' },
            ] : []),
          ].map(({ label, icon: Icon, action, color }) => (
            <button
              key={label}
              onClick={action}
              className="flex items-center gap-3 px-5 py-4 rounded-2xl bg-[#111216] border border-white/[0.07] hover:bg-[#171922] hover:border-[#E5C17B]/30 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] transition-all group"
            >
              <Icon className={cn('w-5 h-5 shrink-0', color)} />
              <span className="text-sm font-semibold text-slate-300 group-hover:text-white transition-colors">{label}</span>
              <ArrowRight className="w-4 h-4 text-slate-600 group-hover:text-slate-400 transition-colors ml-auto" />
            </button>
          ))}
        </div>
      </div>

      {/* ── Dialogs ──────────────────────────────────────────────────────── */}
      {checkInReservationId && (
        <FrontDeskCheckInDialog
          open={!!checkInReservationId}
          onOpenChange={open => !open && setCheckInReservationId(null)}
          reservationId={checkInReservationId}
          propertyId={propertyId}
        />
      )}
      {checkOutReservation && (
        <FrontDeskQuickCheckoutDialog
          open={!!checkOutReservation}
          onOpenChange={open => !open && setCheckOutReservation(null)}
          propertyId={propertyId}
          initialReservation={checkOutReservation}
        />
      )}
      <FrontDeskQuickCheckoutDialog open={quickCheckoutOpen} onOpenChange={setQuickCheckoutOpen} propertyId={propertyId} />
      <FrontDeskReencodeCardDialog open={reencodeCardOpen} onOpenChange={setReencodeCardOpen} propertyId={propertyId} />
      <FrontDeskReadCardDialog open={readCardOpen} onOpenChange={setReadCardOpen} propertyId={propertyId} />
    </div>
  );
}
