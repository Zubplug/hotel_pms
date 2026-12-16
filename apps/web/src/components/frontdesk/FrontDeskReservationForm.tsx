'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { format, differenceInCalendarDays, addDays, startOfDay, isBefore } from 'date-fns';
import { toast } from 'sonner';
import { showActionSuccess } from '@/components/ui/action-success-dialog';
import { formatRoomNumber } from '@/lib/format-room';

import { Button } from '@/components/ui/button';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
// shadcn Select removed — using PremiumDropdown instead
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { DatePicker } from '@/components/ui/date-picker';
import {
  Loader2, Plus, ArrowRight, UserPlus, Calendar, Search, X,
  CheckCircle2, Phone, Mail, Tag, Wallet, Users, BedDouble,
  Building2, ChevronDown, Sparkles, Info, AlertCircle, Check
} from 'lucide-react';
import { useProperty } from '@/components/PropertyProvider';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { useNavigationModules } from '@/lib/auth/useNavigationModules';
import { COMPLIMENTARY_REASONS, complimentaryReasonLabel } from '@/lib/complimentary-reasons';
import { isConcessionManagementPosition } from '@/lib/concession-accountability';
import { parseBusinessDateToLocalDate } from '@/lib/date-utils';

/* ─────────────────────────────────────────────────────────────────────────────
   Zod schema (unchanged from original)
───────────────────────────────────────────────────────────────────────────── */
const formSchema = z.object({
  isNewGuest: z.boolean(),
  guestId: z.string().optional(),
  guestDetails: z.object({
    firstName: z.string().optional(),
    lastName: z.string().optional(),
    email: z.string().email('Invalid email').optional().or(z.literal('')),
    // Existing guests are identified by guestId and do not need to repeat
    // profile fields in guestDetails. New guests are validated below.
    phone: z.string().trim().optional(),
    gender: z.enum(['MALE', 'FEMALE', 'NON_BINARY', 'PREFER_NOT_TO_SAY']).optional().or(z.literal('')),
  }).optional(),
  roomTypeId: z.string().min(1, 'Please select a room type'),
  roomId: z.string().min(1, 'Please select an available room'),
  corporateAccountId: z.string().optional(),
  checkIn: z.date({ required_error: 'Check-in date is required' }),
  checkOut: z.date({ required_error: 'Check-out date is required' }),
  adults: z.coerce.number().min(1, 'At least 1 adult is required'),
  children: z.coerce.number().min(0, 'Cannot be negative'),
  adjustmentType: z.enum(['NONE', 'DISCOUNT_PERCENTAGE', 'DISCOUNT_FIXED', 'COMP_FULL', 'COMP_PARTIAL']),
  adjustmentValue: z.coerce.number().min(0).optional(),
  adjustmentReason: z.string().optional(),
  acknowledgedByStaffId: z.string().optional(),
  compBeneficiaryType: z.enum(['GUEST', 'STAFF']).optional(),
  compBeneficiaryStaffId: z.string().optional(),
  compSettlementType: z.enum(['DUTY_MANAGER', 'STAFF_PAY_LATER']).optional(),
}).refine((data) => data.checkOut > data.checkIn, {
  message: 'Check-out must be after check-in',
  path: ['checkOut'],
}).refine((data) => {
  if (data.isNewGuest) {
    return !!data.guestDetails?.firstName && !!data.guestDetails?.lastName;
  }
  return !!data.guestId;
}, {
  message: 'Please provide guest details or select an existing guest',
  path: ['guestId'],
}).refine((data) => {
  if (!data.isNewGuest) return true;
  return !!data.guestDetails?.phone && data.guestDetails.phone.trim().length >= 7;
}, {
  message: 'A valid phone number is required',
  path: ['guestDetails', 'phone'],
}).refine((data) => {
  if (data.adjustmentType !== 'NONE' && data.adjustmentType !== 'COMP_FULL') {
    return !!data.adjustmentValue && data.adjustmentValue > 0;
  }
  return true;
}, {
  message: 'Adjustment value is required',
  path: ['adjustmentValue'],
}).refine((data) => {
  if (data.adjustmentType !== 'NONE') {
    return !!data.acknowledgedByStaffId;
  }
  return true;
}, {
  message: 'Acknowledged By is required when applying a discount or complimentary',
  path: ['acknowledgedByStaffId'],
}).refine((data) => {
  if (data.adjustmentType === 'COMP_FULL' || data.adjustmentType === 'COMP_PARTIAL') {
    return !!data.compBeneficiaryType;
  }
  return true;
}, {
  message: 'Beneficiary type is required for complimentary',
  path: ['compBeneficiaryType'],
}).refine((data) => {
  if ((data.adjustmentType === 'COMP_FULL' || data.adjustmentType === 'COMP_PARTIAL') && data.compBeneficiaryType === 'STAFF') {
    return !!data.compBeneficiaryStaffId && !!data.compSettlementType;
  }
  return true;
}, {
  message: 'Staff beneficiary and settlement are required',
  path: ['compBeneficiaryStaffId'],
});

/* ─────────────────────────────────────────────────────────────────────────────
   Helpers
───────────────────────────────────────────────────────────────────────────── */
function formatAmountInput(value: number | string) {
  const numeric = typeof value === 'number' ? value : Number(String(value).replace(/,/g, ''));
  if (!Number.isFinite(numeric)) return '';
  return new Intl.NumberFormat('en-NG', { maximumFractionDigits: 2 }).format(numeric);
}

/** Small pill badge for section steps */
function StepBadge({ n }: { n: number }) {
  return (
    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#E5C17B]/15 border border-[#E5C17B]/35 text-[11px] font-bold text-[#F3DDA8] tabular-nums">
      {n}
    </span>
  );
}

/** Section card wrapper */
function SectionCard({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded-2xl border border-white/[0.08] bg-[#111216] shadow-[inset_0_1px_0_rgba(255,255,255,0.03),0_18px_40px_rgba(0,0,0,0.45)] text-[#F8F6F0] ${className}`}>
      {children}
    </div>
  );
}

/** Inline label + hint row for section headers */
function SectionHeader({ step, title, hint, icon }: { step: number; title: string; hint?: string; icon: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3.5 border-b border-white/[0.08] bg-white/[0.02] px-6 py-4 rounded-t-2xl">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E5C17B]/12 border border-[#E5C17B]/25 text-[#E5C17B]">
        {icon}
      </span>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <StepBadge n={step} />
          <h2 className="text-sm font-bold text-white tracking-tight">{title}</h2>
        </div>
        {hint && <p className="mt-0.5 text-xs text-slate-400">{hint}</p>}
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────────────
   PremiumDropdown — portal-based custom select (bypasses overflow:hidden)
───────────────────────────────────────────────────────────────────────────── */
type PDOption = {
  value: string;
  label: string;
  sublabel?: string;
  badge?: string;
  badgeColor?: string;
  icon?: React.ReactNode;
  disabled?: boolean;
};

function PremiumDropdown({
  value,
  onChange,
  options,
  placeholder = 'Select…',
  disabled = false,
  dark = true,
  emptyMessage = 'No options available',
  loading = false,
  inputClassName = '',
}: {
  value: string;
  onChange: (v: string) => void;
  options: PDOption[];
  placeholder?: string;
  disabled?: boolean;
  dark?: boolean;
  emptyMessage?: string;
  loading?: boolean;
  inputClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const [panelStyle, setPanelStyle] = useState<React.CSSProperties>({});
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const selected = options.find(o => o.value === value);

  // Position the portal panel beneath the trigger button
  const reposition = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const panelHeight = Math.min(280, options.length * 56 + 24);
    const openAbove = spaceBelow < panelHeight + 8 && rect.top > panelHeight + 8;
    setPanelStyle({
      position: 'fixed',
      left: rect.left,
      width: rect.width,
      ...(openAbove
        ? { bottom: window.innerHeight - rect.top + 6 }
        : { top: rect.bottom + 6 }),
      zIndex: 9999,
    });
  }, [options.length]);

  // Reposition on open and on scroll/resize while open
  useEffect(() => {
    if (!open) return;
    reposition();
    window.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', reposition);
    return () => {
      window.removeEventListener('scroll', reposition, true);
      window.removeEventListener('resize', reposition);
    };
  }, [open, reposition]);

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current && !triggerRef.current.contains(target) &&
        panelRef.current && !panelRef.current.contains(target)
      ) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const triggerBase = dark
    ? 'border-white/[0.1] bg-[#09090B] text-[#F8F6F0] hover:border-white/[0.2] hover:bg-[#14161D]'
    : 'border-white/[0.1] bg-[#09090B] text-[#F8F6F0] hover:border-white/[0.2] hover:bg-[#14161D]';
  const triggerOpen = 'border-[#E5C17B]/60 bg-[#111216] ring-2 ring-[#E5C17B]/20 shadow-lg';
  const placeholderColor = 'text-slate-500';

  const panel = open && typeof window !== 'undefined' && (
    <div
      ref={panelRef}
      style={{ ...panelStyle, animation: 'pdDropIn 0.16s cubic-bezier(0.16,1,0.3,1) both' }}
      className="overflow-hidden rounded-2xl border border-white/[0.12] bg-[#111216] text-[#F8F6F0] shadow-2xl shadow-black/80 backdrop-blur-xl"
    >
      <style>{`@keyframes pdDropIn{from{opacity:0;transform:translateY(-6px) scale(.97)}to{opacity:1;transform:translateY(0) scale(1)}}`}</style>
      <div className="max-h-64 overflow-y-auto p-1.5">
        {options.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-slate-400">{emptyMessage}</p>
        ) : options.map(opt => {
          const isSel = opt.value === value;
          return (
            <button
              key={opt.value}
              type="button"
              disabled={opt.disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => { if (!opt.disabled) { onChange(opt.value); setOpen(false); } }}
              className={[
                'group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-all duration-100',
                isSel ? 'bg-[#E5C17B]/12 border border-[#E5C17B]/30' : 'hover:bg-white/[0.04] border border-transparent',
                opt.disabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer',
              ].join(' ')}
            >
              {opt.icon && (
                <span className={[
                  'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors border',
                  isSel ? 'bg-[#E5C17B]/20 border-[#E5C17B]/40 text-[#F3DDA8]' : 'bg-white/[0.04] border-white/[0.08] text-zinc-400 group-hover:bg-[#E5C17B]/12 group-hover:text-[#F3DDA8]',
                ].join(' ')}>{opt.icon}</span>
              )}
              <span className="min-w-0 flex-1">
                <span className={`block truncate text-sm font-semibold ${isSel ? 'text-[#F3DDA8]' : 'text-[#F8F6F0]'}`}>
                  {opt.label}
                </span>
                {opt.sublabel && (
                  <span className="block truncate text-xs text-slate-400">{opt.sublabel}</span>
                )}
              </span>
              {opt.badge && (
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                  opt.badgeColor ?? 'bg-white/[0.06] text-slate-300'
                }`}>{opt.badge}</span>
              )}
              {isSel && <Check className="h-4 w-4 shrink-0 text-[#E5C17B]" />}
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => { if (!disabled) { setOpen(p => !p); } }}
        className={[
          'flex h-12 w-full items-center justify-between gap-3 rounded-xl border px-4 text-left text-sm font-medium transition-all duration-200',
          open ? triggerOpen : triggerBase,
          disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
          inputClassName,
        ].join(' ')}
      >
        {loading ? (
          <span className="flex items-center gap-2 text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading…
          </span>
        ) : selected ? (
          <span className="flex min-w-0 items-center gap-2.5">
            {selected.icon && (
              <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                dark ? 'bg-white/10 text-indigo-300' : 'bg-indigo-50 text-indigo-600'
              }`}>{selected.icon}</span>
            )}
            <span className="min-w-0">
              <span className={`block truncate font-semibold ${dark ? 'text-white' : 'text-slate-900'}`}>{selected.label}</span>
              {selected.sublabel && (
                <span className={`block truncate text-xs ${dark ? 'text-slate-400' : 'text-slate-500'}`}>{selected.sublabel}</span>
              )}
            </span>
            {selected.badge && (
              <span className={`ml-1 shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                selected.badgeColor ?? 'bg-indigo-100 text-indigo-700'
              }`}>{selected.badge}</span>
            )}
          </span>
        ) : (
          <span className={`text-sm font-normal ${placeholderColor}`}>{placeholder}</span>
        )}
        <ChevronDown className={`h-4 w-4 shrink-0 transition-transform duration-200 ${
          dark ? 'text-slate-500' : 'text-slate-400'
        } ${open ? 'rotate-180' : ''}`} />
      </button>
      {panel && createPortal(panel, document.body)}
    </>
  );
}

/* ─────────────────────────────────────────────────────────────────────────────
   Props
───────────────────────────────────────────────────────────────────────────── */
interface FrontDeskReservationFormProps {
  isWalkIn?: boolean;
  prefillGuestId?: string;
}

/* ─────────────────────────────────────────────────────────────────────────────
   Main component
───────────────────────────────────────────────────────────────────────────── */
export function FrontDeskReservationForm({ isWalkIn = false, prefillGuestId }: FrontDeskReservationFormProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { propertyId } = useProperty();
  const { data: enabledModules = [] } = useNavigationModules(propertyId);
  // Corporate accounts are a separately commercialised capability. Operations
  // covers the Starter front-desk/POS workflow but must not expose corporate
  // rates or city-ledger reservations.
  const corporateAccessEnabled = enabledModules.includes('MODULE_CORPORATE');
  const { provider, isOnline } = useLodgeCoreProvider();

  const [datesInitialized, setDatesInitialized] = useState(false);
  const [bookingArrangement, setBookingArrangement] = useState<'STANDARD' | 'CORPORATE'>('STANDARD');
  const checkInTouchedRef = useRef(false);
  const checkOutTouchedRef = useRef(false);
  const lastAppliedBusinessDateKeyRef = useRef<string | null>(null);

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      isNewGuest: false,
      guestId: '',
      guestDetails: { firstName: '', lastName: '', email: '', phone: '', gender: '' },
      roomTypeId: '',
      roomId: '',
      corporateAccountId: 'none',
      adults: 1,
      children: 0,
      adjustmentType: 'NONE',
      adjustmentValue: 0,
      adjustmentReason: '',
      acknowledgedByStaffId: '',
      compBeneficiaryType: 'GUEST',
      compBeneficiaryStaffId: '',
      compSettlementType: 'DUTY_MANAGER',
    },
  });

  /* ── Data: business date ── */
  const { data: dashboardRes, isError: dashboardError } = useQuery({
    queryKey: ['frontdesk', 'dashboard', propertyId],
    queryFn: () => provider.dashboard.get(propertyId),
    enabled: !!propertyId,
    staleTime: 0,
    refetchOnMount: 'always',
  });

  const authoritativeBusinessDate = useMemo(() => {
    const rawDate = (dashboardRes as any)?.data?.businessDate || (dashboardRes as any)?.businessDate;
    return parseBusinessDateToLocalDate(rawDate);
  }, [dashboardRes]);

  const effectiveDashboardBusinessDate = useMemo(() => {
    if (authoritativeBusinessDate) return authoritativeBusinessDate;
    // Never fall back to the browser calendar clock while loading; only unblock
    // if the dashboard query errored so offline work is never stalled.
    return dashboardError ? startOfDay(new Date()) : null;
  }, [authoritativeBusinessDate, dashboardError]);

  const businessDate = useMemo(
    () => effectiveDashboardBusinessDate ?? startOfDay(new Date()),
    [effectiveDashboardBusinessDate],
  );

  useEffect(() => {
    setDatesInitialized(false);
    checkInTouchedRef.current = false;
    checkOutTouchedRef.current = false;
    lastAppliedBusinessDateKeyRef.current = null;
  }, [propertyId]);

  useEffect(() => {
    if (!effectiveDashboardBusinessDate) return;
    const key = format(effectiveDashboardBusinessDate, 'yyyy-MM-dd');

    // Never initialize check-in/check-out from the browser calendar clock before
    // the authoritative property business date has loaded; otherwise past-midnight
    // stays before Night Audit rollover get stamped with the next calendar day.
    if (!datesInitialized) {
      const initialCheckIn = isWalkIn
        ? effectiveDashboardBusinessDate
        : addDays(effectiveDashboardBusinessDate, 1);
      form.setValue('checkIn', initialCheckIn, { shouldValidate: true });
      form.setValue('checkOut', addDays(initialCheckIn, 1), { shouldValidate: true });
      lastAppliedBusinessDateKeyRef.current = key;
      setDatesInitialized(true);
      return;
    }

    // If the authoritative business date rolled forward (e.g. cached dashboard
    // refreshed after Night Audit), re-align walk-ins and untouched dates.
    if (lastAppliedBusinessDateKeyRef.current !== key) {
      lastAppliedBusinessDateKeyRef.current = key;
      if (isWalkIn || !checkInTouchedRef.current) {
        const rolloverCheckIn = isWalkIn
          ? effectiveDashboardBusinessDate
          : addDays(effectiveDashboardBusinessDate, 1);
        form.setValue('checkIn', rolloverCheckIn, { shouldValidate: true });
        if (!checkOutTouchedRef.current) {
          form.setValue('checkOut', addDays(rolloverCheckIn, 1), { shouldValidate: true });
        } else {
          const currentCheckOut = form.getValues('checkOut');
          if (!currentCheckOut || currentCheckOut <= rolloverCheckIn) {
            form.setValue('checkOut', addDays(rolloverCheckIn, 1), { shouldValidate: true });
          }
        }
      }
    }
  }, [effectiveDashboardBusinessDate, datesInitialized, form, isWalkIn]);

  /* ── Watchers ── */
  const isNewGuest = form.watch('isNewGuest');
  const guestEmail = form.watch('guestDetails.email') || '';
  const guestPhone = form.watch('guestDetails.phone') || '';
  const checkIn = form.watch('checkIn');
  const checkOut = form.watch('checkOut');
  const roomTypeId = form.watch('roomTypeId');
  const corporateAccountId = form.watch('corporateAccountId');

  useEffect(() => {
    if (!corporateAccessEnabled) {
      setBookingArrangement('STANDARD');
      if (corporateAccountId !== 'none') form.setValue('corporateAccountId', 'none');
      return;
    }
    if (corporateAccountId !== 'none') setBookingArrangement('CORPORATE');
  }, [corporateAccessEnabled, corporateAccountId, form]);
  const adjustmentType = form.watch('adjustmentType');
  const adjustmentValue = form.watch('adjustmentValue') || 0;
  const compBeneficiaryType = form.watch('compBeneficiaryType');

  /* ── Guest search ── */
  const [guestSearch, setGuestSearch] = useState('');
  const [guestDropdownOpen, setGuestDropdownOpen] = useState(false);
  const [selectedGuest, setSelectedGuest] = useState<any>(null);

  const { data: prefillGuestRes } = useQuery({
    queryKey: ['guest', prefillGuestId],
    queryFn: async () => {
      if (!prefillGuestId) return null;
      const res = await provider.guests.search(prefillGuestId);
      return (res as any)?.data || [];
    },
    enabled: !!prefillGuestId && !selectedGuest,
    staleTime: Infinity,
  });

  useEffect(() => {
    if (prefillGuestId && prefillGuestRes && Array.isArray(prefillGuestRes) && prefillGuestRes.length > 0) {
      const match = prefillGuestRes.find((g: any) => g.id === prefillGuestId) || prefillGuestRes[0];
      if (match && !selectedGuest) {
        setSelectedGuest(match);
        form.setValue('guestId', match.id);
        form.setValue('isNewGuest', false);
      }
    }
  }, [prefillGuestId, prefillGuestRes, selectedGuest, form]);

  const { data: prefillCreditRes } = useQuery({
    queryKey: ['guest-credit-prefill', propertyId, prefillGuestId],
    queryFn: () => provider.guestCredits.list(propertyId),
    enabled: !!prefillGuestId && !!propertyId,
    staleTime: 0,
    refetchOnMount: 'always',
  });

  const prefilledCredit = useMemo(() => {
    const response: any = prefillCreditRes;
    const credits = Array.isArray(response)
      ? response
      : (response?.data ?? response?.credits ?? []);
    return Array.isArray(credits)
      ? credits.find((credit: any) => credit.guestId === prefillGuestId) ?? null
      : null;
  }, [prefillCreditRes, prefillGuestId]);

  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => {
    const handler = setTimeout(() => setDebouncedSearch(guestSearch), 300);
    return () => clearTimeout(handler);
  }, [guestSearch]);

  const { data: guestsRes, isLoading: loadingGuests } = useQuery({
    queryKey: ['guests', debouncedSearch],
    queryFn: async () => provider.guests.search(debouncedSearch),
    enabled: !isNewGuest && guestDropdownOpen,
  });
  const filteredGuests = (guestsRes as any)?.data || [];
  const visibleGuests = filteredGuests.slice(0, 8);

  // New-guest mode is still checked against the local guest directory. This
  // works fully offline because DesktopDataProvider searches the SQLite guest
  // cache; the same provider contract also works against the cloud API.
  const duplicateSearchTerms = useMemo(() => {
    const terms = new Set<string>();
    if (guestEmail.trim().length >= 5) terms.add(guestEmail.trim());
    if (guestPhone.trim().length >= 4) terms.add(guestPhone.trim());
    return Array.from(terms);
  }, [guestEmail, guestPhone]);

  const { data: duplicateGuests = [], isFetching: checkingGuestDuplicates } = useQuery({
    queryKey: ['guest-duplicates', duplicateSearchTerms],
    queryFn: async () => {
      const responses = await Promise.all(duplicateSearchTerms.map((term) => provider.guests.search(term)));
      const matches = responses.flatMap((response: any) => Array.isArray(response) ? response : (response?.data || []));
      return Array.from(new Map(matches.map((guest: any) => [guest.id, guest])).values()).slice(0, 5);
    },
    enabled: isNewGuest && duplicateSearchTerms.length > 0,
    staleTime: 10_000,
  });

  /* ── Room types & rooms ── */
  const { data: roomTypesRes, isLoading: loadingRoomTypes } = useQuery({
    queryKey: ['room-types', propertyId],
    queryFn: async () => provider.roomTypes.list(propertyId),
    enabled: !!propertyId,
  });
  const roomTypes = ((roomTypesRes as any)?.data || []).map((rt: any) => ({
    ...rt,
    baseRate: Number(rt.baseRate ?? rt.basePrice ?? rt.BasePrice ?? 0),
    currency: rt.currency || rt.Currency || 'NGN',
  }));

  const { data: availableRoomsRes, isLoading: loadingAvailableRooms } = useQuery({
    queryKey: ['available-rooms', propertyId, roomTypeId, checkIn?.toISOString(), checkOut?.toISOString()],
    queryFn: async () => {
      if (!propertyId || !roomTypeId || !checkIn || !checkOut) return null;
      return provider.rooms.getAvailable(propertyId, roomTypeId, checkIn.toISOString(), checkOut.toISOString());
    },
    enabled: !!propertyId && !!roomTypeId && !!checkIn && !!checkOut && checkOut > checkIn,
  });
  const availableRooms = (availableRoomsRes as any)?.data || [];

  const { data: corporateAccountsRes, isLoading: loadingCorporateAccounts } = useQuery({
    queryKey: ['corporate-accounts', propertyId],
    queryFn: async () => provider.corporateAccounts.list(propertyId),
    enabled: !!propertyId && corporateAccessEnabled,
  });
  const corporateAccounts = (corporateAccountsRes as any)?.data || [];

  const { data: managersRes } = useQuery({
    queryKey: ['managers-local', propertyId],
    queryFn: async () => provider.auth.getActiveStaff(undefined, propertyId),
    enabled: !!propertyId,
    staleTime: 300_000,
  });
  const managers = ((managersRes as any)?.data || []).filter((staff: any) => isConcessionManagementPosition(staff.position || staff.role));
  const activeStaff = (managersRes as any)?.data || [];

  useEffect(() => { form.setValue('roomId', ''); }, [roomTypeId, checkIn, checkOut, form]);

  /* ── Submit ── */
  const createReservation = useMutation({
    mutationFn: async (values: z.infer<typeof formSchema>) => {
      const selectedRoom = availableRooms?.find((r: any) => r.id === values.roomId);
      const hasDiscount = values.adjustmentType === 'DISCOUNT_PERCENTAGE' || values.adjustmentType === 'DISCOUNT_FIXED';
      const hasComplimentary = values.adjustmentType === 'COMP_FULL' || values.adjustmentType === 'COMP_PARTIAL';
      const payload = {
        ...values,
        isWalkIn,
        corporateAccountId: values.corporateAccountId === 'none' ? undefined : values.corporateAccountId,
        roomNumber: selectedRoom?.number || undefined,
        checkIn: format(values.checkIn, 'yyyy-MM-dd'),
        checkOut: format(values.checkOut, 'yyyy-MM-dd'),
        propertyId,
        adjustmentType: (hasDiscount || hasComplimentary) ? values.adjustmentType : undefined,
        adjustmentValue: (hasDiscount || hasComplimentary) ? values.adjustmentValue : undefined,
        adjustmentReason: (hasDiscount || hasComplimentary) ? complimentaryReasonLabel(values.adjustmentReason || '') : undefined,
        acknowledgedByStaffId: (hasDiscount || hasComplimentary) ? values.acknowledgedByStaffId : undefined,
        compBeneficiaryType: hasComplimentary ? values.compBeneficiaryType : undefined,
        compBeneficiaryStaffId: hasComplimentary ? values.compBeneficiaryStaffId : undefined,
        compSettlementType: hasComplimentary ? values.compSettlementType : undefined,
      };

      let guestCreditToApply: any = prefilledCredit;
      if (prefillGuestId) {
        const latestCreditResponse: any = await provider.guestCredits.list(propertyId);
        const latestCredits = Array.isArray(latestCreditResponse)
          ? latestCreditResponse
          : (latestCreditResponse?.data ?? latestCreditResponse?.credits ?? []);
        guestCreditToApply = Array.isArray(latestCredits)
          ? latestCredits.find((credit: any) => credit.guestId === prefillGuestId) ?? null
          : null;
      }

      const res: any = await provider.reservations.create(payload);

      let creditApplicationPending = false;
      if (prefillGuestId && Number(guestCreditToApply?.availableAmount ?? 0) > 0) {
        try {
          const reservationId = res?.data?.newReservation?.id || res?.data?.id || res?.newReservation?.id || res?.id;
          if (!reservationId) throw new Error('Reservation ID unavailable for guest-credit application.');
          const reservationResponse: any = await provider.reservations.get(reservationId);
          const reservation = reservationResponse?.data?.newReservation || reservationResponse?.data || reservationResponse?.reservation || reservationResponse;
          const folios = reservation?.folios || (reservation?.folio ? [reservation.folio] : []);
          const folio = Array.isArray(folios) ? folios.find((item: any) => item?.id) : null;
          if (!folio?.id) throw new Error('Reservation folio unavailable for guest-credit application.');
          await provider.guestCredits.apply({ folioId: folio.id, guestId: prefillGuestId, amount: Number(guestCreditToApply.availableAmount) });
        } catch (creditError) {
          if (!isOnline) throw creditError;
          // Creating the reservation is the primary operation. Applying a
          // previous-stay credit is a controlled financial action and may be
          // restricted for receptionists; never make a successful booking
          // appear failed or encourage a duplicate submission.
          console.warn('[ReservationForm] Guest credit remains pending authorization', creditError);
          creditApplicationPending = true;
        }
      }

      return { data: res, creditApplicationPending };
    },
    onSuccess: (data) => {
      showActionSuccess({
        title: data.creditApplicationPending
          ? 'Reservation created — credit pending approval'
          : prefillGuestId
            ? 'Reservation created and credit applied'
          : (isWalkIn ? 'Walk-in created successfully' : 'Reservation created successfully'),
        description: data.creditApplicationPending
          ? 'The available guest credit was preserved. A manager or authorized accounting user can apply it from the reservation folio.'
          : 'The reservation has been saved and is ready for Front Desk follow-up.',
      });
      queryClient.invalidateQueries({ queryKey: ['reservations'] });
      queryClient.invalidateQueries({ queryKey: ['frontdesk', 'dashboard'] });
      const newId = data.data?.data?.id || data.data?.id;
      router.push(`/frontdesk/reservations/detail?id=${newId}`);
    },
    onError: (error) => { toast.error(error.message); },
  });

  function onSubmit(values: z.infer<typeof formSchema>) {
    if (corporateAccessEnabled && bookingArrangement === 'CORPORATE' && values.corporateAccountId === 'none') {
      toast.error('Select a corporate account or choose Standard guest booking.');
      return;
    }
    createReservation.mutate(values);
  }

  /* ── Pricing ── */
  const selectedRoomType = roomTypes?.find((rt: any) => rt.id === roomTypeId);
  const selectedCorporateAccount = corporateAccounts?.find((ca: any) => ca.id === corporateAccountId && corporateAccountId !== 'none');
  const corporateRate = selectedCorporateAccount?.ratePlan?.rates?.find((rate: any) => rate.roomTypeId === roomTypeId);
  const nights = (checkIn && checkOut && checkOut > checkIn) ? differenceInCalendarDays(checkOut, checkIn) : 0;
  const invalidDateRange = !checkIn || !checkOut || nights < 1;
  const minimumCheckoutDate = checkIn ? addDays(checkIn, 1) : addDays(businessDate, 1);
  const disableCheckInDate = (date: Date) => isBefore(startOfDay(date), businessDate);
  const disableCheckoutDate = (date: Date) => isBefore(startOfDay(date), minimumCheckoutDate);

  let discountDeduction = 0;
  let compDeduction = 0;
  const nightlyRate = corporateRate ? Number(corporateRate.amount ?? corporateRate.baseAmount ?? 0) : (selectedRoomType ? selectedRoomType.baseRate : 0);
  const isCorporateRate = Boolean(corporateRate);

  if (selectedRoomType && adjustmentType !== 'NONE') {
    if (adjustmentType === 'DISCOUNT_PERCENTAGE') discountDeduction = nightlyRate * (adjustmentValue / 100);
    else if (adjustmentType === 'DISCOUNT_FIXED') discountDeduction = adjustmentValue;
    else if (adjustmentType === 'COMP_FULL') compDeduction = nightlyRate;
    else if (adjustmentType === 'COMP_PARTIAL') compDeduction = adjustmentValue;
  }

  const estimatedTotal = nightlyRate * nights;
  const effectiveTotal = Math.max(0, (nightlyRate - discountDeduction - compDeduction) * nights);
  const hasAdjustment = adjustmentType !== 'NONE' && (discountDeduction > 0 || compDeduction > 0);

  const formatter = useMemo(() => selectedRoomType ? new Intl.NumberFormat('en-NG', {
    style: 'currency', currency: selectedRoomType.currency || 'NGN', maximumFractionDigits: 0
  }) : null, [selectedRoomType]);

  /* ───────────────────────────────────────────────────────────────────────────
     Render
  ─────────────────────────────────────────────────────────────────────────── */
  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="w-full">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">

          {/* ══════════════════════════════════════════════════════════════════
              LEFT COLUMN  (span 7)
          ══════════════════════════════════════════════════════════════════ */}
          <div className="lg:col-span-7 space-y-6">

            {/* ── Section 1: Guest Identity ── */}
            <SectionCard>
              <SectionHeader
                step={1}
                title="Guest Identity"
                hint={isNewGuest ? 'Fill in the new guest details below' : 'Search your guest database by name, phone or email'}
                icon={<UserPlus className="h-5 w-5" />}
              />
              <div className="p-6">
                {/* Toggle */}
                <div className="mb-6 flex items-center gap-1 rounded-full border border-white/[0.08] bg-[#09090B] p-1">
                  <button
                    type="button"
                    onClick={() => { form.setValue('isNewGuest', false); form.setValue('guestId', ''); setSelectedGuest(null); setGuestSearch(''); setGuestDropdownOpen(false); }}
                    className={[
                      'flex-1 rounded-lg px-4 py-2.5 text-xs sm:text-sm font-semibold transition-all duration-200',
                      !isNewGuest ? 'bg-[#E5C17B] text-[#09090B] shadow-md shadow-black/40' : 'text-zinc-400 hover:text-[#F8F6F0]'
                    ].join(' ')}
                  >
                    <Search className="mr-2 inline h-4 w-4" />Search Existing
                  </button>
                  <button
                    type="button"
                    onClick={() => { form.setValue('isNewGuest', true); form.setValue('guestId', ''); setSelectedGuest(null); setGuestSearch(''); setGuestDropdownOpen(false); }}
                    className={[
                      'flex-1 rounded-lg px-4 py-2.5 text-xs sm:text-sm font-semibold transition-all duration-200',
                      isNewGuest ? 'bg-[#E5C17B] text-[#09090B] shadow-md shadow-black/40' : 'text-zinc-400 hover:text-[#F8F6F0]'
                    ].join(' ')}
                  >
                    <Plus className="mr-2 inline h-4 w-4" />New Guest
                  </button>
                </div>

                {/* Existing guest search */}
                {!isNewGuest ? (
                  <FormField
                    control={form.control}
                    name="guestId"
                    render={({ field }) => (
                      <FormItem>
                        {selectedGuest || field.value ? (
                          /* Selected guest chip */
                          <div className="flex items-center justify-between gap-4 rounded-2xl border border-[#E5C17B]/35 bg-[#E5C17B]/10 px-4 py-4">
                            <div className="flex min-w-0 items-center gap-3">
                              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#E5C17B]/20 border border-[#E5C17B]/40 text-sm font-bold text-[#F3DDA8]">
                                {selectedGuest?.firstName?.[0]}{selectedGuest?.lastName?.[0]}
                              </div>
                              <div className="min-w-0">
                                <p className="truncate text-sm font-bold text-white">
                                  {selectedGuest ? `${selectedGuest.firstName} ${selectedGuest.lastName}` : 'Selected guest'}
                                </p>
                                <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-400">
                                  {selectedGuest?.phone && <span><Phone className="mr-1 inline h-3 w-3" />{selectedGuest.phone}</span>}
                                  {selectedGuest?.email && <span><Mail className="mr-1 inline h-3 w-3" />{selectedGuest.email}</span>}
                                  {!selectedGuest?.phone && !selectedGuest?.email && <span>Guest selected</span>}
                                </div>
                                {prefillGuestId && prefilledCredit && (
                                  <p className="mt-1 text-xs font-semibold text-emerald-300">
                                    <Wallet className="mr-1 inline h-3 w-3" />
                                    Available credit: {new Intl.NumberFormat('en-NG', {
                                      style: 'currency', currency: prefilledCredit.currency || 'NGN', maximumFractionDigits: 0
                                    }).format(Number(prefilledCredit.availableAmount || 0))}
                                  </p>
                                )}
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                              <Button type="button" variant="ghost" size="sm" className="text-xs text-slate-300 hover:bg-white/[0.08] hover:text-white"
                                onClick={() => { field.onChange(''); setSelectedGuest(null); setGuestSearch(''); setGuestDropdownOpen(true); }}>
                                Change
                              </Button>
                            </div>
                          </div>
                        ) : (
                          /* Search input */
                          <div className="relative">
                            <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
                            <Input
                              value={guestSearch}
                              onChange={(e) => { setGuestSearch(e.target.value); setGuestDropdownOpen(true); }}
                              onFocus={() => setGuestDropdownOpen(true)}
                              onBlur={() => setTimeout(() => setGuestDropdownOpen(false), 150)}
                              placeholder="Search by name, phone or email..."
                              autoComplete="off"
                              aria-busy={loadingGuests}
                              className="h-12 rounded-xl border-white/[0.1] bg-[#09090B] pl-12 pr-12 text-sm text-[#F8F6F0] placeholder:text-zinc-500 transition-all focus-visible:border-[#E5C17B]/60 focus-visible:ring-[#E5C17B]/20"
                            />
                            {loadingGuests
                              ? <Loader2 className="absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-[#E5C17B]" />
                              : guestSearch
                                ? <button type="button" className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white" onMouseDown={(e) => e.preventDefault()} onClick={() => setGuestSearch('')}><X className="h-4 w-4" /></button>
                                : null}

                            {/* Dropdown */}
                            {guestDropdownOpen && (
                              <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 overflow-hidden rounded-2xl border border-white/[0.12] bg-[#111216] shadow-2xl shadow-black/80 backdrop-blur-xl">
                                <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
                                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                                    {guestSearch ? 'Matching guests' : 'Recent guests'}
                                  </p>
                                  {guestSearch && <span className="text-xs text-slate-400">{filteredGuests.length} found</span>}
                                </div>
                                <div className="max-h-60 overflow-y-auto p-2">
                                  {visibleGuests.length === 0 ? (
                                    <p className="px-4 py-8 text-center text-sm text-slate-400">
                                      {guestSearch ? 'No guest found.' : 'No guests yet.'}
                                    </p>
                                  ) : visibleGuests.map((guest: any) => (
                                    <button
                                      key={guest.id}
                                      type="button"
                                      className="group flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-colors hover:bg-[#E5C17B]/12"
                                      onMouseDown={(e) => e.preventDefault()}
                                      onClick={() => { field.onChange(guest.id); setSelectedGuest(guest); setGuestSearch(''); setGuestDropdownOpen(false); }}
                                    >
                                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] border border-white/[0.08] text-sm font-bold text-zinc-200 transition-colors group-hover:bg-[#E5C17B] group-hover:border-[#E5C17B] group-hover:text-[#09090B]">
                                        {guest.firstName?.[0]}{guest.lastName?.[0]}
                                      </div>
                                      <div className="min-w-0 flex-1">
                                        <p className="truncate text-sm font-semibold text-white">{guest.firstName} {guest.lastName}</p>
                                        <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-400">
                                          {guest.phone && <span className="flex items-center gap-1"><Phone className="h-3 w-3" />{guest.phone}</span>}
                                          {guest.email && <span className="flex items-center gap-1 truncate"><Mail className="h-3 w-3" />{guest.email}</span>}
                                        </div>
                                      </div>
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                ) : (
                  /* New guest fields */
                  <div className="space-y-4">
                    {duplicateGuests.length > 0 && (
                      <div className="rounded-2xl border border-amber-400/30 bg-amber-500/10 p-4">
                        <div className="flex items-start gap-3">
                          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-bold text-amber-200">Possible existing guest profile</p>
                            <p className="mt-1 text-xs leading-5 text-amber-200/80">This match is based on phone or email. Use the existing profile to keep the guest&apos;s stay history together.</p>
                            <div className="mt-3 space-y-2">
                              {duplicateGuests.map((guest: any) => (
                                <button
                                  key={guest.id}
                                  type="button"
                                  onClick={() => {
                                    form.setValue('isNewGuest', false);
                                    form.setValue('guestId', guest.id, { shouldValidate: true });
                                    setSelectedGuest(guest);
                                    setGuestSearch('');
                                    setGuestDropdownOpen(false);
                                  }}
                                  className="flex w-full items-center justify-between gap-3 rounded-xl border border-amber-400/25 bg-[#09090B] px-3 py-2.5 text-left transition hover:border-[#E5C17B]/50 hover:bg-[#E5C17B]/10"
                                >
                                  <span className="min-w-0">
                                    <span className="block truncate text-sm font-semibold text-white">{guest.firstName} {guest.lastName}</span>
                                    <span className="mt-0.5 block truncate text-xs text-slate-400">{guest.phone || guest.email || 'Existing guest profile'}</span>
                                  </span>
                                  <span className="shrink-0 text-xs font-bold text-[#E5C17B]">Use profile</span>
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                    {checkingGuestDuplicates && duplicateSearchTerms.length > 0 && (
                      <p className="text-xs text-slate-400">Checking the offline guest directory...</p>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <FormField control={form.control} name="guestDetails.firstName" render={({ field }) => (
                      <FormItem><FormLabel className="text-xs font-bold uppercase tracking-wider text-slate-400">First Name</FormLabel>
                        <FormControl><Input className="h-11 rounded-xl border-white/[0.1] bg-[#09090B] text-[#F8F6F0] placeholder:text-zinc-500 focus-visible:border-[#E5C17B]/60" {...field} /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="guestDetails.lastName" render={({ field }) => (
                      <FormItem><FormLabel className="text-xs font-bold uppercase tracking-wider text-slate-400">Last Name</FormLabel>
                        <FormControl><Input className="h-11 rounded-xl border-white/[0.1] bg-[#09090B] text-[#F8F6F0] placeholder:text-zinc-500 focus-visible:border-[#E5C17B]/60" {...field} /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="guestDetails.email" render={({ field }) => (
                      <FormItem><FormLabel className="text-xs font-bold uppercase tracking-wider text-slate-400">Email <span className="font-normal normal-case text-slate-500">(optional)</span></FormLabel>
                        <FormControl><Input type="email" className="h-11 rounded-xl border-white/[0.1] bg-[#09090B] text-[#F8F6F0] placeholder:text-zinc-500 focus-visible:border-[#E5C17B]/60" {...field} /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="guestDetails.gender" render={({ field }) => (
                      <FormItem><FormLabel className="text-xs font-bold uppercase tracking-wider text-slate-400">Gender <span className="font-normal normal-case text-slate-500">(optional)</span></FormLabel>
                        <FormControl>
                          <PremiumDropdown
                            value={field.value || 'none'}
                            onChange={(value) => field.onChange(value === 'none' ? '' : value)}
                            placeholder="Not specified"
                            inputClassName="h-11 rounded-xl"
                            options={[
                              { value: 'none', label: 'Not specified', sublabel: 'Leave gender undisclosed' },
                              { value: 'MALE', label: 'Male' },
                              { value: 'FEMALE', label: 'Female' },
                              { value: 'NON_BINARY', label: 'Non-binary' },
                              { value: 'PREFER_NOT_TO_SAY', label: 'Prefer not to say' },
                            ]}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="guestDetails.phone" render={({ field }) => (
                      <FormItem><FormLabel className="text-xs font-bold uppercase tracking-wider text-slate-400">Phone <span className="font-normal normal-case text-rose-400">(required)</span></FormLabel>
                        <FormControl><Input type="tel" className="h-11 rounded-xl border-white/[0.1] bg-[#09090B] text-[#F8F6F0] placeholder:text-zinc-500 focus-visible:border-[#E5C17B]/60" {...field} /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    </div>
                  </div>
                )}
              </div>
            </SectionCard>

            {/* ── Section 2: Occupancy ── */}
            <SectionCard>
              <SectionHeader step={2} title="Occupancy" hint="How many guests will be staying in this room?" icon={<Users className="h-5 w-5" />} />
              <div className="grid grid-cols-2 gap-6 p-6">
                <FormField control={form.control} name="adults" render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-xs font-bold uppercase tracking-wider text-slate-400">Adults</FormLabel>
                    <FormControl>
                      <div className="flex items-center gap-3">
                        <button type="button" onClick={() => field.onChange(Math.max(1, Number(field.value) - 1))}
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/[0.1] bg-[#09090B] text-lg font-bold text-zinc-300 transition-all hover:border-[#E5C17B]/50 hover:bg-[#E5C17B]/12 hover:text-[#F8F6F0]">−</button>
                        <div className="flex-1 rounded-xl border border-white/[0.1] bg-[#09090B] text-center text-lg font-bold text-[#F8F6F0] py-2.5 tabular-nums">{field.value}</div>
                        <button type="button" onClick={() => field.onChange(Number(field.value) + 1)}
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/[0.1] bg-[#09090B] text-lg font-bold text-zinc-300 transition-all hover:border-[#E5C17B]/50 hover:bg-[#E5C17B]/12 hover:text-[#F8F6F0]">+</button>
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="children" render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-xs font-bold uppercase tracking-wider text-slate-400">Children</FormLabel>
                    <FormControl>
                      <div className="flex items-center gap-3">
                        <button type="button" onClick={() => field.onChange(Math.max(0, Number(field.value) - 1))}
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/[0.1] bg-[#09090B] text-lg font-bold text-zinc-300 transition-all hover:border-[#E5C17B]/50 hover:bg-[#E5C17B]/12 hover:text-[#F8F6F0]">−</button>
                        <div className="flex-1 rounded-xl border border-white/[0.1] bg-[#09090B] text-center text-lg font-bold text-[#F8F6F0] py-2.5 tabular-nums">{field.value}</div>
                        <button type="button" onClick={() => field.onChange(Number(field.value) + 1)}
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/[0.1] bg-[#09090B] text-lg font-bold text-zinc-300 transition-all hover:border-[#E5C17B]/50 hover:bg-[#E5C17B]/12 hover:text-[#F8F6F0]">+</button>
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>
            </SectionCard>

            {/* ── Section 3: Booking arrangement ── */}
            {corporateAccessEnabled && <SectionCard className="border-cyan-400/15">
              <SectionHeader step={3} title="Booking Arrangement" hint="Choose how the room rate should be established" icon={<Building2 className="h-5 w-5" />} />
              <div className="p-6">
                <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Booking arrangement">
                  {[
                    { value: 'STANDARD' as const, title: 'Standard guest booking', detail: 'Use the published room rate', icon: <BedDouble className="h-4 w-4" /> },
                    { value: 'CORPORATE' as const, title: 'Corporate / company booking', detail: 'Use a negotiated company rate', icon: <Building2 className="h-4 w-4" /> },
                  ].map((option) => {
                    const selected = bookingArrangement === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => {
                          setBookingArrangement(option.value);
                          if (option.value === 'CORPORATE') {
                            // Corporate negotiated rates and approval-based
                            // discounts/complimentary stays are mutually
                            // exclusive on this reservation form.
                            form.setValue('adjustmentType', 'NONE', { shouldValidate: true });
                            form.setValue('adjustmentValue', undefined);
                            form.setValue('adjustmentReason', undefined);
                            form.setValue('acknowledgedByStaffId', undefined);
                            form.setValue('compBeneficiaryType', undefined);
                            form.setValue('compBeneficiaryStaffId', undefined);
                            form.setValue('compSettlementType', undefined);
                          }
                          if (option.value === 'STANDARD') form.setValue('corporateAccountId', 'none', { shouldValidate: true });
                        }}
                        className={`rounded-2xl border p-4 text-left transition ${selected
                          ? option.value === 'CORPORATE'
                            ? 'border-cyan-300/45 bg-cyan-400/10 ring-1 ring-cyan-300/20'
                            : 'border-[#E5C17B]/45 bg-[#E5C17B]/10 ring-1 ring-[#E5C17B]/20'
                          : 'border-white/[0.08] bg-[#09090B] hover:border-white/20'}`}
                      >
                        <span className="flex items-center gap-2 text-sm font-bold text-white">
                          <span className={`flex h-8 w-8 items-center justify-center rounded-xl ${selected ? option.value === 'CORPORATE' ? 'bg-cyan-400/15 text-cyan-200' : 'bg-[#E5C17B]/15 text-[#F3DDA8]' : 'bg-white/[0.06] text-slate-400'}`}>
                            {option.icon}
                          </span>
                          {option.title}
                        </span>
                        <span className="mt-2 block pl-10 text-xs leading-5 text-slate-400">{option.detail}</span>
                      </button>
                    );
                  })}
                </div>

                {bookingArrangement === 'CORPORATE' && (
                  <div className="mt-4 rounded-2xl border border-cyan-300/20 bg-cyan-400/[0.06] p-4">
                    <p className="mb-3 text-[10px] font-bold uppercase tracking-[0.16em] text-cyan-200">Negotiated company rate</p>
                    <FormField control={form.control} name="corporateAccountId" render={({ field }) => (
                      <FormItem>
                        <FormControl>
                          <PremiumDropdown
                            value={field.value || 'none'}
                            onChange={field.onChange}
                            loading={loadingCorporateAccounts}
                            placeholder="Select corporate account"
                            options={corporateAccounts.map((ca: any) => ({
                              value: ca.id,
                              label: ca.name,
                              sublabel: `Code: ${ca.code}`,
                              badge: 'CORPORATE',
                              badgeColor: 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/25',
                              icon: <Building2 className="h-4 w-4" />,
                            }))}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <p className="mt-3 text-xs leading-5 text-cyan-100/70">This applies the account&apos;s negotiated room rate. Approval-based discounts and complimentary stays are not combined with a corporate rate.</p>
                  </div>
                )}
              </div>
            </SectionCard>}

            {/* ── Section 4: Discount / Complimentary ── */}
            {bookingArrangement !== 'CORPORATE' && <SectionCard>
              <SectionHeader step={corporateAccessEnabled ? 4 : 3} title="Discount or Complimentary Approval" hint="Optional — this is not a corporate rate and requires management acknowledgement" icon={<Tag className="h-5 w-5" />} />
              <div className="space-y-5 p-6">
                <div className="rounded-xl border border-amber-400/20 bg-amber-500/[0.06] px-3 py-2.5 text-xs leading-5 text-amber-100/80">
                  Use this section only for an approved discount or complimentary stay. Corporate bookings are selected in the Booking Arrangement section above.
                </div>
                <FormField control={form.control} name="adjustmentType" render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-xs font-bold uppercase tracking-wider text-slate-400">Type</FormLabel>
                    <FormControl>
                      <PremiumDropdown
                        value={field.value}
                        onChange={field.onChange}
                        options={[
                          { value: 'NONE', label: 'None', sublabel: 'Standard pricing applies', icon: <Tag className="h-4 w-4" />, badge: 'Default', badgeColor: 'bg-white/[0.08] text-slate-300' },
                          { value: 'DISCOUNT_PERCENTAGE', label: 'Discount — Percentage', sublabel: 'Reduce rate by a % per night', icon: <Tag className="h-4 w-4" />, badge: '%', badgeColor: 'bg-amber-500/20 text-amber-300' },
                          { value: 'DISCOUNT_FIXED', label: 'Discount — Fixed Amount', sublabel: 'Reduce rate by a fixed ₦ amount', icon: <Tag className="h-4 w-4" />, badge: '₦', badgeColor: 'bg-amber-500/20 text-amber-300' },
                          { value: 'COMP_FULL', label: 'Fully Complimentary', sublabel: 'Entire stay at zero charge', icon: <Sparkles className="h-4 w-4" />, badge: 'COMP', badgeColor: 'bg-violet-500/20 text-violet-300' },
                          { value: 'COMP_PARTIAL', label: 'Partially Complimentary', sublabel: 'Fixed amount waived per night', icon: <Sparkles className="h-4 w-4" />, badge: 'COMP', badgeColor: 'bg-violet-500/20 text-violet-300' },
                        ]}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />

                {adjustmentType !== 'NONE' && (
                  <div className="space-y-4 rounded-2xl border border-amber-400/25 bg-amber-500/[0.07] p-4">
                    <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
                      <AlertCircle className="h-4 w-4 text-amber-300 shrink-0" /> Requires management sign-off before this reservation can be audited
                    </div>

                    {adjustmentType !== 'COMP_FULL' && (
                      <FormField control={form.control} name="adjustmentValue" render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs font-bold uppercase tracking-wider text-slate-400">
                            {adjustmentType === 'DISCOUNT_PERCENTAGE' ? 'Percentage (%)' : 'Amount / Night'}
                          </FormLabel>
                          <FormControl>
                            <div className="relative">
                              {(adjustmentType === 'DISCOUNT_FIXED' || adjustmentType === 'COMP_PARTIAL') && (
                                <span className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-slate-400">₦</span>
                              )}
                              <Input
                                type={adjustmentType === 'DISCOUNT_FIXED' || adjustmentType === 'COMP_PARTIAL' ? 'text' : 'number'}
                                inputMode={adjustmentType === 'DISCOUNT_FIXED' || adjustmentType === 'COMP_PARTIAL' ? 'decimal' : 'numeric'}
                                min="0"
                                max={adjustmentType === 'DISCOUNT_PERCENTAGE' ? 100 : undefined}
                                className={`h-11 rounded-xl border-white/[0.1] bg-[#09090B] text-[#F8F6F0] ${(adjustmentType === 'DISCOUNT_FIXED' || adjustmentType === 'COMP_PARTIAL') ? 'pl-9' : ''}`}
                                value={adjustmentType === 'DISCOUNT_FIXED' || adjustmentType === 'COMP_PARTIAL' ? formatAmountInput(field.value || 0) : field.value}
                                onChange={(e) => {
                                  const raw = e.target.value.replace(/[^0-9.]/g, '');
                                  field.onChange(adjustmentType === 'DISCOUNT_FIXED' || adjustmentType === 'COMP_PARTIAL' ? (raw ? Number(raw) : 0) : e.target.value);
                                }}
                              />
                            </div>
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                    )}

                    {(adjustmentType === 'COMP_FULL' || adjustmentType === 'COMP_PARTIAL') && (
                      <div className="space-y-4">
                        <FormField control={form.control} name="compBeneficiaryType" render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-xs font-bold uppercase tracking-wider text-slate-400">Beneficiary Type</FormLabel>
                            <FormControl>
                              <PremiumDropdown
                                value={field.value ?? ''}
                                onChange={field.onChange}
                                options={[
                                  { value: 'GUEST', label: 'External Guest', sublabel: 'Outside-hotel guest receiving complimentary stay', icon: <UserPlus className="h-4 w-4" />, badge: 'Guest', badgeColor: 'bg-emerald-500/20 text-emerald-300' },
                                  { value: 'STAFF', label: 'Staff Member', sublabel: 'Hotel employee — requires staff ID and settlement', icon: <Users className="h-4 w-4" />, badge: 'Staff', badgeColor: 'bg-cyan-500/20 text-cyan-300' },
                                ]}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )} />

                        {compBeneficiaryType === 'STAFF' && (
                          <>
                            <FormField control={form.control} name="compBeneficiaryStaffId" render={({ field }) => (
                              <FormItem>
                                <FormLabel className="text-xs font-bold uppercase tracking-wider text-slate-400">Beneficiary Staff Member</FormLabel>
                                <FormControl>
                                  <PremiumDropdown
                                    value={field.value ?? ''}
                                    onChange={field.onChange}
                                    placeholder="Select staff member…"
                                    emptyMessage="No active staff found"
                                    options={activeStaff.map((m: any) => ({
                                      value: m.id,
                                      label: `${m.firstName} ${m.lastName}`,
                                      sublabel: m.role || m.position || 'Staff',
                                      badge: (m.role || m.position || '').toUpperCase().slice(0, 8),
                                      badgeColor: 'bg-white/[0.08] text-slate-300',
                                      icon: <span className="flex h-full w-full items-center justify-center text-xs font-bold">{m.firstName?.[0]}{m.lastName?.[0]}</span>,
                                    }))}
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )} />
                            <FormField control={form.control} name="compSettlementType" render={({ field }) => (
                              <FormItem>
                                <FormLabel className="text-xs font-bold uppercase tracking-wider text-slate-400">Settlement</FormLabel>
                                <FormControl>
                                  <PremiumDropdown
                                    value={field.value ?? ''}
                                    onChange={field.onChange}
                                    placeholder="Select settlement…"
                                    options={[
                                      { value: 'DUTY_MANAGER', label: 'Duty Manager', sublabel: 'Free company-sponsored benefit', icon: <Wallet className="h-4 w-4" />, badge: 'Free', badgeColor: 'bg-emerald-500/20 text-emerald-300' },
                                      { value: 'STAFF_PAY_LATER', label: 'Staff Receivables', sublabel: 'Logged as staff debt — settled via payroll', icon: <Users className="h-4 w-4" />, badge: 'Deferred', badgeColor: 'bg-amber-500/20 text-amber-300' },
                                    ]}
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )} />
                          </>
                        )}
                      </div>
                    )}

                    <FormField control={form.control} name="adjustmentReason" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-bold uppercase tracking-wider text-slate-400">Reason</FormLabel>
                        <FormControl>
                          <PremiumDropdown value={field.value ?? ''} onChange={field.onChange} placeholder="Select an approved reason…" emptyMessage="No approved reasons found" options={COMPLIMENTARY_REASONS.map((option) => ({ value: option.value, label: option.label, sublabel: 'Controlled audit classification', badge: 'Approved', badgeColor: 'bg-[#E5C17B]/15 text-[#F3DDA8]' }))} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />

                    <FormField control={form.control} name="acknowledgedByStaffId" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-bold uppercase tracking-wider text-slate-400">Acknowledged By</FormLabel>
                        <FormControl>
                          <PremiumDropdown
                            value={field.value ?? ''}
                            onChange={field.onChange}
                            placeholder="Select acknowledging staff…"
                            emptyMessage="No active staff found"
                            options={managers.map((m: any) => ({
                              value: m.id,
                              label: `${m.firstName} ${m.lastName}`,
                              sublabel: m.role || m.position || 'Staff',
                              badge: (m.role || m.position || '').toUpperCase().slice(0, 8),
                              badgeColor: 'bg-indigo-500/20 text-indigo-300',
                              icon: <span className="flex h-full w-full items-center justify-center text-xs font-bold text-indigo-200">{m.firstName?.[0]}{m.lastName?.[0]}</span>,
                            }))}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                  </div>
                )}
              </div>
            </SectionCard>}

          </div>{/* end left column */}

          {/* ══════════════════════════════════════════════════════════════════
              RIGHT COLUMN  (span 5, sticky)
          ══════════════════════════════════════════════════════════════════ */}
          <div className="lg:col-span-5 space-y-6 lg:sticky lg:top-6 lg:self-start">

            {/* ── Stay Details dark card ── */}
            <div className="relative overflow-hidden rounded-2xl border border-white/[0.09] bg-[#111216] text-[#F8F6F0] shadow-[inset_0_1px_0_rgba(255,255,255,0.04),0_20px_50px_rgba(0,0,0,0.5)]">
              <div className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-[#E5C17B]/[0.1] blur-3xl" />
              <div className="pointer-events-none absolute bottom-[-80px] left-1/3 h-48 w-48 rounded-full bg-cyan-400/10 blur-3xl" />

              {/* Card header */}
              <div className="relative flex items-center gap-3 border-b border-white/[0.08] bg-white/[0.02] px-6 py-4">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#E5C17B]/30 bg-[#E5C17B]/12 text-[#E5C17B]">
                  <Calendar className="h-5 w-5" />
                </span>
                <div>
                  <div className="flex items-center gap-2">
                    <StepBadge n={5} />
                    <h2 className="text-sm font-bold text-white">Stay Details</h2>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-400">Dates, room type and room number</p>
                </div>
              </div>

              <div className="relative space-y-5 p-6">

                {/* Date pickers side by side */}
                <div className="grid grid-cols-2 gap-3">
                  <FormField control={form.control} name="checkIn" render={({ field }) => (
                    <FormItem className="flex flex-col">
                      <FormLabel className="text-[10px] font-bold uppercase tracking-[.16em] text-slate-400">Check-In</FormLabel>
                      <DatePicker
                        value={field.value}
                        onChange={(date) => {
                          checkInTouchedRef.current = true;
                          field.onChange(date);
                          if (date && (!checkOutTouchedRef.current || !checkOut || checkOut <= date)) {
                            form.setValue('checkOut', addDays(date, 1), { shouldValidate: true });
                          }
                        }}
                        placeholder={!effectiveDashboardBusinessDate ? 'Loading business date…' : 'Pick check-in date'}
                        disabled={isWalkIn || !effectiveDashboardBusinessDate}
                        disabledDays={disableCheckInDate}
                        className="h-11 rounded-xl border-white/[0.1] bg-[#09090B] text-[#F8F6F0] hover:bg-[#14161D]"
                      />
                      {isWalkIn && (
                        <p className="text-[10px] text-[#E5C17B] font-medium">
                          {authoritativeBusinessDate
                            ? `Locked to business date (${format(authoritativeBusinessDate, 'dd MMM yyyy')})`
                            : dashboardError
                              ? 'Using fallback date (business date unavailable)'
                              : 'Loading business date…'}
                        </p>
                      )}
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="checkOut" render={({ field }) => (
                    <FormItem className="flex flex-col">
                      <FormLabel className="text-[10px] font-bold uppercase tracking-[.16em] text-slate-400">Check-Out</FormLabel>
                      <DatePicker
                        value={field.value}
                        onChange={(date) => {
                          checkOutTouchedRef.current = true;
                          field.onChange(date);
                        }}
                        placeholder={!effectiveDashboardBusinessDate ? 'Loading business date…' : 'Pick check-out date'}
                        disabled={!effectiveDashboardBusinessDate}
                        disabledDays={disableCheckoutDate}
                        className="h-11 rounded-xl border-white/[0.1] bg-[#09090B] text-[#F8F6F0] hover:bg-[#14161D]"
                      />
                      <FormMessage />
                    </FormItem>
                  )} />
                </div>

                {/* Nights chip */}
                {nights > 0 && (
                  <div className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-[#09090B] px-4 py-2.5 text-sm">
                    <span className="text-slate-300">{format(checkIn, 'dd MMM')} → {format(checkOut, 'dd MMM yyyy')}</span>
                    <span className="rounded-full bg-[#E5C17B]/15 border border-[#E5C17B]/30 px-3 py-0.5 text-xs font-bold text-[#F3DDA8] tabular-nums">
                      {nights} {nights === 1 ? 'night' : 'nights'}
                    </span>
                  </div>
                )}

                {/* Room Type */}
                <FormField control={form.control} name="roomTypeId" render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-[10px] font-bold uppercase tracking-[.16em] text-slate-400">Room Type</FormLabel>
                    <FormControl>
                      <PremiumDropdown
                        value={field.value}
                        onChange={field.onChange}
                        dark
                        loading={loadingRoomTypes}
                        placeholder="Select room type…"
                        emptyMessage="No room types configured"
                        options={roomTypes.map((rt: any) => ({
                          value: rt.id,
                          label: rt.name,
                          sublabel: rt.baseRate > 0 ? `₦${Number(rt.baseRate).toLocaleString()} / night` : 'Rate not set',
                          icon: <BedDouble className="h-4 w-4" />,
                          badge: rt.currency || 'NGN',
                          badgeColor: 'bg-indigo-500/20 text-indigo-200',
                        }))}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />

                {/* Room number */}
                <FormField control={form.control} name="roomId" render={({ field }) => {
                  const isDisabled = !roomTypeId || !checkIn || !checkOut || loadingAvailableRooms;
                  const noRooms = !isDisabled && availableRooms.length === 0;
                  const placeholder = !checkIn || !checkOut || !roomTypeId
                    ? 'Complete dates & room type first'
                    : loadingAvailableRooms ? 'Searching availability…'
                    : noRooms ? 'No rooms available for these dates'
                    : 'Select an available room';
                  return (
                    <FormItem>
                      <FormLabel className="text-[10px] font-bold uppercase tracking-[.16em] text-slate-400">Assign Room</FormLabel>
                      <FormControl>
                        <PremiumDropdown
                          value={field.value}
                          onChange={field.onChange}
                          dark
                          disabled={isDisabled || noRooms}
                          loading={loadingAvailableRooms}
                          placeholder={placeholder}
                          emptyMessage="No available rooms for selected dates"
                          options={availableRooms.map((room: any) => ({
                            value: room.id,
                            label: `Room ${formatRoomNumber(room.number)}`,
                            sublabel: room.floor ? `Floor ${room.floor}` : undefined,
                            badge: room.status === 'CLEAN' ? 'READY' : room.status,
                            badgeColor: room.status === 'CLEAN'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-amber-500/20 text-amber-300',
                            icon: <BedDouble className="h-4 w-4" />,
                          }))}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  );
                }} />

              </div>
            </div>

            {/* ── Pricing summary card ── */}
            <div className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[#111216] text-[#F8F6F0] shadow-lg shadow-black/30">
              <div className="flex items-center justify-between border-b border-white/[0.08] bg-white/[0.02] px-6 py-4">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-400/25 text-emerald-300">
                    <Wallet className="h-4 w-4" />
                  </span>
                  <h3 className="text-sm font-bold text-white">Pricing Estimate</h3>
                </div>
                <span className="rounded-full border border-white/[0.08] bg-white/[0.04] px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-300">Preview</span>
              </div>

              <div className="p-6">
                {selectedRoomType && formatter && nights > 0 ? (
                  <div className="space-y-3">
                    {/* Rate row */}
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-slate-400">{nights} × {formatter.format(nightlyRate)}/night</span>
                      <span className="font-semibold text-slate-200 tabular-nums">
                        {isCorporateRate
                          ? <span className="mr-2 rounded-full bg-cyan-500/20 border border-cyan-400/25 px-2 py-0.5 text-[10px] font-bold text-cyan-200">CORP</span>
                          : null}
                        {formatter.format(estimatedTotal)}
                      </span>
                    </div>

                    {/* Discount / comp row */}
                    {hasAdjustment && (
                      <div className="flex items-center justify-between text-sm">
                        <span className="flex items-center gap-1.5 text-amber-300">
                          <Tag className="h-3.5 w-3.5" />
                          {adjustmentType.startsWith('DISCOUNT') ? 'Discount' : 'Complimentary'}
                          {adjustmentType === 'DISCOUNT_PERCENTAGE' && ` (${adjustmentValue}%)`}
                        </span>
                        <span className="font-semibold text-amber-300 tabular-nums">−{formatter.format((discountDeduction + compDeduction) * nights)}</span>
                      </div>
                    )}

                    {/* Divider */}
                    <div className="my-2 border-t border-white/[0.08]" />

                    {/* Total */}
                    <div className="flex items-end justify-between">
                      <div>
                        <p className="text-xs text-slate-400">Total estimated</p>
                        <p className="mt-1 text-3xl font-bold tracking-tight text-white tabular-nums">
                          {formatter.format(hasAdjustment ? effectiveTotal : estimatedTotal)}
                        </p>
                        {hasAdjustment && (
                          <p className="mt-0.5 text-sm text-slate-500 line-through tabular-nums">{formatter.format(estimatedTotal)}</p>
                        )}
                      </div>
                      {nights > 0 && (
                        <div className="text-right">
                          <p className="text-[10px] text-slate-400 uppercase tracking-wider">avg / night</p>
                          <p className="text-base font-semibold text-slate-200 tabular-nums">
                            {formatter.format((hasAdjustment ? effectiveTotal : estimatedTotal) / nights)}
                          </p>
                        </div>
                      )}
                    </div>

                    {hasAdjustment && (
                      <div className="flex items-center gap-1.5 rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-200">
                        <Info className="h-3.5 w-3.5 shrink-0 text-amber-300" /> Pending Night Auditor approval
                      </div>
                    )}
                    {corporateAccountId && corporateAccountId !== 'none' && !corporateRate && (
                      <div className="flex items-center gap-1.5 rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-200">
                        <Info className="h-3.5 w-3.5 shrink-0 text-amber-300" /> No corporate rate configured for this room type — standard rate applied
                      </div>
                    )}
                    <p className="text-[10px] text-slate-500">Server validates the final rate on save</p>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center py-8 text-center">
                    <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-white/[0.08] bg-white/[0.04] text-slate-400">
                      <BedDouble className="h-6 w-6" />
                    </span>
                    <p className="mt-3 text-sm font-medium text-slate-400">
                      {!selectedRoomType ? 'Select a room type to see pricing' : nights < 1 ? 'Set valid check-in and check-out dates' : 'Price preview will appear here'}
                    </p>
                  </div>
                )}

                {invalidDateRange && checkIn && checkOut && (
                  <p className="mt-3 flex items-center gap-1.5 text-xs text-rose-300">
                    <AlertCircle className="h-3.5 w-3.5" /> Check-out must be at least one night after check-in
                  </p>
                )}
              </div>
            </div>

            {/* ── Submit button ── */}
            <Button
              type="submit"
              disabled={createReservation.isPending || !datesInitialized || !effectiveDashboardBusinessDate}
              className="h-14 w-full rounded-2xl bg-[#E5C17B] text-base font-bold text-[#09090B] shadow-[0_14px_34px_rgba(229,193,123,0.28)] transition-all hover:bg-[#F3DDA8] disabled:opacity-60"
            >
              {createReservation.isPending ? (
                <><Loader2 className="mr-3 h-5 w-5 animate-spin" />Processing…</>
              ) : (
                <><Sparkles className="mr-3 h-5 w-5" />
                  {isWalkIn ? 'Process Walk-In' : 'Confirm Reservation'}
                  <ArrowRight className="ml-3 h-5 w-5" /></>
              )}
            </Button>

            <p className="text-center text-[11px] text-slate-400">
              This reservation is logged against today&apos;s business date and is available offline immediately after creation.
            </p>
          </div>{/* end right column */}

        </div>
      </form>
    </Form>
  );
}
