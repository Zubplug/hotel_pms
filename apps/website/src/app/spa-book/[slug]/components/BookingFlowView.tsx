"use client";

import React from "react";
import { CurrencyEstimateNote } from "./CurrencyEstimateNote";
import { EventInquiryCard } from "./EventInquiryCard";
import { useSpaLocale } from "./SpaLocaleProvider";
import { SpaPortalSelect } from "./SpaPortalSelect";
import {
  computeSpaServiceSelectionPricing,
  filterZonesByVisitorCountry,
  matchSpaDeliveryZone,
  resolveSpaVariantUnitPrice,
  selectSpaConsentTemplatesForVariant,
  selectSpaFormFieldsForVariant,
  type SpaDeliveryZone,
} from "@hotel-pms/types";
import {
  DELIVERY_MODE_META,
  buildUpcomingDates,
  computeOnlinePointsPreview,
  downloadIcs,
  fmtNaira,
  formatDateChip,
  formatLongDate,
  formatWorkingDaysSummary,
  extractTherapistExperience,
  type DeliveryMode,
  type EquipmentItem,
  type LoyaltyProgramPublic,
  type PortalData,
  type ServiceItem,
  type SlotOption,
  type SpaInfo,
  type TherapistItem,
} from "./types";
import { SpecialistAvatar } from "./SpecialistCard";
import {
  IconArrowLeft,
  IconCalendar,
  IconChat,
  IconCheck,
  IconClock,
  IconPhone,
  IconShield,
  IconStar,
  IconVideo,
} from "./Icons";

type BookingFlowViewProps = {
  slug: string;
  spa: SpaInfo;
  isInSpaMode: boolean;
  services: ServiceItem[];
  therapists: TherapistItem[];
  equipment: EquipmentItem[];
  onlinePaymentAvailable: boolean;
  loyaltyProgram: LoyaltyProgramPublic | null;
  portalData: PortalData | null;

  selectedServiceId: string;
  onSelectServiceId: (id: string) => void;
  selectedVariantId: string | null;
  onSelectVariantId: (id: string | null) => void;
  selectedAddonIds: string[];
  onToggleAddonId: (id: string) => void;
  deliveryMode: DeliveryMode;
  onDeliveryModeChange: (m: DeliveryMode) => void;
  deliveryAddress: string;
  onDeliveryAddressChange: (v: string) => void;
  selectedDeliveryZoneId: string;
  onDeliveryZoneIdChange: (id: string) => void;
  onSelectedCountryChange?: (country: string) => void;
  guestCount?: number;
  onGuestCountChange?: (count: number) => void;
  groupMode?: "SEQUENTIAL" | "PARALLEL";
  onGroupModeChange?: (mode: "SEQUENTIAL" | "PARALLEL") => void;
  selectedEquipmentId: string;
  onEquipmentChange: (id: string) => void;
  preferredTherapistId: string;
  onPreferredTherapistChange: (id: string) => void;
  consultationChannel: "CHAT" | "VOICE" | "VIDEO";
  onConsultationChannelChange: (c: "CHAT" | "VOICE" | "VIDEO") => void;

  dateStr: string;
  onDateChange: (ds: string) => void;
  slots: SlotOption[];
  loadingSlots: boolean;
  chosenSlot: SlotOption | null;
  onChooseSlot: (slot: SlotOption | null) => void;

  customerType: "EXTERNAL" | "HOTEL_GUEST";
  onCustomerTypeChange: (t: "EXTERNAL" | "HOTEL_GUEST") => void;
  roomNumber: string;
  onRoomNumberChange: (v: string) => void;
  customerName: string;
  onCustomerNameChange: (v: string) => void;
  customerPhone: string;
  onCustomerPhoneChange: (v: string) => void;
  customerEmail: string;
  onCustomerEmailChange: (v: string) => void;
  notes: string;
  onNotesChange: (v: string) => void;
  intakeValues: Record<string, string>;
  onIntakeChange: (key: string, val: string) => void;
  consentSigned: Record<string, string>;
  onConsentChange: (id: string, val: string) => void;
  patchTestDate: string;
  onPatchTestDateChange: (v: string) => void;

  bookPayMode: "PAY_AT_SPA" | "PAY_ONLINE";
  onBookPayModeChange: (m: "PAY_AT_SPA" | "PAY_ONLINE") => void;
  useBookPoints: boolean;
  onUseBookPointsChange: (v: boolean) => void;
  requestedBookPoints: string;
  onRequestedBookPointsChange: (v: string) => void;
  bookGiftCardInput: string;
  onBookGiftCardInputChange: (v: string) => void;
  appliedBookGiftCard: { code: string; remainingBalance: number } | null;
  bookGiftCardError: string | null;
  checkingBookGiftCard: boolean;
  onApplyBookGiftCard: () => void;
  onRemoveBookGiftCard: () => void;

  submitting: boolean;
  bookError: string | null;
  confirmed: {
    appointmentNumber: string;
    serviceName: string;
    scheduledStart: string;
    confirmationIcs: string;
    consultationRoomId?: string | null;
    consultationAccessToken?: string | null;
    arrivalPin?: string | null;
  } | null;
  onResetConfirmed: () => void;
  onSubmit: (e: React.FormEvent) => void;
  onBack: () => void;
};

export function BookingFlowView(p: BookingFlowViewProps) {
  const { t } = useSpaLocale();
  const upcomingDates = buildUpcomingDates(12);
  const selectedService = p.services.find((s) => s.id === p.selectedServiceId) ?? null;
  const selectedVariant = selectedService
    ? (p.selectedVariantId
        ? selectedService.variants?.find((v) => v.id === p.selectedVariantId)
        : selectedService.variants?.find((v) => v.isDefault) ?? selectedService.variants?.[0]) ?? null
    : null;
  const availableAddons = (selectedService?.addons ?? []).filter(
    (a) => !a.variantId || a.variantId === selectedVariant?.id,
  );
  const selectedAddons = availableAddons.filter((a) => p.selectedAddonIds.includes(a.id));
  const formFields = selectSpaFormFieldsForVariant(selectedService?.formFields ?? [], selectedVariant?.id ?? null);
  const consentTemplates = selectSpaConsentTemplatesForVariant(
    selectedService?.consentTemplates ?? [],
    selectedVariant?.id ?? null,
  );

  const pricing = computeSpaServiceSelectionPricing({
    basePrice: Number(selectedService?.price ?? 0),
    baseDurationMinutes: Number(selectedService?.durationMinutes ?? 0),
    variant: selectedVariant
      ? {
          id: selectedVariant.id,
          name: selectedVariant.name,
          price: selectedVariant.price,
          durationMinutes: selectedVariant.durationMinutes,
          bufferMinutes: selectedVariant.bufferMinutes,
        }
      : null,
    addons: selectedAddons.map((a) => ({
      id: a.id,
      name: a.name,
      price: a.price,
      durationMinutes: a.durationMinutes,
    })),
  });

  const isMobileOnly = p.spa.operatingMode === "MOBILE_ONLY";
  const supportsHotelGuests = p.spa.propertyType !== "STANDALONE_SPA";
  const supportedDeliveryModes: DeliveryMode[] = (selectedService?.supportedDeliveryModes ?? (isMobileOnly ? ["HOME_SERVICE"] : ["IN_SPA"])).filter(
    (m): m is DeliveryMode =>
      m in DELIVERY_MODE_META &&
      (supportsHotelGuests || m !== "HOTEL_ROOM") &&
      (!isMobileOnly || m !== "IN_SPA"),
  );
  const effectiveDeliveryMode: DeliveryMode = supportedDeliveryModes.includes(p.deliveryMode)
    ? p.deliveryMode
    : supportedDeliveryModes[0] ?? (isMobileOnly ? "HOME_SERVICE" : "IN_SPA");

  const [visitorCountry, setVisitorCountry] = React.useState<string | null>(
    p.spa.visitorCountry ?? null,
  );
  const [selectedCountry, setSelectedCountry] = React.useState<string>("");
  const userPickedCountryRef = React.useRef(false);

  React.useEffect(() => {
    if (p.spa.visitorCountry) {
      setVisitorCountry(p.spa.visitorCountry);
      return;
    }
    let cancelled = false;
    fetch(`/api/public/spa/${encodeURIComponent(p.slug)}/currency`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data?.detectedCountry) {
          setVisitorCountry(String(data.detectedCountry));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [p.slug, p.spa.visitorCountry]);

  const dispatchZones: SpaDeliveryZone[] = (p.spa.deliveryZones ?? [])
    .filter((z) => z.isActive !== false && z.scope !== "PRODUCT_SHIPPING")
    .map((z) => ({
      id: z.id,
      name: z.name,
      deliveryFee: Number(z.deliveryFee || 0),
      estimatedMinutes: z.estimatedMinutes ?? null,
      travelBufferMinutes: null,
      matchKeywords: z.matchKeywords ?? [],
      postalCodes: z.postalCodes ?? [],
      isActive: z.isActive !== false,
      scope: z.scope ?? "BOTH",
      country: z.country ?? null,
      city: z.city ?? null,
    }));

  const availableCountries = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const z of dispatchZones) {
      const c = (z.country ?? "").trim();
      if (c && !map.has(c.toLowerCase())) map.set(c.toLowerCase(), c);
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [dispatchZones]);

  React.useEffect(() => {
    if (userPickedCountryRef.current || availableCountries.length === 0) return;
    const match = filterZonesByVisitorCountry(dispatchZones, visitorCountry);
    if (match.isFiltered && match.matchedCountry) {
      setSelectedCountry(match.matchedCountry);
      p.onSelectedCountryChange?.(match.matchedCountry);
    } else if (!selectedCountry) {
      setSelectedCountry(availableCountries[0]);
      p.onSelectedCountryChange?.(availableCountries[0]);
    }
  }, [visitorCountry, availableCountries]); // eslint-disable-line react-hooks/exhaustive-deps

  const countryScoped = filterZonesByVisitorCountry(
    dispatchZones,
    selectedCountry || visitorCountry,
  );
  const dropdownDispatchZones = countryScoped.isFiltered ? countryScoped.zones : dispatchZones;
  const hasDispatchZones = dispatchZones.length > 0;
  const travelFeeMode = p.spa.travelFeeMode ?? (isMobileOnly ? "ALL_INCLUSIVE" : "ZONE_BASED");
  const isOutsideCallout = effectiveDeliveryMode === "HOME_SERVICE" || effectiveDeliveryMode === "OFFICE_SERVICE";
  const zoneMatch =
    isOutsideCallout && hasDispatchZones
      ? matchSpaDeliveryZone(dispatchZones, p.deliveryAddress, p.selectedDeliveryZoneId || null)
      : { zone: null, matches: [] as SpaDeliveryZone[], autoMatched: false };

  const feeForMode = (mode: DeliveryMode) => {
    if (mode === "IN_SPA") return 0;
    const svcO = selectedService?.deliverySurcharges?.[mode];
    const baseSurcharge = svcO != null && Number.isFinite(Number(svcO)) ? Number(svcO) : 0;
    if (isMobileOnly) {
      if (travelFeeMode === "ALL_INCLUSIVE") return 0;
      if (travelFeeMode === "FLAT") return Math.max(0, Number(p.spa.flatCalloutFee || 0));
      if (mode === effectiveDeliveryMode && zoneMatch.zone) {
        return baseSurcharge + Math.max(0, Number(zoneMatch.zone.deliveryFee || 0));
      }
      return baseSurcharge;
    }
    if (svcO != null && Number.isFinite(Number(svcO))) return Number(svcO);
    const locF = p.spa.deliveryFeeConfig?.[mode];
    if (locF != null && Number.isFinite(Number(locF))) return Number(locF);
    return 0;
  };

  const deliverySurcharge = feeForMode(effectiveDeliveryMode);
  const effectiveGuestCount = selectedService?.isConsultation ? 1 : Math.min(6, Math.max(1, p.guestCount ?? 1));
  const effectiveGroupMode: "SEQUENTIAL" | "PARALLEL" =
    effectiveGuestCount > 1 && p.groupMode === "PARALLEL" ? "PARALLEL" : "SEQUENTIAL";
  const effectiveTravelFee =
    effectiveGroupMode === "PARALLEL" ? deliverySurcharge * effectiveGuestCount : deliverySurcharge;
  const selectedEquipment = p.equipment.find((eq) => eq.id === p.selectedEquipmentId) ?? null;
  const equipmentFee = selectedEquipment ? Number(selectedEquipment.extraFee || 0) : 0;
  const singleDuration = pricing.durationMinutes || selectedService?.durationMinutes || 0;
  const totalAmount = pricing.unitPrice * effectiveGuestCount + effectiveTravelFee + equipmentFee;
  const totalDuration = effectiveGroupMode === "SEQUENTIAL" ? singleDuration * effectiveGuestCount : singleDuration;

  const activeLoyalty = p.portalData?.loyalty?.program ?? p.loyaltyProgram;
  const walletBalance = p.portalData?.authenticated ? Number(p.portalData.loyalty?.account?.pointsBalance ?? 0) : 0;
  const pointsPreview =
    p.useBookPoints && activeLoyalty?.isEnabled && selectedService && walletBalance > 0
      ? computeOnlinePointsPreview({
          billTotal: totalAmount,
          pointsBalance: walletBalance,
          requestedPoints: p.requestedBookPoints.trim() ? Number(p.requestedBookPoints) : null,
          program: activeLoyalty,
        })
      : null;
  const netPayable = pointsPreview ? pointsPreview.remainingPayable : totalAmount;
  const giftCardDiscount = p.appliedBookGiftCard
    ? Math.min(Number(p.appliedBookGiftCard.remainingBalance || 0), netPayable)
    : 0;
  const finalPayable = Math.max(0, Math.round((netPayable - giftCardDiscount) * 100) / 100);

  if (p.confirmed) {
    return (
      <section className="spa-surface spa-rise mx-auto max-w-xl overflow-hidden">
        <div className="spa-ink-panel rounded-none border-0 p-6 text-center sm:p-9">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-white/20 bg-white/10 text-[#ead8b5]">
            <IconCheck className="h-6 w-6" />
          </span>
          <span className="spa-eyebrow mt-4 justify-center text-[#e5cfa4]">Booking confirmed</span>
          <h1 className="spa-display mt-2 break-words text-3xl font-semibold text-white sm:text-4xl">
            {p.confirmed.appointmentNumber}
          </h1>
          <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-white/75 sm:text-sm">
            Your <strong className="text-white">{p.confirmed.serviceName}</strong> is reserved for{" "}
            <strong className="text-white">
              {new Date(p.confirmed.scheduledStart).toLocaleString([], { dateStyle: "full", timeStyle: "short" })}
            </strong>
            .
          </p>
          {p.confirmed.arrivalPin && (
            <div className="mx-auto mt-5 max-w-xs rounded-2xl border border-[#e5cfa4]/40 bg-white/10 p-4 text-center">
              <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#e5cfa4]">
                Therapist Arrival PIN
              </div>
              <div className="mt-1 font-mono text-3xl font-bold tracking-[0.28em] text-white">
                {p.confirmed.arrivalPin}
              </div>
              <p className="mt-1.5 text-[11px] leading-snug text-white/75">
                Share this 6-digit PIN with your therapist only after they arrive at your location.
              </p>
            </div>
          )}
        </div>
        <div className="space-y-3 p-5 text-center sm:p-8">
          <div className="flex flex-wrap justify-center gap-2.5">
            {p.confirmed.consultationRoomId && (
              <a
                href={`/spa-book/${encodeURIComponent(p.slug)}/consultations/${p.confirmed.consultationRoomId}/waiting${p.confirmed.consultationAccessToken ? `?token=${encodeURIComponent(p.confirmed.consultationAccessToken)}` : ""}`}
                className="spa-button spa-button-brand w-full sm:w-auto"
              >
                <IconVideo className="h-4 w-4" /> Enter waiting room
              </a>
            )}
            <button
              type="button"
              onClick={() => downloadIcs(p.confirmed!.confirmationIcs, p.confirmed!.appointmentNumber)}
              className="spa-button spa-button-ink w-full sm:w-auto"
            >
              <IconCalendar className="h-4 w-4" /> Add to calendar
            </button>
            <button type="button" onClick={p.onResetConfirmed} className="spa-button spa-button-outline w-full sm:w-auto">
              Book another
            </button>
          </div>
          <p className="text-[11px] text-[color:var(--muted)]">
            You can view, reschedule, or cancel this visit from My Bookings.
          </p>
        </div>
      </section>
    );
  }

  const activeStep = !selectedService ? 1 : !p.chosenSlot ? 2 : 3;

  return (
    <div className="min-w-0 space-y-4 pb-4 sm:space-y-5">
      {/* Header */}
      <div className="flex min-w-0 items-center gap-3">
        <button type="button" onClick={p.onBack} className="spa-icon-button shrink-0" aria-label="Go back">
          <IconArrowLeft className="h-4 w-4" />
        </button>
        <div className="min-w-0">
          <span className="spa-eyebrow text-[color:var(--champagne)]">Reserve</span>
          <h1 className="spa-display mt-0.5 text-[1.65rem] font-semibold leading-[1.1] text-[color:var(--ink)] sm:text-3xl">
            Book your appointment
          </h1>
        </div>
      </div>

      {/* Responsive connected stepper */}
      <div className="no-scrollbar flex w-full min-w-0 items-center gap-1.5 overflow-x-auto text-[10.5px] font-semibold sm:gap-2 sm:text-[11px]">
        {[
          { n: 1, label: t("stepService"), mobileLabel: t("stepService"), done: Boolean(selectedService) },
          { n: 2, label: t("stepDateTime"), mobileLabel: t("stepTime"), done: Boolean(p.chosenSlot) },
          { n: 3, label: t("stepDetails"), mobileLabel: t("stepDetails"), done: false },
        ].map((step, i) => {
          const isActive = activeStep === step.n;
          return (
            <React.Fragment key={step.n}>
              {i > 0 && <span className="h-px min-w-[6px] flex-1 bg-[color:var(--line-strong)]" />}
              <span
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-1 shadow-sm ring-1 sm:px-3 sm:py-1.5 ${
                  isActive
                    ? "bg-[color:var(--ink)] text-[color:var(--surface)] ring-[color:var(--ink)]"
                    : "bg-[color:var(--surface)] text-[color:var(--ink-2)] ring-[color:var(--line-strong)]"
                }`}
              >
                <span
                  className={`flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full text-[9.5px] font-bold sm:h-5 sm:w-5 sm:text-[10px] ${
                    step.done
                      ? "bg-[color:var(--brand-deep)] text-white"
                      : isActive
                        ? "bg-[color:var(--surface)]/20 text-[color:var(--surface)]"
                        : "bg-[color:var(--canvas-warm)] text-[color:var(--ink-2)]"
                  }`}
                >
                  {step.done ? <IconCheck className="h-2.5 w-2.5 sm:h-3 sm:w-3" /> : step.n}
                </span>
                <span className="whitespace-nowrap min-[360px]:hidden">{step.mobileLabel}</span>
                <span className="hidden whitespace-nowrap min-[360px]:inline">{step.label}</span>
              </span>
            </React.Fragment>
          );
        })}
      </div>

      <form onSubmit={p.onSubmit} className="grid min-w-0 gap-4 sm:gap-5 lg:grid-cols-[1.25fr_0.85fr] lg:items-start">
        {/* Left column — min-w-0 prevents horizontal date strip from blowing out the CSS grid on mobile */}
        <div className="min-w-0 space-y-4">
          {/* 1. Service selector */}
          <section className="spa-surface min-w-0 space-y-4 overflow-hidden p-4 sm:p-5">
            <div>
              <span className="spa-eyebrow text-[color:var(--champagne)]">{t("step1")}</span>
              <h2 className="spa-display mt-0.5 text-2xl font-semibold text-[color:var(--ink)]">
                {t("chooseTreatment")}
              </h2>
            </div>

            {p.services.length === 0 ? (
              <div className="spa-surface-soft p-4 text-center text-xs leading-relaxed text-[color:var(--muted)]">
                {t("noServicesPublished")}
              </div>
            ) : (
              <div>
                <label className="spa-label" htmlFor="book-service-select">{t("selectedService")}</label>
                <SpaPortalSelect
                  value={p.selectedServiceId}
                  onValueChange={p.onSelectServiceId}
                  searchPlaceholder="Search treatments…"
                  aria-label={t("selectedService")}
                  options={p.services.map((s) => ({
                    value: s.id,
                    label: s.name,
                    imageUrl: s.imageUrl || null,
                    description: `${fmtNaira(s.price)} · ${s.durationMinutes} ${t("minLabel")}`,
                  }))}
                />
              </div>
            )}

            {selectedService && (
              <div className="spa-surface-soft flex flex-wrap items-center gap-2 rounded-2xl px-3.5 py-2.5 text-xs">
                <span className="font-bold tabular-nums text-[color:var(--ink)]">{fmtNaira(pricing.unitPrice)}</span>
                <span className="text-[color:var(--line-strong)]">•</span>
                <span className="inline-flex items-center gap-1 text-[color:var(--ink-2)]">
                  <IconClock className="h-3.5 w-3.5 text-[color:var(--brand-text)]" /> {totalDuration} {t("minLabel")}
                </span>
                {selectedService.categoryName && (
                  <span className="spa-badge spa-badge-soft ml-auto max-w-full whitespace-normal">
                    {selectedService.categoryName}
                  </span>
                )}
              </div>
            )}

            {selectedService?.description && (
              <p className="text-xs leading-relaxed text-[color:var(--muted)]">{selectedService.description}</p>
            )}

            {/* Variants */}
            {selectedService?.variants && selectedService.variants.length > 0 && (
              <div className="min-w-0">
                <div className="spa-label">Choose option</div>
                <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                  {selectedService.variants.map((v) => {
                    const active = selectedVariant?.id === v.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => p.onSelectVariantId(v.id)}
                        className={`spa-select-card flex min-w-0 items-center justify-between gap-2 p-3 text-left ${
                          active ? "spa-select-card-active" : ""
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="break-words text-xs font-bold text-[color:var(--ink)]">{v.name}</div>
                          <div className="text-[11px] text-[color:var(--muted)]">{v.durationMinutes} min</div>
                        </div>
                        <span className="shrink-0 text-xs font-bold tabular-nums text-[color:var(--ink)]">
                          {fmtNaira(resolveSpaVariantUnitPrice(selectedService.price, v.price))}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Consultation channel picker */}
            {selectedService?.isConsultation && (
              <div className="min-w-0">
                <div className="spa-label">Consultation format</div>
                <div className="flex flex-wrap gap-2">
                  {(selectedService.consultationChannels?.length ? selectedService.consultationChannels : ["CHAT"]).map((ch) => {
                    const val = ch as "CHAT" | "VOICE" | "VIDEO";
                    const active = p.consultationChannel === val;
                    return (
                      <button
                        key={ch}
                        type="button"
                        onClick={() => p.onConsultationChannelChange(val)}
                        className={`spa-pill ${active ? "spa-pill-active" : ""}`}
                      >
                        {val === "VIDEO" ? (
                          <IconVideo className="h-3.5 w-3.5" />
                        ) : val === "VOICE" ? (
                          <IconPhone className="h-3.5 w-3.5" />
                        ) : (
                          <IconChat className="h-3.5 w-3.5" />
                        )}
                        {val}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Add-ons */}
            {availableAddons.length > 0 && (
              <div className="min-w-0">
                <div className="spa-label">Optional enhancements</div>
                <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                  {availableAddons.map((addon) => {
                    const checked = p.selectedAddonIds.includes(addon.id);
                    return (
                      <button
                        key={addon.id}
                        type="button"
                        onClick={() => p.onToggleAddonId(addon.id)}
                        className={`spa-select-card flex min-w-0 items-center justify-between gap-2 p-3 text-left ${
                          checked ? "spa-select-card-active" : ""
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="break-words text-xs font-bold text-[color:var(--ink)]">{addon.name}</div>
                          <div className="text-[11px] text-[color:var(--muted)]">
                            +{fmtNaira(addon.price)}{addon.durationMinutes > 0 ? ` · +${addon.durationMinutes} min` : ""}
                          </div>
                        </div>
                        <span className="spa-check-dot">
                          <IconCheck className="h-3.5 w-3.5" />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Group / party size (1–6 people) */}
            {!selectedService?.isConsultation && p.onGuestCountChange && (
              <div className="min-w-0 rounded-2xl border border-[color:var(--line)] bg-[color:var(--bg)] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-[color:var(--ink)]">{t("howManyPeople")}</div>
                    <div className="text-[11px] text-[color:var(--muted)]">
                      {t("book1to6People")}
                    </div>
                  </div>
                  <div className="inline-flex items-center gap-2 rounded-full border border-[color:var(--line-strong)] bg-[color:var(--canvas-warm)] p-1">
                    <button
                      type="button"
                      onClick={() => p.onGuestCountChange!(Math.max(1, effectiveGuestCount - 1))}
                      disabled={effectiveGuestCount <= 1}
                      aria-label={t("decreasePeople")}
                      className="flex h-7 w-7 items-center justify-center rounded-full text-sm font-bold text-[color:var(--ink)] transition hover:bg-[color:var(--champagne-soft)] disabled:opacity-35"
                    >
                      −
                    </button>
                    <span className="min-w-[24px] text-center text-sm font-bold tabular-nums text-[color:var(--ink)]">
                      {effectiveGuestCount}
                    </span>
                    <button
                      type="button"
                      onClick={() => p.onGuestCountChange!(Math.min(6, effectiveGuestCount + 1))}
                      disabled={effectiveGuestCount >= 6}
                      aria-label={t("increasePeople")}
                      className="flex h-7 w-7 items-center justify-center rounded-full text-sm font-bold text-[color:var(--ink)] transition hover:bg-[color:var(--champagne-soft)] disabled:opacity-35"
                    >
                      +
                    </button>
                  </div>
                </div>
                {effectiveGuestCount > 1 && p.onGroupModeChange && (
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => p.onGroupModeChange!("SEQUENTIAL")}
                      className={`rounded-xl border px-3 py-2 text-left transition ${
                        effectiveGroupMode === "SEQUENTIAL"
                          ? "border-[color:var(--brand-deep)] bg-[color:var(--brand-soft)]"
                          : "border-[color:var(--line)] bg-[color:var(--surface)] hover:border-[color:var(--champagne)]"
                      }`}
                    >
                      <div className="text-xs font-bold text-[color:var(--ink)]">
                        {t("oneSpecialistBackToBack")}
                      </div>
                      <div className="mt-0.5 text-[10px] text-[color:var(--muted)]">
                        {singleDuration * effectiveGuestCount} {t("durationTotal")} · 1× {t("travelFeeLabel")}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => p.onGroupModeChange!("PARALLEL")}
                      className={`rounded-xl border px-3 py-2 text-left transition ${
                        effectiveGroupMode === "PARALLEL"
                          ? "border-[color:var(--brand-deep)] bg-[color:var(--brand-soft)]"
                          : "border-[color:var(--line)] bg-[color:var(--surface)] hover:border-[color:var(--champagne)]"
                      }`}
                    >
                      <div className="text-xs font-bold text-[color:var(--ink)]">
                        {effectiveGuestCount} {t("specialistsAtOnce")}
                      </div>
                      <div className="mt-0.5 text-[10px] text-[color:var(--muted)]">
                        {singleDuration} {t("durationTotal")} · {effectiveGuestCount}× {t("travelFeeLabel")}
                      </div>
                    </button>
                  </div>
                )}
              </div>
            )}

            {isMobileOnly && !selectedService?.isConsultation && <EventInquiryCard slug={p.slug} />}

            {/* Service delivery type */}
            {supportedDeliveryModes.length > 0 && (
              <div className="min-w-0">
                <label className="spa-label" htmlFor="book-delivery-mode">
                  {t("serviceDeliveryType")}
                </label>
                <SpaPortalSelect
                  value={effectiveDeliveryMode}
                  searchable={false}
                  onValueChange={(v) => p.onDeliveryModeChange(v as DeliveryMode)}
                  aria-label={t("serviceDeliveryType")}
                  options={supportedDeliveryModes.map((mode) => {
                    const fee = feeForMode(mode);
                    return {
                      value: mode,
                      label: DELIVERY_MODE_META[mode].label,
                      description: fee > 0 ? `+${fmtNaira(fee)} callout fee` : undefined,
                    };
                  })}
                />
                <p className="mt-1.5 text-[11px] leading-snug text-[color:var(--muted)]">
                  {DELIVERY_MODE_META[effectiveDeliveryMode].desc}.
                  {effectiveDeliveryMode !== "IN_SPA"
                    ? deliverySurcharge > 0
                      ? ` A callout fee of ${fmtNaira(deliverySurcharge)} applies for outside-spa service.`
                      : travelFeeMode === "ALL_INCLUSIVE" && isMobileOnly
                        ? " Travel fee is included in the treatment price."
                        : " Enter your city or area below to match your travel fee."
                    : ""}
                </p>
              </div>
            )}

            {(effectiveDeliveryMode === "HOME_SERVICE" || effectiveDeliveryMode === "OFFICE_SERVICE") && (
              <div className="space-y-2">
                <div>
                  <label className="spa-label" htmlFor="delivery-addr">
                    {isMobileOnly ? "Callout address & landmark (required)" : "Callout address"}
                  </label>
                  <input
                    id="delivery-addr"
                    required
                    value={p.deliveryAddress}
                    onChange={(e) => p.onDeliveryAddressChange(e.target.value)}
                    placeholder="Street address, estate or office suite, and closest landmark"
                    className="spa-field min-w-0"
                  />
                  {isMobileOnly && (
                    <p className="mt-1 text-[11px] text-[color:var(--muted)]">
                      Include a clear area name (for travel fee matching) and nearest landmark so your therapist can locate you easily.
                      {p.spa.requireArrivalPin ? " You will receive a 6-digit arrival PIN after booking to verify your therapist." : ""}
                    </p>
                  )}
                </div>

                {hasDispatchZones && (
                  <div className="space-y-1.5">
                    {zoneMatch.zone && zoneMatch.autoMatched ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#b9dec9] bg-[#eef7f1] px-3 py-2 text-[11px] text-[#1a6847]">
                        <span className="font-semibold">
                          Auto-matched: {zoneMatch.zone.name}
                          {zoneMatch.zone.estimatedMinutes ? ` · ~${zoneMatch.zone.estimatedMinutes} min` : ""}
                        </span>
                        <span className="font-bold tabular-nums">
                          {travelFeeMode === "ALL_INCLUSIVE"
                            ? "Included"
                            : deliverySurcharge > 0
                              ? `+${fmtNaira(deliverySurcharge)}`
                              : "Free"}
                        </span>
                      </div>
                    ) : null}

                    {(!zoneMatch.zone || !zoneMatch.autoMatched) && (
                      <div className="space-y-2.5">
                        {availableCountries.length > 1 && (
                          <div>
                            <label className="spa-label" htmlFor="booking-service-country">
                              {t("country")}
                            </label>
                            <SpaPortalSelect
                              size="sm"
                              value={selectedCountry || countryScoped.matchedCountry || availableCountries[0]}
                              searchable={availableCountries.length >= 7}
                              onValueChange={(v) => {
                                userPickedCountryRef.current = true;
                                setSelectedCountry(v);
                                p.onSelectedCountryChange?.(v);
                                p.onDeliveryZoneIdChange("");
                              }}
                              aria-label={t("country")}
                              options={availableCountries.map((countryName) => ({
                                value: countryName,
                                label: countryName,
                              }))}
                            />
                          </div>
                        )}
                        <div>
                          <label className="spa-label" htmlFor="booking-service-zone">
                            {t("serviceCityArea")}
                            {countryScoped.matchedCountry
                              ? ` (${countryScoped.matchedCountry})`
                              : ""}
                          </label>
                          <SpaPortalSelect
                            size="sm"
                            value={zoneMatch.zone?.id ?? p.selectedDeliveryZoneId}
                            onValueChange={(v) => p.onDeliveryZoneIdChange(v)}
                            placeholder={
                              zoneMatch.matches.length > 1
                                ? t("multipleCitiesMatch")
                                : t("selectCityArea")
                            }
                            searchPlaceholder="Search areas…"
                            aria-label={t("serviceCityArea")}
                            options={[
                              {
                                value: "",
                                label:
                                  zoneMatch.matches.length > 1
                                    ? t("multipleCitiesMatch")
                                    : t("selectCityArea"),
                              },
                              ...dropdownDispatchZones.map((z) => ({
                                value: z.id,
                                label: z.name,
                                description:
                                  travelFeeMode === "ALL_INCLUSIVE"
                                    ? t("included")
                                    : Number(z.deliveryFee) > 0
                                      ? `+${fmtNaira(Number(z.deliveryFee))}`
                                      : t("free"),
                              })),
                            ]}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Therapist & Equipment */}
            <div className="space-y-3">
              <div className="min-w-0">
                <label className="spa-label">Preferred specialist</label>
                <div className="no-scrollbar -mx-1 flex gap-2.5 overflow-x-auto px-1 pb-1 sm:grid sm:grid-cols-2 sm:overflow-visible">
                  <button
                    type="button"
                    onClick={() => p.onPreferredTherapistChange("")}
                    className={`flex min-w-[180px] shrink-0 items-center gap-2.5 rounded-2xl border p-2.5 text-left transition sm:min-w-0 ${
                      !p.preferredTherapistId
                        ? "border-[color:var(--brand)] bg-[color:var(--brand-soft)] ring-1 ring-[color:var(--brand)]/25"
                        : "border-[color:var(--line)] bg-[color:var(--surface)] hover:border-[color:var(--champagne)]"
                    }`}
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[color:var(--champagne-soft)] text-xs font-bold text-[#7c5c22]">
                      Any
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-bold text-[color:var(--ink)]">
                        First available
                      </div>
                      <div className="truncate text-[10px] text-[color:var(--muted)]">
                        Fastest open time slot
                      </div>
                    </div>
                  </button>
                  {p.therapists.map((t) => {
                    const active = p.preferredTherapistId === t.id;
                    const experience = extractTherapistExperience(t);
                    const schedule = formatWorkingDaysSummary(t.workingDays);
                    const hasRating =
                      t.consultantRatingAvg != null && (t.consultantRatingCount ?? 0) > 0;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => p.onPreferredTherapistChange(t.id)}
                        aria-pressed={active}
                        className={`flex min-w-[215px] shrink-0 items-center gap-2.5 rounded-2xl border p-2.5 text-left transition sm:min-w-0 ${
                          active
                            ? "border-[color:var(--brand)] bg-[color:var(--brand-soft)] ring-1 ring-[color:var(--brand)]/25"
                            : "border-[color:var(--line)] bg-[color:var(--surface)] hover:border-[color:var(--champagne)]"
                        }`}
                      >
                        <SpecialistAvatar therapist={t} size="sm" accent="spa" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="truncate text-xs font-bold text-[color:var(--ink)]">
                              {t.displayName}
                            </span>
                            {hasRating && (
                              <span className="inline-flex shrink-0 items-center gap-0.5 text-[10px] font-bold text-[#8a6320]">
                                <IconStar className="h-2.5 w-2.5 text-[#c89b46]" />
                                {t.consultantRatingAvg!.toFixed(1)}
                              </span>
                            )}
                          </div>
                          <div className="truncate text-[10px] font-medium text-[color:var(--brand-text)]">
                            {t.specialties?.[0] ||
                              (t.isConsultant ? "Consultant" : "Spa Specialist")}
                            {experience ? ` · ${experience}` : ""}
                          </div>
                          {schedule && (
                            <div className="truncate text-[9px] text-[color:var(--muted)]">
                              {schedule}
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
              {p.equipment.length > 0 && (
                <div className="min-w-0 sm:max-w-xs">
                  <label className="spa-label" htmlFor="book-equip">Equipment add-on</label>
                  <SpaPortalSelect
                    value={p.selectedEquipmentId}
                    searchable={p.equipment.length >= 7}
                    onValueChange={p.onEquipmentChange}
                    aria-label="Equipment add-on"
                    options={[
                      { value: "", label: "None" },
                      ...p.equipment.map((eq) => ({
                        value: eq.id,
                        label: eq.name,
                        description: eq.extraFee > 0 ? `+${fmtNaira(eq.extraFee)}` : undefined,
                      })),
                    ]}
                  />
                </div>
              )}
            </div>
          </section>

          {/* 2. Date & Time Slots */}
          <section className="spa-surface min-w-0 space-y-4 overflow-hidden p-4 sm:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div className="min-w-0">
                <span className="spa-eyebrow text-[color:var(--champagne)]">Step 2</span>
                <h2 className="spa-display mt-0.5 text-2xl font-semibold text-[color:var(--ink)]">
                  Pick date &amp; time
                </h2>
              </div>
              <div className="w-full sm:w-[175px]">
                <label className="sr-only" htmlFor="book-date-input">Choose another date</label>
                <input
                  id="book-date-input"
                  type="date"
                  value={p.dateStr}
                  min={upcomingDates[0]}
                  onChange={(e) => p.onDateChange(e.target.value)}
                  className="spa-field min-h-[42px] w-full min-w-0 py-2 text-sm sm:text-xs"
                />
              </div>
            </div>

            <div className="spa-scroll-snap no-scrollbar flex w-full max-w-full gap-2 overflow-x-auto pb-1">
              {upcomingDates.map((ds) => {
                const chip = formatDateChip(ds);
                const active = p.dateStr === ds;
                return (
                  <button
                    key={ds}
                    type="button"
                    aria-label={formatLongDate(ds)}
                    aria-pressed={active}
                    onClick={() => p.onDateChange(ds)}
                    className={`flex min-w-[58px] shrink-0 flex-col items-center rounded-2xl border px-2.5 py-2 text-center transition ${
                      active
                        ? "border-[color:var(--ink)] bg-[color:var(--ink)] text-[color:var(--surface)] shadow-sm"
                        : "border-[color:var(--line-strong)] bg-[color:var(--surface)] text-[color:var(--ink)] hover:border-[color:var(--brand-line)]"
                    }`}
                  >
                    <span className="text-[10px] font-semibold uppercase tracking-wide opacity-75">{chip.weekday}</span>
                    <span className="mt-0.5 text-base font-bold leading-none tabular-nums">{chip.day}</span>
                    <span className="mt-0.5 text-[10px] opacity-75">{chip.month}</span>
                  </button>
                );
              })}
            </div>

            <div className="min-w-0">
              <div className="spa-label">Available slots · {formatLongDate(p.dateStr)}</div>
              {p.loadingSlots ? (
                <div className="grid grid-cols-2 gap-2 min-[380px]:grid-cols-3 sm:grid-cols-4">
                  {[1, 2, 3, 4, 5, 6].map((i) => (
                    <div key={i} className="spa-skeleton h-12" />
                  ))}
                </div>
              ) : p.slots.length === 0 ? (
                <div className="space-y-3">
                  <div className="rounded-2xl border border-[#d4a853]/35 bg-[#d4a853]/[0.08] px-3.5 py-2.5 text-xs leading-relaxed text-[color:var(--ink-2)]">
                    No exact live slot matched — pick your preferred time below. Our system will auto-assign an available specialist, or our reception team will confirm with you.
                  </div>
                  <div className="grid grid-cols-2 gap-2 min-[380px]:grid-cols-3 sm:grid-cols-4">
                    {(() => {
                      const [yr, mo, dy] = p.dateStr.split("-").map(Number);
                      const nowMs = Date.now() + 15 * 60_000;
                      const chips: Array<{ label: string; startIso: string }> = [];
                      for (let mins = 9 * 60; mins <= 20 * 60; mins += 30) {
                        const hh = Math.floor(mins / 60);
                        const mm = mins % 60;
                        const dt = new Date(yr, (mo || 1) - 1, dy || 1, hh, mm, 0, 0);
                        if (dt.getTime() < nowMs) continue;
                        const ampm = hh >= 12 ? "PM" : "AM";
                        const h12 = hh % 12 === 0 ? 12 : hh % 12;
                        chips.push({
                          label: `${String(h12).padStart(2, "0")}:${String(mm).padStart(2, "0")} ${ampm}`,
                          startIso: dt.toISOString(),
                        });
                      }
                      if (chips.length === 0) {
                        return (
                          <div className="col-span-full rounded-2xl border border-[color:var(--line)] bg-[color:var(--surface-soft)] px-4 py-3 text-center text-xs text-[color:var(--muted)]">
                            All times for today have passed. Tap tomorrow above to pick a preferred time.
                          </div>
                        );
                      }
                      return chips.map((chip) => {
                        const selected =
                          p.chosenSlot?.startIso === chip.startIso && !p.chosenSlot?.therapistId;
                        return (
                          <button
                            key={chip.startIso}
                            type="button"
                            aria-pressed={selected}
                            onClick={() =>
                              p.onChooseSlot({
                                startIso: chip.startIso,
                                endIso: new Date(
                                  new Date(chip.startIso).getTime() +
                                    ((selectedService?.durationMinutes || 60) * 60_000),
                                ).toISOString(),
                                label: chip.label,
                                therapistId: "",
                                therapistName: "Any Available",
                                roomId: "",
                                roomName: "Auto-assign",
                              })
                            }
                            className={`min-w-0 rounded-2xl border px-2 py-2.5 text-center transition ${
                              selected
                                ? "border-[color:var(--brand-deep)] bg-[color:var(--brand-deep)] text-white shadow-sm"
                                : "border-[color:var(--line-strong)] bg-[color:var(--surface)] text-[color:var(--ink)] hover:border-[color:var(--brand-line)]"
                            }`}
                          >
                            <div className="text-xs font-bold tabular-nums">{chip.label}</div>
                            <div className={`mt-0.5 truncate text-[10px] ${selected ? "text-white/80" : "text-[color:var(--muted)]"}`}>
                              Auto-assign
                            </div>
                          </button>
                        );
                      });
                    })()}
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2 min-[380px]:grid-cols-3 sm:grid-cols-4">
                  {p.slots.map((slot) => {
                    const selected =
                      p.chosenSlot?.startIso === slot.startIso && p.chosenSlot?.therapistId === slot.therapistId;
                    return (
                      <button
                        key={`${slot.startIso}-${slot.therapistId}`}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => p.onChooseSlot(slot)}
                        className={`min-w-0 rounded-2xl border px-2 py-2.5 text-center transition ${
                          selected
                            ? "border-[color:var(--brand-deep)] bg-[color:var(--brand-deep)] text-white shadow-sm"
                            : "border-[color:var(--line-strong)] bg-[color:var(--surface)] text-[color:var(--ink)] hover:border-[color:var(--brand-line)]"
                        }`}
                      >
                        <div className="text-xs font-bold tabular-nums">{slot.label}</div>
                        <div className={`mt-0.5 truncate text-[10px] ${selected ? "text-white/80" : "text-[color:var(--muted)]"}`}>
                          {slot.therapistName.split(" ")[0]}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* Intake forms & consents (only shown when configured on service) */}
          {(formFields.length > 0 || consentTemplates.length > 0 || (selectedService?.patchTestRequiredHours ?? 0) > 0) && (
            <section className="spa-surface min-w-0 space-y-4 overflow-hidden p-4 sm:p-5">
              <h2 className="spa-display text-2xl font-semibold text-[color:var(--ink)]">Preparation &amp; consent</h2>
              {(selectedService?.patchTestRequiredHours ?? 0) > 0 && (
                <div>
                  <label className="spa-label" htmlFor="patch-date">
                    Last patch test date (required {selectedService?.patchTestRequiredHours}h prior)
                  </label>
                  <input
                    id="patch-date"
                    type="date"
                    value={p.patchTestDate}
                    onChange={(e) => p.onPatchTestDateChange(e.target.value)}
                    className="spa-field min-w-0"
                  />
                </div>
              )}
              {formFields.map((field) => (
                <div key={field.id}>
                  <label className="spa-label" htmlFor={`intake-${field.fieldKey}`}>
                    {field.label} {field.required && <span className="text-[#9e352e]">*</span>}
                  </label>
                  {field.fieldType === "TEXTAREA" ? (
                    <textarea
                      id={`intake-${field.fieldKey}`}
                      rows={2}
                      required={field.required}
                      value={p.intakeValues[field.fieldKey] ?? ""}
                      onChange={(e) => p.onIntakeChange(field.fieldKey, e.target.value)}
                      className="spa-field min-w-0"
                    />
                  ) : field.fieldType === "CHECKBOX" ? (
                    <label className="flex items-center gap-2 text-xs text-[color:var(--ink-2)]">
                      <input
                        type="checkbox"
                        checked={p.intakeValues[field.fieldKey] === "true"}
                        onChange={(e) => p.onIntakeChange(field.fieldKey, e.target.checked ? "true" : "")}
                        className="h-4 w-4 accent-[color:var(--brand-deep)]"
                      />
                      Yes, confirmed
                    </label>
                  ) : (
                    <input
                      id={`intake-${field.fieldKey}`}
                      required={field.required}
                      value={p.intakeValues[field.fieldKey] ?? ""}
                      onChange={(e) => p.onIntakeChange(field.fieldKey, e.target.value)}
                      className="spa-field min-w-0"
                    />
                  )}
                </div>
              ))}
              {consentTemplates.map((tpl) => (
                <div key={tpl.id} className="spa-surface-soft space-y-2 p-4 text-xs">
                  <div className="font-bold text-[color:var(--ink)]">{tpl.title}</div>
                  <p className="max-h-28 overflow-y-auto whitespace-pre-wrap leading-relaxed text-[color:var(--muted)]">
                    {tpl.body}
                  </p>
                  {tpl.requiresSignature && (
                    <input
                      required
                      value={p.consentSigned[tpl.id] ?? ""}
                      onChange={(e) => p.onConsentChange(tpl.id, e.target.value)}
                      placeholder="Type your full name to sign"
                      className="spa-field min-w-0"
                    />
                  )}
                </div>
              ))}
            </section>
          )}
        </div>

        {/* Right column: Details & Summary (sticky on desktop only) */}
        <section className="spa-surface min-w-0 space-y-4 overflow-hidden p-4 sm:p-5 lg:sticky lg:top-20">
          <div>
            <span className="spa-eyebrow text-[color:var(--champagne)]">Step 3</span>
            <h2 className="spa-display mt-0.5 text-2xl font-semibold text-[color:var(--ink)]">Your details</h2>
          </div>

          {selectedService && (
            <div className="spa-surface-soft min-w-0 space-y-2 p-4 text-xs">
              <div className="break-words font-bold text-[color:var(--ink)]">
                {selectedService.name}{selectedVariant ? ` · ${selectedVariant.name}` : ""}
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[color:var(--muted)]">
                <span className="inline-flex items-center gap-1">
                  <IconClock className="h-3.5 w-3.5 shrink-0" /> {totalDuration} min
                </span>
                {p.chosenSlot && (
                  <>
                    <span>·</span>
                    <span className="break-words">{formatLongDate(p.dateStr)}, {p.chosenSlot.label}</span>
                  </>
                )}
              </div>
              {deliverySurcharge > 0 && (
                <div className="flex items-center justify-between gap-2 pt-1 text-[color:var(--muted)]">
                  <span>Callout fee</span>
                  <span className="shrink-0 tabular-nums">{fmtNaira(deliverySurcharge)}</span>
                </div>
              )}
              {equipmentFee > 0 && (
                <div className="flex items-center justify-between gap-2 text-[color:var(--muted)]">
                  <span>Equipment</span>
                  <span className="shrink-0 tabular-nums">{fmtNaira(equipmentFee)}</span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2 border-t border-[color:var(--line)] pt-2.5 text-sm font-bold text-[color:var(--ink)]">
                <span>Total</span>
                <span className="shrink-0 tabular-nums">{fmtNaira(netPayable)}</span>
              </div>
              <CurrencyEstimateNote slug={p.slug} baseAmount={netPayable} country={selectedCountry || visitorCountry} />
            </div>
          )}

          {supportsHotelGuests && (
            <div className="grid grid-cols-2 gap-2">
              {(["EXTERNAL", "HOTEL_GUEST"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={p.customerType === t}
                  onClick={() => p.onCustomerTypeChange(t)}
                  className={`min-w-0 rounded-xl border px-2.5 py-2.5 text-[11px] font-semibold leading-snug transition sm:px-3 sm:text-xs ${
                    p.customerType === t
                      ? "border-[color:var(--ink)] bg-[color:var(--ink)] text-white"
                      : "border-[color:var(--line-strong)] bg-[color:var(--surface)] text-[color:var(--ink-2)]"
                  }`}
                >
                  {t === "EXTERNAL" ? "Walk-in / Day guest" : "In-house hotel guest"}
                </button>
              ))}
            </div>
          )}

          {supportsHotelGuests && p.customerType === "HOTEL_GUEST" && (
            <input
              value={p.roomNumber}
              onChange={(e) => p.onRoomNumberChange(e.target.value)}
              placeholder="Room number"
              className="spa-field min-w-0"
            />
          )}

          <div className="space-y-2.5">
            <input
              required
              value={p.customerName}
              onChange={(e) => p.onCustomerNameChange(e.target.value)}
              placeholder="Full name"
              className="spa-field min-w-0"
            />
            <input
              required
              type="tel"
              value={p.customerPhone}
              onChange={(e) => p.onCustomerPhoneChange(e.target.value)}
              placeholder="Phone number"
              className="spa-field min-w-0"
            />
            <input
              type="email"
              required={p.bookPayMode === "PAY_ONLINE"}
              value={p.customerEmail}
              onChange={(e) => p.onCustomerEmailChange(e.target.value)}
              placeholder={p.bookPayMode === "PAY_ONLINE" ? "Email (required for receipt)" : "Email (optional)"}
              className="spa-field min-w-0"
            />
            <textarea
              rows={2}
              value={p.notes}
              onChange={(e) => p.onNotesChange(e.target.value)}
              placeholder="Pressure preferences, allergies or notes (optional)"
              className="spa-field min-w-0"
            />
          </div>

          {(() => {
            const policy = p.spa.onlinePaymentMode || 'PAY_ONLINE';
            const canOnline = p.onlinePaymentAvailable && policy !== 'PAY_AT_SPA';
            const canSpa = policy !== 'PAY_ONLINE' || !p.onlinePaymentAvailable;
            if (canOnline && canSpa) {
              return (
                <div className="space-y-1.5">
                  <div className="spa-label">Payment method</div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      aria-pressed={p.bookPayMode === "PAY_ONLINE"}
                      onClick={() => p.onBookPayModeChange("PAY_ONLINE")}
                      className={`rounded-xl border px-3 py-2.5 text-left transition ${
                        p.bookPayMode === "PAY_ONLINE"
                          ? "border-[color:var(--brand-deep)] bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]"
                          : "border-[color:var(--line-strong)] bg-[color:var(--surface)] text-[color:var(--ink-2)]"
                      }`}
                    >
                      <p className="text-xs font-semibold">Pay online now</p>
                      <p className="text-[10px] opacity-80">Instant confirmation</p>
                    </button>
                    <button
                      type="button"
                      aria-pressed={p.bookPayMode === "PAY_AT_SPA"}
                      onClick={() => p.onBookPayModeChange("PAY_AT_SPA")}
                      className={`rounded-xl border px-3 py-2.5 text-left transition ${
                        p.bookPayMode === "PAY_AT_SPA"
                          ? "border-[color:var(--brand-deep)] bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]"
                          : "border-[color:var(--line-strong)] bg-[color:var(--surface)] text-[color:var(--ink-2)]"
                      }`}
                    >
                      <p className="text-xs font-semibold">Pay at spa</p>
                      <p className="text-[10px] opacity-80">Pay on arrival</p>
                    </button>
                  </div>
                </div>
              );
            }
            if (canOnline) {
              return (
                <div className="space-y-1.5">
                  <div className="spa-label">Payment method</div>
                  <div className="flex items-center justify-between rounded-xl border border-[color:var(--brand-deep)] bg-[color:var(--brand-soft)] px-3.5 py-2.5 text-[color:var(--brand-text)]">
                    <div>
                      <p className="text-xs font-semibold">Pay online now</p>
                      <p className="text-[10px] opacity-80">Secure payment · Instant confirmation</p>
                    </div>
                    <IconShield className="h-4 w-4 shrink-0" />
                  </div>
                </div>
              );
            }
            return (
              <div className="space-y-1.5">
                <div className="spa-label">Payment method</div>
                <div className="flex items-center justify-between rounded-xl border border-[color:var(--line-strong)] bg-[color:var(--surface)] px-3.5 py-2.5 text-[color:var(--ink)]">
                  <div>
                    <p className="text-xs font-semibold">Pay at spa</p>
                    <p className="text-[10px] text-[color:var(--muted)]">Complete payment upon arrival</p>
                  </div>
                </div>
              </div>
            );
          })()}

          {p.bookPayMode === "PAY_ONLINE" && activeLoyalty?.isEnabled && p.portalData?.authenticated && walletBalance > 0 && (
            <div className="space-y-2 rounded-2xl border border-[color:var(--champagne-line)] bg-[color:var(--champagne-soft)] p-3.5 text-xs">
              <label className="flex cursor-pointer items-center justify-between gap-2 font-semibold text-[#6e5220]">
                <span>Use {walletBalance.toLocaleString()} pts</span>
                <input
                  type="checkbox"
                  checked={p.useBookPoints}
                  onChange={(e) => p.onUseBookPointsChange(e.target.checked)}
                  className="h-4 w-4 accent-[color:var(--brand-deep)]"
                />
              </label>
              {p.useBookPoints && activeLoyalty.allowPartialRedemption && (
                <input
                  type="number"
                  min={0}
                  max={walletBalance}
                  value={p.requestedBookPoints}
                  onChange={(e) => p.onRequestedBookPointsChange(e.target.value)}
                  placeholder="Points to apply (blank = max)"
                  className="spa-field min-h-[38px] min-w-0 py-1.5 text-xs"
                />
              )}
            </div>
          )}

          {p.bookPayMode === "PAY_ONLINE" && (
            <div className="min-w-0 space-y-2 rounded-2xl border border-[color:var(--champagne-line)] bg-[color:var(--surface)] p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[color:var(--ink)]">E-Gift Card</span>
                {p.appliedBookGiftCard && (
                  <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-600">
                    -{fmtNaira(giftCardDiscount)} applied
                  </span>
                )}
              </div>
              {p.appliedBookGiftCard ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-[color:var(--ink)]">
                  <span className="min-w-0 truncate">
                    <code>{p.appliedBookGiftCard.code}</code> · bal {fmtNaira(p.appliedBookGiftCard.remainingBalance)}
                  </span>
                  <button
                    type="button"
                    onClick={p.onRemoveBookGiftCard}
                    className="shrink-0 font-semibold text-rose-500 hover:underline"
                  >
                    Remove
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    value={p.bookGiftCardInput}
                    onChange={(e) => p.onBookGiftCardInputChange(e.target.value)}
                    placeholder="Enter code (e.g. GIFT-XXXXXX-XXXX)"
                    className="spa-field min-h-[40px] w-full min-w-0 flex-1 text-xs uppercase tracking-wider"
                  />
                  <button
                    type="button"
                    disabled={p.checkingBookGiftCard || !p.bookGiftCardInput.trim()}
                    onClick={p.onApplyBookGiftCard}
                    className="spa-button spa-button-outline min-h-[40px] w-full shrink-0 px-4 text-xs sm:w-auto"
                  >
                    {p.checkingBookGiftCard ? "Checking…" : "Apply"}
                  </button>
                </div>
              )}
              {p.bookGiftCardError && (
                <p className="text-[11px] font-medium text-rose-500">{p.bookGiftCardError}</p>
              )}
            </div>
          )}

          {p.bookPayMode === "PAY_AT_SPA" && p.onlinePaymentAvailable && (
            <p className="text-[11px] text-[color:var(--muted)]">
              Have an E-Gift Card? Switch to <strong>Pay online now</strong> above to apply it to this booking.
            </p>
          )}

          {p.bookError && (
            <p role="alert" className="rounded-xl border border-[#f5cbc7] bg-[#fdecea] px-3 py-2 text-xs font-medium text-[#9e352e]">
              {p.bookError}
            </p>
          )}

          <button type="submit" disabled={p.submitting || !p.chosenSlot} className="spa-button spa-button-ink w-full">
            {p.submitting && (
              <span className="spa-spin h-4 w-4 rounded-full border-2 border-white/30 border-t-white" />
            )}
            {p.submitting
              ? "Confirming..."
              : p.bookPayMode === "PAY_ONLINE"
                ? finalPayable === 0 && giftCardDiscount > 0
                  ? "Confirm with E-Gift Card"
                  : finalPayable === 0 && pointsPreview && pointsPreview.pointsUsed > 0
                    ? "Confirm with points"
                    : `Book & pay ${fmtNaira(finalPayable)}`
                : "Confirm appointment"}
          </button>

          {!p.chosenSlot && (
            <p className="text-center text-[11px] font-medium text-[color:var(--brand-text)]">
              Select an available date and time slot in Step 2 to enable confirmation.
            </p>
          )}

          <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-[color:var(--muted)]">
            <IconShield className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>Instant confirmation. Reschedule or cancel online up to 2 hours before your visit.</span>
          </p>
        </section>
      </form>
    </div>
  );
}
