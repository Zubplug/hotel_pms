'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';
import {
  Activity,
  Bell,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  DoorOpen,
  Play,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Sparkles,
  UserCheck,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { useLodgeCoreSession } from '@/lib/auth/useLodgeCoreSession';
import { printSpaAppointmentSlip } from '@/lib/spa/terminal-print';
import { useSpaShellRoutes } from '@/lib/spa/useSpaShellRoutes';
import { resolveSpaWorkspaceAccess } from '@/lib/spa/workspace-access';
import { SpaSelect } from '@/components/spa/admin/SpaSelect';
import {
  SPA_DEPARTMENT_LABELS,
  checkSpaPatchTestWarning,
  computeSpaServiceSelectionPricing,
  resolveSpaDepartment,
  resolveSpaVariantUnitPrice,
  selectSpaResourceRequirements,
} from '@hotel-pms/types';
import {
  computeSessionElapsedSeconds,
  formatDurationClock,
  formatNaira,
  formatTimeShort,
  resolveDeliverySurcharge,
  SPA_DELIVERY_MODE_LABELS,
  SPA_RESOURCE_KIND_LABELS,
  type SpaResourceKind,
  SpaAppointmentLite,
  type SpaDeliveryMode,
  type SpaServiceLite,
  SpaSnapshotPayload,
  selectSpaConsentTemplatesForVariant,
  selectSpaFormFieldsForVariant,
  spaAppointmentItemDisplayName,
  statusBadgeClass,
  suggestAppointmentSlots,
} from '@/lib/spa/phase2-types';

type CustomerMatch = {
  id: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
  email?: string | null;
  isVip?: boolean;
};

type InHouseGuestMatch = {
  reservationId: string;
  guestId: string;
  customerName: string;
  customerPhone?: string | null;
  customerEmail?: string | null;
  roomId?: string | null;
  roomNumber: string;
  folioId?: string | null;
};

type ViewMode = 'THERAPIST' | 'ROOM' | 'LIST';

function todayYmd(): string {
  return new Date().toISOString().slice(0, 10);
}

function shiftYmd(ymd: string, deltaDays: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

function defaultStartTimeForDate(ymd: string): string {
  const now = new Date();
  const isToday = ymd === todayYmd();
  if (!isToday) return '10:00';
  const rounded = new Date(Math.ceil(now.getTime() / (15 * 60_000)) * 15 * 60_000);
  return `${String(rounded.getHours()).padStart(2, '0')}:${String(rounded.getMinutes()).padStart(2, '0')}`;
}

export default function SpaCalendarPage() {
  const router = useRouter();
  const pathname = usePathname() || '/spa/calendar';
  const { data: session } = useLodgeCoreSession();
  const { provider, isDesktopMode: isDesktop } = useLodgeCoreProvider();
  const { isAdminShell, consultationsHref } = useSpaShellRoutes();
  const showPosHandoff = useMemo(() => {
    if (!pathname.startsWith('/spa-desk') && !pathname.startsWith('/spa-pos')) return false;
    return resolveSpaWorkspaceAccess(session?.user as any).canAccessPos;
  }, [pathname, session?.user]);
  const [dateStr, setDateStr] = useState<string>(todayYmd);
  const [selectedLocationId, setSelectedLocationId] = useState<string>('');
  const [viewMode, setViewMode] = useState<ViewMode>('THERAPIST');
  const [calendarDeptFilter, setCalendarDeptFilter] = useState<string>('ALL');
  const [showCancelled, setShowCancelled] = useState<boolean>(false);
  const [snapshot, setSnapshot] = useState<SpaSnapshotPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Booking drawer state
  const [bookingOpen, setBookingOpen] = useState(false);
  const [linkedRequestId, setLinkedRequestId] = useState<string | null>(null);
  const [prefillHandled, setPrefillHandled] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitMode, setSubmitMode] = useState<'BOOK_ONLY' | 'BOOK_AND_PAY'>('BOOK_ONLY');
  const [bookingDate, setBookingDate] = useState<string>(todayYmd);
  const [bookingDeptFilter, setBookingDeptFilter] = useState<string>('ALL');
  const [source, setSource] = useState<'WALK_IN' | 'PHONE' | 'FRONT_DESK'>('WALK_IN');
  const [customerType, setCustomerType] = useState<'EXTERNAL' | 'HOTEL_GUEST'>('EXTERNAL');
  const [customerQuery, setCustomerQuery] = useState('');
  const [customerMatches, setCustomerMatches] = useState<CustomerMatch[]>([]);
  const [inHouseMatches, setInHouseMatches] = useState<InHouseGuestMatch[]>([]);
  const [selectedGuestId, setSelectedGuestId] = useState<string | null>(null);
  const [selectedReservationId, setSelectedReservationId] = useState<string | null>(null);
  const [roomNumber, setRoomNumber] = useState<string>('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [showNewCustomerInline, setShowNewCustomerInline] = useState(false);
  const [newFirstName, setNewFirstName] = useState('');
  const [newLastName, setNewLastName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [startTimeHm, setStartTimeHm] = useState<string>(() => defaultStartTimeForDate(todayYmd()));
  const [deliveryMode, setDeliveryMode] = useState<SpaDeliveryMode>('IN_SPA');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [selectedItems, setSelectedItems] = useState<
    Array<{
      department?: string;
      spaServiceId: string;
      variantId?: string | null;
      addonIds?: string[];
      resourceId?: string | null;
      therapistId: string;
      therapistIds?: string[];
      roomId: string;
      equipmentId?: string;
    }>
  >([]);

  function defaultVariantForService(service: SpaServiceLite | null | undefined): string | null {
    const active = (service?.variants ?? []).filter((variant) => variant.isActive !== false);
    return active.find((variant) => variant.isDefault)?.id ?? active[0]?.id ?? null;
  }

  function addonLinksForSelection(service: SpaServiceLite | null | undefined, variantId?: string | null) {
    return (service?.addonLinks ?? []).filter(
      (link) =>
        link.addon &&
        link.addon.isActive !== false &&
        (link.variantId === null || link.variantId === undefined || link.variantId === variantId),
    );
  }

  function selectionPricingFor(
    service: SpaServiceLite | null | undefined,
    variantId?: string | null,
    addonIds?: string[] | null,
  ) {
    if (!service) return null;
    const activeVariants = (service.variants ?? []).filter((variant) => variant.isActive !== false);
    const variant = variantId
      ? activeVariants.find((item) => item.id === variantId) ?? null
      : activeVariants.find((item) => item.isDefault) ?? activeVariants[0] ?? null;
    const selectedIds = addonIds ?? [];
    const addons = addonLinksForSelection(service, variant?.id ?? null)
      .filter((link) => selectedIds.includes(link.addonId))
      .map((link) => link.addon);
    return computeSpaServiceSelectionPricing({
      basePrice: service.price,
      baseDurationMinutes: Number(service.durationMinutes ?? 0),
      baseBufferMinutes: service.bufferMinutes,
      variant,
      addons,
    });
  }

  // Selected appointment inspection drawer
  const [activeAppointment, setActiveAppointment] = useState<SpaAppointmentLite | null>(null);
  const [intakeDraft, setIntakeDraft] = useState<Record<string, string>>({});
  const [consentDraft, setConsentDraft] = useState<Record<string, string>>({});
  const [patchTestDraft, setPatchTestDraft] = useState('');
  const [intakeSaving, setIntakeSaving] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [rescheduleValue, setRescheduleValue] = useState('');
  const [rescheduleReason, setRescheduleReason] = useState('');

  const loadSnapshot = useCallback(
    async (silent = false) => {
      const cacheKey = `spa_calendar:${dateStr}:${selectedLocationId || 'default'}`;
      const cached = !silent ? getSpaViewCache<SpaSnapshotPayload>(cacheKey) : null;
      if (cached) {
        setSnapshot(cached);
        setLoading(false);
      } else if (!silent) {
        setLoading(true);
      }
      const res = await provider.spa.getSnapshot({
        spaLocationId: selectedLocationId || null,
        date: dateStr,
      });
      if (res.error) {
        toast.error(res.error);
      } else if (res.data) {
        const data = res.data as SpaSnapshotPayload;
        setSnapshot(data);
        setSpaViewCache(cacheKey, data);
        if (!selectedLocationId && data.defaultLocationId) {
          setSelectedLocationId(data.defaultLocationId);
        }
        if (activeAppointment) {
          const refreshed = data.appointments.find((a) => a.id === activeAppointment.id) ?? null;
          setActiveAppointment(refreshed);
        }
      }
      if (!silent) setLoading(false);
    },
    [provider, selectedLocationId, dateStr, activeAppointment],
  );

  useSpaPageLoading(loading && !snapshot);

  useEffect(() => {
    void loadSnapshot();
  }, [dateStr, selectedLocationId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Pre-seed customer/date if navigated from /spa/customers
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    const qName = sp.get('customerName');
    const qGuestId = sp.get('guestId');
    const qPhone = sp.get('customerPhone');
    const qType = sp.get('customerType');
    const qResId = sp.get('reservationId');
    const qRoom = sp.get('roomNumber');
    if (qName) {
      setCustomerName(qName);
      if (qGuestId) setSelectedGuestId(qGuestId);
      if (qPhone) setCustomerPhone(qPhone);
      if (qType === 'HOTEL_GUEST') setCustomerType('HOTEL_GUEST');
      if (qResId) setSelectedReservationId(qResId);
      if (qRoom) setRoomNumber(qRoom);
      setBookingOpen(true);
    }
  }, []);

  const searchDirectory = useCallback(
    async (q: string) => {
      const res = await provider.spa.searchCustomers(q, snapshot?.propertyId ?? null);
      if (res.data) {
        setCustomerMatches(res.data.customers ?? []);
        setInHouseMatches(res.data.inHouseGuests ?? []);
      }
    },
    [provider, snapshot?.propertyId],
  );

  useEffect(() => {
    if (!bookingOpen) return;
    const handle = setTimeout(() => {
      void searchDirectory(customerQuery);
    }, 180);
    return () => clearTimeout(handle);
  }, [bookingOpen, customerQuery, searchDirectory]);

  const activeServices = useMemo(
    () => (snapshot?.services ?? []).filter((s) => s.isActive !== false),
    [snapshot?.services],
  );

  const serviceDeptKey = useCallback((svc: SpaServiceLite): string => {
    if (svc.isConsultation) return 'CONSULTATION';
    return resolveSpaDepartment({
      department: svc.department,
      serviceType: svc.serviceType,
      treatmentType: svc.treatmentType,
    });
  }, []);

  const deptLabel = useCallback((key: string): string => {
    if (key === 'CONSULTATION') return 'Consultations';
    return SPA_DEPARTMENT_LABELS[key as keyof typeof SPA_DEPARTMENT_LABELS] || key;
  }, []);

  const itemDeptKey = useCallback(
    (item: SpaAppointmentLite['items'][number], appointment?: SpaAppointmentLite | null): string => {
      if (item.service?.isConsultation || appointment?.consultationRoom) return 'CONSULTATION';
      const catalogSvc = activeServices.find((s) => s.id === item.spaServiceId);
      if (catalogSvc?.isConsultation) return 'CONSULTATION';
      return resolveSpaDepartment({
        department: item.departmentSnapshot || item.service?.department || catalogSvc?.department,
        serviceType: item.serviceTypeSnapshot || item.service?.serviceType || catalogSvc?.serviceType,
        treatmentType: item.service?.treatmentType || catalogSvc?.treatmentType,
      });
    },
    [activeServices],
  );

  const departmentOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const svc of activeServices) {
      const key = serviceDeptKey(svc);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([key, count]) => ({
        key,
        label: deptLabel(key),
        count,
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [activeServices, serviceDeptKey, deptLabel]);

  const primaryService = useMemo(() => {
    const firstId = selectedItems[0]?.spaServiceId || activeServices[0]?.id;
    return activeServices.find((s) => s.id === firstId) ?? null;
  }, [selectedItems, activeServices]);

  const activeLocation = useMemo(
    () => snapshot?.locations.find((l) => l.id === (selectedLocationId || snapshot.defaultLocationId)) ?? snapshot?.locations[0] ?? null,
    [snapshot, selectedLocationId],
  );

  const slotSuggestions = useMemo(() => {
    if (!snapshot || !primaryService) return [];
    return suggestAppointmentSlots({
      dateStr: bookingDate,
      service: primaryService,
      variantId: selectedItems[0]?.variantId ?? null,
      addonIds: selectedItems[0]?.addonIds ?? [],
      resources: snapshot.resources ?? [],
      therapists: snapshot.therapists,
      rooms: snapshot.rooms,
      appointments: snapshot.appointments,
      operatingHours: activeLocation?.operatingHours ?? null,
      defaultTurnaroundMinutes: activeLocation?.defaultTurnaroundMinutes ?? 15,
      preferredTherapistId: selectedItems[0]?.therapistId || selectedItems[0]?.therapistIds?.[0] || null,
      preferredTimeHm: startTimeHm,
      deliveryMode,
      bookingSource: source,
      limit: 6,
    });
  }, [snapshot, primaryService, bookingDate, activeLocation, selectedItems, startTimeHm, deliveryMode, source]);

  const estimatedBookingBreakdown = useMemo(() => {
    const svcMap = new Map((snapshot?.services ?? []).map((s) => [s.id, s]));
    const eqMap = new Map((snapshot?.equipment ?? []).map((e) => [e.id, e]));
    let treatmentsTotal = 0;
    let equipmentTotal = 0;
    for (const item of selectedItems) {
      const svc = svcMap.get(item.spaServiceId);
      const pricing = selectionPricingFor(svc, item.variantId, item.addonIds);
      if (pricing) treatmentsTotal += pricing.unitPrice;
      if (item.equipmentId) {
        const eq = eqMap.get(item.equipmentId);
        if (eq) equipmentTotal += Number(eq.extraFee ?? 0);
      }
    }
    const deliveryFee = resolveDeliverySurcharge({
      deliveryMode,
      serviceSurcharges: primaryService?.deliverySurcharges ?? null,
      locationFeeConfig: activeLocation?.deliveryFeeConfig ?? null,
    });
    return {
      treatmentsTotal,
      equipmentTotal,
      deliveryFee,
      grandTotal: treatmentsTotal + equipmentTotal + deliveryFee,
    };
  }, [snapshot, selectedItems, deliveryMode, primaryService, activeLocation, addonLinksForSelection]); // eslint-disable-line react-hooks/exhaustive-deps

  const allAppointments = useMemo(() => snapshot?.appointments ?? [], [snapshot?.appointments]);
  const resourceNameById = useMemo(
    () => new Map((snapshot?.resources ?? []).map((res) => [res.id, res.name])),
    [snapshot?.resources],
  );
  const visibleSourceAppointments = useMemo(() => {
    if (showCancelled) return allAppointments;
    return allAppointments.filter((a) => a.status !== 'CANCELLED' && a.status !== 'NO_SHOW');
  }, [allAppointments, showCancelled]);

  const hiddenCancelledCount = useMemo(
    () => allAppointments.filter((a) => a.status === 'CANCELLED' || a.status === 'NO_SHOW').length,
    [allAppointments],
  );

  const calendarDeptTabs = useMemo(() => {
    const apptCounts = new Map<string, number>();
    for (const app of visibleSourceAppointments) {
      const seen = new Set<string>();
      for (const it of app.items) {
        const key = itemDeptKey(it, app);
        if (!seen.has(key)) {
          seen.add(key);
          apptCounts.set(key, (apptCounts.get(key) ?? 0) + 1);
        }
      }
    }
    const keys = new Set<string>([
      ...departmentOptions.map((d) => d.key),
      ...Array.from(apptCounts.keys()),
    ]);
    return Array.from(keys)
      .map((key) => ({
        key,
        label: deptLabel(key),
        appointmentCount: apptCounts.get(key) ?? 0,
        serviceCount: departmentOptions.find((d) => d.key === key)?.count ?? 0,
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [visibleSourceAppointments, departmentOptions, itemDeptKey, deptLabel]);

  const appointments = useMemo(() => {
    if (calendarDeptFilter === 'ALL') return visibleSourceAppointments;
    return visibleSourceAppointments.filter((app) =>
      app.items.some((it) => itemDeptKey(it, app) === calendarDeptFilter),
    );
  }, [visibleSourceAppointments, calendarDeptFilter, itemDeptKey]);

  const kpis = useMemo(() => {
    const active = appointments.filter((a) => a.status !== 'CANCELLED' && a.status !== 'NO_SHOW');
    return {
      total: active.length,
      waiting: active.filter((a) => a.status === 'CHECKED_IN').length,
      inProgress: active.filter((a) => a.status === 'IN_PROGRESS').length,
      completed: active.filter((a) => a.status === 'COMPLETED').length,
    };
  }, [appointments]);

  function openNewBookingDrawer(prefill?: {
    therapistId?: string;
    roomId?: string;
    resourceId?: string;
    department?: string;
    timeHm?: string;
  }) {
    const targetDept = prefill?.department || (calendarDeptFilter !== 'ALL' ? calendarDeptFilter : 'ALL');
    const deptPool =
      targetDept === 'ALL'
        ? activeServices
        : activeServices.filter((s) => serviceDeptKey(s) === targetDept);
    const firstService = deptPool[0] ?? activeServices[0] ?? null;
    const firstTherapist = prefill?.therapistId || snapshot?.therapists.find((t) => t.isActive !== false)?.id || '';
    const firstRoom =
      prefill?.resourceId
        ? ''
        : prefill?.roomId || snapshot?.rooms.find((r) => r.status !== 'MAINTENANCE')?.id || '';
    setBookingDeptFilter(firstService && targetDept !== 'ALL' && deptPool.length > 0 ? targetDept : 'ALL');
    setBookingDate(dateStr);
    setSelectedItems(
      firstService
        ? [{
            department: serviceDeptKey(firstService),
            spaServiceId: firstService.id,
            variantId: defaultVariantForService(firstService),
            addonIds: [],
            resourceId: prefill?.resourceId ?? null,
            therapistId: firstTherapist,
            therapistIds: firstTherapist ? [firstTherapist] : [],
            roomId: firstRoom,
          }]
        : [],
    );
    setDeliveryMode('IN_SPA');
    setDeliveryAddress('');
    setStartTimeHm(prefill?.timeHm || defaultStartTimeForDate(dateStr));
    setSubmitMode('BOOK_ONLY');
    setBookingOpen(true);
  }

  // Auto-open pre-filled booking drawer when converting a Consultation Request (CONS-*)
  useEffect(() => {
    if (prefillHandled || !snapshot || typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    if (sp.get('book') !== '1') {
      setPrefillHandled(true);
      return;
    }
    const reqId = sp.get('requestId');
    const reqNum = sp.get('requestNumber');
    const preName = sp.get('customerName') || '';
    const prePhone = sp.get('customerPhone') || '';
    const preEmail = sp.get('customerEmail') || '';
    const preServiceId = sp.get('serviceId') || '';
    const preTherapistId = sp.get('therapistId') || '';
    const preDate = sp.get('date') || '';
    const preDept = sp.get('dept') || 'CONSULTATION';

    if (reqId) setLinkedRequestId(reqId);
    if (preName) setCustomerName(preName);
    if (prePhone) setCustomerPhone(prePhone);
    if (preEmail) setCustomerEmail(preEmail);
    if (reqNum) setNotes(`Converted from Consultation Request ${reqNum}`);
    if (preDate && /^\d{4}-\d{2}-\d{2}$/.test(preDate)) {
      setDateStr(preDate);
    }

    const matchedSvc = preServiceId
      ? activeServices.find((s) => s.id === preServiceId)
      : activeServices.find((s) => serviceDeptKey(s) === preDept) ?? activeServices[0];
    const matchedTherapist =
      (preTherapistId && snapshot.therapists.find((t) => t.id === preTherapistId)?.id) ||
      snapshot.therapists.find((t) => t.isActive !== false)?.id ||
      '';

    if (preDate && /^\d{4}-\d{2}-\d{2}$/.test(preDate)) {
      setBookingDate(preDate);
    } else {
      setBookingDate(dateStr);
    }
    setBookingDeptFilter(matchedSvc ? serviceDeptKey(matchedSvc) : 'ALL');
    setSelectedItems(
      matchedSvc
        ? [{
            department: serviceDeptKey(matchedSvc),
            spaServiceId: matchedSvc.id,
            variantId: defaultVariantForService(matchedSvc),
            addonIds: [],
            resourceId: null,
            therapistId: matchedTherapist,
            therapistIds: matchedTherapist ? [matchedTherapist] : [],
            roomId: '',
          }]
        : [],
    );
    setDeliveryMode('IN_SPA');
    setDeliveryAddress('');
    setStartTimeHm(defaultStartTimeForDate(preDate || dateStr));
    setSubmitMode('BOOK_ONLY');
    setBookingOpen(true);
    setPrefillHandled(true);
  }, [prefillHandled, snapshot, activeServices, dateStr]); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleQuickRegisterCustomer(e: React.FormEvent) {
    e.preventDefault();
    if (!newFirstName.trim()) return;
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
      setShowNewCustomerInline(false);
      setNewFirstName('');
      setNewLastName('');
      setNewPhone('');
      toast.success('Spa customer registered');
      void searchDirectory('');
    }
  }

  async function handleCreateAppointment(e: React.FormEvent, modeOverride?: 'BOOK_ONLY' | 'BOOK_AND_PAY') {
    e.preventDefault();
    const activeMode = modeOverride ?? submitMode;
    if (!snapshot) return;
    const locId = selectedLocationId || snapshot.defaultLocationId;
    if (!locId) {
      toast.error('Please configure a Spa location in Settings first.');
      return;
    }
    if (!customerName.trim()) {
      toast.error('Please enter or select a customer name.');
      return;
    }
    if (activeServices.length === 0) {
      toast.error('Add at least one active treatment in Spa Services before booking.');
      return;
    }
    if (selectedItems.length === 0 || selectedItems.some((i) => !i.spaServiceId)) {
      toast.error('Please select at least one treatment service.');
      return;
    }
    const hasUnassignedConsultation = selectedItems.some((it) => {
      const svc = activeServices.find((s) => s.id === it.spaServiceId);
      const hasSpecialist = Boolean(it.therapistId || (it.therapistIds ?? []).some(Boolean));
      return svc?.isConsultation && !hasSpecialist;
    });
    if (hasUnassignedConsultation && snapshot.therapists.some((t) => t.isActive !== false)) {
      toast.error('Please assign a specialist/consultant so the private consultation room link is created automatically.');
      return;
    }

    if ((deliveryMode === 'HOME_SERVICE' || deliveryMode === 'OFFICE_SERVICE') && !deliveryAddress.trim()) {
      toast.error('Please enter the customer destination address for Home or Office service.');
      return;
    }

    const scheduledStartIso = new Date(`${bookingDate}T${startTimeHm}:00`).toISOString();
    setSubmitting(true);
    const res = await provider.spa.createAppointment({
      spaLocationId: locId,
      source,
      customerType,
      deliveryMode,
      deliveryAddress: deliveryAddress.trim() || null,
      deliveryFee: estimatedBookingBreakdown.deliveryFee,
      guestId: selectedGuestId,
      reservationId: selectedReservationId,
      roomNumber: customerType === 'HOTEL_GUEST' ? roomNumber.trim() || null : null,
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim() || null,
      customerEmail: customerEmail.trim() || null,
      scheduledStart: scheduledStartIso,
      notes: notes.trim() || null,
      items: selectedItems.map((it) => {
        const ids = Array.from(
          new Set([...(it.therapistIds ?? []), ...(it.therapistId ? [it.therapistId] : [])].filter(Boolean)),
        );
        return {
          spaServiceId: it.spaServiceId,
          variantId: it.variantId || null,
          addonIds: it.addonIds ?? [],
          resourceId: it.resourceId || null,
          therapistId: ids[0] || null,
          therapistIds: ids,
          roomId: deliveryMode === 'HOME_SERVICE' || deliveryMode === 'OFFICE_SERVICE' ? null : it.roomId || null,
          equipmentId: it.equipmentId || null,
        };
      }),
    });
    setSubmitting(false);

    if (res.error) {
      toast.error(res.error);
      return;
    }

    const createdId = res.data?.appointment?.id as string | undefined;
    if (linkedRequestId && createdId) {
      if (!isDesktop) {
        void provider.spa
          .mutateSetup('consultations/requests', 'PATCH', {
            id: linkedRequestId,
            status: 'RESOLVED',
            appointmentId: createdId,
          })
          .catch(() => {});
      }
      setLinkedRequestId(null);
    }
    setBookingOpen(false);
    setNotes('');
    if (bookingDate !== dateStr) {
      setDateStr(bookingDate);
    }

    if (activeMode === 'BOOK_AND_PAY' && createdId && showPosHandoff) {
      toast.success('Appointment booked — opening Spa POS to collect payment');
      router.push(`/spa-pos/register?appointmentId=${encodeURIComponent(createdId)}`);
      return;
    }

    toast.success(
      isDesktop
        ? 'Appointment booked locally (unpaid · queued for sync)'
        : 'Appointment booked as Unpaid — cashier will collect payment in Spa POS',
    );
    await loadSnapshot(true);
  }

  async function handleAppointmentAction(appointmentId: string, action: 'CONFIRM' | 'CHECK_IN' | 'CANCEL' | 'NO_SHOW') {
    setActionBusy(true);
    const res = await provider.spa.updateAppointmentStatus(appointmentId, action);
    setActionBusy(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(`Appointment ${action.replace('_', ' ').toLowerCase()} completed`);
    await loadSnapshot(true);
  }

  async function handleRescheduleAppointment(appointmentId: string) {
    if (!rescheduleValue) {
      toast.error('Please pick a new date and time.');
      return;
    }
    const nextDate = new Date(rescheduleValue);
    if (Number.isNaN(nextDate.getTime())) {
      toast.error('Invalid date and time.');
      return;
    }
    setActionBusy(true);
    const res = await provider.spa.rescheduleAppointment(
      appointmentId,
      nextDate.toISOString(),
      rescheduleReason.trim() || undefined,
    );
    setActionBusy(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Appointment rescheduled');
    setRescheduleOpen(false);
    setRescheduleValue('');
    setRescheduleReason('');
    await loadSnapshot(true);
  }

  const unassignedAppointments = useMemo(() => {
    return allAppointments.filter(
      (app) =>
        !['COMPLETED', 'CANCELLED', 'NO_SHOW'].includes(app.status) &&
        app.items.some((it) => it.status !== 'CANCELLED' && !it.therapistId && !(it.therapists?.length)),
    );
  }, [allAppointments]);

  async function handleAssignTherapist(appointmentId: string, itemId: string, therapistId: string, roomId?: string | null) {
    if (!therapistId) return;
    setActionBusy(true);
    const res = await provider.spa.assignAppointmentTherapist(appointmentId, itemId, therapistId, roomId ?? null);
    setActionBusy(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    const chosen = snapshot?.therapists?.find((t) => t.id === therapistId)?.displayName || 'Therapist';
    toast.success(`Assigned ${chosen} to appointment`);
    await loadSnapshot(true);
  }

  async function handleSendReminder(appointmentId: string) {
    setActionBusy(true);
    const res = await provider.spa.sendAppointmentReminder(appointmentId);
    setActionBusy(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    const sentAt = res.data?.appointment?.reminderSentAt || new Date().toISOString();
    setActiveAppointment((prev) => (prev && prev.id === appointmentId ? { ...prev, reminderSentAt: sentAt } : prev));
    toast.success(`Reminder logged via ${res.data?.notification?.channel || 'in_app'}`);
    await loadSnapshot(true);
  }

  async function handleSessionAction(sessionId: string, action: 'START' | 'PAUSE' | 'RESUME' | 'COMPLETE') {
    setActionBusy(true);
    const res = await provider.spa.transitionSession(sessionId, action);
    setActionBusy(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(`Session updated (${action.toLowerCase()})`);
    await loadSnapshot(true);
  }

  const columns = useMemo(() => {
    if (!snapshot) return [];
    if (viewMode === 'ROOM') {
      const roomCols: Array<{
        id: string;
        kind: 'ROOM' | 'RESOURCE' | 'VIRTUAL' | 'THERAPIST' | 'UNASSIGNED';
        title: string;
        subtitle: string;
        badge: string;
        items: SpaAppointmentLite[];
      }> = snapshot.rooms.map((room) => ({
        id: room.id,
        kind: 'ROOM' as const,
        title: room.name,
        subtitle: `${room.roomType || 'SINGLE'} • ${room.status}`,
        badge: room.status,
        items: appointments.filter((app) => app.items.some((it) => it.roomId === room.id)),
      }));
      for (const res of snapshot.resources ?? []) {
        if (res.isActive === false) continue;
        // Skip stations that already map 1:1 to a room shown above.
        if (roomCols.some((c) => c.id === res.id)) continue;
        const kindLabel = SPA_RESOURCE_KIND_LABELS[res.kind as SpaResourceKind] || res.kind;
        roomCols.push({
          id: res.id,
          kind: 'RESOURCE' as const,
          title: res.name,
          subtitle: `${kindLabel} • ${res.status}`,
          badge: res.status,
          items: appointments.filter((app) => app.items.some((it) => it.resourceId === res.id)),
        });
      }
      const offSiteOrVirtual = appointments.filter((app) =>
        app.items.some(
          (it) =>
            !it.roomId &&
            !it.resourceId &&
            (app.deliveryMode !== 'IN_SPA' || itemDeptKey(it, app) === 'CONSULTATION'),
        ),
      );
      if (offSiteOrVirtual.length > 0) {
        roomCols.push({
          id: 'OFFSITE_VIRTUAL',
          kind: 'VIRTUAL' as const,
          title: 'Virtual & Off-Site',
          subtitle: 'Consultations, Home, Office & Hotel Room',
          badge: 'DISPATCH',
          items: offSiteOrVirtual,
        });
      }
      return roomCols;
    }
    const baseCols: Array<{
      id: string;
      kind: 'ROOM' | 'RESOURCE' | 'VIRTUAL' | 'THERAPIST' | 'UNASSIGNED';
      title: string;
      subtitle: string;
      badge: string;
      items: SpaAppointmentLite[];
    }> = snapshot.therapists
      .map((th) => {
        const thItems = appointments.filter((app) =>
          app.items.some(
            (it) => it.therapistId === th.id || it.therapists?.some((assigned) => assigned.therapistId === th.id),
          ),
        );
        return {
          id: th.id,
          kind: 'THERAPIST' as const,
          title: th.displayName,
          subtitle: (th.specialties ?? []).slice(0, 2).join(', ') || 'Specialist',
          badge: th.isActive === false ? 'INACTIVE' : 'ACTIVE',
          items: thItems,
          isActive: th.isActive !== false,
        };
      })
      .filter((col) => col.isActive || col.items.length > 0)
      .map(({ isActive: _unused, ...col }) => col);
    const unassigned = appointments.filter(
      (app) =>
        !['COMPLETED', 'CANCELLED', 'NO_SHOW'].includes(app.status) &&
        app.items.some((it) => it.status !== 'CANCELLED' && !it.therapistId && !(it.therapists?.length)),
    );
    if (unassigned.length > 0) {
      baseCols.unshift({
        id: 'UNASSIGNED',
        kind: 'UNASSIGNED' as const,
        title: 'Unassigned Queue',
        subtitle: 'Needs specialist assignment',
        badge: 'PENDING',
        items: unassigned,
      });
    }
    return baseCols;
  }, [snapshot, viewMode, appointments, itemDeptKey]);

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#d894a3]">
            Scheduling &amp; Dispatch
          </p>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight text-white sm:text-2xl">
              Spa Appointment Calendar
            </h1>
            {isDesktop && (
              <span className="rounded-full border border-teal-400/30 bg-teal-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-teal-300">
                Offline-First Desktop
              </span>
            )}
          </div>
          <p className="max-w-2xl text-xs leading-relaxed text-slate-400 sm:text-[13px]">
            Unified schedule for Spa, Salon, Barber, Nails, Beauty &amp; Maintenance, Makeup, Wellness, and virtual Consultations — assign specialists, rooms &amp; stations, and settle directly in Spa POS.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {snapshot && snapshot.locations.length > 1 && (
            <SpaSelect
              size="sm"
              value={selectedLocationId}
              onValueChange={setSelectedLocationId}
              aria-label="Select spa branch"
              className="w-48"
              searchable={snapshot.locations.length >= 6}
              options={snapshot.locations.map((loc) => ({
                value: loc.id,
                label: loc.name,
                icon: Building2,
              }))}
            />
          )}

          <div className="flex items-center rounded-xl border border-white/[0.07] bg-[#0c1624] p-1">
            <button
              type="button"
              onClick={() => setDateStr((d) => shiftYmd(d, -1))}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.07] hover:text-white"
              title="Previous day"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <input
              type="date"
              value={dateStr}
              onChange={(e) => setDateStr(e.target.value || todayYmd())}
              className="bg-transparent px-2 text-xs font-medium text-slate-100 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setDateStr(todayYmd())}
              className="rounded-lg px-2 py-1 text-[11px] font-semibold text-teal-300 hover:bg-white/[0.07]"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => setDateStr((d) => shiftYmd(d, 1))}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.07] hover:text-white"
              title="Next day"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="flex rounded-xl border border-white/[0.07] bg-[#0c1624] p-1 text-xs">
            {(['THERAPIST', 'ROOM', 'LIST'] as ViewMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setViewMode(mode)}
                className={`rounded-lg px-3 py-1.5 font-medium transition ${
                  viewMode === mode ? 'bg-teal-500/20 text-teal-300' : 'text-slate-400 hover:text-white'
                }`}
              >
                {mode === 'THERAPIST' ? 'By Specialist' : mode === 'ROOM' ? 'Rooms & Stations' : 'Agenda'}
              </button>
            ))}
          </div>

          {!isAdminShell && (
            <button
              type="button"
              onClick={() => openNewBookingDrawer()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-4 py-2 text-xs font-semibold text-[#15080d] hover:brightness-105"
            >
              <Plus className="h-4 w-4" />
              New Booking / Walk-In
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Appointments</div>
          <div className="mt-1 text-2xl font-bold text-white">{kpis.total}</div>
        </div>
        <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-400">Checked-In / Waiting</div>
          <div className="mt-1 text-2xl font-bold text-amber-300">{kpis.waiting}</div>
        </div>
        <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">In Treatment</div>
          <div className="mt-1 text-2xl font-bold text-emerald-300">{kpis.inProgress}</div>
        </div>
        <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-teal-400">Completed</div>
          <div className="mt-1 text-2xl font-bold text-teal-300">{kpis.completed}</div>
        </div>
      </div>

      {/* Unassigned Therapist Alert Strip */}
      {unassignedAppointments.length > 0 && (
        <div className="flex flex-col gap-3 rounded-2xl border border-amber-400/35 bg-amber-500/[0.09] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5 sm:items-center">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-amber-400/35 bg-amber-500/20 text-amber-300 sm:mt-0">
              <UserCheck className="h-4 w-4" />
            </span>
            <div>
              <div className="text-xs font-bold text-amber-200">
                {unassignedAppointments.length} appointment{unassignedAppointments.length === 1 ? '' : 's'} awaiting therapist assignment
              </div>
              <p className="text-[11px] text-amber-100/75">
                {isAdminShell
                  ? 'Reception / Cashier should assign a specialist before check-in.'
                  : 'Assign a specialist now so bookings do not stay unassigned before check-in.'}
              </p>
            </div>
          </div>
          {!isAdminShell && (
            <button
              type="button"
              onClick={() => setActiveAppointment(unassignedAppointments[0])}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-300"
            >
              <UserCheck className="h-3.5 w-3.5" />
              Assign Next ({unassignedAppointments[0].customerName})
            </button>
          )}
        </div>
      )}

      {/* Department Filter Strip */}
      {(calendarDeptTabs.length > 0 || hiddenCancelledCount > 0) && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-white/[0.07] bg-[#0c1624]/80 p-2.5">
          <button
            type="button"
            onClick={() => setCalendarDeptFilter('ALL')}
            className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
              calendarDeptFilter === 'ALL'
                ? 'border-[#d894a3]/50 bg-[#d894a3]/20 text-[#f0c0ca]'
                : 'border-white/[0.08] bg-[#08111e] text-slate-400 hover:text-white'
            }`}
          >
            All Services ({visibleSourceAppointments.length})
          </button>
          {calendarDeptTabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setCalendarDeptFilter(tab.key)}
              className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                calendarDeptFilter === tab.key
                  ? 'border-[#d894a3]/50 bg-[#d894a3]/20 text-[#f0c0ca]'
                  : 'border-white/[0.08] bg-[#08111e] text-slate-400 hover:text-white'
              }`}
            >
              {tab.label} ({tab.appointmentCount})
            </button>
          ))}
          {hiddenCancelledCount > 0 && (
            <button
              type="button"
              onClick={() => setShowCancelled((prev) => !prev)}
              className={`ml-auto rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                showCancelled
                  ? 'border-rose-400/50 bg-rose-500/20 text-rose-200'
                  : 'border-white/[0.08] bg-[#08111e] text-slate-400 hover:border-rose-400/35 hover:text-rose-200'
              }`}
            >
              {showCancelled ? 'Hide' : 'Show'} Cancelled / No-Show ({hiddenCancelledCount})
            </button>
          )}
        </div>
      )}

      {/* Main Schedule Body */}
      {loading && !snapshot ? (
        <SpaContentSkeleton variant="calendar" />
      ) : viewMode === 'LIST' ? (
        <div className="overflow-x-auto rounded-2xl border border-white/[0.07] bg-[#0c1624]">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="border-b border-white/[0.07] bg-[#08111e]/75 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Department &amp; Services</th>
                <th className="px-4 py-3">Specialist &amp; Station</th>
                <th className="px-4 py-3">Status &amp; Payment</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {appointments.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-slate-500">
                    {calendarDeptFilter === 'ALL'
                      ? `No appointments scheduled for ${dateStr}. Click “New Booking / Walk-In” to book a slot.`
                      : `No ${deptLabel(calendarDeptFilter)} appointments scheduled for ${dateStr}.`}
                  </td>
                </tr>
              ) : (
                appointments.map((app) => {
                  const firstItem = app.items[0];
                  const depts = Array.from(new Set(app.items.map((it) => itemDeptKey(it, app))));
                  const hasConsultation = depts.includes('CONSULTATION') || Boolean(app.consultationRoom);
                  const staffNames = (firstItem?.therapists ?? [])
                    .map((t) => t.therapist?.displayName)
                    .filter(Boolean) as string[];
                  const displayStaff = staffNames.length > 0 ? staffNames.join(', ') : firstItem?.therapist?.displayName || 'Unassigned';
                  const paymentState = app.posOrder?.paymentStatus || (app.posOrder?.status === 'PAID' || app.posOrder?.status === 'COMPLETED' ? 'PAID' : null);
                  const isPaid = paymentState === 'PAID';
                  return (
                    <tr
                      key={app.id}
                      onClick={() => setActiveAppointment(app)}
                      className="cursor-pointer hover:bg-white/[0.03]"
                    >
                      <td className="px-4 py-3 font-medium text-white">
                        {formatTimeShort(app.scheduledStart)} – {formatTimeShort(app.scheduledEnd)}
                        {app.deliveryMode && app.deliveryMode !== 'IN_SPA' && (
                          <div className="mt-1 text-[10px] font-semibold text-amber-300">
                            {SPA_DELIVERY_MODE_LABELS[app.deliveryMode as SpaDeliveryMode]?.split(' /')[0] || app.deliveryMode}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-white">{app.customerName}</div>
                        <div className="text-[11px] text-slate-400">
                          {app.customerType === 'HOTEL_GUEST'
                            ? `Hotel Guest • Room ${app.roomNumberSnapshot || app.roomNumber || 'N/A'}`
                            : app.customerPhone || 'Walk-In / External'}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-200">
                        <div className="mb-1 flex flex-wrap gap-1">
                          {depts.map((d) => (
                            <span
                              key={d}
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${
                                d === 'CONSULTATION'
                                  ? 'border-sky-400/35 bg-sky-500/15 text-sky-200'
                                  : 'border-[#d894a3]/30 bg-[#d894a3]/10 text-[#f0c0ca]'
                              }`}
                            >
                              {d === 'CONSULTATION' && <Video className="h-2.5 w-2.5" />}
                              {deptLabel(d)}
                            </span>
                          ))}
                        </div>
                        <div>{app.items.map((i) => spaAppointmentItemDisplayName(i)).join(', ')}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-300">
                        {!firstItem?.therapistId && !(firstItem?.therapists?.length) && !['COMPLETED', 'CANCELLED', 'NO_SHOW'].includes(app.status) ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                            <UserCheck className="h-3 w-3" /> Unassigned
                          </span>
                        ) : (
                          <div>{displayStaff}</div>
                        )}
                        <div className="text-[11px] text-slate-400">
                          {hasConsultation && !firstItem?.room?.name && !firstItem?.resourceId
                            ? `Virtual (${app.consultationRoom?.channel || 'Room pending'})`
                            : firstItem?.resourceId
                              ? resourceNameById.get(firstItem.resourceId) || firstItem?.room?.name || 'Station TBA'
                              : firstItem?.room?.name || (app.deliveryMode && app.deliveryMode !== 'IN_SPA' ? 'Off-Site' : 'No room')}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col items-start gap-1">
                          <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusBadgeClass(app.status)}`}>
                            {app.status}
                          </span>
                          <span
                            className={`text-[10px] font-semibold ${
                              isPaid ? 'text-emerald-300' : app.posOrderId ? 'text-amber-300' : 'text-slate-400'
                            }`}
                          >
                            {isPaid
                              ? 'Paid in POS'
                              : app.posOrderId
                                ? `POS: ${paymentState || app.posOrder?.status || 'Open'}`
                                : 'Unpaid'}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
                          {app.consultationRoom?.id && (
                            <Link
                              href={isAdminShell ? `/spa/consultations/${encodeURIComponent(app.consultationRoom.id)}/room` : consultationsHref}
                              className="inline-flex items-center gap-1 rounded-lg border border-sky-400/35 bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/25"
                            >
                              <Video className="h-3 w-3" />
                              Room
                            </Link>
                          )}
                          {!isAdminShell && (app.status === 'BOOKED' || app.status === 'CONFIRMED') && (
                            <button
                              type="button"
                              onClick={() => void handleAppointmentAction(app.id, 'CHECK_IN')}
                              className="rounded-lg bg-amber-500/20 px-2.5 py-1 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/30"
                            >
                              Check In
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              void printSpaAppointmentSlip(app as any, {
                                isDesktopMode: isDesktop,
                                branchName: snapshot?.locations?.find((l) => l.id === selectedLocationId)?.name ?? null,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-white/[0.1]"
                            title="Print Booking Slip"
                          >
                            <Printer className="h-3 w-3" />
                            Slip
                          </button>
                          {showPosHandoff && (
                            <Link
                              href={`/spa-pos/register?appointmentId=${encodeURIComponent(app.id)}`}
                              className="rounded-lg border border-teal-500/40 bg-teal-500/15 px-2.5 py-1 text-[11px] font-semibold text-teal-300 hover:bg-teal-500/25"
                            >
                              {isPaid ? 'View POS' : 'Checkout POS'}
                            </Link>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="space-y-3">
          {(() => {
            const busyColumns = columns.filter((c) => c.items.length > 0);
            return (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {busyColumns.length === 0 ? (
                  <div className="col-span-full space-y-2 rounded-2xl border border-dashed border-white/[0.11] bg-[#0c1624]/60 p-10 text-center">
                    <p className="text-sm font-semibold text-white">No appointments scheduled</p>
                    <p className="text-xs text-slate-400">
                      {columns.length === 0
                        ? isAdminShell
                          ? 'Set up your branch services, specialists, and rooms before scheduling appointments.'
                          : 'No appointments or resources are synced for this branch yet.'
                        : 'There are no bookings matching this date and filter.'}
                    </p>
                    {columns.length === 0 && isAdminShell && (
                      <div className="flex flex-wrap items-center justify-center gap-2 pt-2 text-xs">
                        <Link href="/spa/services" className="rounded-xl border border-white/[0.11] bg-[#0c1624] px-3 py-1.5 font-semibold text-[#f0c0ca] hover:bg-white/[0.07]">
                          Manage Services
                        </Link>
                        <Link href="/spa/therapists" className="rounded-xl border border-white/[0.11] bg-[#0c1624] px-3 py-1.5 font-semibold text-teal-300 hover:bg-white/[0.07]">
                          Manage Specialists
                        </Link>
                        <Link href="/spa/rooms" className="rounded-xl border border-white/[0.11] bg-[#0c1624] px-3 py-1.5 font-semibold text-slate-200 hover:bg-white/[0.07]">
                          Rooms &amp; Stations
                        </Link>
                      </div>
                    )}
                  </div>
                ) : (
                  busyColumns.map((col) => (
              <div key={col.id} className="flex flex-col rounded-2xl border border-white/[0.07] bg-[#0c1624]">
                <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-white">{col.title}</div>
                    <div className="truncate text-[11px] text-slate-400">{col.subtitle}</div>
                  </div>
                  {col.kind !== 'VIRTUAL' && (
                    <button
                      type="button"
                      onClick={() =>
                        openNewBookingDrawer(
                          col.kind === 'ROOM'
                            ? { roomId: col.id }
                            : col.kind === 'RESOURCE'
                              ? { resourceId: col.id }
                              : col.kind === 'THERAPIST'
                                ? { therapistId: col.id }
                                : undefined,
                        )
                      }
                      className="shrink-0 rounded-lg border border-white/[0.11] bg-[#08111e] px-2.5 py-1 text-[11px] font-medium text-teal-300 hover:bg-white/[0.07]"
                    >
                      + Book
                    </button>
                  )}
                </div>

                <div className="flex-1 space-y-2.5 p-3">
                  {col.items.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-white/[0.06] py-8 text-center text-xs text-slate-500">
                      Open all day
                    </div>
                  ) : (
                    col.items.map((app) => {
                      const activeItem =
                        app.items.find((it) => {
                          if (col.kind === 'ROOM') return it.roomId === col.id;
                          if (col.kind === 'RESOURCE') return it.resourceId === col.id;
                          if (col.kind === 'THERAPIST') {
                            return it.therapistId === col.id || it.therapists?.some((t) => t.therapistId === col.id);
                          }
                          return false;
                        }) ?? app.items[0];
                      const activeDept = activeItem ? itemDeptKey(activeItem, app) : 'SPA';
                      const isConsult = activeDept === 'CONSULTATION' || Boolean(app.consultationRoom);
                      const sess = activeItem?.session;
                      const elapsed = computeSessionElapsedSeconds(sess, nowMs);
                      const staffNames = (activeItem?.therapists ?? [])
                        .map((t) => t.therapist?.displayName)
                        .filter(Boolean) as string[];
                      const displayStaff = staffNames.length > 0 ? staffNames.join(', ') : activeItem?.therapist?.displayName || 'Unassigned';
                      const locationLabel = isConsult && !activeItem?.room?.name && !activeItem?.resourceId
                        ? `Virtual (${app.consultationRoom?.channel || 'Consult'})`
                        : (activeItem?.resourceId ? resourceNameById.get(activeItem.resourceId) : null) ||
                          activeItem?.room?.name ||
                          (app.deliveryMode && app.deliveryMode !== 'IN_SPA' ? 'Off-Site' : 'No room');
                      return (
                        <div
                          key={`${col.id}-${app.id}`}
                          onClick={() => setActiveAppointment(app)}
                          className="cursor-pointer rounded-xl border border-white/[0.07] bg-[#08111e]/85 p-3 transition hover:border-teal-500/40"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="truncate text-xs font-bold text-white">{app.customerName}</div>
                              <div className="mt-0.5 text-[11px] text-slate-400">
                                {formatTimeShort(activeItem?.scheduledStart)} – {formatTimeShort(activeItem?.scheduledEnd)}
                                {app.customerType === 'HOTEL_GUEST' && (app.roomNumberSnapshot || app.roomNumber)
                                  ? ` • Hotel Rm ${app.roomNumberSnapshot || app.roomNumber}`
                                  : ''}
                              </div>
                            </div>
                            <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass(app.status)}`}>
                              {app.status}
                            </span>
                          </div>

                          <div className="mt-1.5 flex flex-wrap gap-1">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold uppercase ${
                                isConsult
                                  ? 'border-sky-400/35 bg-sky-500/15 text-sky-200'
                                  : 'border-[#d894a3]/30 bg-[#d894a3]/10 text-[#f0c0ca]'
                              }`}
                            >
                              {isConsult && <Video className="h-2.5 w-2.5" />}
                              {deptLabel(activeDept)}
                            </span>
                            {app.deliveryMode && app.deliveryMode !== 'IN_SPA' && (
                              <span className="rounded-full border border-amber-400/30 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-amber-200">
                                {SPA_DELIVERY_MODE_LABELS[app.deliveryMode as SpaDeliveryMode]?.split(' /')[0] || app.deliveryMode}
                              </span>
                            )}
                          </div>

                          <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
                            <span className="truncate font-medium text-teal-300">
                              {activeItem ? spaAppointmentItemDisplayName(activeItem) : 'Treatment'}
                            </span>
                            <span className="shrink-0 text-slate-400">
                              {col.kind === 'ROOM' || col.kind === 'RESOURCE' ? displayStaff : locationLabel}
                            </span>
                          </div>

                          {sess && (sess.status === 'IN_PROGRESS' || sess.status === 'PAUSED') && (
                            <div className="mt-2 flex items-center gap-1.5 text-[11px] font-semibold text-emerald-300">
                              <Clock className="h-3 w-3" />
                              {formatDurationClock(elapsed)} elapsed ({sess.status})
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            ))
          )}
              </div>
            );
          })()}
        </div>
      )}

      {/* New Appointment Booking Drawer */}
      {bookingOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm">
          <div className="flex h-full w-full max-w-xl flex-col border-l border-white/[0.07] bg-[#08111e]">
            <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-white">New Spa Appointment / Walk-In</h2>
                <p className="text-xs text-slate-400">
                  {snapshot?.operatingMode === 'HOTEL_INTEGRATED'
                    ? 'Supports in-house Hotel Guests (room charge) and External Walk-Ins.'
                    : 'Standalone Spa customer booking & therapist/room allocation.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBookingOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.07] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateAppointment(e)} className="flex-1 space-y-5 overflow-y-auto p-4 text-xs sm:p-5">
              {/* Source & Customer Type */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-slate-300">Booking Source</label>
                  <SpaSelect
                    size="sm"
                    value={source}
                    onValueChange={(val) => setSource(val as 'WALK_IN' | 'PHONE' | 'FRONT_DESK')}
                    searchable={false}
                    aria-label="Booking source"
                    options={[
                      { value: 'WALK_IN', label: 'Walk-In', icon: UserPlus },
                      { value: 'PHONE', label: 'Phone Reservation', icon: Bell },
                      { value: 'FRONT_DESK', label: 'Front Desk Referral', icon: Building2 },
                    ]}
                  />
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-slate-300">Customer Type</label>
                  <div className="flex rounded-xl border border-white/[0.07] bg-[#0c1624] p-1">
                    <button
                      type="button"
                      onClick={() => {
                        setCustomerType('EXTERNAL');
                        setSelectedReservationId(null);
                        setRoomNumber('');
                      }}
                      className={`flex-1 rounded-lg py-1.5 font-semibold ${
                        customerType === 'EXTERNAL' ? 'bg-teal-500/20 text-teal-300' : 'text-slate-400'
                      }`}
                    >
                      External / Walk-In
                    </button>
                    {snapshot?.operatingMode === 'HOTEL_INTEGRATED' && (
                      <button
                        type="button"
                        onClick={() => setCustomerType('HOTEL_GUEST')}
                        className={`flex-1 rounded-lg py-1.5 font-semibold ${
                          customerType === 'HOTEL_GUEST' ? 'bg-teal-500/20 text-teal-300' : 'text-slate-400'
                        }`}
                      >
                        Hotel Guest
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Customer Lookup */}
              <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#0c1624]/90 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-200">
                    {customerType === 'HOTEL_GUEST' ? 'Find Checked-In Hotel Guest (by Room # or Name)' : 'Find or Register Spa Customer'}
                  </span>
                  {customerType === 'EXTERNAL' && (
                    <button
                      type="button"
                      onClick={() => setShowNewCustomerInline((v) => !v)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-300 hover:text-teal-200"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      {showNewCustomerInline ? 'Close' : 'Quick Register'}
                    </button>
                  )}
                </div>

                <div className="relative">
                  <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-500" />
                  <input
                    type="text"
                    value={customerQuery}
                    onChange={(e) => setCustomerQuery(e.target.value)}
                    placeholder={customerType === 'HOTEL_GUEST' ? 'Type room number (e.g. 204) or guest name…' : 'Search name, phone, or email…'}
                    className="w-full rounded-xl border border-white/[0.07] bg-[#08111e] py-2 pl-9 pr-3 text-slate-100 placeholder:text-slate-500"
                  />
                </div>

                {customerType === 'HOTEL_GUEST' && inHouseMatches.length > 0 && (
                  <div className="max-h-32 space-y-1 overflow-y-auto">
                    {inHouseMatches.map((g) => (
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
                        className="flex w-full items-center justify-between rounded-xl border border-white/[0.07] bg-[#08111e] px-3 py-2 text-left hover:border-teal-500/40"
                      >
                        <div>
                          <div className="font-semibold text-white">{g.customerName}</div>
                          <div className="text-[11px] text-slate-400">{g.customerPhone || 'In-house stay'}</div>
                        </div>
                        <span className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/20 px-2 py-0.5 text-[11px] font-semibold text-indigo-300">
                          <Building2 className="h-3 w-3" /> Room {g.roomNumber}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {customerType === 'EXTERNAL' && customerMatches.length > 0 && (
                  <div className="max-h-32 space-y-1 overflow-y-auto">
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
                        }}
                        className="flex w-full items-center justify-between rounded-xl border border-white/[0.07] bg-[#08111e] px-3 py-2 text-left hover:border-teal-500/40"
                      >
                        <span className="font-medium text-white">
                          {c.firstName} {c.lastName}
                        </span>
                        <span className="text-[11px] text-slate-400">{c.phone || c.email || 'Profile'}</span>
                      </button>
                    ))}
                  </div>
                )}

                {showNewCustomerInline && (
                  <div className="grid grid-cols-1 gap-2 rounded-xl border border-teal-500/30 bg-[#08111e] p-2.5 sm:grid-cols-3">
                    <input
                      type="text"
                      placeholder="First name *"
                      value={newFirstName}
                      onChange={(e) => setNewFirstName(e.target.value)}
                      className="rounded-lg border border-white/[0.07] bg-[#0c1624] px-2.5 py-1.5 text-slate-100"
                    />
                    <input
                      type="text"
                      placeholder="Last name"
                      value={newLastName}
                      onChange={(e) => setNewLastName(e.target.value)}
                      className="rounded-lg border border-white/[0.07] bg-[#0c1624] px-2.5 py-1.5 text-slate-100"
                    />
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        placeholder="Phone"
                        value={newPhone}
                        onChange={(e) => setNewPhone(e.target.value)}
                        className="w-full min-w-0 rounded-lg border border-white/[0.07] bg-[#0c1624] px-2 py-1.5 text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={(e) => void handleQuickRegisterCustomer(e)}
                        className="shrink-0 rounded-lg bg-teal-500 px-3 font-semibold text-slate-950 hover:bg-teal-400"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">Customer Name *</label>
                    <input
                      type="text"
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="e.g. Amaka Okafor"
                      className="w-full rounded-xl border border-white/[0.07] bg-[#08111e] px-3 py-2 text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">
                      {customerType === 'HOTEL_GUEST' ? 'Hotel Room Number' : 'Phone'}
                    </label>
                    {customerType === 'HOTEL_GUEST' ? (
                      <input
                        type="text"
                        value={roomNumber}
                        onChange={(e) => setRoomNumber(e.target.value)}
                        placeholder="e.g. 204"
                        className="w-full rounded-xl border border-white/[0.07] bg-[#08111e] px-3 py-2 text-slate-100"
                      />
                    ) : (
                      <input
                        type="text"
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="+234…"
                        className="w-full rounded-xl border border-white/[0.07] bg-[#08111e] px-3 py-2 text-slate-100"
                      />
                    )}
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">
                    Email (optional — for reminders, receipts &amp; virtual consultation links)
                  </label>
                  <input
                    type="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="guest@example.com"
                    className="w-full rounded-xl border border-white/[0.07] bg-[#08111e] px-3 py-2 text-slate-100"
                  />
                </div>
              </div>

              {/* Delivery Mode & Off-Site Callout */}
              <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#0c1624]/90 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-200">Service Delivery Mode</span>
                  {estimatedBookingBreakdown.deliveryFee > 0 && (
                    <span className="rounded-lg bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-200">
                      Callout Fee: +{formatNaira(estimatedBookingBreakdown.deliveryFee)}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {(['IN_SPA', 'HOTEL_ROOM', 'HOME_SERVICE', 'OFFICE_SERVICE'] as SpaDeliveryMode[]).map((mode) => {
                    const supported = primaryService?.supportedDeliveryModes?.length
                      ? primaryService.supportedDeliveryModes.includes(mode)
                      : true;
                    const modeFee = resolveDeliverySurcharge({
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
                        className={`rounded-xl border px-2.5 py-2 text-left text-[11px] transition disabled:opacity-40 ${
                          deliveryMode === mode
                            ? 'border-teal-400 bg-teal-500/20 text-white'
                            : 'border-white/[0.07] bg-[#08111e] text-slate-300 hover:border-white/[0.11]'
                        }`}
                      >
                        <div className="font-semibold">{SPA_DELIVERY_MODE_LABELS[mode].split(' /')[0]}</div>
                        <div className="text-[10px] text-teal-300 mt-0.5">
                          {modeFee > 0 ? `+${formatNaira(modeFee)}` : 'Standard'}
                        </div>
                      </button>
                    );
                  })}
                </div>
                {(deliveryMode === 'HOME_SERVICE' || deliveryMode === 'OFFICE_SERVICE' || deliveryMode === 'HOTEL_ROOM') && (
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">
                      {deliveryMode === 'HOTEL_ROOM' ? 'Hotel Suite / Wing Note' : 'Destination Address & Landmark *'}
                    </label>
                    <input
                      type="text"
                      required={deliveryMode === 'HOME_SERVICE' || deliveryMode === 'OFFICE_SERVICE'}
                      value={deliveryAddress}
                      onChange={(e) => setDeliveryAddress(e.target.value)}
                      placeholder={
                        deliveryMode === 'HOME_SERVICE'
                          ? 'House address, estate gate, landmark...'
                          : deliveryMode === 'OFFICE_SERVICE'
                            ? 'Company name, floor, suite...'
                            : 'Suite or special room access instruction'
                      }
                      className="w-full rounded-xl border border-white/[0.07] bg-[#08111e] px-3 py-2 text-slate-100"
                    />
                  </div>
                )}
              </div>

              {/* Treatment Items & Allocation */}
              <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#0c1624]/90 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-200">Department, Treatments &amp; Allocation</span>
                  {activeServices.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const filteredPool =
                          bookingDeptFilter === 'ALL'
                            ? activeServices
                            : activeServices.filter((s) => serviceDeptKey(s) === bookingDeptFilter);
                        const firstSvc = filteredPool[0] ?? activeServices[0] ?? null;
                        if (!firstSvc) return;
                        setSelectedItems((prev) => [
                          ...prev,
                          {
                            department: serviceDeptKey(firstSvc),
                            spaServiceId: firstSvc.id,
                            variantId: defaultVariantForService(firstSvc),
                            addonIds: [],
                            resourceId: null,
                            therapistId: '',
                            therapistIds: [],
                            roomId: '',
                            equipmentId: '',
                          },
                        ]);
                      }}
                      className="text-[11px] font-semibold text-teal-300 hover:text-teal-200"
                    >
                      + Add Another Treatment
                    </button>
                  )}
                </div>

                {activeServices.length === 0 ? (
                  <div className="space-y-2.5 rounded-xl border border-amber-400/30 bg-amber-500/[0.08] p-4 text-center">
                    <div className="text-xs font-semibold text-amber-200">
                      No active treatments or services found for this branch
                    </div>
                    <p className="text-[11px] leading-relaxed text-slate-300">
                      Add Spa treatments, Salon, Barber, Nails, Beauty, or Consultation services in the catalogue before creating appointments.
                    </p>
                    {isAdminShell && (
                      <Link
                        href="/spa/services"
                        className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-3.5 py-2 text-[11px] font-semibold text-[#15080d] hover:brightness-105"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add Treatments in Catalogue
                      </Link>
                    )}
                  </div>
                ) : (
                  <>
                    {/* Department quick-filter pills */}
                    {departmentOptions.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => setBookingDeptFilter('ALL')}
                          className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold transition ${
                            bookingDeptFilter === 'ALL'
                              ? 'border-[#d894a3]/50 bg-[#d894a3]/20 text-[#f0c0ca]'
                              : 'border-white/[0.08] bg-[#08111e] text-slate-400 hover:text-white'
                          }`}
                        >
                          All ({activeServices.length})
                        </button>
                        {departmentOptions.map((dept) => (
                          <button
                            key={dept.key}
                            type="button"
                            onClick={() => {
                              setBookingDeptFilter(dept.key);
                              const firstInDept = activeServices.find((s) => serviceDeptKey(s) === dept.key);
                              if (firstInDept && selectedItems.length === 1 && serviceDeptKey(activeServices.find((s) => s.id === selectedItems[0]?.spaServiceId) ?? firstInDept) !== dept.key) {
                                setSelectedItems((prev) =>
                                  prev.map((row, i) =>
                                    i === 0
                                      ? {
                                          ...row,
                                          department: dept.key,
                                          spaServiceId: firstInDept.id,
                                          variantId: defaultVariantForService(firstInDept),
                                          addonIds: [],
                                          resourceId: null,
                                        }
                                      : row,
                                  ),
                                );
                              }
                            }}
                            className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold transition ${
                              bookingDeptFilter === dept.key
                                ? 'border-[#d894a3]/50 bg-[#d894a3]/20 text-[#f0c0ca]'
                                : 'border-white/[0.08] bg-[#08111e] text-slate-400 hover:text-white'
                            }`}
                          >
                            {dept.label} ({dept.count})
                          </button>
                        ))}
                      </div>
                    )}

                    {selectedItems.map((item, idx) => {
                      const rowService = activeServices.find((s) => s.id === item.spaServiceId) ?? null;
                      const rowDept =
                        item.department && item.department !== 'ALL'
                          ? item.department
                          : bookingDeptFilter !== 'ALL'
                            ? bookingDeptFilter
                            : rowService
                              ? serviceDeptKey(rowService)
                              : 'ALL';
                      const rowServiceOptions =
                        rowDept === 'ALL'
                          ? activeServices
                          : activeServices.filter((s) => serviceDeptKey(s) === rowDept);
                      const rowRequirements = rowService && deliveryMode === 'IN_SPA'
                        ? selectSpaResourceRequirements(rowService.resourceRequirements ?? [], {
                            variantId: item.variantId !== undefined ? item.variantId : defaultVariantForService(rowService),
                            addonIds: item.addonIds ?? [],
                          })
                        : [];
                      const primaryRequirement = rowRequirements[0] ?? null;
                      const compatibleResources = (snapshot?.resources ?? []).filter((res) => {
                        if (!primaryRequirement) return false;
                        if (res.isActive === false || res.status === 'MAINTENANCE') return false;
                        if (primaryRequirement.resourceId) return res.id === primaryRequirement.resourceId;
                        return primaryRequirement.allowFallback ? true : res.kind === primaryRequirement.resourceKind;
                      });
                      const minTherapists = Math.max(1, Number(rowService?.requiredTherapists ?? 1));
                      const currentIds = item.therapistIds?.length
                        ? item.therapistIds
                        : item.therapistId
                          ? [item.therapistId]
                          : [''];
                      const slotsNeeded = Math.max(minTherapists, currentIds.length);
                      const paddedIds = Array.from({ length: slotsNeeded }, (_, sIdx) => currentIds[sIdx] ?? '');

                      const setRowTherapistAt = (slotIdx: number, tid: string) => {
                        const next = [...paddedIds];
                        next[slotIdx] = tid;
                        const compact = next.filter(Boolean);
                        setSelectedItems((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, therapistId: compact[0] || '', therapistIds: next } : row,
                          ),
                        );
                      };

                      return (
                        <div key={idx} className="space-y-2.5 rounded-xl border border-white/[0.07] bg-[#08111e] p-3">
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <div>
                              <label className="mb-1 block text-[10px] uppercase text-slate-400">Department</label>
                              <SpaSelect
                                size="sm"
                                value={rowDept}
                                aria-label="Service department"
                                searchable={departmentOptions.length >= 6}
                                onValueChange={(nextDept) => {
                                  const pool =
                                    nextDept === 'ALL'
                                      ? activeServices
                                      : activeServices.filter((s) => serviceDeptKey(s) === nextDept);
                                  const nextSvc = pool[0] ?? null;
                                  setSelectedItems((prev) =>
                                    prev.map((row, i) =>
                                      i === idx
                                        ? {
                                            ...row,
                                            department: nextDept,
                                            spaServiceId: nextSvc?.id || '',
                                            variantId: defaultVariantForService(nextSvc),
                                            addonIds: [],
                                            resourceId: null,
                                          }
                                        : row,
                                    ),
                                  );
                                }}
                                options={[
                                  { value: 'ALL', label: `All Departments (${activeServices.length})` },
                                  ...departmentOptions.map((dept) => ({
                                    value: dept.key,
                                    label: dept.label,
                                    badge: String(dept.count),
                                  })),
                                ]}
                              />
                            </div>
                            <div className="flex items-end gap-1.5">
                              <div className="min-w-0 flex-1">
                                <label className="mb-1 block text-[10px] uppercase text-slate-400">Treatment / Service</label>
                                <SpaSelect
                                  size="sm"
                                  value={item.spaServiceId}
                                  aria-label="Treatment or service"
                                  searchPlaceholder="Search treatment…"
                                  onValueChange={(nextServiceId) => {
                                    const nextSvc = activeServices.find((s) => s.id === nextServiceId) ?? null;
                                    setSelectedItems((prev) =>
                                      prev.map((row, i) =>
                                        i === idx
                                          ? {
                                              ...row,
                                              department: nextSvc ? serviceDeptKey(nextSvc) : row.department,
                                              spaServiceId: nextServiceId,
                                              variantId: defaultVariantForService(nextSvc),
                                              addonIds: [],
                                              resourceId: null,
                                            }
                                          : row,
                                      ),
                                    );
                                  }}
                                  options={rowServiceOptions.map((svc) => ({
                                    value: svc.id,
                                    label: svc.name,
                                    description: `${svc.durationMinutes}m · ${formatNaira(svc.price)}${(svc.requiredTherapists ?? 1) > 1 ? ` · ${svc.requiredTherapists} Staff` : ''}`,
                                    badge: `${svc.durationMinutes}m`,
                                  }))}
                                />
                              </div>
                              {selectedItems.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => setSelectedItems((prev) => prev.filter((_, i) => i !== idx))}
                                  className="shrink-0 rounded-lg border border-white/[0.07] p-1.5 text-rose-400 hover:bg-rose-500/10"
                                  aria-label="Remove treatment"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          {rowService?.isConsultation && (
                            <div
                              className={`rounded-lg border px-2.5 py-1.5 text-[10px] ${
                                item.therapistId || (item.therapistIds ?? []).some(Boolean)
                                  ? 'border-sky-400/30 bg-sky-500/10 text-sky-200'
                                  : 'border-amber-400/35 bg-amber-500/10 text-amber-200'
                              }`}
                            >
                              {item.therapistId || (item.therapistIds ?? []).some(Boolean)
                                ? `Virtual Consultation (${rowService.consultationChannels?.join(', ') || 'CHAT'}) — confirming automatically creates a private consultation room link.`
                                : 'Virtual Consultation — assign a Specialist/Consultant below so the private consultation room link is created automatically.'}
                            </div>
                          )}

                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {primaryRequirement ? (
                              <div>
                                <label className="mb-1 block text-[10px] uppercase text-slate-400">
                                  Station ({SPA_RESOURCE_KIND_LABELS[primaryRequirement.resourceKind as SpaResourceKind] || primaryRequirement.resourceKind})
                                </label>
                                <SpaSelect
                                  size="sm"
                                  value={item.resourceId ?? ''}
                                  aria-label="Assign station"
                                  onValueChange={(val) =>
                                    setSelectedItems((prev) =>
                                      prev.map((row, i) => (i === idx ? { ...row, resourceId: val || null } : row)),
                                    )
                                  }
                                  options={[
                                    { value: '', label: 'Auto-assign free station' },
                                    ...compatibleResources.map((res) => ({
                                      value: res.id,
                                      label: res.name,
                                      badge: res.status,
                                      icon: DoorOpen,
                                    })),
                                  ]}
                                />
                              </div>
                            ) : (
                              <div>
                                <label className="mb-1 block text-[10px] uppercase text-slate-400">
                                  {deliveryMode === 'HOME_SERVICE' || deliveryMode === 'OFFICE_SERVICE'
                                    ? 'Treatment Room (Off-Site)'
                                    : 'Treatment Room'}
                                </label>
                                <SpaSelect
                                  size="sm"
                                  disabled={deliveryMode === 'HOME_SERVICE' || deliveryMode === 'OFFICE_SERVICE'}
                                  value={deliveryMode === 'HOME_SERVICE' || deliveryMode === 'OFFICE_SERVICE' ? '' : item.roomId}
                                  aria-label="Treatment room"
                                  onValueChange={(val) =>
                                    setSelectedItems((prev) =>
                                      prev.map((row, i) => (i === idx ? { ...row, roomId: val } : row)),
                                    )
                                  }
                                  options={[
                                    {
                                      value: '',
                                      label:
                                        deliveryMode === 'HOME_SERVICE' || deliveryMode === 'OFFICE_SERVICE'
                                          ? 'Not Required (Off-Site)'
                                          : 'Auto / No Room Selected',
                                    },
                                    ...(snapshot?.rooms ?? []).map((rm) => ({
                                      value: rm.id,
                                      label: rm.name,
                                      badge: rm.status,
                                      icon: DoorOpen,
                                    })),
                                  ]}
                                />
                              </div>
                            )}

                            <div>
                              <label className="mb-1 block text-[10px] uppercase text-slate-400">Equipment (Add-On Fee)</label>
                              <SpaSelect
                                size="sm"
                                value={item.equipmentId || ''}
                                aria-label="Equipment add-on"
                                onValueChange={(val) =>
                                  setSelectedItems((prev) =>
                                    prev.map((row, i) => (i === idx ? { ...row, equipmentId: val } : row)),
                                  )
                                }
                                options={[
                                  { value: '', label: 'None' },
                                  ...(snapshot?.equipment ?? [])
                                    .filter((eq) => eq.isActive !== false && eq.status !== 'MAINTENANCE' && eq.status !== 'RETIRED')
                                    .map((eq) => ({
                                      value: eq.id,
                                      label: eq.name,
                                      description: `${eq.quantity ?? eq.totalUnits ?? 1} unit${(eq.quantity ?? eq.totalUnits ?? 1) === 1 ? '' : 's'}${Number(eq.extraFee ?? 0) > 0 ? ` · +${formatNaira(eq.extraFee)}` : ''}`,
                                      badge: Number(eq.extraFee ?? 0) > 0 ? `+${formatNaira(eq.extraFee)}` : undefined,
                                    })),
                                ]}
                              />
                            </div>
                          </div>

                          {(() => {
                            const variants = (rowService?.variants ?? []).filter((variant) => variant.isActive !== false);
                            const activeVariantId = item.variantId ?? defaultVariantForService(rowService);
                            const addonLinks = addonLinksForSelection(rowService, activeVariantId);
                            const rowPricing = selectionPricingFor(rowService, activeVariantId, item.addonIds);
                            if (!rowService || (variants.length === 0 && addonLinks.length === 0)) return null;
                            return (
                              <div className="grid grid-cols-1 gap-2 rounded-lg border border-white/[0.06] bg-[#0c1624]/70 p-2 sm:grid-cols-2">
                                {variants.length > 0 && (
                                  <div>
                                    <label className="mb-1 block text-[10px] uppercase text-slate-400">Variant / Length</label>
                                    <SpaSelect
                                      size="sm"
                                      value={activeVariantId ?? ''}
                                      searchable={false}
                                      aria-label="Service variant"
                                      onValueChange={(val) =>
                                        setSelectedItems((prev) =>
                                          prev.map((row, i) =>
                                            i === idx
                                              ? {
                                                  ...row,
                                                  variantId: val || null,
                                                  resourceId: row.resourceId ?? null,
                                                  addonIds: (row.addonIds ?? []).filter((id) =>
                                                    addonLinksForSelection(rowService, val || null).some(
                                                      (link) => link.addonId === id,
                                                    ),
                                                  ),
                                                }
                                              : row,
                                          ),
                                        )
                                      }
                                      options={variants.map((variant) => ({
                                        value: variant.id,
                                        label: variant.name,
                                        description: `${variant.durationMinutes}m · ${formatNaira(resolveSpaVariantUnitPrice(rowService.price, variant.price))}`,
                                        badge: `${variant.durationMinutes}m`,
                                      }))}
                                    />
                                  </div>
                                )}
                                {addonLinks.length > 0 && (
                                  <div>
                                    <label className="mb-1 block text-[10px] uppercase text-slate-400">Add-Ons</label>
                                    <div className="flex flex-wrap gap-1.5">
                                      {addonLinks.map((link) => {
                                        const checked = (item.addonIds ?? []).includes(link.addonId);
                                        return (
                                          <label
                                            key={link.id}
                                            className={`inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-[10px] ${
                                              checked
                                                ? 'border-teal-500/40 bg-teal-500/10 text-teal-200'
                                                : 'border-white/[0.07] bg-[#0c1624] text-slate-300'
                                            }`}
                                          >
                                            <input
                                              type="checkbox"
                                              checked={checked}
                                              onChange={() =>
                                                setSelectedItems((prev) =>
                                                  prev.map((row, i) => {
                                                    if (i !== idx) return row;
                                                    const current = row.addonIds ?? [];
                                                    const nextIds = checked
                                                      ? current.filter((id) => id !== link.addonId)
                                                      : [...current, link.addonId];
                                                    return { ...row, addonIds: nextIds };
                                                  }),
                                                )
                                              }
                                            />
                                            {link.addon.name} (+{formatNaira(link.addon.price)})
                                          </label>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}
                                {rowPricing && (
                                  <div className="text-[10px] text-slate-400 sm:col-span-2">
                                    Duration: {rowPricing.durationMinutes} min · Price: {formatNaira(rowPricing.unitPrice)}
                                    {rowPricing.addonsTotal > 0 ? ` (base ${formatNaira(rowPricing.basePrice)} + add-ons ${formatNaira(rowPricing.addonsTotal)})` : ''}
                                  </div>
                                )}
                              </div>
                            );
                          })()}

                          <div className="space-y-1.5 border-t border-white/[0.06] pt-2">
                            <div className="flex flex-wrap items-center justify-between gap-1">
                              <span className="text-[10px] uppercase text-slate-400">
                                Assigned Practitioners ({minTherapists} required)
                              </span>
                              {slotsNeeded < 3 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSelectedItems((prev) =>
                                      prev.map((row, i) =>
                                        i === idx ? { ...row, therapistIds: [...paddedIds, ''] } : row,
                                      ),
                                    )
                                  }
                                  className="text-[10px] font-semibold text-teal-300 hover:text-teal-200"
                                >
                                  + Add Co-Therapist
                                </button>
                              )}
                            </div>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                              {paddedIds.map((tid, tIdx) => (
                                <SpaSelect
                                  key={tIdx}
                                  size="sm"
                                  value={tid}
                                  aria-label={tIdx === 0 ? 'Primary therapist' : `Co-therapist ${tIdx + 1}`}
                                  placeholder={tIdx === 0 ? 'Primary Therapist / Specialist' : `Co-Therapist #${tIdx + 1}`}
                                  onValueChange={(val) => setRowTherapistAt(tIdx, val)}
                                  options={[
                                    {
                                      value: '',
                                      label: tIdx === 0 ? 'Primary Therapist / Specialist' : `Co-Therapist #${tIdx + 1}`,
                                    },
                                    ...(snapshot?.therapists ?? [])
                                      .filter((th) => th.isActive !== false)
                                      .map((th) => ({
                                        value: th.id,
                                        label: th.displayName,
                                        description: th.specialties?.[0] || undefined,
                                        icon: UserCheck,
                                      })),
                                  ]}
                                />
                              ))}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-[#08111e] px-3 py-2 text-[11px]">
                  <span className="text-slate-400">
                    Treatments {formatNaira(estimatedBookingBreakdown.treatmentsTotal)}
                    {estimatedBookingBreakdown.equipmentTotal > 0 ? ` + Equipment ${formatNaira(estimatedBookingBreakdown.equipmentTotal)}` : ''}
                    {estimatedBookingBreakdown.deliveryFee > 0 ? ` + Delivery ${formatNaira(estimatedBookingBreakdown.deliveryFee)}` : ''}
                  </span>
                  <span className="font-bold text-teal-300 tabular-nums">
                    Estimated Total: {formatNaira(estimatedBookingBreakdown.grandTotal)}
                  </span>
                </div>

                {/* Intelligent Slot Suggestions */}
                {slotSuggestions.length > 0 && (
                  <div className="space-y-2 pt-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-teal-300">
                        <Sparkles className="h-3.5 w-3.5" />
                        Ranked Conflict-Free Slots for {bookingDate}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const best = slotSuggestions[0];
                          const d = new Date(best.startIso);
                          const matchedIds = best.therapistIds?.length ? best.therapistIds : best.therapistId ? [best.therapistId] : [];
                          setStartTimeHm(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
                          setSelectedItems((prev) =>
                            prev.map((row, idx) =>
                              idx === 0
                                ? { ...row, therapistId: best.therapistId, therapistIds: matchedIds, roomId: best.roomId, resourceId: best.resourceId ?? null }
                                : row,
                            ),
                          );
                          toast.success(`Auto-assigned ${best.therapistName} + ${best.roomName} at ${best.label}`);
                        }}
                        className="rounded-lg bg-teal-500/20 px-2.5 py-1 text-[10px] font-bold text-teal-200 hover:bg-teal-500/30"
                      >
                        Auto-Assign Best Match
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {slotSuggestions.map((sug, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => {
                            const d = new Date(sug.startIso);
                            const matchedIds = sug.therapistIds?.length ? sug.therapistIds : sug.therapistId ? [sug.therapistId] : [];
                            setStartTimeHm(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
                            setSelectedItems((prev) =>
                              prev.map((row, idx) =>
                                idx === 0
                                  ? { ...row, therapistId: sug.therapistId, therapistIds: matchedIds, roomId: sug.roomId, resourceId: sug.resourceId ?? null }
                                  : row,
                              ),
                            );
                          }}
                          className="rounded-xl border border-teal-500/30 bg-teal-500/10 px-2.5 py-2 text-left text-[11px] text-teal-200 hover:bg-teal-500/20"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-bold text-white">{sug.label} • {sug.therapistName}</span>
                            <span className="text-[10px] text-teal-300">{sug.roomName}</span>
                          </div>
                          <div className="mt-0.5 text-[10px] text-teal-300/80">
                            {sug.matchReasons.slice(0, 2).join(' · ')}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">Appointment Date *</label>
                    <input
                      type="date"
                      required
                      value={bookingDate}
                      onChange={(e) => setBookingDate(e.target.value)}
                      className="w-full rounded-xl border border-white/[0.07] bg-[#08111e] px-3 py-2 text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">Start Time *</label>
                    <input
                      type="time"
                      required
                      value={startTimeHm}
                      onChange={(e) => setStartTimeHm(e.target.value)}
                      className="w-full rounded-xl border border-white/[0.07] bg-[#08111e] px-3 py-2 text-slate-100"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">Special Notes &amp; Preferences</label>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Allergies, pressure preference, oil choice, celebration note…"
                    className="w-full rounded-xl border border-white/[0.07] bg-[#08111e] px-3 py-2 text-slate-100"
                  />
                </div>
              </div>

              {/* Payment & Settlement Plan */}
              <div className="space-y-1.5 rounded-2xl border border-[#d4a853]/25 bg-[#d4a853]/[0.06] p-3.5 text-[11px]">
                <div className="flex items-center gap-1.5 font-semibold text-[#e5c177]">
                  <CreditCard className="h-3.5 w-3.5 shrink-0" />
                  Payment &amp; Settlement Plan
                </div>
                <p className="leading-relaxed text-slate-300">
                  Booking reserves the slot as <strong className="text-white">BOOKED (Unpaid)</strong> with zero duplicate invoices.{' '}
                  {showPosHandoff ? (
                    <>
                      Choose <strong className="text-white">Book Only</strong> to collect payment after the session, or{' '}
                      <strong className="text-white">Book &amp; Pay in POS</strong> to take Cash, Card, Bank Transfer, Split Payment, Membership/Package Credits, Loyalty Points
                      {snapshot?.operatingMode === 'HOTEL_INTEGRATED' ? ', or Hotel Room Folio' : ''} right now.
                    </>
                  ) : (
                    <>
                      Payment is collected separately at the Spa POS cashier terminal (with an open cashier shift) using Cash, Card, Bank Transfer, Split Payment, Membership/Package Credits, or Loyalty Points
                      {snapshot?.operatingMode === 'HOTEL_INTEGRATED' ? ', or Hotel Room Folio' : ''}.
                    </>
                  )}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-white/[0.07] pt-3">
                <button
                  type="button"
                  onClick={() => setBookingOpen(false)}
                  className="rounded-xl border border-white/[0.11] px-4 py-2 font-medium text-slate-300 hover:bg-white/[0.07]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || activeServices.length === 0}
                  onClick={() => setSubmitMode('BOOK_ONLY')}
                  className={
                    showPosHandoff
                      ? 'rounded-xl border border-teal-400/35 bg-teal-500/15 px-4 py-2 font-semibold text-teal-200 hover:bg-teal-500/25 disabled:opacity-50'
                      : 'inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-4 py-2 font-semibold text-[#15080d] hover:brightness-105 disabled:opacity-50'
                  }
                >
                  {submitting && submitMode === 'BOOK_ONLY'
                    ? 'Booking…'
                    : showPosHandoff
                      ? 'Book Only (Pay Later)'
                      : 'Confirm Booking (Unpaid)'}
                </button>
                {showPosHandoff && (
                  <button
                    type="submit"
                    disabled={submitting || activeServices.length === 0}
                    onClick={() => setSubmitMode('BOOK_AND_PAY')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-4 py-2 font-semibold text-[#15080d] hover:brightness-105 disabled:opacity-50"
                  >
                    <CreditCard className="h-3.5 w-3.5" />
                    {submitting && submitMode === 'BOOK_AND_PAY' ? 'Opening POS…' : 'Book & Pay in POS'}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Appointment Detail & Combined Reception+Cashier Handoff Drawer */}
      {activeAppointment && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm">
          <div className="flex h-full w-full max-w-md flex-col border-l border-white/[0.07] bg-[#08111e]">
            <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold text-white">{activeAppointment.customerName}</h2>
                  <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass(activeAppointment.status)}`}>
                    {activeAppointment.status}
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  {formatTimeShort(activeAppointment.scheduledStart)} – {formatTimeShort(activeAppointment.scheduledEnd)}
                  {activeAppointment.appointmentNumber ? ` • ${activeAppointment.appointmentNumber}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveAppointment(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.07] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
              <div className="rounded-xl border border-white/[0.07] bg-[#0c1624] p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] font-semibold uppercase text-slate-400">Customer Details</div>
                  {(() => {
                    const paymentState =
                      activeAppointment.posOrder?.paymentStatus ||
                      (activeAppointment.posOrder?.status === 'PAID' || activeAppointment.posOrder?.status === 'COMPLETED'
                        ? 'PAID'
                        : null);
                    const paid = paymentState === 'PAID';
                    return (
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                          paid
                            ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                            : activeAppointment.posOrderId
                              ? 'border-amber-400/35 bg-amber-500/15 text-amber-200'
                              : 'border-white/[0.12] bg-white/[0.05] text-slate-300'
                        }`}
                      >
                        {paid
                          ? `Paid${activeAppointment.posOrder?.orderNumber ? ` · ${activeAppointment.posOrder.orderNumber}` : ''}`
                          : activeAppointment.posOrderId
                            ? `POS ${paymentState || activeAppointment.posOrder?.status || 'Open'}`
                            : 'Unpaid'}
                      </span>
                    );
                  })()}
                </div>
                <div className="font-medium text-white">
                  {activeAppointment.customerType === 'HOTEL_GUEST'
                    ? `In-House Hotel Guest • Room ${activeAppointment.roomNumberSnapshot || activeAppointment.roomNumber || 'N/A'}`
                    : 'External Walk-In / Standalone Spa Customer'}
                </div>
                {activeAppointment.customerPhone && <div className="text-slate-300">Phone: {activeAppointment.customerPhone}</div>}
                {activeAppointment.customerEmail && <div className="text-slate-300">Email: {activeAppointment.customerEmail}</div>}
                {activeAppointment.deliveryMode && activeAppointment.deliveryMode !== 'IN_SPA' && (
                  <div className="text-amber-200">
                    Delivery: {SPA_DELIVERY_MODE_LABELS[activeAppointment.deliveryMode as SpaDeliveryMode] || activeAppointment.deliveryMode}
                    {activeAppointment.deliveryAddress ? ` — ${activeAppointment.deliveryAddress}` : ''}
                  </div>
                )}
                {activeAppointment.notes && <div className="text-amber-300/90">Notes: {activeAppointment.notes}</div>}
              </div>

              {activeAppointment.consultationRoom?.id && (
                <Link
                  href={isAdminShell ? `/spa/consultations/${encodeURIComponent(activeAppointment.consultationRoom.id)}/room` : consultationsHref}
                  className="flex items-center justify-between rounded-xl border border-sky-400/35 bg-sky-500/10 px-3.5 py-2.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/20"
                >
                  <span className="inline-flex items-center gap-2">
                    <Video className="h-4 w-4" />
                    Open Virtual Consultation Room ({activeAppointment.consultationRoom.channel || 'CHAT'})
                  </span>
                  <span className="text-[10px] uppercase text-sky-300">{activeAppointment.consultationRoom.status || 'SCHEDULED'}</span>
                </Link>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void printSpaAppointmentSlip(activeAppointment as any, {
                      isDesktopMode: isDesktop,
                      branchName: snapshot?.locations?.find((l) => l.id === selectedLocationId)?.name ?? null,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#d4a853]/35 bg-[#d4a853]/12 px-3 py-2 text-xs font-semibold text-[#f0d290] hover:bg-[#d4a853]/20"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print Booking Slip
                </button>
              </div>

              <div className="space-y-2.5">
                <div className="text-[11px] font-semibold uppercase text-slate-400">Booked Treatments &amp; Sessions</div>
                {activeAppointment.items.map((item) => {
                  const sess = item.session;
                  const elapsed = computeSessionElapsedSeconds(sess, nowMs);
                  const itemDept = itemDeptKey(item, activeAppointment);
                  const staffNames = (item.therapists ?? [])
                    .map((t) => t.therapist?.displayName)
                    .filter(Boolean) as string[];
                  const displayStaff = staffNames.length > 0 ? staffNames.join(', ') : item.therapist?.displayName || 'Unassigned';
                  const stationLabel = item.resourceId
                    ? resourceNameById.get(item.resourceId) || item.room?.name || 'Station Assigned'
                    : item.room?.name || (itemDept === 'CONSULTATION' ? 'Virtual Room' : activeAppointment.deliveryMode && activeAppointment.deliveryMode !== 'IN_SPA' ? 'Off-Site' : 'No Room');
                  return (
                    <div key={item.id} className="rounded-xl border border-white/[0.07] bg-[#0c1624] p-3.5 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="mb-1 flex flex-wrap gap-1">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-semibold uppercase ${
                                itemDept === 'CONSULTATION'
                                  ? 'border-sky-400/35 bg-sky-500/15 text-sky-200'
                                  : 'border-[#d894a3]/30 bg-[#d894a3]/10 text-[#f0c0ca]'
                              }`}
                            >
                              {itemDept === 'CONSULTATION' && <Video className="h-2.5 w-2.5" />}
                              {deptLabel(itemDept)}
                            </span>
                          </div>
                          <div className="font-semibold text-white">{spaAppointmentItemDisplayName(item)}</div>
                          <div className="text-[11px] text-slate-400">
                            {formatTimeShort(item.scheduledStart)} – {formatTimeShort(item.scheduledEnd)} • {formatNaira(item.unitPrice ?? item.price)}
                          </div>
                        </div>
                        <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass(sess?.status || item.status)}`}>
                          {sess?.status || item.status}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-300">
                        <span className="inline-flex items-center gap-1">
                          <UserCheck className={`h-3.5 w-3.5 ${!item.therapistId && !(item.therapists?.length) ? 'text-amber-300' : 'text-teal-400'}`} />
                          {displayStaff}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <DoorOpen className="h-3.5 w-3.5 text-teal-400" />
                          {stationLabel}
                        </span>
                        {item.equipment && (
                          <span className="inline-flex items-center gap-1 rounded border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 text-[10px] text-cyan-200">
                            <Sparkles className="h-3 w-3" /> {item.equipment.name}
                          </span>
                        )}
                      </div>
                      {!isAdminShell &&
                        !['COMPLETED', 'CANCELLED', 'NO_SHOW'].includes(activeAppointment.status) &&
                        item.status !== 'CANCELLED' && (
                          <div
                            className={`rounded-xl border p-2.5 space-y-1.5 ${
                              !item.therapistId && !(item.therapists?.length)
                                ? 'border-amber-400/40 bg-amber-500/[0.08]'
                                : 'border-white/[0.08] bg-[#08111e]/80'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`text-[10px] font-bold uppercase tracking-wider ${
                                  !item.therapistId && !(item.therapists?.length)
                                    ? 'text-amber-200'
                                    : 'text-slate-400'
                                }`}
                              >
                                {!item.therapistId && !(item.therapists?.length)
                                  ? 'Action Required · Assign Therapist'
                                  : 'Assigned Therapist'}
                              </span>
                            </div>
                            <SpaSelect
                              size="sm"
                              disabled={actionBusy}
                              value={item.therapistId || ''}
                              placeholder="Choose a therapist / specialist…"
                              aria-label="Assign therapist"
                              searchPlaceholder="Search therapist…"
                              onValueChange={(val) => {
                                if (val && val !== item.therapistId) {
                                  void handleAssignTherapist(activeAppointment.id, item.id, val, item.roomId ?? null);
                                }
                              }}
                              options={(snapshot?.therapists ?? [])
                                .filter((th) => th.isActive !== false)
                                .map((th) => ({
                                  value: th.id,
                                  label: th.displayName,
                                  description: th.specialties?.[0] || undefined,
                                  icon: UserCheck,
                                }))}
                            />
                          </div>
                        )}
                      {item.steps && item.steps.length > 0 && (
                        <div className="space-y-1 rounded-lg border border-white/[0.07] bg-[#08111e]/75 p-2">
                          <div className="text-[10px] font-semibold uppercase text-slate-400">Processing Timeline</div>
                          {item.steps.map((step) => (
                            <div key={step.id} className="flex items-center justify-between gap-2 text-[11px]">
                              <span
                                className={
                                  step.status === 'IN_PROGRESS'
                                    ? 'font-semibold text-emerald-300'
                                    : step.status === 'COMPLETED'
                                      ? 'text-slate-500 line-through'
                                      : 'text-slate-300'
                                }
                              >
                                {step.sequence}. {step.nameSnapshot} ({step.durationMinutes}m)
                              </span>
                              <span className="text-[10px] text-slate-400">
                                {formatTimeShort(step.scheduledStart)}–{formatTimeShort(step.scheduledEnd)} • {step.status}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                      {sess && (
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-2">
                          <span className="font-mono text-xs text-teal-300">
                            {sess.startedAt ? `${formatDurationClock(elapsed)} elapsed` : 'Ready to start'}
                          </span>
                          {!isAdminShell && (
                            <div className="flex gap-1.5">
                              {sess.status === 'READY' && (
                                <button
                                  type="button"
                                  disabled={actionBusy}
                                  onClick={() => void handleSessionAction(sess.id, 'START')}
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-emerald-400"
                                >
                                  <Play className="h-3 w-3" /> Start
                                </button>
                              )}
                              {sess.status === 'IN_PROGRESS' && (
                                <button
                                  type="button"
                                  disabled={actionBusy}
                                  onClick={() => void handleSessionAction(sess.id, 'COMPLETE')}
                                  className="inline-flex items-center gap-1 rounded-lg bg-teal-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-teal-400"
                                >
                                  <CheckCircle2 className="h-3 w-3" /> Complete
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              {(() => {
                const item = activeAppointment.items[0];
                const service = snapshot?.services?.find((s) => s.id === item?.spaServiceId) ?? null;
                const variantId = item?.variantId ?? null;
                const fields = selectSpaFormFieldsForVariant(service?.formFields ?? [], variantId);
                const templates = selectSpaConsentTemplatesForVariant(service?.consentTemplates ?? [], variantId);
                const intakes = activeAppointment.intakes ?? [];
                const patchTestHours = variantId
                  ? service?.variants?.find((v) => v.id === variantId)?.patchTestRequiredHours ?? service?.patchTestRequiredHours
                  : service?.patchTestRequiredHours;
                const warning = checkSpaPatchTestWarning({
                  patchTestRequiredHours: patchTestHours,
                  patchTestDate: intakes.find((row) => row.fieldKey === 'patch_test_date')?.value ?? null,
                });
                if (fields.length === 0 && templates.length === 0 && !warning.message) return null;
                return (
                  <div className="space-y-3 rounded-xl border border-white/[0.07] bg-[#0c1624] p-3.5">
                    <div className="text-[11px] font-semibold uppercase text-slate-400">Safety Intake & Consent</div>
                    {warning.message && (
                      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-200">
                        {warning.message}
                      </div>
                    )}
                    {fields.map((field) => (
                      <div key={field.id}>
                        <label className="text-[10px] text-slate-400">
                          {field.label}
                          {field.required ? ' *' : ''}
                        </label>
                        <input
                          className="mt-1 w-full rounded-lg border border-white/[0.11] bg-[#08111e] px-2 py-1 text-xs text-white"
                          value={intakeDraft[field.fieldKey] ?? intakes.find((row) => row.fieldKey === field.fieldKey)?.value ?? ''}
                          onChange={(e) => setIntakeDraft((prev) => ({ ...prev, [field.fieldKey]: e.target.value }))}
                        />
                      </div>
                    ))}
                    {templates.map((template) => {
                      const signed = (activeAppointment.consents ?? []).find((row) => row.titleSnapshot === template.title);
                      return (
                        <div key={template.id} className="rounded-lg border border-white/[0.11] bg-[#08111e] p-2">
                          <div className="text-[11px] font-semibold text-white">{template.title}</div>
                          <div className="text-[10px] text-slate-400">{template.body}</div>
                          <div className="mt-1 text-[10px] text-slate-300">Signed: {signed?.signedName || 'not signed'}</div>
                          {template.requiresSignature && (
                            <input
                              className="mt-1 w-full rounded-lg border border-white/[0.11] bg-[#08111e] px-2 py-1 text-xs text-white"
                              placeholder="Type full name to sign"
                              value={consentDraft[template.id] ?? ''}
                              onChange={(e) => setConsentDraft((prev) => ({ ...prev, [template.id]: e.target.value }))}
                            />
                          )}
                        </div>
                      );
                    })}
                    <div>
                      <label className="text-[10px] text-slate-400">Patch test date (optional)</label>
                      <input
                        type="date"
                        className="mt-1 w-full rounded-lg border border-white/[0.11] bg-[#08111e] px-2 py-1 text-xs text-white"
                        value={patchTestDraft}
                        onChange={(e) => setPatchTestDraft(e.target.value)}
                      />
                    </div>
                    <button
                      type="button"
                      disabled={intakeSaving}
                      onClick={async () => {
                        setIntakeSaving(true);
                        const payloadIntakes = fields.map((field) => ({
                          fieldKey: field.fieldKey,
                          label: field.label,
                          value: intakeDraft[field.fieldKey] ?? intakes.find((row) => row.fieldKey === field.fieldKey)?.value ?? null,
                        }));
                        if (patchTestDraft) {
                          payloadIntakes.push({ fieldKey: 'patch_test_date', label: 'Patch test date', value: patchTestDraft });
                        }
                        const payloadConsents = templates.map((template) => ({
                          templateId: template.id,
                          title: template.title,
                          body: template.body,
                          version: template.version,
                          signedName: consentDraft[template.id] ?? null,
                        }));
                        const res = await provider.spa.mutateSetup(`appointments/${activeAppointment.id}/intake`, 'POST', {
                          intakes: payloadIntakes,
                          consents: payloadConsents,
                          patchTestDate: patchTestDraft || null,
                          enforce: false,
                        });
                        setIntakeSaving(false);
                        if (res.error) {
                          toast.error(res.error);
                          return;
                        }
                        toast.success('Intake saved');
                        await loadSnapshot(true);
                      }}
                      className="w-full rounded-xl bg-sky-500 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                    >
                      {intakeSaving ? 'Saving...' : 'Save Intake & Consent'}
                    </button>
                  </div>
                );
              })()}
            </div>

            <div className="space-y-2 border-t border-white/[0.07] p-4">
              {(activeAppointment.status === 'PENDING' ||
                activeAppointment.status === 'BOOKED' ||
                activeAppointment.status === 'CONFIRMED') && (
                <div className="space-y-2">
                  {activeAppointment.status === 'PENDING' && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleAppointmentAction(activeAppointment.id, 'CONFIRM')}
                      className="w-full rounded-xl border border-emerald-400/40 bg-emerald-500/15 py-2.5 text-xs font-bold text-emerald-200 hover:bg-emerald-500/25"
                    >
                      Confirm Booking (Awaiting Payment)
                    </button>
                  )}
                  {!isAdminShell && (() => {
                    const paymentState =
                      activeAppointment.posOrder?.paymentStatus ||
                      (activeAppointment.posOrder?.status === 'PAID' || activeAppointment.posOrder?.status === 'COMPLETED'
                        ? 'PAID'
                        : null);
                    const cleared = paymentState === 'PAID' || Boolean(activeAppointment.reservationId);
                    if (cleared) return null;
                    return (
                      <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-100">
                        Payment or an open hotel Room Folio is required before check-in. Collect payment in <strong>Spa POS</strong> first.
                      </div>
                    );
                  })()}
                  <div className="grid grid-cols-3 gap-2">
                    {!isAdminShell && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => void handleAppointmentAction(activeAppointment.id, 'CHECK_IN')}
                        className="col-span-3 rounded-xl bg-amber-500 py-2.5 text-xs font-bold text-slate-950 hover:bg-amber-400"
                      >
                        Check In Customer
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => {
                        if (!rescheduleOpen) {
                          const d = new Date(activeAppointment.scheduledStart);
                          const pad = (n: number) => String(n).padStart(2, '0');
                          setRescheduleValue(
                            `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`,
                          );
                          setRescheduleReason('');
                        }
                        setRescheduleOpen((prev) => !prev);
                      }}
                      className="rounded-xl border border-cyan-400/35 bg-cyan-500/10 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20"
                    >
                      Reschedule
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleAppointmentAction(activeAppointment.id, 'NO_SHOW')}
                      className="rounded-xl border border-white/[0.11] py-2 text-xs text-slate-300 hover:bg-white/[0.07]"
                    >
                      No Show
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleAppointmentAction(activeAppointment.id, 'CANCEL')}
                      className="rounded-xl border border-rose-500/40 bg-rose-500/10 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20"
                    >
                      Cancel
                    </button>
                  </div>

                  {rescheduleOpen && (
                    <div className="space-y-2 rounded-xl border border-cyan-400/25 bg-cyan-500/[0.06] p-3">
                      <label className="block text-[11px] font-medium text-cyan-100">
                        New date &amp; time
                      </label>
                      <input
                        type="datetime-local"
                        value={rescheduleValue}
                        onChange={(e) => setRescheduleValue(e.target.value)}
                        className="h-9 w-full rounded-lg border border-white/[0.12] bg-[#08111e] px-2.5 text-xs text-white"
                      />
                      <input
                        type="text"
                        value={rescheduleReason}
                        onChange={(e) => setRescheduleReason(e.target.value)}
                        placeholder="Reason (optional, e.g. customer requested later time)"
                        className="h-9 w-full rounded-lg border border-white/[0.12] bg-[#08111e] px-2.5 text-xs text-white placeholder:text-slate-500"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setRescheduleOpen(false)}
                          className="rounded-lg border border-white/[0.1] px-3 py-1.5 text-[11px] text-slate-300 hover:bg-white/[0.06]"
                        >
                          Close
                        </button>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void handleRescheduleAppointment(activeAppointment.id)}
                          className="rounded-lg bg-cyan-400 px-3 py-1.5 text-[11px] font-bold text-slate-950 hover:bg-cyan-300 disabled:opacity-50"
                        >
                          {actionBusy ? 'Saving…' : 'Confirm Reschedule'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className={showPosHandoff ? 'grid grid-cols-2 gap-2' : 'grid grid-cols-1 gap-2'}>
                <Link
                  href={pathname.startsWith('/spa-desk') ? '/spa-desk/live' : '/spa/live'}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/[0.11] bg-[#0c1624] py-2.5 text-xs font-semibold text-slate-200 hover:bg-white/[0.07]"
                >
                  <Activity className="h-3.5 w-3.5" /> Live Floor
                </Link>
                {showPosHandoff && (
                  <Link
                    href={`/spa-pos/register?appointmentId=${encodeURIComponent(activeAppointment.id)}`}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-500 py-2.5 text-xs font-bold text-slate-950 hover:bg-teal-400"
                  >
                    <CreditCard className="h-3.5 w-3.5" /> Checkout / Spa POS
                  </Link>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void handleSendReminder(activeAppointment.id)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 py-2 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/20 disabled:opacity-50"
                >
                  <Bell className="h-3.5 w-3.5" />
                  {activeAppointment.reminderSentAt ? 'Resend Reminder' : 'Send Guest Reminder'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const toIcs = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
                    const summary = `Spa Appointment: ${activeAppointment.items.map((i) => spaAppointmentItemDisplayName(i)).join(', ')}`;
                    const ics = [
                      'BEGIN:VCALENDAR',
                      'VERSION:2.0',
                      'PRODID:-//LodgeCore Spa//Appointment Reminder//EN',
                      'BEGIN:VEVENT',
                      `UID:${activeAppointment.id}@lodgecore`,
                      `DTSTAMP:${toIcs(new Date().toISOString())}`,
                      `DTSTART:${toIcs(activeAppointment.scheduledStart)}`,
                      `DTEND:${toIcs(activeAppointment.scheduledEnd)}`,
                      `SUMMARY:${summary}`,
                      `DESCRIPTION:Guest: ${activeAppointment.customerName}`,
                      'END:VEVENT',
                      'END:VCALENDAR',
                    ].join('\r\n');
                    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `spa-appointment-${activeAppointment.appointmentNumber || activeAppointment.id.slice(0, 8)}.ics`;
                    a.click();
                    URL.revokeObjectURL(url);
                    toast.success('Downloaded calendar reminder (.ics)');
                  }}
                  className="rounded-xl border border-white/[0.07] bg-[#0c1624]/80 py-2 text-[11px] font-medium text-slate-300 hover:bg-white/[0.07]"
                >
                  Download (.ics)
                </button>
              </div>
              {activeAppointment.reminderSentAt && (
                <p className="text-center text-[10px] text-emerald-300/90">
                  Last reminder sent: {new Date(activeAppointment.reminderSentAt).toLocaleString()}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
