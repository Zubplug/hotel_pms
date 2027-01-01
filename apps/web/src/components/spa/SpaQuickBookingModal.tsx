'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Building2,
  CalendarDays,
  Clock,
  CreditCard,
  Plus,
  Search,
  Sparkles,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { SpaModal } from '@/components/spa/admin/SpaModal';
import { SpaSelect } from '@/components/spa/admin/SpaSelect';
import {
  formatNaira,
  resolveDeliverySurcharge,
  SPA_DELIVERY_MODE_LABELS,
  SPA_RESOURCE_KIND_LABELS,
  suggestAppointmentSlots,
  type SpaDeliveryMode,
  type SpaResourceKind,
  type SpaServiceLite,
  type SpaSnapshotPayload,
} from '@/lib/spa/phase2-types';
import {
  SPA_DEPARTMENT_LABELS,
  resolveSpaDepartment,
  resolveSpaVariantUnitPrice,
  selectSpaResourceRequirements,
} from '@hotel-pms/types';

type BookingSource = 'WALK_IN' | 'PHONE' | 'FRONT_DESK';

type BookingItemRow = {
  department: string;
  spaServiceId: string;
  variantId: string | null;
  addonIds: string[];
  resourceId: string | null;
  therapistId: string;
  therapistIds: string[];
  roomId: string;
};

type CustomerMatch = {
  id: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
  email?: string | null;
};

type InHouseMatch = {
  reservationId: string;
  guestId: string;
  customerName: string;
  customerPhone?: string | null;
  customerEmail?: string | null;
  roomNumber: string;
};

function defaultVariantForService(service: SpaServiceLite | null | undefined): string | null {
  if (!service?.variants?.length) return null;
  const active = service.variants.filter((v) => v.isActive !== false);
  if (!active.length) return null;
  return (active.find((v) => v.isDefault) ?? active[0])?.id ?? null;
}

function addonLinksForSelection(service: SpaServiceLite | null | undefined, variantId?: string | null) {
  if (!service?.addonLinks?.length) return [];
  return service.addonLinks.filter(
    (link) => link.addon?.isActive !== false && (!link.variantId || link.variantId === (variantId ?? null)),
  );
}

function selectionPricingFor(
  service: SpaServiceLite | null | undefined,
  variantId: string | null | undefined,
  addonIds: string[],
) {
  if (!service) return null;
  const activeVariants = (service.variants ?? []).filter((v) => v.isActive !== false);
  const variant =
    activeVariants.find((v) => v.id === variantId) ??
    activeVariants.find((v) => v.isDefault) ??
    activeVariants[0] ??
    null;
  const addons = addonLinksForSelection(service, variant?.id ?? null)
    .filter((link) => addonIds.includes(link.addonId))
    .map((link) => link.addon);
  const basePrice = resolveSpaVariantUnitPrice(service.price, variant?.price);
  const addonsTotal = addons.reduce((sum, addon) => sum + Number(addon.price ?? 0), 0);
  const durationMinutes =
    Number(variant?.durationMinutes ?? service.durationMinutes ?? 60) +
    addons.reduce((sum, addon) => sum + Number(addon.durationMinutes ?? 0), 0);
  return {
    basePrice,
    addonsTotal,
    unitPrice: basePrice + addonsTotal,
    durationMinutes,
  };
}

function defaultStartTime(): string {
  const now = new Date();
  const nextQuarter = new Date(now.getTime() + 15 * 60 * 1000);
  const mins = Math.ceil(nextQuarter.getMinutes() / 15) * 15;
  nextQuarter.setMinutes(mins, 0, 0);
  return `${String(nextQuarter.getHours()).padStart(2, '0')}:${String(nextQuarter.getMinutes()).padStart(2, '0')}`;
}

export function SpaQuickBookingModal({
  open,
  onClose,
  onBooked,
  initialSource = 'FRONT_DESK',
  canAccessPos = false,
  snapshot: externalSnapshot,
  initialCustomer,
}: {
  open: boolean;
  onClose: () => void;
  onBooked: (appointmentId?: string) => void | Promise<void>;
  initialSource?: BookingSource;
  canAccessPos?: boolean;
  snapshot?: SpaSnapshotPayload | null;
  initialCustomer?: {
    guestId: string;
    name: string;
    phone?: string | null;
    email?: string | null;
  } | null;
}) {
  const router = useRouter();
  const { provider, isDesktopMode } = useLodgeCoreProvider();

  const [snapshot, setSnapshot] = useState<SpaSnapshotPayload | null>(externalSnapshot ?? null);
  const [loadingSnap, setLoadingSnap] = useState(false);

  const [source, setSource] = useState<BookingSource>(initialSource);
  const [customerType, setCustomerType] = useState<'EXTERNAL' | 'HOTEL_GUEST'>('EXTERNAL');
  const [customerQuery, setCustomerQuery] = useState('');
  const [customerMatches, setCustomerMatches] = useState<CustomerMatch[]>([]);
  const [inHouseMatches, setInHouseMatches] = useState<InHouseMatch[]>([]);
  const [selectedGuestId, setSelectedGuestId] = useState<string | null>(null);
  const [selectedReservationId, setSelectedReservationId] = useState<string | null>(null);
  const [roomNumber, setRoomNumber] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');

  const [showQuickRegister, setShowQuickRegister] = useState(false);
  const [newFirstName, setNewFirstName] = useState('');
  const [newLastName, setNewLastName] = useState('');
  const [newPhone, setNewPhone] = useState('');

  const [deliveryMode, setDeliveryMode] = useState<SpaDeliveryMode>('IN_SPA');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [bookingDeptFilter, setBookingDeptFilter] = useState('ALL');
  const [selectedItems, setSelectedItems] = useState<BookingItemRow[]>([]);
  const [bookingDate, setBookingDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [startTimeHm, setStartTimeHm] = useState(defaultStartTime);
  const [notes, setNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submitMode, setSubmitMode] = useState<'BOOK_ONLY' | 'BOOK_AND_PAY'>('BOOK_ONLY');

  const serviceDeptKey = useCallback((svc: SpaServiceLite): string => {
    if (svc.isConsultation) return 'CONSULTATION';
    return resolveSpaDepartment({
      department: svc.department,
      serviceType: svc.serviceType,
      treatmentType: svc.treatmentType,
    });
  }, []);

  const deptLabel = useCallback(
    (key: string): string =>
      key === 'CONSULTATION'
        ? 'Consultations'
        : SPA_DEPARTMENT_LABELS[key as keyof typeof SPA_DEPARTMENT_LABELS] || key,
    [],
  );

  // Sync external snapshot or load fresh snapshot when opened
  useEffect(() => {
    if (!open) return;
    setSource(initialSource);
    setBookingDate(new Date().toISOString().slice(0, 10));
    setStartTimeHm(defaultStartTime());
    setSubmitMode('BOOK_ONLY');
    setShowQuickRegister(false);
    setBookingDeptFilter('ALL');
    setNotes('');
    setDeliveryMode('IN_SPA');
    setDeliveryAddress('');
    setCustomerQuery('');
    setSelectedGuestId(initialCustomer?.guestId ?? null);
    setSelectedReservationId(null);
    setRoomNumber('');
    if (initialCustomer) {
      setCustomerType('EXTERNAL');
      setCustomerName(initialCustomer.name);
      setCustomerPhone(initialCustomer.phone ?? '');
      setCustomerEmail(initialCustomer.email ?? '');
    } else {
      setCustomerName('');
      setCustomerPhone('');
      setCustomerEmail('');
    }

    let cancelled = false;
    const load = async () => {
      setLoadingSnap(true);
      try {
        const res = await provider.spa.getSnapshot({ date: new Date().toISOString().slice(0, 10) });
        if (!cancelled && res.data) {
          setSnapshot(res.data as SpaSnapshotPayload);
        } else if (!cancelled && externalSnapshot) {
          setSnapshot(externalSnapshot);
        }
      } catch {
        if (!cancelled && externalSnapshot) setSnapshot(externalSnapshot);
      } finally {
        if (!cancelled) setLoadingSnap(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [open, initialSource, provider.spa, externalSnapshot, initialCustomer]);

  const activeServices = useMemo(
    () => (snapshot?.services ?? []).filter((s) => s.isActive !== false),
    [snapshot?.services],
  );

  // Pre-seed one treatment row once services load
  useEffect(() => {
    if (!open || activeServices.length === 0) return;
    setSelectedItems((prev) => {
      if (prev.length > 0 && activeServices.some((s) => s.id === prev[0]?.spaServiceId)) return prev;
      const first = activeServices[0];
      return [
        {
          department: serviceDeptKey(first),
          spaServiceId: first.id,
          variantId: defaultVariantForService(first),
          addonIds: [],
          resourceId: null,
          therapistId: '',
          therapistIds: [],
          roomId: '',
        },
      ];
    });
  }, [open, activeServices, serviceDeptKey]);

  const searchDirectory = useCallback(
    async (q: string) => {
      const res = await provider.spa.searchCustomers(q, snapshot?.propertyId ?? null);
      if (!res.error && res.data) {
        setCustomerMatches(Array.isArray(res.data.customers) ? res.data.customers : []);
        setInHouseMatches(Array.isArray(res.data.inHouseGuests) ? res.data.inHouseGuests : []);
      }
    },
    [provider.spa, snapshot?.propertyId],
  );

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      void searchDirectory(customerQuery);
    }, 220);
    return () => clearTimeout(t);
  }, [open, customerQuery, searchDirectory]);

  const departmentOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const svc of activeServices) {
      const k = serviceDeptKey(svc);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([key, count]) => ({ key, label: deptLabel(key), count }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [activeServices, serviceDeptKey, deptLabel]);

  const primaryService = useMemo(() => {
    const id = selectedItems[0]?.spaServiceId || activeServices[0]?.id;
    return activeServices.find((s) => s.id === id) ?? null;
  }, [selectedItems, activeServices]);

  const activeLocation = useMemo(
    () => snapshot?.locations?.find((l) => l.id === snapshot.defaultLocationId) ?? snapshot?.locations?.[0] ?? null,
    [snapshot],
  );

  const slotSuggestions = useMemo(() => {
    if (!snapshot || !primaryService) return [];
    return suggestAppointmentSlots({
      dateStr: bookingDate,
      service: primaryService,
      variantId: selectedItems[0]?.variantId ?? null,
      addonIds: selectedItems[0]?.addonIds ?? [],
      resources: snapshot.resources ?? [],
      therapists: snapshot.therapists ?? [],
      rooms: snapshot.rooms ?? [],
      appointments: snapshot.appointments ?? [],
      operatingHours: activeLocation?.operatingHours ?? null,
      defaultTurnaroundMinutes: activeLocation?.defaultTurnaroundMinutes ?? 15,
      preferredTherapistId: selectedItems[0]?.therapistId || selectedItems[0]?.therapistIds?.[0] || null,
      preferredTimeHm: startTimeHm,
      deliveryMode,
      bookingSource: source,
      limit: 4,
    });
  }, [snapshot, primaryService, bookingDate, activeLocation, selectedItems, startTimeHm, deliveryMode, source]);

  const breakdown = useMemo(() => {
    const svcMap = new Map(activeServices.map((s) => [s.id, s]));
    let treatmentsTotal = 0;
    let totalDuration = 0;
    for (const item of selectedItems) {
      const p = selectionPricingFor(svcMap.get(item.spaServiceId), item.variantId, item.addonIds);
      if (p) {
        treatmentsTotal += p.unitPrice;
        totalDuration += p.durationMinutes;
      }
    }
    const deliveryFee = resolveDeliverySurcharge({
      deliveryMode,
      serviceSurcharges: primaryService?.deliverySurcharges ?? null,
      locationFeeConfig: activeLocation?.deliveryFeeConfig ?? null,
    });
    return {
      treatmentsTotal,
      deliveryFee,
      totalDuration,
      grandTotal: treatmentsTotal + deliveryFee,
    };
  }, [activeServices, selectedItems, deliveryMode, primaryService, activeLocation]);

  const guestUsual = useMemo(() => {
    const trimmedName = customerName.trim().toLowerCase();
    if (!selectedGuestId && trimmedName.length < 3) return null;
    const appts = snapshot?.appointments ?? [];
    const matched = appts
      .filter((a) => {
        if (selectedGuestId && a.guestId === selectedGuestId) return true;
        if (trimmedName.length >= 3 && String(a.customerName || '').trim().toLowerCase() === trimmedName) return true;
        return false;
      })
      .sort((a, b) => new Date(b.scheduledStart || 0).getTime() - new Date(a.scheduledStart || 0).getTime());
    const last = matched[0];
    const firstItem = last?.items?.[0];
    if (!firstItem?.spaServiceId) return null;
    const svc = activeServices.find((s) => s.id === firstItem.spaServiceId);
    if (!svc) return null;
    const therapistId = firstItem.therapistId || '';
    const therapistName =
      firstItem.therapist?.displayName ||
      snapshot?.therapists?.find((t) => t.id === therapistId)?.displayName ||
      '';
    return {
      service: svc,
      variantId: (firstItem as any).variantId || defaultVariantForService(svc),
      therapistId,
      therapistName,
      price: Number(firstItem.unitPrice ?? svc.price ?? 0),
    };
  }, [snapshot?.appointments, snapshot?.therapists, selectedGuestId, customerName, activeServices]);

  const applyGuestUsual = () => {
    if (!guestUsual) return;
    setSelectedItems([
      {
        department: serviceDeptKey(guestUsual.service),
        spaServiceId: guestUsual.service.id,
        variantId: guestUsual.variantId,
        addonIds: [],
        resourceId: null,
        therapistId: guestUsual.therapistId,
        therapistIds: guestUsual.therapistId ? [guestUsual.therapistId] : [],
        roomId: '',
      },
    ]);
    toast.success(`Applied usual: ${guestUsual.service.name}`);
  };

  const handleQuickRegister = async () => {
    if (!newFirstName.trim()) {
      toast.error('First name is required');
      return;
    }
    const res = await provider.spa.registerCustomer({
      propertyId: snapshot?.propertyId,
      firstName: newFirstName.trim(),
      lastName: newLastName.trim() || 'Guest',
      phone: newPhone.trim() || null,
    });
    if (res.error) {
      toast.error(res.error);
      return;
    }
    const created = res.data?.customer as CustomerMatch | undefined;
    if (created) {
      setSelectedGuestId(created.id);
      setCustomerName(`${created.firstName} ${created.lastName}`.trim());
      setCustomerPhone(created.phone ?? '');
      setShowQuickRegister(false);
      setNewFirstName('');
      setNewLastName('');
      setNewPhone('');
      toast.success('Customer registered and selected');
      void searchDirectory('');
    }
  };

  const handleSubmit = async (mode: 'BOOK_ONLY' | 'BOOK_AND_PAY') => {
    setSubmitMode(mode);
    const locId = activeLocation?.id || snapshot?.defaultLocationId;
    if (!locId) {
      toast.error('No active Spa location configured.');
      return;
    }
    if (!customerName.trim()) {
      toast.error('Please enter or select a customer name.');
      return;
    }
    if (selectedItems.length === 0 || selectedItems.some((it) => !it.spaServiceId)) {
      toast.error('Please choose at least one service.');
      return;
    }
    if ((deliveryMode === 'HOME_SERVICE' || deliveryMode === 'OFFICE_SERVICE') && !deliveryAddress.trim()) {
      toast.error('Destination address is required for Home or Office service.');
      return;
    }
    const hasUnassignedConsult = selectedItems.some((it) => {
      const svc = activeServices.find((s) => s.id === it.spaServiceId);
      const assigned = Boolean(it.therapistId || it.therapistIds.some(Boolean));
      return svc?.isConsultation && !assigned;
    });
    if (hasUnassignedConsult && (snapshot?.therapists ?? []).some((t) => t.isActive !== false)) {
      toast.error('Assign a specialist for consultation bookings so the private room link is created.');
      return;
    }

    const scheduledStart = new Date(`${bookingDate}T${startTimeHm}:00`).toISOString();
    setSubmitting(true);
    const res = await provider.spa.createAppointment({
      spaLocationId: locId,
      source,
      customerType,
      deliveryMode,
      deliveryAddress: deliveryAddress.trim() || null,
      deliveryFee: breakdown.deliveryFee,
      guestId: selectedGuestId,
      reservationId: selectedReservationId,
      roomNumber: customerType === 'HOTEL_GUEST' ? roomNumber.trim() || null : null,
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim() || null,
      customerEmail: customerEmail.trim() || null,
      scheduledStart,
      notes: notes.trim() || null,
      items: selectedItems.map((it) => {
        const ids = Array.from(new Set([...it.therapistIds, ...(it.therapistId ? [it.therapistId] : [])].filter(Boolean)));
        return {
          spaServiceId: it.spaServiceId,
          variantId: it.variantId || null,
          addonIds: it.addonIds,
          resourceId: it.resourceId || null,
          therapistId: ids[0] || null,
          therapistIds: ids,
          roomId: deliveryMode === 'HOME_SERVICE' || deliveryMode === 'OFFICE_SERVICE' ? null : it.roomId || null,
          equipmentId: null,
        };
      }),
    });
    setSubmitting(false);

    if (res.error) {
      toast.error(res.error);
      return;
    }

    const createdId = res.data?.appointment?.id as string | undefined;
    onClose();
    if (mode === 'BOOK_AND_PAY' && createdId && canAccessPos) {
      toast.success('Booked — opening POS Register for payment');
      router.push(`/spa-pos/register?appointmentId=${encodeURIComponent(createdId)}`);
      return;
    }
    toast.success(
      isDesktopMode
        ? 'Appointment saved locally (queued for sync)'
        : 'Appointment booked (unpaid — collect payment via POS)',
    );
    await onBooked(createdId);
  };

  const applySlot = (sug: (typeof slotSuggestions)[number]) => {
    const d = new Date(sug.startIso);
    setStartTimeHm(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
    const matchedIds = sug.therapistIds?.length ? sug.therapistIds : sug.therapistId ? [sug.therapistId] : [];
    setSelectedItems((prev) =>
      prev.map((row, idx) =>
        idx === 0
          ? {
              ...row,
              therapistId: sug.therapistId,
              therapistIds: matchedIds,
              roomId: sug.roomId,
              resourceId: sug.resourceId ?? null,
            }
          : row,
      ),
    );
  };

  const isHotelMode = snapshot?.operatingMode === 'HOTEL_INTEGRATED';

  return (
    <SpaModal
      open={open}
      onOpenChange={(next) => {
        if (!next && !submitting) onClose();
      }}
      eyebrow={source === 'WALK_IN' ? 'Express Walk-In Booking' : 'Front Desk Booking'}
      title={source === 'WALK_IN' ? 'New Walk-In Appointment' : 'New Spa Appointment'}
      subtitle={
        isHotelMode
          ? 'Book external walk-ins or in-house hotel guests directly from your dashboard.'
          : 'Select guest, services, specialist, room, and time slot without leaving your dashboard.'
      }
      maxWidth="max-w-3xl"
      footer={
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
            <span className="text-slate-400">
              {selectedItems.length} service{selectedItems.length === 1 ? '' : 's'} · {breakdown.totalDuration}m
            </span>
            <span className="font-bold tabular-nums text-[#e5c177]">
              Est. {formatNaira(breakdown.grandTotal)}
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="h-10 rounded-xl border border-white/[0.11] px-4 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.06] disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting || activeServices.length === 0}
              onClick={() => void handleSubmit('BOOK_ONLY')}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-teal-400/35 bg-teal-500/15 px-4 text-xs font-bold text-teal-200 transition hover:bg-teal-500/25 disabled:opacity-50"
            >
              {submitting && submitMode === 'BOOK_ONLY' ? 'Booking…' : 'Book Only (Pay Later)'}
            </button>
            {canAccessPos && (
              <button
                type="button"
                disabled={submitting || activeServices.length === 0}
                onClick={() => void handleSubmit('BOOK_AND_PAY')}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-4 text-xs font-bold text-[#15080d] transition hover:brightness-105 disabled:opacity-50"
              >
                <CreditCard className="h-3.5 w-3.5" />
                {submitting && submitMode === 'BOOK_AND_PAY' ? 'Opening POS…' : 'Book & Pay in POS'}
              </button>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        {/* Source & Customer Type */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-[11px] font-semibold text-slate-300">Booking Source</label>
            <SpaSelect
              size="sm"
              value={source}
              onValueChange={(v) => setSource((v || 'FRONT_DESK') as BookingSource)}
              options={[
                { value: 'WALK_IN', label: 'Walk-In' },
                { value: 'PHONE', label: 'Phone Reservation' },
                { value: 'FRONT_DESK', label: 'Front Desk' },
              ]}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-[11px] font-semibold text-slate-300">Customer Type</label>
            <div className="flex h-9 rounded-xl border border-white/[0.09] bg-[#060f1a] p-1">
              <button
                type="button"
                onClick={() => {
                  setCustomerType('EXTERNAL');
                  setSelectedReservationId(null);
                  setRoomNumber('');
                }}
                className={`flex-1 rounded-lg text-[11px] font-semibold transition ${
                  customerType === 'EXTERNAL'
                    ? 'bg-teal-500/20 text-teal-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                External / Walk-In
              </button>
              {isHotelMode && (
                <button
                  type="button"
                  onClick={() => setCustomerType('HOTEL_GUEST')}
                  className={`flex-1 rounded-lg text-[11px] font-semibold transition ${
                    customerType === 'HOTEL_GUEST'
                      ? 'bg-indigo-500/25 text-indigo-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Hotel Guest
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Customer Lookup / Quick Register */}
        <section className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#0c1624]/80 p-3.5 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-white">
              {customerType === 'HOTEL_GUEST' ? 'Guest & Room Lookup' : 'Guest Details'}
            </span>
            {customerType === 'EXTERNAL' && (
              <button
                type="button"
                onClick={() => setShowQuickRegister((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-teal-400/30 bg-teal-500/10 px-2.5 py-1 text-[11px] font-semibold text-teal-200 hover:bg-teal-500/20"
              >
                {showQuickRegister ? <X className="h-3 w-3" /> : <UserPlus className="h-3 w-3" />}
                {showQuickRegister ? 'Close' : 'Quick Register'}
              </button>
            )}
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={customerQuery}
              onChange={(e) => setCustomerQuery(e.target.value)}
              placeholder={
                customerType === 'HOTEL_GUEST'
                  ? 'Search room number or hotel guest name…'
                  : 'Search existing customer by name, phone, or email…'
              }
              className="h-9 w-full rounded-xl border border-white/[0.08] bg-[#08111e] pl-9 pr-3 text-slate-100 placeholder:text-slate-500 focus:border-[#d894a3]/50 focus:outline-none"
            />
          </div>

          {customerType === 'HOTEL_GUEST' && inHouseMatches.length > 0 && (
            <div className="grid max-h-32 gap-1.5 overflow-y-auto sm:grid-cols-2">
              {inHouseMatches.slice(0, 6).map((g) => (
                <button
                  key={g.reservationId}
                  type="button"
                  onClick={() => {
                    setSelectedGuestId(g.guestId);
                    setSelectedReservationId(g.reservationId);
                    setRoomNumber(g.roomNumber);
                    setCustomerName(g.customerName);
                    setCustomerPhone(g.customerPhone ?? '');
                    setCustomerEmail(g.customerEmail ?? '');
                  }}
                  className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-[#08111e] px-3 py-2 text-left hover:border-indigo-400/40"
                >
                  <span className="truncate font-semibold text-white">{g.customerName}</span>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-indigo-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-200">
                    <Building2 className="h-3 w-3" /> {g.roomNumber}
                  </span>
                </button>
              ))}
            </div>
          )}

          {customerType === 'EXTERNAL' && customerQuery.trim().length > 0 && customerMatches.length > 0 && (
            <div className="grid max-h-32 gap-1.5 overflow-y-auto sm:grid-cols-2">
              {customerMatches.slice(0, 6).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setSelectedGuestId(c.id);
                    setSelectedReservationId(null);
                    setCustomerName(`${c.firstName} ${c.lastName}`.trim());
                    setCustomerPhone(c.phone ?? '');
                    setCustomerEmail(c.email ?? '');
                    setCustomerQuery('');
                  }}
                  className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-[#08111e] px-3 py-2 text-left hover:border-teal-400/40"
                >
                  <span className="truncate font-semibold text-white">
                    {c.firstName} {c.lastName}
                  </span>
                  <span className="shrink-0 text-[10px] text-slate-400">{c.phone || 'Profile'}</span>
                </button>
              ))}
            </div>
          )}

          {showQuickRegister && (
            <div className="grid grid-cols-1 gap-2 rounded-xl border border-teal-400/30 bg-[#08111e] p-2.5 sm:grid-cols-3">
              <input
                type="text"
                placeholder="First name *"
                value={newFirstName}
                onChange={(e) => setNewFirstName(e.target.value)}
                className="h-9 rounded-lg border border-white/[0.08] bg-[#0c1624] px-2.5 text-slate-100"
              />
              <input
                type="text"
                placeholder="Last name"
                value={newLastName}
                onChange={(e) => setNewLastName(e.target.value)}
                className="h-9 rounded-lg border border-white/[0.08] bg-[#0c1624] px-2.5 text-slate-100"
              />
              <div className="flex gap-1.5">
                <input
                  type="text"
                  placeholder="Phone"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  className="h-9 min-w-0 flex-1 rounded-lg border border-white/[0.08] bg-[#0c1624] px-2.5 text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => void handleQuickRegister()}
                  className="h-9 shrink-0 rounded-lg bg-teal-500 px-3 font-bold text-slate-950 hover:bg-teal-400"
                >
                  Save
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] text-slate-400">Customer Name *</label>
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="e.g. Amaka Okafor"
                className="h-9 w-full rounded-xl border border-white/[0.08] bg-[#08111e] px-3 text-slate-100 focus:border-[#d894a3]/50 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-slate-400">
                {customerType === 'HOTEL_GUEST' ? 'Room #' : 'Phone'}
              </label>
              <input
                type="text"
                value={customerType === 'HOTEL_GUEST' ? roomNumber : customerPhone}
                onChange={(e) =>
                  customerType === 'HOTEL_GUEST' ? setRoomNumber(e.target.value) : setCustomerPhone(e.target.value)
                }
                placeholder={customerType === 'HOTEL_GUEST' ? 'e.g. 204' : '+234…'}
                className="h-9 w-full rounded-xl border border-white/[0.08] bg-[#08111e] px-3 text-slate-100 focus:border-[#d894a3]/50 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-slate-400">Email (optional)</label>
              <input
                type="email"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                placeholder="guest@example.com"
                className="h-9 w-full rounded-xl border border-white/[0.08] bg-[#08111e] px-3 text-slate-100 focus:border-[#d894a3]/50 focus:outline-none"
              />
            </div>
          </div>

          {guestUsual && (
            <button
              type="button"
              onClick={applyGuestUsual}
              className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#d894a3]/35 bg-[#d894a3]/[0.1] px-3 py-2 text-left text-[11px] font-semibold text-[#f1c7d0] transition hover:bg-[#d894a3]/20"
            >
              <span className="truncate">
                ★ Usual: {guestUsual.service.name}
                {guestUsual.therapistName ? ` · ${guestUsual.therapistName}` : ''}
              </span>
              <span className="shrink-0 font-bold tabular-nums text-[#e5c177]">
                {formatNaira(guestUsual.price)} · Apply
              </span>
            </button>
          )}
        </section>

        {/* Delivery Mode */}
        <section className="space-y-2.5 rounded-2xl border border-white/[0.07] bg-[#0c1624]/80 p-3.5 sm:p-4">
          <span className="font-semibold text-white">Service Location</span>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(['IN_SPA', 'HOTEL_ROOM', 'HOME_SERVICE', 'OFFICE_SERVICE'] as SpaDeliveryMode[]).map((mode) => {
              const supported = primaryService?.supportedDeliveryModes?.length
                ? primaryService.supportedDeliveryModes.includes(mode)
                : true;
              const fee = resolveDeliverySurcharge({
                deliveryMode: mode,
                serviceSurcharges: primaryService?.deliverySurcharges ?? null,
                locationFeeConfig: activeLocation?.deliveryFeeConfig ?? null,
              });
              return (
                <button
                  key={mode}
                  type="button"
                  disabled={!supported}
                  onClick={() => setDeliveryMode(mode)}
                  className={`rounded-xl border px-3 py-2 text-left transition disabled:opacity-40 ${
                    deliveryMode === mode
                      ? 'border-teal-400/60 bg-teal-500/15 text-white'
                      : 'border-white/[0.07] bg-[#08111e] text-slate-300 hover:border-white/[0.18]'
                  }`}
                >
                  <p className="truncate text-[11px] font-semibold">
                    {SPA_DELIVERY_MODE_LABELS[mode].split(' /')[0]}
                  </p>
                  <p className="mt-0.5 text-[10px] text-teal-300">
                    {fee > 0 ? `+${formatNaira(fee)}` : 'Standard'}
                  </p>
                </button>
              );
            })}
          </div>
          {deliveryMode !== 'IN_SPA' && (
            <input
              type="text"
              value={deliveryAddress}
              onChange={(e) => setDeliveryAddress(e.target.value)}
              placeholder={
                deliveryMode === 'HOTEL_ROOM'
                  ? 'Suite / wing note (optional)'
                  : 'Destination address & landmark *'
              }
              className="h-9 w-full rounded-xl border border-white/[0.08] bg-[#08111e] px-3 text-slate-100"
            />
          )}
        </section>

        {/* Services & Allocation */}
        <section className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#0c1624]/80 p-3.5 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-white">Treatments, Specialist &amp; Room</span>
            {activeServices.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const pool =
                    bookingDeptFilter === 'ALL'
                      ? activeServices
                      : activeServices.filter((s) => serviceDeptKey(s) === bookingDeptFilter);
                  const next = pool[0] ?? activeServices[0];
                  if (!next) return;
                  setSelectedItems((prev) => [
                    ...prev,
                    {
                      department: serviceDeptKey(next),
                      spaServiceId: next.id,
                      variantId: defaultVariantForService(next),
                      addonIds: [],
                      resourceId: null,
                      therapistId: '',
                      therapistIds: [],
                      roomId: '',
                    },
                  ]);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-teal-300 hover:bg-white/[0.08]"
              >
                <Plus className="h-3 w-3" /> Add Service
              </button>
            )}
          </div>

          {loadingSnap && activeServices.length === 0 ? (
            <p className="py-4 text-center text-slate-400">Loading active services &amp; roster…</p>
          ) : activeServices.length === 0 ? (
            <div className="rounded-xl border border-amber-400/30 bg-amber-500/[0.08] p-4 text-center text-amber-200">
              No active treatments configured yet. Ask a Spa Manager to add services under Spa Admin → Treatments &amp; Services.
            </div>
          ) : (
            <>
              {departmentOptions.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setBookingDeptFilter('ALL')}
                    className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold transition ${
                      bookingDeptFilter === 'ALL'
                        ? 'border-[#d894a3]/50 bg-[#d894a3]/20 text-[#f1c7d0]'
                        : 'border-white/[0.08] bg-[#08111e] text-slate-400 hover:text-white'
                    }`}
                  >
                    All ({activeServices.length})
                  </button>
                  {departmentOptions.map((dept) => (
                    <button
                      key={dept.key}
                      type="button"
                      onClick={() => setBookingDeptFilter(dept.key)}
                      className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold transition ${
                        bookingDeptFilter === dept.key
                          ? 'border-[#d894a3]/50 bg-[#d894a3]/20 text-[#f1c7d0]'
                          : 'border-white/[0.08] bg-[#08111e] text-slate-400 hover:text-white'
                      }`}
                    >
                      {dept.label} ({dept.count})
                    </button>
                  ))}
                </div>
              )}

              <div className="space-y-3">
                {selectedItems.map((item, idx) => {
                  const rowService = activeServices.find((s) => s.id === item.spaServiceId) ?? null;
                  const rowDept = item.department || 'ALL';
                  const rowServices =
                    rowDept === 'ALL'
                      ? activeServices
                      : activeServices.filter((s) => serviceDeptKey(s) === rowDept);
                  const rowReqs =
                    rowService && deliveryMode === 'IN_SPA'
                      ? selectSpaResourceRequirements(rowService.resourceRequirements ?? [], {
                          variantId: item.variantId ?? defaultVariantForService(rowService),
                          addonIds: item.addonIds,
                        })
                      : [];
                  const primaryReq = rowReqs[0] ?? null;
                  const compatibleResources = (snapshot?.resources ?? []).filter((r) => {
                    if (!primaryReq) return false;
                    if (r.isActive === false || r.status === 'MAINTENANCE') return false;
                    if (primaryReq.resourceId) return r.id === primaryReq.resourceId;
                    return primaryReq.allowFallback ? true : r.kind === primaryReq.resourceKind;
                  });
                  const variants = (rowService?.variants ?? []).filter((v) => v.isActive !== false);
                  const addonLinks = addonLinksForSelection(rowService, item.variantId);
                  const rowPrice = selectionPricingFor(rowService, item.variantId, item.addonIds);

                  return (
                    <div
                      key={idx}
                      className="space-y-2.5 rounded-xl border border-white/[0.07] bg-[#08111e] p-3"
                    >
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                        <div className="sm:col-span-4">
                          <label className="mb-1 block text-[10px] uppercase tracking-wider text-slate-400">
                            Department
                          </label>
                          <SpaSelect
                            size="sm"
                            value={rowDept}
                            onValueChange={(nextDept) => {
                              const pool =
                                nextDept === 'ALL'
                                  ? activeServices
                                  : activeServices.filter((s) => serviceDeptKey(s) === nextDept);
                              const nextSvc = pool[0] ?? activeServices[0];
                              setSelectedItems((prev) =>
                                prev.map((r, i) =>
                                  i === idx
                                    ? {
                                        ...r,
                                        department: nextDept,
                                        spaServiceId: nextSvc?.id || '',
                                        variantId: defaultVariantForService(nextSvc),
                                        addonIds: [],
                                        resourceId: null,
                                      }
                                    : r,
                                ),
                              );
                            }}
                            options={[
                              { value: 'ALL', label: `All (${activeServices.length})` },
                              ...departmentOptions.map((d) => ({
                                value: d.key,
                                label: `${d.label} (${d.count})`,
                              })),
                            ]}
                          />
                        </div>
                        <div className={selectedItems.length > 1 ? 'sm:col-span-7' : 'sm:col-span-8'}>
                          <label className="mb-1 block text-[10px] uppercase tracking-wider text-slate-400">
                            Treatment / Service
                          </label>
                          <SpaSelect
                            size="sm"
                            searchable={rowServices.length >= 6}
                            value={item.spaServiceId}
                            onValueChange={(nextId) => {
                              const nextSvc = activeServices.find((s) => s.id === nextId) ?? null;
                              setSelectedItems((prev) =>
                                prev.map((r, i) =>
                                  i === idx
                                    ? {
                                        ...r,
                                        department: nextSvc ? serviceDeptKey(nextSvc) : r.department,
                                        spaServiceId: nextId,
                                        variantId: defaultVariantForService(nextSvc),
                                        addonIds: [],
                                        resourceId: null,
                                      }
                                    : r,
                                ),
                              );
                            }}
                            options={rowServices.map((s) => ({
                              value: s.id,
                              label: s.name,
                              description: `${s.durationMinutes} min · ${formatNaira(s.price)}`,
                            }))}
                          />
                        </div>
                        {selectedItems.length > 1 && (
                          <div className="flex items-end sm:col-span-1">
                            <button
                              type="button"
                              onClick={() => setSelectedItems((prev) => prev.filter((_, i) => i !== idx))}
                              className="flex h-9 w-full items-center justify-center rounded-xl border border-rose-500/25 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
                              aria-label="Remove service"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-[10px] uppercase tracking-wider text-slate-400">
                            Specialist / Therapist
                          </label>
                          <SpaSelect
                            size="sm"
                            value={item.therapistId}
                            onValueChange={(tid) =>
                              setSelectedItems((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, therapistId: tid, therapistIds: tid ? [tid] : [] } : r,
                                ),
                              )
                            }
                            options={[
                              { value: '', label: 'Auto-assign available' },
                              ...(snapshot?.therapists ?? [])
                                .filter((t) => t.isActive !== false)
                                .map((t) => ({
                                  value: t.id,
                                  label: t.displayName || 'Specialist',
                                  description: t.specialties?.[0] || undefined,
                                })),
                            ]}
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[10px] uppercase tracking-wider text-slate-400">
                            {primaryReq
                              ? `Station (${SPA_RESOURCE_KIND_LABELS[primaryReq.resourceKind as SpaResourceKind] || primaryReq.resourceKind})`
                              : deliveryMode === 'IN_SPA'
                                ? 'Room / Suite'
                                : 'Room (Off-Site)'}
                          </label>
                          {primaryReq ? (
                            <SpaSelect
                              size="sm"
                              value={item.resourceId ?? ''}
                              onValueChange={(rid) =>
                                setSelectedItems((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, resourceId: rid || null } : r)),
                                )
                              }
                              options={[
                                { value: '', label: 'Auto-assign free station' },
                                ...compatibleResources.map((res) => ({
                                  value: res.id,
                                  label: res.name,
                                  description: res.status,
                                })),
                              ]}
                            />
                          ) : (
                            <SpaSelect
                              size="sm"
                              disabled={deliveryMode !== 'IN_SPA'}
                              value={deliveryMode === 'IN_SPA' ? item.roomId : ''}
                              onValueChange={(rid) =>
                                setSelectedItems((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, roomId: rid } : r)),
                                )
                              }
                              options={[
                                { value: '', label: deliveryMode === 'IN_SPA' ? 'Auto / No room selected' : 'Not required' },
                                ...(snapshot?.rooms ?? []).map((rm) => ({
                                  value: rm.id,
                                  label: rm.name,
                                  description: rm.status,
                                })),
                              ]}
                            />
                          )}
                        </div>
                      </div>

                      {(variants.length > 0 || addonLinks.length > 0) && (
                        <div className="grid grid-cols-1 gap-2 border-t border-white/[0.06] pt-2 sm:grid-cols-2">
                          {variants.length > 0 && (
                            <div>
                              <label className="mb-1 block text-[10px] uppercase tracking-wider text-slate-400">
                                Variant / Option
                              </label>
                              <SpaSelect
                                size="sm"
                                value={item.variantId ?? defaultVariantForService(rowService) ?? ''}
                                onValueChange={(vid) =>
                                  setSelectedItems((prev) =>
                                    prev.map((r, i) => (i === idx ? { ...r, variantId: vid || null, addonIds: [] } : r)),
                                  )
                                }
                                options={variants.map((v) => ({
                                  value: v.id,
                                  label: v.name,
                                  description: `${v.durationMinutes} min · ${formatNaira(v.price)}`,
                                }))}
                              />
                            </div>
                          )}
                          {addonLinks.length > 0 && (
                            <div>
                              <label className="mb-1 block text-[10px] uppercase tracking-wider text-slate-400">
                                Add-Ons
                              </label>
                              <div className="flex flex-wrap gap-1.5">
                                {addonLinks.map((link) => {
                                  const checked = item.addonIds.includes(link.addonId);
                                  return (
                                    <button
                                      key={link.id}
                                      type="button"
                                      onClick={() =>
                                        setSelectedItems((prev) =>
                                          prev.map((r, i) => {
                                            if (i !== idx) return r;
                                            return {
                                              ...r,
                                              addonIds: checked
                                                ? r.addonIds.filter((id) => id !== link.addonId)
                                                : [...r.addonIds, link.addonId],
                                            };
                                          }),
                                        )
                                      }
                                      className={`rounded-lg border px-2 py-1 text-[10px] font-medium transition ${
                                        checked
                                          ? 'border-teal-400/45 bg-teal-500/15 text-teal-200'
                                          : 'border-white/[0.08] bg-[#0c1624] text-slate-300 hover:border-white/[0.18]'
                                      }`}
                                    >
                                      {link.addon.name} +{formatNaira(link.addon.price)}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {rowPrice && (
                        <div className="flex items-center justify-between text-[10px] text-slate-400">
                          <span>Duration: {rowPrice.durationMinutes} min</span>
                          <span className="font-semibold tabular-nums text-slate-200">
                            {formatNaira(rowPrice.unitPrice)}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>

        {/* Date, Time & Smart Slot Suggestions */}
        <section className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#0c1624]/80 p-3.5 sm:p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
                <CalendarDays className="h-3.5 w-3.5 text-[#d894a3]" /> Appointment Date *
              </label>
              <input
                type="date"
                value={bookingDate}
                onChange={(e) => setBookingDate(e.target.value)}
                className="h-9 w-full rounded-xl border border-white/[0.08] bg-[#08111e] px-3 text-slate-100 focus:border-[#d894a3]/50 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
                <Clock className="h-3.5 w-3.5 text-teal-300" /> Start Time *
              </label>
              <input
                type="time"
                value={startTimeHm}
                onChange={(e) => setStartTimeHm(e.target.value)}
                className="h-9 w-full rounded-xl border border-white/[0.08] bg-[#08111e] px-3 text-slate-100 focus:border-[#d894a3]/50 focus:outline-none"
              />
            </div>
          </div>

          {slotSuggestions.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-300">
                  <Sparkles className="h-3.5 w-3.5" /> Recommended Open Slots
                </span>
                <button
                  type="button"
                  onClick={() => applySlot(slotSuggestions[0])}
                  className="rounded-lg bg-teal-500/15 px-2.5 py-1 text-[10px] font-bold text-teal-200 hover:bg-teal-500/25"
                >
                  Auto-Assign Best
                </button>
              </div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {slotSuggestions.map((sug, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => applySlot(sug)}
                    className="flex items-center justify-between gap-2 rounded-xl border border-teal-400/25 bg-teal-500/[0.08] px-3 py-2 text-left text-[11px] transition hover:border-teal-400/50 hover:bg-teal-500/15"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-bold text-white">
                        {sug.label} · {sug.therapistName}
                      </p>
                      <p className="truncate text-[10px] text-teal-200/80">{sug.roomName}</p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-[11px] text-slate-400">Special Notes &amp; Preferences</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Allergies, pressure preference, oil choice, celebration note…"
              className="w-full rounded-xl border border-white/[0.08] bg-[#08111e] px-3 py-2 text-slate-100 placeholder:text-slate-500 focus:border-[#d894a3]/50 focus:outline-none"
            />
          </div>
        </section>
      </div>
    </SpaModal>
  );
}
