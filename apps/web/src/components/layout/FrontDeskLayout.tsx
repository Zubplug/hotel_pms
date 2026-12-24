'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useQuery } from '@tanstack/react-query';
import { useLogout } from '@/hooks/useLogout';
import {
  Hotel,
  LogOut,
  Key,
  AlertCircle,
  Shirt,
  CalendarDays,
  Printer,
  RefreshCw,
  Wifi,
  WifiOff,
  ChevronDown,
  Bell,
  X,
  QrCode,
  Menu,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  DropdownMenuLabel,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useProperty } from '@/components/PropertyProvider';
import { cn, formatCurrency } from '@/lib/utils';
import { usePathname, useRouter } from 'next/navigation';
import { SyncIndicator } from '@/components/frontdesk/SyncIndicator';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import { HardwareBridge } from '@/lib/desktop/HardwareBridge';
import { toast } from 'sonner';
import { FrontDeskMasterCardModal } from '@/components/frontdesk/FrontDeskMasterCardModal';
import { writeOfflineNavigationSnapshot } from '@/lib/auth/offline-navigation-snapshot';
import type { OfflineLicenseSnapshot } from '@/lib/auth/offline-navigation-snapshot';
import { useOfflineLicenseGuard } from '@/lib/auth/useOfflineLicenseGuard';
import { useNavigationModules } from '@/lib/auth/useNavigationModules';
import { useGuestAccessMode } from '@/components/frontdesk/useGuestAccessMode';
import { playRoomServiceChime, stopAllChimes, unlockAudio } from '@/lib/pos/soundEffects';
import { readAcknowledgements, rememberAcknowledgement } from '@/lib/notifications/acknowledgement-store';
interface FrontDeskRoomChargeNotification {
  id: string;
  type: 'POS_ROOM_CHARGE';
  notificationType: string;
  subject: string;
  body: string;
  guestName: string;
  roomNumber: string;
  amount: number;
  currency: string;
  folioId: string;
  createdAt: string;
  offline: boolean;
}

const FRONT_DESK_NOTIFICATION_TYPES = new Set([
  'POS_ROOM_CHARGE_POSTED',
  'RESERVATION_CREATED',
  'RESERVATION_CANCELLED',
  'RESERVATION_EXPIRED',
  'RESERVATION_NO_SHOW',
  'CHECK_IN',
  'CHECK_OUT',
  'PAYMENT_RECEIVED',
]);

function isFrontDeskNotification(notification: any): boolean {
  const notificationType = String(notification?.notificationType || '').toUpperCase();
  if (notificationType.startsWith('SHIFT_')) {
    let metadata = notification?.metadata;
    if (!metadata && notification?.metadataJson) {
      try { metadata = JSON.parse(notification.metadataJson); } catch { metadata = {}; }
    }
    return String(metadata?.shiftType || '').toUpperCase() !== 'POS';
  }
  return FRONT_DESK_NOTIFICATION_TYPES.has(notificationType);
}

export function FrontDeskLayout({ children, enabledModules = [], licenseSnapshot }: {
  children: React.ReactNode;
  enabledModules?: readonly string[];
  licenseSnapshot?: OfflineLicenseSnapshot | null;
}) {
  const { data: session, status } = useLodgeCoreSession();
  const { propertyId } = useProperty();
  const { provider, isOnline, isDesktopMode } = useLodgeCoreProvider();
  const { isManualKeyMode, isAccessModeLoading } = useGuestAccessMode(propertyId);
  const licenseGuard = useOfflineLicenseGuard(propertyId);
  const { data: cachedModules = [] } = useNavigationModules(propertyId);
  const logout = useLogout();
  const router = useRouter();
  const pathname = usePathname();
  const [time, setTime] = useState<Date | null>(null);
  const [showMasterCardModal, setShowMasterCardModal] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [roomChargeNotification, setRoomChargeNotification] = useState<FrontDeskRoomChargeNotification | null>(null);
  const [syncingNow, setSyncingNow] = useState(false);
  const lastRoomChargeNotificationId = React.useRef<string | null>(null);
  const [acknowledgedRoomChargeNotificationIds] = React.useState<Set<string>>(() => readAcknowledgements('frontdesk'));
  const roomChargeChimeTimer = React.useRef<number | null>(null);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [pathname]);

  const isDesktop = process.env.NEXT_PUBLIC_IS_DESKTOP === 'true';
  const visibleModules = isDesktop || isDesktopMode ? cachedModules : enabledModules;
  const notificationLabel = (type: string) => ({
    POS_ROOM_CHARGE_POSTED: 'F&B POS · Charge to room',
    RESERVATION_CREATED: 'New reservation',
    PAYMENT_RECEIVED: 'Payment received',
    RESERVATION_CANCELLED: 'Reservation cancelled',
    RESERVATION_EXPIRED: 'Reservation expired',
    RESERVATION_NO_SHOW: 'Reservation no-show',
    CHECK_IN: 'Guest check-in',
    CHECK_OUT: 'Guest check-out',
    SHIFT_APPROVED: 'Cashier shift approved',
    SHIFT_RETURNED: 'Cashier shift returned',
    SHIFT_APPROVED_WITH_VARIANCE: 'Cashier shift approved with variance',
  }[type] || 'Front Desk notification');

  useEffect(() => {
    if (status === 'unauthenticated') logout();
  }, [status, logout]);

  useEffect(() => {
    setTime(new Date());
    const interval = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    document.body.classList.add('frontdesk-dark-surface');
    return () => document.body.classList.remove('frontdesk-dark-surface');
  }, []);

  useEffect(() => {
    const unlockFrontDeskAudio = () => { void unlockAudio(); };
    window.addEventListener('pointerdown', unlockFrontDeskAudio, { once: true });
    window.addEventListener('keydown', unlockFrontDeskAudio, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlockFrontDeskAudio);
      window.removeEventListener('keydown', unlockFrontDeskAudio);
    };
  }, []);

  useEffect(() => {
    // Seed the local UI snapshot from the server-resolved entitlement set.
    // This lets the desktop keep the correct navigation after connectivity is
    // lost; the local database/native license still controls actual access.
    if (enabledModules.length || licenseSnapshot) {
      writeOfflineNavigationSnapshot(enabledModules, propertyId, licenseSnapshot);
      writeOfflineNavigationSnapshot(enabledModules, null, licenseSnapshot);
    }
  }, [enabledModules, licenseSnapshot, propertyId]);

  const stopRoomChargeChime = React.useCallback(() => {
    if (roomChargeChimeTimer.current !== null) {
      window.clearInterval(roomChargeChimeTimer.current);
      roomChargeChimeTimer.current = null;
    }
    stopAllChimes();
  }, []);

  const startRoomChargeChime = React.useCallback(() => {
    stopRoomChargeChime();
    void playRoomServiceChime();
    roomChargeChimeTimer.current = window.setInterval(() => {
      void playRoomServiceChime();
    }, 5000);
  }, [stopRoomChargeChime]);

  const handleSyncNow = async () => {
    if (!isDesktopMode || syncingNow || !provider.system?.forceSync) return;
    setSyncingNow(true);
    try {
      const result = await provider.system.forceSync();
      if (result?.success === false) throw new Error(result.error || 'Sync could not be started');
      toast.success('Sync started', { description: 'The desktop is refreshing its local data.' });
    } catch (error: any) {
      toast.error('Sync unavailable', { description: error?.message || 'Connect the desktop to the internet and try again.' });
    } finally {
      setSyncingNow(false);
    }
  };

  const dismissRoomChargeNotification = () => {
      stopRoomChargeChime();
      if (roomChargeNotification) {
        acknowledgedRoomChargeNotificationIds.add(roomChargeNotification.id);
        rememberAcknowledgement('frontdesk', roomChargeNotification.id);
        window.dispatchEvent(new CustomEvent('lodgecore:offline-notification-acknowledged', { detail: { id: roomChargeNotification.id } }));
      if (isDesktopMode && provider.system?.acknowledgeOfflineBookingNotification) {
        void provider.system.acknowledgeOfflineBookingNotification(propertyId, roomChargeNotification.id).catch(() => undefined);
      }
      if (isOnline && !isDesktopMode) {
        void fetch('/api/v1/frontdesk/notifications', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ notificationId: roomChargeNotification.id }),
        });
      }
    }
    setRoomChargeNotification(null);
  };

  useEffect(() => {
    const handleAcknowledged = (event: Event) => {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (!id) return;
      acknowledgedRoomChargeNotificationIds.add(id);
      rememberAcknowledgement('frontdesk', id);
      if (roomChargeNotification?.id === id) {
        lastRoomChargeNotificationId.current = id;
        stopRoomChargeChime();
        setRoomChargeNotification(null);
      }
    };
    window.addEventListener('lodgecore:offline-notification-acknowledged', handleAcknowledged);
    return () => window.removeEventListener('lodgecore:offline-notification-acknowledged', handleAcknowledged);
  }, [acknowledgedRoomChargeNotificationIds, roomChargeNotification?.id, stopRoomChargeChime]);

  useEffect(() => {
    if ((!isOnline && !isDesktopMode) || !propertyId || status !== 'authenticated') return;
    let cancelled = false;
    const poll = async () => {
      try {
        let next: any;
        if (isDesktopMode && provider.system?.getOfflineBookingNotifications) {
          const result = await provider.system.getOfflineBookingNotifications(propertyId);
          next = (result?.data || []).find(isFrontDeskNotification);
          if (next?.metadataJson) {
            try { next.metadata = JSON.parse(next.metadataJson); } catch { next.metadata = {}; }
          }
        }
        // When the desktop is online, keep the live queue as a fallback for
        // POS room-charge alerts and any notification that has not reached the
        // next local sync yet.
        // In desktop mode the local SQLite queue is authoritative. Once an
        // operator acknowledges an alert locally, falling back to the cloud
        // unread queue would resurrect the same notification on every sync
        // because the cloud row is not marked read by the offline action.
        if (!next && isOnline && !isDesktopMode) {
          const response = await fetch(`/api/v1/frontdesk/notifications?propertyId=${encodeURIComponent(propertyId)}`, { cache: 'no-store' });
          if (!response.ok) return;
          const result = await response.json();
          next = (result.data || []).find(isFrontDeskNotification);
        }
        if (!cancelled && next && !acknowledgedRoomChargeNotificationIds.has(next.id)) {
          if (lastRoomChargeNotificationId.current !== next.id) {
            lastRoomChargeNotificationId.current = next.id;
            startRoomChargeChime();
          }
          const metadata = next.metadata || {};
          setRoomChargeNotification({
            id: next.id,
            type: 'POS_ROOM_CHARGE',
            notificationType: metadata.notificationType || 'FRONT_DESK_SYNC',
            subject: next.subject || 'New Front Desk notification',
            body: next.body || '',
            guestName: metadata.guestName || 'Guest',
            roomNumber: metadata.roomNumber || '—',
            amount: Number(metadata.amount || 0),
            currency: metadata.currency || 'NGN',
            folioId: metadata.folioId || '',
            createdAt: next.createdAt,
            offline: isDesktopMode && !isOnline,
          });
        }
      } catch {
        // The offline UI remains usable when the notification endpoint is unavailable.
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 10000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      stopRoomChargeChime();
    };
  }, [acknowledgedRoomChargeNotificationIds, isDesktopMode, isOnline, propertyId, provider.system, status, startRoomChargeChime, stopRoomChargeChime]);

  const { data: res } = useQuery({
    queryKey: ['frontdesk', 'dashboard', propertyId],
    queryFn: async () => {
      if (!propertyId) return null;
      return provider.dashboard.get(propertyId);
    },
    enabled: !!propertyId && status === 'authenticated',
    refetchInterval: 10000,
  });

  if (status === 'loading') {
    return (
      <div className="flex items-center justify-center min-h-screen bg-[#09090B]">
        <div className="flex flex-col items-center gap-4">
          <div className="h-8 w-8 rounded-full border-2 border-[#E5C17B] border-t-transparent animate-spin" />
          <p className="text-sm text-zinc-400 font-medium">Loading&hellip;</p>
        </div>
      </div>
    );
  }

  if (status === 'unauthenticated' || !session?.user) return null;

  if (licenseGuard.restrictedMode) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#09090B] px-6 text-center">
        <div className="max-w-md rounded-2xl border border-amber-400/20 bg-white/[.04] p-8 shadow-2xl">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-amber-400/10 text-amber-300">
            <AlertCircle className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-semibold text-white">Subscription access is restricted</h1>
          <p className="mt-3 text-sm leading-6 text-slate-400">
            {licenseGuard.isRevoked
              ? 'This desktop license has been revoked. Contact LodgeCore support at support@lodgecore.com before continuing.'
              : 'This subscription has expired. Contact your administrator or LodgeCore support at support@lodgecore.com (lodgecore.zubplug.com.ng) to renew, then connect to the internet to synchronize this desktop.'}
          </p>
          {licenseGuard.expiresAt && (
            <p className="mt-4 text-xs text-slate-500">
              License date: {new Date(licenseGuard.expiresAt).toLocaleDateString()}
            </p>
          )}
        </div>
      </div>
    );
  }


  const cloudHardware = res?.data?.hardware;
  const businessDate = res?.data?.businessDate ? new Date(res.data.businessDate) : null;
  const isDesktopApp = HardwareBridge.isAvailable();

  const hardwareStatus = isDesktopApp ? 'ONLINE' : (cloudHardware?.status || 'OFFLINE');
  const encoderName = isDesktopApp ? 'LodgeCore Desktop App' : (cloudHardware?.name || 'Windows Lock Agent');
  const printerStatus = isDesktopApp ? 'ONLINE' : 'OFFLINE';
  const hardwareOnline = hardwareStatus === 'ONLINE' || printerStatus === 'ONLINE';

  const userInitials = session?.user?.name
    ? session.user.name.split(' ').map((n: string) => n[0]).join('').substring(0, 2).toUpperCase()
    : session?.user?.email?.slice(0, 2).toUpperCase() ?? '??';

  const userName = session?.user?.name || session?.user?.email || 'Staff';
  const role = ((session?.user as any)?.role || 'STAFF').toUpperCase();
  const roleLabel = role.toLowerCase().replace(/_/g, ' ');

  const navLinks = [
    { href: '/frontdesk/refunds', label: 'Refunds' },
    { href: '/frontdesk/cashier', label: 'Cashier Shift' },
    { href: '/frontdesk/events', label: 'Events & Halls', icon: CalendarDays, module: 'MODULE_CORPORATE' },
    { href: '/frontdesk/qr-room-service', label: 'QR Room Service', icon: QrCode, module: 'MODULE_ADVANCED_FNB' },
    { href: '/laundry', label: 'Laundry', icon: Shirt, module: 'MODULE_OPERATIONS' },
  ];

  const visibleNavLinks = navLinks.filter((item) =>
    !item.module || visibleModules.includes(item.module),
  );

  return (
    <div className="frontdesk-dark-surface flex min-h-screen flex-col bg-[#09090B]">
      <FrontDeskMasterCardModal isOpen={showMasterCardModal} onClose={() => setShowMasterCardModal(false)} />

      {roomChargeNotification && (
        <div role="alert" aria-live="assertive" className="pointer-events-auto fixed right-5 top-[76px] z-[9999] w-[min(390px,calc(100vw-2rem))] animate-in slide-in-from-right-5 fade-in duration-300">
          <div className="overflow-hidden rounded-2xl border border-[#E5C17B]/30 bg-[#111216] shadow-[0_24px_64px_rgba(0,0,0,0.8)] ring-1 ring-white/5">
            <div className="flex items-start gap-3 border-b border-white/[0.08] bg-[#E5C17B]/[0.08] px-4 py-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-400/15 text-emerald-300">
                <Bell className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#E5C17B]">{notificationLabel(roomChargeNotification.notificationType)}</p>
                <h3 className="mt-1 text-sm font-bold text-white">{roomChargeNotification.subject}</h3>
              </div>
              <button onClick={dismissRoomChargeNotification} className="rounded-lg p-1 text-slate-500 hover:bg-white/10 hover:text-white" aria-label="Dismiss notification">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 px-4 py-4">
              {(roomChargeNotification.guestName !== 'Guest' || roomChargeNotification.roomNumber !== '—') && (
                <div>
                  <p className="truncate text-base font-bold text-white">{roomChargeNotification.guestName}</p>
                  <p className="mt-0.5 text-xs text-slate-400">Room {roomChargeNotification.roomNumber}</p>
                </div>
              )}
              {roomChargeNotification.amount > 0 && (
                <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.04] px-3 py-2.5">
                  <span className="text-xs text-slate-400">Amount</span>
                  <span className="text-sm font-black text-emerald-300">{formatCurrency(roomChargeNotification.amount, roomChargeNotification.currency)}</span>
                </div>
              )}
              {roomChargeNotification.body && (
                <p className="whitespace-pre-line rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2.5 text-xs leading-5 text-slate-300">
                  {roomChargeNotification.body}
                </p>
              )}
              <div className={cn('flex items-center gap-2 rounded-xl px-3 py-2 text-[11px] font-semibold', roomChargeNotification.offline ? 'bg-amber-400/10 text-amber-300' : 'bg-emerald-400/10 text-emerald-300')}>
                <span className={cn('h-2 w-2 rounded-full', roomChargeNotification.offline ? 'bg-amber-400' : 'bg-emerald-400')} />
                {'Action required · Please review and acknowledge'}
              </div>
              <button onClick={() => { void unlockAudio(); dismissRoomChargeNotification(); }} className="w-full rounded-xl bg-[#E5C17B] px-3 py-2.5 text-xs font-bold text-[#09090B] transition hover:bg-[#F3DDA8]">Acknowledge</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Top App Bar ──────────────────────────────────────────────────── */}
      <header className="sticky top-0 z-40 w-full flex min-h-14 items-center px-3 py-2 sm:h-[62px] sm:py-0 sm:px-4 md:px-6 bg-[#09090B]/92 backdrop-blur-xl border-b border-white/[0.07]">

        {/* Left: Logo · Property · Nav */}
        <div className="flex items-center gap-2 lg:gap-5 flex-1 min-w-0">
          <Link href="/frontdesk" className="flex items-center gap-2 group shrink-0">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#E5C17B] via-[#D4AF37] to-[#9A742B] text-[#09090B] shadow-[0_0_20px_-4px_rgba(229,193,123,0.55)] transition-all group-hover:shadow-[0_0_26px_-4px_rgba(229,193,123,0.75)] group-hover:scale-105">
              <Hotel className="h-4 w-4 text-white" />
            </div>
            <span className="text-sm font-bold tracking-tight text-white hidden sm:inline-block">LodgeCore</span>
          </Link>

          <div className="h-4 w-px bg-white/10 hidden sm:block" />

          {/* Property is assigned by the authenticated staff context. */}
          <div className="min-w-0 flex-1 sm:flex-none">
            {res?.data?.property?.name ? (
              <span className="block whitespace-normal break-words text-xs font-semibold leading-tight text-slate-300 tracking-tight sm:text-sm">
                {res.data.property.name}
              </span>
            ) : (
              <div className="h-4 w-28 bg-white/10 animate-pulse rounded" />
            )}
          </div>

          <div className="h-4 w-px bg-white/10 hidden md:block" />

          {/* Nav links — Bespoke Concierge Pill Dock */}
          <nav className="hidden md:flex items-center gap-1 rounded-full border border-white/[0.08] bg-[#111216]/90 p-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]">
            {visibleNavLinks.map(({ href, label, icon: Icon }) => {
              const isActive = pathname === href || pathname?.startsWith(`${href}/`);
              return (
                <Link
                  key={href}
                  href={href}
                  className={cn(
                    'flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all',
                    isActive
                      ? 'border border-[#E5C17B]/35 bg-[#E5C17B]/15 text-[#F6DFB0] shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_0_20px_-6px_rgba(229,193,123,0.45)]'
                      : 'border border-transparent text-zinc-400 hover:bg-white/[0.04] hover:text-[#F8F6F0]'
                  )}
                >
                  {Icon && <Icon className={cn('h-3.5 w-3.5', isActive ? 'text-[#E5C17B]' : 'text-zinc-500')} />}
                  {label}
                </Link>
              );
            })}
          </nav>

          {/* Mobile front-desk navigation */}
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-zinc-300 transition hover:border-[#E5C17B]/35 hover:bg-[#E5C17B]/10 hover:text-[#F8F6F0] md:hidden"
            aria-label="Open front desk navigation"
            aria-expanded={mobileNavOpen}
          >
            <Menu className="h-4 w-4" />
          </button>
        </div>

        {/* Right: Clock · Hardware · Sync · User */}
        <div className="flex items-center gap-3 lg:gap-4 shrink-0 ml-auto">

          {/* Clock */}
          <div className="hidden xl:flex flex-col items-end">
            {businessDate ? (
              <span className="text-[11px] font-bold text-slate-300 leading-tight">
                {businessDate.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}
              </span>
            ) : (
              <div className="h-3 w-24 bg-white/10 animate-pulse rounded" />
            )}
            <span className="text-[11px] text-slate-500 font-mono">
              {time ? time.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }) : '--:--'}
            </span>
          </div>

          <div className="h-4 w-px bg-white/10 hidden lg:block" />

          {isDesktopMode && (
            <Link
              href="/desktop/workspaces"
              className="hidden sm:inline-flex items-center gap-1.5 h-8 px-3 rounded-xl text-xs font-bold border border-[#E5C17B]/25 bg-[#E5C17B]/10 text-[#F3DDA8] hover:bg-[#E5C17B]/20 transition-all"
              title="Switch LodgeCore Desktop Workspace"
            >
              Workspaces
            </Link>
          )}

          {/* Hardware status is meaningful only inside the offline desktop shell. */}
          {isDesktopMode && <DropdownMenu>
            <DropdownMenuTrigger className="outline-none">
              <button className={cn(
                'flex items-center gap-2 h-8 px-3 rounded-xl text-xs font-bold border transition-all',
                hardwareOnline
                  ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400 hover:bg-emerald-500/15'
                  : 'bg-red-500/10 border-red-500/20 text-red-400 hover:bg-red-500/15',
              )}>
                {hardwareOnline ? (
                  <>
                    <span className="relative flex h-2 w-2">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                    </span>
                    <span className="hidden sm:inline">Hardware Ready</span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Offline</span>
                  </>
                )}
                <ChevronDown className="h-3 w-3 opacity-50" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72 bg-[#111216] border border-white/10 text-zinc-200 rounded-2xl shadow-[0_24px_64px_rgba(0,0,0,0.85)] p-2">
              <DropdownMenuLabel className="text-slate-400 text-xs uppercase tracking-wider font-bold px-2 pt-1">Hardware Status</DropdownMenuLabel>
              <DropdownMenuSeparator className="bg-white/10 my-2" />
              <div className="px-2 py-2 space-y-3">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-300">
                    <Hotel className="w-4 h-4 text-slate-500" />
                    Lock Encoder
                  </div>
                  <span className={cn('text-[10px] font-bold px-2 py-0.5 rounded-full border',
                    hardwareStatus === 'ONLINE'
                      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/20'
                      : 'bg-red-500/15 text-red-400 border-red-500/20'
                  )}>
                    {hardwareStatus === 'ONLINE' ? 'READY' : 'OFFLINE'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 ml-6">{encoderName}</p>

                <div className="flex justify-between items-center pt-2 border-t border-white/8">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-300">
                    <Printer className="w-4 h-4 text-slate-500" />
                    Receipt Printer
                  </div>
                  <span className={cn('text-[10px] font-bold px-2 py-0.5 rounded-full border',
                    printerStatus === 'ONLINE'
                      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/20'
                      : 'bg-red-500/15 text-red-400 border-red-500/20'
                  )}>
                    {printerStatus === 'ONLINE' ? 'READY' : 'OFFLINE'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 ml-6">ESC/POS Thermal Printer</p>

                <button
                  onClick={() => router.push('/frontdesk/hardware-settings')}
                  className="w-full mt-1 h-9 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-300 transition-colors"
                >
                  Configure Hardware
                </button>

                {cloudHardware?.message && !isDesktopApp && (
                  <p className="text-xs text-slate-500 bg-white/5 rounded-lg p-2">{cloudHardware.message}</p>
                )}
              </div>
            </DropdownMenuContent>
          </DropdownMenu>}

          {/* Sync Center (desktop only). The detail view remains available even
              when the machine has internet but the AWS sync endpoint is down. */}
          {isDesktopMode && (
            <div className="hidden lg:flex items-center gap-2">
              <button
                className="flex items-center gap-2 h-8 px-3 rounded-xl bg-[#E5C17B]/14 hover:bg-[#E5C17B]/24 border border-[#E5C17B]/30 text-xs font-semibold text-[#F6DFB0] transition-all disabled:opacity-60"
                onClick={() => void handleSyncNow()}
                disabled={syncingNow}
              >
                <RefreshCw className={cn('h-3.5 w-3.5', syncingNow && 'animate-spin')} />
                {syncingNow ? 'Syncing…' : 'Sync Now'}
              </button>
              <button
                className="flex items-center gap-2 h-8 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-400 hover:text-slate-300 transition-all"
                onClick={() => router.push('/frontdesk/sync')}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Sync Center
              </button>
            </div>
          )}

          {/* Offline sync indicator */}
          {isDesktopMode && !isOnline && <SyncIndicator />}

          {/* User Profile */}
          <DropdownMenu>
            <DropdownMenuTrigger className="outline-none">
              <div className="h-8 w-8 rounded-full bg-gradient-to-br from-[#E5C17B]/30 via-[#D4AF37]/20 to-[#9A742B]/30 border border-[#E5C17B]/35 flex items-center justify-center text-xs font-bold text-[#F8F6F0] hover:border-[#E5C17B]/60 hover:from-[#E5C17B]/40 hover:to-[#9A742B]/40 transition-all cursor-pointer shadow-[0_0_16px_-4px_rgba(229,193,123,0.35)]">
                {userInitials}
              </div>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56 bg-[#111216] border border-white/10 text-zinc-200 rounded-2xl shadow-[0_24px_64px_rgba(0,0,0,0.85)] mt-1 p-2">
              <div className="px-2 py-2 mb-1">
                <p className="text-sm font-bold text-white truncate">{userName}</p>
                <p className="text-xs text-slate-500 capitalize mt-0.5">{roleLabel}</p>
              </div>
              <DropdownMenuSeparator className="bg-white/10" />
              {!isAccessModeLoading && !isManualKeyMode && (
                <>
                  <DropdownMenuItem
                    onClick={() => setShowMasterCardModal(true)}
                    className="cursor-pointer font-semibold text-[#E5C17B] hover:text-[#F6DFB0] hover:bg-[#E5C17B]/10 rounded-xl my-0.5 focus:bg-[#E5C17B]/10 focus:text-[#F6DFB0]"
                  >
                    <Key className="mr-2 h-4 w-4" />
                    Create Master Card
                  </DropdownMenuItem>
                  <DropdownMenuSeparator className="bg-white/10" />
                </>
              )}
              <DropdownMenuItem
                onClick={() => logout()}
                className="cursor-pointer text-red-400 hover:text-red-300 hover:bg-red-500/10 rounded-xl focus:bg-red-500/10 focus:text-red-300"
              >
                <LogOut className="mr-2 h-4 w-4" />
                Sign Out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {/* Mobile navigation drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-[70] md:hidden" role="dialog" aria-modal="true" aria-label="Front Desk navigation">
          <button
            type="button"
            className="absolute inset-0 bg-slate-950/70 backdrop-blur-[2px]"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation"
          />
          <aside className="absolute inset-y-0 left-0 flex w-[min(86vw,340px)] flex-col border-r border-white/10 bg-[#0D0E12] shadow-[20px_0_60px_rgba(0,0,0,0.65)] animate-in slide-in-from-left duration-200">
            <div className="border-b border-white/[0.08] bg-gradient-to-br from-[#E5C17B]/[0.14] via-[#13141B] to-[#0D0E12] px-5 pb-5 pt-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-[#E5C17B] via-[#D4AF37] to-[#9A742B] text-[#09090B] shadow-lg shadow-black/50">
                    <Hotel className="h-5 w-5 text-[#09090B]" />
                  </div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#E5C17B]">LodgeCore</p>
                  <h2 className="mt-1 text-lg font-semibold tracking-tight text-[#F8F6F0]">Front Desk</h2>
                  <p className="mt-1 text-xs text-zinc-400">Daily operations workspace</p>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-zinc-400 transition hover:bg-white/10 hover:text-[#F8F6F0]"
                  aria-label="Close front desk navigation"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-5">
              <p className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-500">Workspace</p>
              <div className="space-y-1">
                {visibleNavLinks.map(({ href, label, icon: Icon }) => {
                  const active = pathname === href || pathname.startsWith(`${href}/`);
                  return (
                    <Link
                      key={href}
                      href={href}
                      onClick={() => setMobileNavOpen(false)}
                      className={cn(
                        'group flex items-center gap-3 rounded-2xl px-3 py-3 text-sm font-semibold transition',
                        active
                          ? 'bg-[#E5C17B]/12 text-[#F8F6F0] ring-1 ring-inset ring-[#E5C17B]/30'
                          : 'text-zinc-300 hover:bg-white/[0.05] hover:text-[#F8F6F0]',
                      )}
                    >
                      <span className={cn('flex h-9 w-9 items-center justify-center rounded-xl', active ? 'bg-[#E5C17B]/18 text-[#E5C17B]' : 'bg-white/[0.04] text-zinc-400 group-hover:text-[#E5C17B]')}>
                        {Icon ? <Icon className="h-4 w-4" /> : <Hotel className="h-4 w-4" />}
                      </span>
                      <span className="flex-1">{label}</span>
                      <ChevronDown className="h-4 w-4 -rotate-90 text-slate-600 transition group-hover:text-slate-300" />
                    </Link>
                  );
                })}
              </div>
            </nav>
            <div className="border-t border-white/[0.08] px-5 py-4">
              <p className="text-[11px] leading-5 text-slate-500">Use the menu to move between Front Desk workspaces.</p>
            </div>
          </aside>
        </div>
      )}

      {/* Offline Banner */}
      {!isOnline && (
        <div className="bg-amber-500/10 border-b border-amber-500/20 text-amber-400 px-4 py-2.5 text-sm font-semibold flex items-center justify-center gap-2">
          <WifiOff className="h-4 w-4 shrink-0" />
          <span>Offline Mode — Showing local operational cache. Actions will be synced when connection is restored.</span>
        </div>
      )}

      {/* Content */}
      <main className="frontdesk-dark-surface flex-1 overflow-x-hidden bg-[#09090B]">
        {children}
      </main>
    </div>
  );
}
