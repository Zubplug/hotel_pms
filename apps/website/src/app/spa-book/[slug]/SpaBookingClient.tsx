"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { SpaLanguageSwitcher } from "./components/SpaLocaleProvider";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  selectSpaConsentTemplatesForVariant,
  selectSpaFormFieldsForVariant,
  validateSpaIntakeAndConsents,
  type SpaServiceHubKey,
} from "@hotel-pms/types";
import {
  DELIVERY_MODE_META,
  computeOnlinePointsPreview,
  downloadIcs,
  fmtNaira,
  getDisplaySpaName,
  getFirstEnabledHubPath,
  isHubCategoryEnabled,
  sanitizeZone,
  shouldShowOrganizationEyebrow,
  spaPortalHref,
  toLocalDateStr,
  type AccountLookupResult,
  type DeliveryMode,
  type EquipmentItem,
  type ExploreFilter,
  type LoyaltyProgramPublic,
  type MembershipPlanItem,
  type PackageItem,
  type PaidReceiptPayload,
  type PortalAppointment,
  type PortalData,
  type PortalTab,
  type RetailProductItem,
  type ServiceItem,
  type SlotOption,
  type SpaInfo,
  type TherapistItem,
} from "./components/types";
import { useSpaCart } from "./components/useSpaCart";
import {
  IconBag,
  IconBell,
  IconCalendar,
  IconChat,
  IconCheck,
  IconCompass,
  IconHome,
  IconLeaf,
  IconLifeBuoy,
  IconPin,
  IconUser,
} from "./components/Icons";
import { HomeView } from "./components/HomeView";
import { ExploreView } from "./components/ExploreView";
import { ConsultationView } from "./components/ConsultationView";
import { BookingsView } from "./components/BookingsView";
import { SupportView } from "./components/SupportView";
import { ShopView } from "./components/ShopView";
import { BookingFlowView } from "./components/BookingFlowView";
import { ProfileView } from "./components/ProfileView";
import { ServiceDetailSheet } from "./components/ServiceDetailSheet";
import { NotificationsDrawer } from "./components/NotificationsDrawer";
import { InstallPrompt } from "./components/InstallPrompt";

export function SpaBookingClient(props: {
  slug: string;
  source?: string | null;
  zone?: string | null;
  initialTab?: string | null;
  spa: SpaInfo;
  locations: Array<{ id: string; name: string; code: string }>;
  services: ServiceItem[];
  therapists: TherapistItem[];
  equipment?: EquipmentItem[];
  packages?: PackageItem[];
  membershipPlans?: MembershipPlanItem[];
  retailProducts?: RetailProductItem[];
  popularServiceIds?: string[];
  onlinePaymentAvailable?: boolean;
  loyaltyProgram?: LoyaltyProgramPublic | null;
}) {
  const {
    slug,
    source,
    zone,
    initialTab,
    spa,
    locations,
    services,
    therapists,
    equipment = [],
    packages = [],
    membershipPlans = [],
    retailProducts = [],
    popularServiceIds = [],
    onlinePaymentAvailable = false,
    loyaltyProgram = null,
  } = props;

  const router = useRouter();
  const [isStandaloneApp, setIsStandaloneApp] = useState(false);
  const isInSpaMode = source === "qr" && !isStandaloneApp;
  const supportsHotelGuests = spa.propertyType !== "STANDALONE_SPA";
  const safeZone = sanitizeZone(zone);
  const displaySpaName = getDisplaySpaName(spa.name);
  const showOrgEyebrow = shouldShowOrganizationEyebrow(spa.organizationName, displaySpaName);

  const normalizedInitialTab: PortalTab = (() => {
    const up = (initialTab || "").toUpperCase();
    if (
      ["HOME", "EXPLORE", "BOOK", "SHOP", "CONSULTATION", "BOOKINGS", "PROFILE", "SUPPORT"].includes(up)
    ) {
      return up as PortalTab;
    }
    return "HOME";
  })();

  const [tab, setTab] = useState<PortalTab>(normalizedInitialTab);
  const [prevTab, setPrevTab] = useState<PortalTab>("HOME");
  const [exploreFilter, setExploreFilter] = useState<ExploreFilter>("ALL");
  const [selectedLocCode, setSelectedLocCode] = useState(spa.code);
  const [detailService, setDetailService] = useState<ServiceItem | null>(null);
  const [notifOpen, setNotifOpen] = useState(false);

  // Booking flow state
  const [selectedServiceId, setSelectedServiceId] = useState(services[0]?.id ?? "");
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>([]);
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>("IN_SPA");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [selectedDeliveryZoneId, setSelectedDeliveryZoneId] = useState("");
  const [selectedEquipmentId, setSelectedEquipmentId] = useState("");
  const [preferredTherapistId, setPreferredTherapistId] = useState("");
  const [consultationChannel, setConsultationChannel] = useState<"CHAT" | "VOICE" | "VIDEO">("CHAT");
  const [dateStr, setDateStr] = useState(() => toLocalDateStr(new Date()));
  const [slots, setSlots] = useState<SlotOption[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [chosenSlot, setChosenSlot] = useState<SlotOption | null>(null);

  const [customerType, setCustomerType] = useState<"EXTERNAL" | "HOTEL_GUEST">("EXTERNAL");
  const [roomNumber, setRoomNumber] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [notes, setNotes] = useState("");
  const [intakeValues, setIntakeValues] = useState<Record<string, string>>({});
  const [consentSigned, setConsentSigned] = useState<Record<string, string>>({});
  const [patchTestDate, setPatchTestDate] = useState("");
  const [bookPayMode, setBookPayMode] = useState<"PAY_AT_SPA" | "PAY_ONLINE">("PAY_AT_SPA");
  const [submitting, setSubmitting] = useState(false);
  const [bookError, setBookError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<{
    appointmentNumber: string;
    serviceName: string;
    scheduledStart: string;
    confirmationIcs: string;
    consultationRoomId?: string | null;
    consultationAccessToken?: string | null;
  } | null>(null);

  // Storefront bag (persisted across dedicated category pages) & payment receipt
  const { cart, addToCart, decCartLine, removeCartLine, clearCart } = useSpaCart(slug, selectedLocCode);
  const [shopError, setShopError] = useState<string | null>(null);
  const [shopPaying, setShopPaying] = useState(false);
  const [verifyingPayment, setVerifyingPayment] = useState(false);
  const [paidReceipt, setPaidReceipt] = useState<PaidReceiptPayload | null>(null);
  const [useBookPoints, setUseBookPoints] = useState(false);
  const [requestedBookPoints, setRequestedBookPoints] = useState("");
  const [useShopPoints, setUseShopPoints] = useState(false);
  const [requestedShopPoints, setRequestedShopPoints] = useState("");
  const [bookGiftCardInput, setBookGiftCardInput] = useState("");
  const [appliedBookGiftCard, setAppliedBookGiftCard] = useState<{ code: string; remainingBalance: number } | null>(null);
  const [bookGiftCardError, setBookGiftCardError] = useState<string | null>(null);
  const [checkingBookGiftCard, setCheckingBookGiftCard] = useState(false);

  // Customer OTP portal state
  const [portalLoading, setPortalLoading] = useState(false);
  const [portalData, setPortalData] = useState<PortalData | null>(null);
  const [otpEmail, setOtpEmail] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [otpDevHint, setOtpDevHint] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [profileForm, setProfileForm] = useState({
    firstName: "",
    lastName: "",
    phone: "",
    massagePressure: "MEDIUM" as "LIGHT" | "MEDIUM" | "FIRM" | "DEEP",
    favoriteScent: "",
    allergies: "",
    notes: "",
  });
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);

  // An installed app always opens the full portal, even if it was installed from a QR link.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const standalone = ["standalone", "fullscreen", "minimal-ui", "window-controls-overlay"].some((mode) => {
      try {
        return window.matchMedia(`(display-mode: ${mode})`).matches;
      } catch {
        return false;
      }
    });
    if (!standalone) return;
    setIsStandaloneApp(true);
    const url = new URL(window.location.href);
    if (url.searchParams.has("source") || url.searchParams.has("zone")) {
      url.searchParams.delete("source");
      url.searchParams.delete("zone");
      window.history.replaceState({}, "", url.toString());
    }
  }, []);

  // Keep the guest type and delivery type valid for this business and service.
  useEffect(() => {
    if (!supportsHotelGuests && customerType === "HOTEL_GUEST") {
      setCustomerType("EXTERNAL");
      setRoomNumber("");
    }
  }, [supportsHotelGuests, customerType]);

  useEffect(() => {
    const svc = services.find((s) => s.id === selectedServiceId);
    const allowed = (svc?.supportedDeliveryModes?.length
      ? svc.supportedDeliveryModes
      : ["IN_SPA"]
    ).filter(
      (m): m is DeliveryMode =>
        m in DELIVERY_MODE_META && (supportsHotelGuests || m !== "HOTEL_ROOM"),
    );
    if (allowed.length === 0) return;
    if (!allowed.includes(deliveryMode)) {
      setDeliveryMode(allowed.includes("IN_SPA") ? "IN_SPA" : allowed[0]);
    }
  }, [services, selectedServiceId, supportsHotelGuests, deliveryMode]);

  // Guest quick lookup state
  const [lookupQuery, setLookupQuery] = useState("");
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [accountData, setAccountData] = useState<AccountLookupResult | null>(null);

  const brandColor = useMemo(() => {
    const raw = (spa.primaryColor || "").trim();
    return /^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(raw) ? raw : "#1E6B5C";
  }, [spa.primaryColor]);

  const navigateTab = useCallback(
    (next: PortalTab) => {
      if (next === "SHOP") {
        router.push(spaPortalHref(slug, "/products", { location: selectedLocCode }));
        return;
      }
      if (next === "CONSULTATION") {
        router.push(spaPortalHref(slug, "/consultations", { location: selectedLocCode }));
        return;
      }
      if (next === "BOOKINGS") {
        router.push(spaPortalHref(slug, "/my-bookings", { location: selectedLocCode }));
        return;
      }
      if (next === "SUPPORT") {
        router.push(spaPortalHref(slug, "/support", { location: selectedLocCode }));
        return;
      }
      setTab((cur) => {
        if (cur !== next && next === "BOOK") setPrevTab(cur);
        return next;
      });
      if (typeof window !== "undefined") {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    },
    [router, slug, selectedLocCode],
  );

  const openExploreCategory = useCallback(
    (filter: ExploreFilter) => {
      setExploreFilter(filter);
      navigateTab("EXPLORE");
    },
    [navigateTab],
  );

  const openBookService = useCallback(
    (service: ServiceItem, therapistId?: string) => {
      setConfirmed(null);
      setBookError(null);
      setSelectedServiceId(service.id);
      setSelectedVariantId(null);
      setSelectedAddonIds([]);
      setPreferredTherapistId(therapistId ?? "");
      if (service.isConsultation) {
        const ch = (service.consultationChannels?.[0] || "CHAT") as "CHAT" | "VOICE" | "VIDEO";
        setConsultationChannel(ch);
      }
      navigateTab("BOOK");
    },
    [navigateTab],
  );

  const handleRebookAppointment = useCallback(
    (appt: PortalAppointment) => {
      const first = appt.treatments[0];
      const svc = first?.spaServiceId ? services.find((s) => s.id === first.spaServiceId) : undefined;
      if (svc) {
        openBookService(svc, first?.therapistId ?? undefined);
      } else {
        navigateTab("EXPLORE");
      }
    },
    [services, openBookService, navigateTab],
  );

  const loadCustomerPortal = useCallback(async () => {
    setPortalLoading(true);
    try {
      const res = await fetch(
        `/api/public/spa/${encodeURIComponent(slug)}/portal?location=${encodeURIComponent(selectedLocCode)}`,
      );
      if (!res.ok) {
        setPortalData(null);
        return;
      }
      const json: PortalData = await res.json();
      setPortalData(json);
      if (json.guest) {
        const prefs = json.guest.preferences || {};
        setProfileForm({
          firstName: json.guest.firstName || "",
          lastName: json.guest.lastName || "",
          phone: json.guest.phone || "",
          massagePressure: prefs.massagePressure || "MEDIUM",
          favoriteScent: prefs.favoriteScent || "",
          allergies: prefs.allergies || "",
          notes: json.guest.notes || "",
        });
        setCustomerName((prev) => prev || `${json.guest?.firstName || ""} ${json.guest?.lastName || ""}`.trim());
        setCustomerPhone((prev) => prev || json.guest?.phone || "");
        setCustomerEmail((prev) => prev || json.guest?.email || json.email || "");
      }
    } catch {
      setPortalData(null);
    } finally {
      setPortalLoading(false);
    }
  }, [slug, selectedLocCode]);

  useEffect(() => {
    void loadCustomerPortal();
  }, [loadCustomerPortal]);

  // Verify redirect return from Paystack / Flutterwave
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const ref = params.get("paymentRef") || params.get("reference") || params.get("trxref");
    if (!ref) return;

    setVerifyingPayment(true);
    fetch(`/api/public/spa/${encodeURIComponent(slug)}/checkout/verify?reference=${encodeURIComponent(ref)}`)
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Unable to verify online payment");
        if (json.receipt) {
          setPaidReceipt(json.receipt);
          clearCart();
          void loadCustomerPortal();
        }
      })
      .catch((err) => {
        setShopError(err instanceof Error ? err.message : "Payment verification failed");
      })
      .finally(() => {
        setVerifyingPayment(false);
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete("paymentRef");
        cleanUrl.searchParams.delete("reference");
        cleanUrl.searchParams.delete("trxref");
        window.history.replaceState({}, "", cleanUrl.toString());
      });
  }, [slug, loadCustomerPortal, clearCart]);

  const fetchSlots = useCallback(async () => {
    if (!selectedServiceId || !dateStr) return;
    setLoadingSlots(true);
    setChosenSlot(null);
    try {
      const qs = new URLSearchParams({
        location: selectedLocCode,
        serviceId: selectedServiceId,
        date: dateStr,
        deliveryMode,
      });
      if (preferredTherapistId) qs.set("therapistId", preferredTherapistId);
      const svcForSlots = services.find((s) => s.id === selectedServiceId);
      const variantForSlots =
        selectedVariantId ??
        svcForSlots?.variants?.find((v) => v.isDefault)?.id ??
        svcForSlots?.variants?.[0]?.id ??
        null;
      if (variantForSlots) qs.set("variantId", variantForSlots);
      const res = await fetch(`/api/public/spa/${encodeURIComponent(slug)}?${qs.toString()}`);
      const json = await res.json();
      setSlots(json.suggestions ?? []);
    } catch {
      setSlots([]);
    } finally {
      setLoadingSlots(false);
    }
  }, [slug, selectedLocCode, selectedServiceId, selectedVariantId, services, dateStr, preferredTherapistId, deliveryMode]);

  useEffect(() => {
    if (tab === "BOOK") void fetchSlots();
  }, [tab, fetchSlots]);

  function changeLocation(code: string) {
    if (!code || code === selectedLocCode) return;
    setSelectedLocCode(code);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.pathname = `/spa-book/${encodeURIComponent(slug)}`;
      url.searchParams.set("location", code);
      window.location.assign(url.toString());
    }
  }

  async function handleConfirmBooking(e: React.FormEvent) {
    e.preventDefault();
    const selectedService = services.find((s) => s.id === selectedServiceId) ?? null;
    if (!chosenSlot || !selectedService) {
      setBookError("Please select an available time slot.");
      return;
    }
    const selectedVariant =
      (selectedVariantId
        ? selectedService.variants?.find((v) => v.id === selectedVariantId)
        : selectedService.variants?.find((v) => v.isDefault) ?? selectedService.variants?.[0]) ?? null;
    const selectedAddons = (selectedService.addons ?? []).filter(
      (a) => (!a.variantId || a.variantId === selectedVariant?.id) && selectedAddonIds.includes(a.id),
    );
    const formFields = selectSpaFormFieldsForVariant(selectedService.formFields ?? [], selectedVariant?.id ?? null);
    const consentTemplates = selectSpaConsentTemplatesForVariant(
      selectedService.consentTemplates ?? [],
      selectedVariant?.id ?? null,
    );
    const intakesForSubmit = formFields.map((f) => ({
      fieldKey: f.fieldKey,
      label: f.label,
      value: intakeValues[f.fieldKey] ?? "",
    }));
    const consentsForSubmit = consentTemplates.map((t) => ({
      templateId: t.id,
      title: t.title,
      body: t.body,
      version: t.version,
      signedName: consentSigned[t.id] ?? "",
    }));
    const intakeErrors = validateSpaIntakeAndConsents({
      fields: formFields,
      consentTemplates,
      intakes: intakesForSubmit,
      consents: consentsForSubmit,
    });
    if (intakeErrors.length > 0) {
      setBookError(intakeErrors[0]);
      return;
    }
    if ((deliveryMode === "HOME_SERVICE" || deliveryMode === "OFFICE_SERVICE") && !deliveryAddress.trim()) {
      setBookError("Please provide your street or office address for callout service.");
      return;
    }
    const effectiveCustomerType: "EXTERNAL" | "HOTEL_GUEST" =
      supportsHotelGuests && customerType === "HOTEL_GUEST" ? "HOTEL_GUEST" : "EXTERNAL";
    if (bookPayMode === "PAY_ONLINE" && !customerEmail.trim()) {
      setBookError("Email address is required for online payment receipt.");
      return;
    }

    const activeLoyalty = portalData?.loyalty?.program ?? loyaltyProgram;
    const walletBalance = portalData?.authenticated ? Number(portalData.loyalty?.account?.pointsBalance ?? 0) : 0;
    const totalEstimate =
      Number(selectedVariant?.price ?? selectedService.price) +
      selectedAddons.reduce((s, a) => s + Number(a.price), 0);
    const pointsPreview =
      useBookPoints && activeLoyalty?.isEnabled && walletBalance > 0
        ? computeOnlinePointsPreview({
            billTotal: totalEstimate,
            pointsBalance: walletBalance,
            requestedPoints: requestedBookPoints.trim() ? Number(requestedBookPoints) : null,
            program: activeLoyalty,
          })
        : null;

    setSubmitting(true);
    setBookError(null);
    try {
      if (bookPayMode === "PAY_ONLINE") {
        const res = await fetch(`/api/public/spa/${encodeURIComponent(slug)}/checkout`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            locationCode: selectedLocCode,
            zone: safeZone || undefined,
            kind: "APPOINTMENT_PREPAY",
            customerName,
            customerPhone,
            customerEmail: customerEmail.trim(),
            redeemPoints: pointsPreview && pointsPreview.pointsUsed > 0 ? pointsPreview.pointsUsed : undefined,
            giftCardCode: appliedBookGiftCard?.code ?? undefined,
            appointment: {
              spaServiceId: selectedService.id,
              variantId: selectedVariant?.id ?? null,
              addonIds: selectedAddons.map((a) => a.id),
              therapistId: chosenSlot.therapistId,
              roomId: chosenSlot.roomId,
              resourceId: chosenSlot.resourceId ?? null,
              equipmentId: selectedEquipmentId || null,
              deliveryMode,
              deliveryAddress:
                deliveryMode === "HOME_SERVICE" || deliveryMode === "OFFICE_SERVICE"
                  ? deliveryAddress.trim()
                  : null,
              deliveryZoneId:
                deliveryMode === "HOME_SERVICE" || deliveryMode === "OFFICE_SERVICE"
                  ? selectedDeliveryZoneId || null
                  : null,
              scheduledStartIso: chosenSlot.startIso,
              customerType: effectiveCustomerType,
              roomNumber: effectiveCustomerType === "HOTEL_GUEST" ? roomNumber : null,
              notes: [notes?.trim(), safeZone ? `Zone: ${safeZone}` : null].filter(Boolean).join(" | ") || null,
              consultationChannel: selectedService.isConsultation ? consultationChannel : null,
              intakes: intakesForSubmit,
              consents: consentsForSubmit,
              patchTestDate: patchTestDate || null,
            },
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Unable to initialize online payment");
        if (json.instantPaidByPoints && json.receipt) {
          setPaidReceipt(json.receipt);
          setChosenSlot(null);
          setUseBookPoints(false);
          setRequestedBookPoints("");
          setAppliedBookGiftCard(null);
          setBookGiftCardInput("");
          setBookGiftCardError(null);
          void loadCustomerPortal();
          return;
        }
        window.location.href = json.authorizationUrl;
        return;
      }

      const res = await fetch(`/api/public/spa/${encodeURIComponent(slug)}/book`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locationCode: selectedLocCode,
          spaServiceId: selectedService.id,
          variantId: selectedVariant?.id ?? null,
          addonIds: selectedAddons.map((a) => a.id),
          therapistId: chosenSlot.therapistId,
          roomId: chosenSlot.roomId,
          resourceId: chosenSlot.resourceId ?? null,
          equipmentId: selectedEquipmentId || null,
          deliveryMode,
          deliveryAddress:
            deliveryMode === "HOME_SERVICE" || deliveryMode === "OFFICE_SERVICE"
              ? deliveryAddress.trim()
              : null,
          deliveryZoneId:
            deliveryMode === "HOME_SERVICE" || deliveryMode === "OFFICE_SERVICE"
              ? selectedDeliveryZoneId || null
              : null,
          scheduledStartIso: chosenSlot.startIso,
          customerType: effectiveCustomerType,
          customerName,
          customerPhone,
          customerEmail: customerEmail || null,
          roomNumber: effectiveCustomerType === "HOTEL_GUEST" ? roomNumber : null,
          notes: [notes?.trim(), safeZone ? `Zone: ${safeZone}` : null].filter(Boolean).join(" | ") || null,
          consultationChannel: selectedService.isConsultation ? consultationChannel : null,
          intakes: intakesForSubmit,
          consents: consentsForSubmit,
          patchTestDate: patchTestDate || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to complete booking");
      setConfirmed({
        appointmentNumber: json.appointment.appointmentNumber,
        serviceName: json.appointment.serviceName,
        scheduledStart: json.appointment.scheduledStart,
        confirmationIcs: json.confirmationIcs,
        consultationRoomId: json.consultationRoomId ?? json.appointment?.consultationRoomId ?? null,
        consultationAccessToken: json.consultationAccessToken ?? json.appointment?.consultationAccessToken ?? null,
      });
      void loadCustomerPortal();
    } catch (err) {
      setBookError(err instanceof Error ? err.message : "Booking failed");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStorefrontCheckout(e: React.FormEvent) {
    e.preventDefault();
    if (cart.length === 0) {
      setShopError("Add at least one item to your bag.");
      return;
    }
    if (!customerEmail.trim()) {
      setShopError("Email address is required for online checkout.");
      return;
    }
    const activeLoyalty = portalData?.loyalty?.program ?? loyaltyProgram;
    const walletBalance = portalData?.authenticated ? Number(portalData.loyalty?.account?.pointsBalance ?? 0) : 0;
    const subtotal = cart.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
    const preview =
      useShopPoints && activeLoyalty?.isEnabled && walletBalance > 0
        ? computeOnlinePointsPreview({
            billTotal: subtotal,
            pointsBalance: walletBalance,
            requestedPoints: requestedShopPoints.trim() ? Number(requestedShopPoints) : null,
            program: activeLoyalty,
          })
        : null;

    setShopPaying(true);
    setShopError(null);
    try {
      const res = await fetch(`/api/public/spa/${encodeURIComponent(slug)}/checkout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locationCode: selectedLocCode,
          zone: safeZone || undefined,
          kind: "STOREFRONT_CART",
          customerName,
          customerPhone,
          customerEmail: customerEmail.trim(),
          redeemPoints: preview && preview.pointsUsed > 0 ? preview.pointsUsed : undefined,
          items: cart.map((c) => ({ type: c.type, id: c.id, quantity: c.quantity })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to initialize checkout");
      if (json.instantPaidByPoints && json.receipt) {
        setPaidReceipt(json.receipt);
        clearCart();
        setUseShopPoints(false);
        setRequestedShopPoints("");
        void loadCustomerPortal();
        return;
      }
      window.location.href = json.authorizationUrl;
    } catch (err) {
      setShopError(err instanceof Error ? err.message : "Checkout failed");
    } finally {
      setShopPaying(false);
    }
  }

  async function handleRequestOtp(e: React.FormEvent) {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    try {
      const res = await fetch(`/api/public/spa/${encodeURIComponent(slug)}/auth`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "REQUEST_OTP", email: otpEmail.trim(), locationCode: selectedLocCode }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not send code");
      setOtpSent(true);
      setOtpDevHint(json.devPreviewCode || null);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    try {
      const res = await fetch(`/api/public/spa/${encodeURIComponent(slug)}/auth`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "VERIFY_OTP",
          email: otpEmail.trim(),
          code: otpCode.trim(),
          locationCode: selectedLocCode,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Invalid code");
      setOtpSent(false);
      setOtpCode("");
      setOtpDevHint(null);
      await loadCustomerPortal();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Verification failed");
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleLogout() {
    await fetch(`/api/public/spa/${encodeURIComponent(slug)}/auth`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "LOGOUT" }),
    });
    setPortalData(null);
    setOtpSent(false);
    setOtpCode("");
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setProfileSaving(true);
    setProfileNotice(null);
    try {
      const res = await fetch(
        `/api/public/spa/${encodeURIComponent(slug)}/portal?location=${encodeURIComponent(selectedLocCode)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            firstName: profileForm.firstName.trim(),
            lastName: profileForm.lastName.trim(),
            phone: profileForm.phone.trim() || null,
            notes: profileForm.notes.trim() || null,
            preferences: {
              massagePressure: profileForm.massagePressure,
              favoriteScent: profileForm.favoriteScent.trim() || undefined,
              allergies: profileForm.allergies.trim() || undefined,
            },
          }),
        },
      );
      if (!res.ok) throw new Error("Could not save preferences");
      setProfileNotice("Preferences saved.");
      await loadCustomerPortal();
    } catch {
      setProfileNotice("Unable to save right now.");
    } finally {
      setProfileSaving(false);
    }
  }

  async function handleLookup(e: React.FormEvent) {
    e.preventDefault();
    if (lookupQuery.trim().length < 4) {
      setLookupError("Enter at least 4 characters (phone, email, or code).");
      return;
    }
    setLookupLoading(true);
    setLookupError(null);
    try {
      const res = await fetch(
        `/api/public/spa/${encodeURIComponent(slug)}/account?q=${encodeURIComponent(lookupQuery.trim())}`,
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Lookup failed");
      setAccountData(json);
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : "Lookup failed");
    } finally {
      setLookupLoading(false);
    }
  }

  const cartCount = cart.reduce((s, c) => s + c.quantity, 0);
  const notifCount = portalData?.authenticated
    ? (portalData.notifications?.length ?? 0) +
      (portalData.appointments?.filter(
        (a) => ["BOOKED", "CONFIRMED"].includes(a.status.toUpperCase()) && new Date(a.scheduledStart).getTime() > Date.now(),
      ).length ?? 0)
    : 0;
  const userInitials = portalData?.guest
    ? `${portalData.guest.firstName?.[0] || ""}${portalData.guest.lastName?.[0] || ""}`.toUpperCase() || "ME"
    : null;

  const consultationEnabled = isHubCategoryEnabled(spa, "CONSULTATIONS");
  const firstServicePath = getFirstEnabledHubPath(spa);

  const allDesktopNav: Array<{ key: string; label: string; href: string; active: boolean; hubKey?: SpaServiceHubKey }> = [
    { key: "HOME", label: "Home", href: spaPortalHref(slug, "", { location: selectedLocCode }), active: tab === "HOME" },
    { key: "TREATMENTS", label: "Treatments", href: spaPortalHref(slug, "/treatments", { location: selectedLocCode }), active: false, hubKey: "TREATMENTS" },
    { key: "SALON", label: "Salon", href: spaPortalHref(slug, "/salon", { location: selectedLocCode }), active: false, hubKey: "SALON" },
    { key: "BEAUTY_MAINTENANCE", label: "Beauty", href: spaPortalHref(slug, "/beauty-maintenance", { location: selectedLocCode }), active: false, hubKey: "BEAUTY_MAINTENANCE" },
    { key: "BARBER", label: "Barber", href: spaPortalHref(slug, "/barber", { location: selectedLocCode }), active: false, hubKey: "BARBER" },
    { key: "PRODUCTS", label: "Products", href: spaPortalHref(slug, "/products", { location: selectedLocCode }), active: false, hubKey: "PRODUCTS" },
    { key: "CONSULTATIONS", label: "Consult", href: spaPortalHref(slug, "/consultations", { location: selectedLocCode }), active: false, hubKey: "CONSULTATIONS" },
    { key: "PACKAGES", label: "VIP", href: spaPortalHref(slug, "/packages", { location: selectedLocCode }), active: false, hubKey: "PACKAGES" },
    { key: "BOOKINGS", label: "Bookings", href: spaPortalHref(slug, "/my-bookings", { location: selectedLocCode }), active: false },
    { key: "SUPPORT", label: "Support", href: spaPortalHref(slug, "/support", { location: selectedLocCode }), active: false },
  ];
  const desktopNav = allDesktopNav.filter(
    (item) => !item.hubKey || isHubCategoryEnabled(spa, item.hubKey),
  );

  return (
    <div className="spa-portal" style={{ "--brand": brandColor } as React.CSSProperties}>
      {/* ── A. Sticky Mobile-First Welcome Header ──────────────────── */}
      <header className="sticky top-0 z-30 border-b border-[color:var(--line)] bg-[var(--surface-glass)] backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3.5 py-2.5 sm:gap-3 sm:px-6 sm:py-3">
          <button
            type="button"
            onClick={() => navigateTab("HOME")}
            className="spa-focus flex min-w-0 items-center gap-2 rounded-2xl text-left sm:gap-2.5"
          >
            {spa.logoUrl ? (
              <img
                src={spa.logoUrl}
                alt={displaySpaName}
                className="h-9 w-9 shrink-0 rounded-2xl object-cover ring-1 ring-[color:var(--line)] sm:h-10 sm:w-10"
              />
            ) : (
              <span
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl text-white shadow-sm sm:h-10 sm:w-10"
                style={{ background: "linear-gradient(135deg, #14261f 0%, var(--brand-deep) 100%)" }}
              >
                <IconLeaf className="h-4.5 w-4.5 text-[#ead8b5] sm:h-5 sm:w-5" />
              </span>
            )}
            <span className="min-w-0">
              {showOrgEyebrow && (
                <span className="block whitespace-normal break-words text-[10px] font-semibold uppercase leading-tight tracking-[0.14em] text-[color:var(--muted)]">
                  {spa.organizationName}
                </span>
              )}
              <span className="spa-display block whitespace-normal break-words text-[15px] font-semibold leading-[1.15] text-[color:var(--ink)] sm:text-[18px]">
                {displaySpaName}
              </span>
            </span>
          </button>

          {/* Desktop nav */}
          <nav aria-label="Spa portal sections" className="hidden shrink-0 items-center gap-0.5 rounded-full border border-[color:var(--line)] bg-white/80 p-1 shadow-sm xl:inline-flex">
            {desktopNav.map((item) => (
              <Link
                key={item.key}
                href={item.href}
                aria-current={item.active ? "page" : undefined}
                onClick={item.key === "HOME" ? (e) => { e.preventDefault(); navigateTab("HOME"); } : undefined}
                className={`inline-flex min-h-[34px] items-center gap-1 rounded-full px-3 text-[11px] font-semibold transition ${
                  item.active
                    ? "bg-[color:var(--ink)] text-white shadow-sm"
                    : "text-[color:var(--ink-2)] hover:bg-[color:var(--canvas-warm)]"
                }`}
              >
                {item.label}
                {item.key === "PRODUCTS" && cartCount > 0 && (
                  <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[color:var(--champagne)] px-1 text-[9px] font-bold text-white">
                    {cartCount}
                  </span>
                )}
              </Link>
            ))}
          </nav>

          {/* Right controls: Branch (desktop), Bag, Notifications, Profile/Avatar */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {locations.length > 1 && (
              <label className="hidden items-center gap-1.5 xl:flex">
                <span className="sr-only">Spa branch</span>
                <IconPin className="h-3.5 w-3.5 text-[color:var(--muted)]" />
                <select
                  value={selectedLocCode}
                  onChange={(e) => changeLocation(e.target.value)}
                  className="spa-field spa-field-select min-h-[36px] max-w-[160px] py-1 text-xs"
                >
                  {locations.map((l) => (
                    <option key={l.id} value={l.code}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <SpaLanguageSwitcher />

            <button
              type="button"
              onClick={() => navigateTab("SHOP")}
              aria-label="Open shopping bag"
              className="spa-icon-button relative"
            >
              <IconBag className="h-4.5 w-4.5" />
              {cartCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-[color:var(--brand-deep)] px-1 text-[9px] font-bold text-white ring-2 ring-white">
                  {cartCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              aria-label="Notifications"
              className="spa-icon-button relative"
            >
              <IconBell className="h-4.5 w-4.5" />
              {notifCount > 0 && (
                <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[color:var(--champagne)] ring-2 ring-white" />
              )}
            </button>

            <button
              type="button"
              onClick={() => navigateTab("PROFILE")}
              aria-label={portalData?.authenticated ? "My profile" : "Sign in"}
              className="spa-icon-button overflow-hidden border-[color:var(--champagne-line)] bg-[color:var(--champagne-soft)] text-xs font-bold text-[#7c5c22]"
            >
              {userInitials ? userInitials : <IconUser className="h-4.5 w-4.5" />}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-1 pt-4 sm:px-6 sm:pb-2 sm:pt-6 lg:pb-6">
        {locations.length > 1 && (
          <div className="mb-4 xl:hidden">
            <select
              aria-label="Select spa branch"
              value={selectedLocCode}
              onChange={(e) => changeLocation(e.target.value)}
              className="spa-field spa-field-select min-h-[40px] py-2 text-xs font-semibold"
            >
              {locations.map((l) => (
                <option key={l.id} value={l.code}>
                  Branch: {l.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {verifyingPayment ? (
          <section className="spa-surface mx-auto flex max-w-lg flex-col items-center gap-3 p-10 text-center">
            <span className="spa-spin h-8 w-8 rounded-full border-2 border-[color:var(--line)] border-t-[color:var(--brand-deep)]" />
            <h2 className="spa-display text-2xl font-semibold">Confirming your payment</h2>
            <p className="text-xs text-[color:var(--muted)]">
              Verifying with the payment provider and preparing your receipt...
            </p>
          </section>
        ) : paidReceipt ? (
          <section className="spa-surface spa-rise mx-auto max-w-xl space-y-4 p-6 sm:p-8">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#e7f4ed] text-[#1a6847]">
                  <IconCheck className="h-5 w-5" />
                </span>
                <div>
                  <span className="spa-eyebrow text-[#1a6847]">Payment confirmed</span>
                  <h2 className="spa-display text-3xl font-semibold">Order #{paidReceipt.orderNumber}</h2>
                  <p className="text-xs text-[color:var(--muted)]">
                    {paidReceipt.customerName} · Ref {paidReceipt.reference}
                  </p>
                </div>
              </div>
              <div className="rounded-2xl bg-[#e7f4ed] px-3.5 py-2 text-right">
                <div className="spa-display text-xl font-semibold text-[#1a6847]">{fmtNaira(paidReceipt.amount)}</div>
                <div className="text-[10px] text-[#357357]">{paidReceipt.provider}</div>
              </div>
            </div>

            {paidReceipt.appointment && (
              <div className="spa-surface-soft space-y-2 p-4 text-xs">
                <div className="font-bold text-[color:var(--ink)]">
                  {paidReceipt.appointment.appointmentNumber} · {paidReceipt.appointment.serviceName}
                </div>
                <div className="text-[color:var(--muted)]">
                  {new Date(paidReceipt.appointment.scheduledStart).toLocaleString([], {
                    dateStyle: "full",
                    timeStyle: "short",
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => downloadIcs(paidReceipt.appointment!.confirmationIcs, paidReceipt.appointment!.appointmentNumber)}
                  className="spa-button spa-button-ink spa-button-sm"
                >
                  <IconCalendar className="h-3.5 w-3.5" /> Add to calendar
                </button>
              </div>
            )}

            {(paidReceipt.issuedPackages?.length || 0) > 0 && (
              <div className="space-y-1.5 text-xs">
                <div className="spa-label">Issued package codes</div>
                {paidReceipt.issuedPackages!.map((pkg) => (
                  <div key={pkg.id} className="spa-surface-soft flex items-center justify-between gap-2 p-3">
                    <span className="font-semibold text-[color:var(--ink)]">{pkg.name}</span>
                    <span className="spa-badge spa-badge-soft font-mono">{pkg.packageCode}</span>
                  </div>
                ))}
              </div>
            )}

            {(paidReceipt.issuedMemberships?.length || 0) > 0 && (
              <div className="space-y-1.5 text-xs">
                <div className="spa-label">Activated memberships</div>
                {paidReceipt.issuedMemberships!.map((mbr) => (
                  <div key={mbr.id} className="spa-surface-soft flex items-center justify-between gap-2 p-3">
                    <span className="font-semibold text-[color:var(--ink)]">{mbr.name}</span>
                    <span className="spa-badge spa-badge-gold font-mono">{mbr.membershipNumber}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setPaidReceipt(null);
                  navigateTab("HOME");
                }}
                className="spa-button spa-button-ink"
              >
                Done
              </button>
            </div>
          </section>
        ) : tab === "HOME" ? (
          <HomeView
            slug={slug}
            spa={spa}
            isInSpaMode={isInSpaMode}
            safeZone={safeZone}
            services={services}
            therapists={therapists}
            packages={packages}
            membershipPlans={membershipPlans}
            retailProducts={retailProducts}
            popularServiceIds={popularServiceIds}
            loyaltyProgram={loyaltyProgram}
            portalData={portalData}
            cart={cart}
            onNavigateTab={navigateTab}
            onExploreCategory={openExploreCategory}
            onBookService={openBookService}
            onOpenServiceDetail={setDetailService}
            onAddToCart={addToCart}
          />
        ) : tab === "EXPLORE" ? (
          <ExploreView
            initialFilter={exploreFilter}
            onFilterChange={setExploreFilter}
            enabledHubCategories={spa.activeHubCategories}
            services={services}
            retailProducts={retailProducts.filter((r) => r.inStock !== false && r.availableQty > 0)}
            packages={packages}
            membershipPlans={membershipPlans}
            cart={cart}
            onBookService={openBookService}
            onOpenServiceDetail={setDetailService}
            onAddToCart={addToCart}
            onOpenShop={() => navigateTab("SHOP")}
          />
        ) : tab === "CONSULTATION" ? (
          <ConsultationView
            slug={slug}
            selectedLocCode={selectedLocCode}
            spa={spa}
            services={services}
            therapists={therapists}
            portalData={portalData}
            onBookService={openBookService}
            onOpenSupport={() => navigateTab("SUPPORT")}
          />
        ) : tab === "SHOP" ? (
          <ShopView
            packages={packages}
            membershipPlans={membershipPlans}
            retailProducts={retailProducts.filter((r) => r.inStock !== false && r.availableQty > 0)}
            cart={cart}
            onlinePaymentAvailable={onlinePaymentAvailable}
            loyaltyProgram={loyaltyProgram}
            portalData={portalData}
            customerName={customerName}
            customerPhone={customerPhone}
            customerEmail={customerEmail}
            onCustomerNameChange={setCustomerName}
            onCustomerPhoneChange={setCustomerPhone}
            onCustomerEmailChange={setCustomerEmail}
            useShopPoints={useShopPoints}
            requestedShopPoints={requestedShopPoints}
            onUseShopPointsChange={setUseShopPoints}
            onRequestedShopPointsChange={setRequestedShopPoints}
            shopPaying={shopPaying}
            shopError={shopError}
            onAddToCart={addToCart}
            onDecCartLine={decCartLine}
            onRemoveCartLine={removeCartLine}
            onCheckout={handleStorefrontCheckout}
          />
        ) : tab === "BOOKINGS" ? (
          <BookingsView
            slug={slug}
            selectedLocCode={selectedLocCode}
            portalData={portalData}
            portalLoading={portalLoading}
            onRefreshPortal={loadCustomerPortal}
            onGoSignIn={() => navigateTab("PROFILE")}
            onGoBook={() => navigateTab("EXPLORE")}
            lookupQuery={lookupQuery}
            onLookupQueryChange={setLookupQuery}
            onLookupSubmit={handleLookup}
            lookupLoading={lookupLoading}
            lookupError={lookupError}
            accountData={accountData}
            onRebookAppointment={handleRebookAppointment}
          />
        ) : tab === "SUPPORT" ? (
          <SupportView slug={slug} selectedLocCode={selectedLocCode} spa={spa} portalData={portalData} />
        ) : tab === "PROFILE" ? (
          <ProfileView
            slug={slug}
            selectedLocCode={selectedLocCode}
            membershipPlans={membershipPlans}
            packages={packages}
            onRefreshPortal={loadCustomerPortal}
            onAddToCart={addToCart}
            onRebookAppointment={handleRebookAppointment}
            portalData={portalData}
            loyaltyProgram={loyaltyProgram}
            otpEmail={otpEmail}
            onOtpEmailChange={setOtpEmail}
            otpSent={otpSent}
            otpCode={otpCode}
            onOtpCodeChange={setOtpCode}
            otpDevHint={otpDevHint}
            authBusy={authBusy}
            authError={authError}
            onRequestOtp={handleRequestOtp}
            onVerifyOtp={handleVerifyOtp}
            onLogout={handleLogout}
            onResetOtp={() => {
              setOtpSent(false);
              setOtpCode("");
              setAuthError(null);
            }}
            profileForm={profileForm}
            onProfileFormChange={setProfileForm}
            profileSaving={profileSaving}
            profileNotice={profileNotice}
            onSaveProfile={handleSaveProfile}
            onNavigate={navigateTab}
            onOpenNotifications={() => setNotifOpen(true)}
          />
        ) : (
          <BookingFlowView
            slug={slug}
            spa={spa}
            isInSpaMode={isInSpaMode}
            services={services}
            therapists={therapists}
            equipment={equipment}
            onlinePaymentAvailable={onlinePaymentAvailable}
            loyaltyProgram={loyaltyProgram}
            portalData={portalData}
            selectedServiceId={selectedServiceId}
            onSelectServiceId={(id) => {
              setSelectedServiceId(id);
              setSelectedVariantId(null);
              setSelectedAddonIds([]);
            }}
            selectedVariantId={selectedVariantId}
            onSelectVariantId={setSelectedVariantId}
            selectedAddonIds={selectedAddonIds}
            onToggleAddonId={(id) =>
              setSelectedAddonIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
            }
            deliveryMode={deliveryMode}
            onDeliveryModeChange={setDeliveryMode}
            deliveryAddress={deliveryAddress}
            onDeliveryAddressChange={(v) => {
              setDeliveryAddress(v);
              if (selectedDeliveryZoneId) setSelectedDeliveryZoneId("");
            }}
            selectedDeliveryZoneId={selectedDeliveryZoneId}
            onDeliveryZoneIdChange={setSelectedDeliveryZoneId}
            selectedEquipmentId={selectedEquipmentId}
            onEquipmentChange={setSelectedEquipmentId}
            preferredTherapistId={preferredTherapistId}
            onPreferredTherapistChange={setPreferredTherapistId}
            consultationChannel={consultationChannel}
            onConsultationChannelChange={setConsultationChannel}
            dateStr={dateStr}
            onDateChange={setDateStr}
            slots={slots}
            loadingSlots={loadingSlots}
            chosenSlot={chosenSlot}
            onChooseSlot={setChosenSlot}
            customerType={customerType}
            onCustomerTypeChange={setCustomerType}
            roomNumber={roomNumber}
            onRoomNumberChange={setRoomNumber}
            customerName={customerName}
            onCustomerNameChange={setCustomerName}
            customerPhone={customerPhone}
            onCustomerPhoneChange={setCustomerPhone}
            customerEmail={customerEmail}
            onCustomerEmailChange={setCustomerEmail}
            notes={notes}
            onNotesChange={setNotes}
            intakeValues={intakeValues}
            onIntakeChange={(k, v) => setIntakeValues((prev) => ({ ...prev, [k]: v }))}
            consentSigned={consentSigned}
            onConsentChange={(id, v) => setConsentSigned((prev) => ({ ...prev, [id]: v }))}
            patchTestDate={patchTestDate}
            onPatchTestDateChange={setPatchTestDate}
            bookPayMode={bookPayMode}
            onBookPayModeChange={setBookPayMode}
            useBookPoints={useBookPoints}
            onUseBookPointsChange={setUseBookPoints}
            requestedBookPoints={requestedBookPoints}
            onRequestedBookPointsChange={setRequestedBookPoints}
            bookGiftCardInput={bookGiftCardInput}
            onBookGiftCardInputChange={(v) => {
              setBookGiftCardInput(v);
              if (bookGiftCardError) setBookGiftCardError(null);
            }}
            appliedBookGiftCard={appliedBookGiftCard}
            bookGiftCardError={bookGiftCardError}
            checkingBookGiftCard={checkingBookGiftCard}
            onApplyBookGiftCard={async () => {
              const code = bookGiftCardInput.trim();
              if (!code) return;
              setCheckingBookGiftCard(true);
              setBookGiftCardError(null);
              try {
                const res = await fetch(`/api/public/spa/${encodeURIComponent(slug)}/gift-cards/validate`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ code, locationCode: selectedLocCode || undefined }),
                });
                const json = await res.json().catch(() => ({}));
                if (!res.ok || !json?.ok) {
                  setAppliedBookGiftCard(null);
                  setBookGiftCardError(json?.error || "Invalid or inactive gift card code.");
                  return;
                }
                setAppliedBookGiftCard({
                  code: String(json.code),
                  remainingBalance: Number(json.remainingBalance || 0),
                });
              } catch {
                setBookGiftCardError("Could not validate gift card code right now.");
              } finally {
                setCheckingBookGiftCard(false);
              }
            }}
            onRemoveBookGiftCard={() => {
              setAppliedBookGiftCard(null);
              setBookGiftCardInput("");
              setBookGiftCardError(null);
            }}
            submitting={submitting}
            bookError={bookError}
            confirmed={confirmed}
            onResetConfirmed={() => {
              setConfirmed(null);
              void fetchSlots();
            }}
            onSubmit={handleConfirmBooking}
            onBack={() => navigateTab(prevTab === "BOOK" ? "HOME" : prevTab)}
          />
        )}
      </main>

      {/* Footer */}
      <footer
        className={`mx-auto w-full max-w-6xl px-4 sm:px-6 ${
          tab === "CONSULTATION" || tab === "BOOK" ? "spa-footer-no-fab" : "spa-footer"
        }`}
      >
        <div className="spa-divider mb-5" />
        <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:items-center sm:justify-between sm:text-left">
          <div className="min-w-0">
            <p className="spa-display text-base font-semibold leading-snug text-[color:var(--ink)]">
              {displaySpaName}
            </p>
            {(spa.city || spa.state) && (
              <p className="mt-0.5 text-[11px] text-[color:var(--muted)]">
                {[spa.city, spa.state].filter(Boolean).join(", ")}
              </p>
            )}
          </div>
          <nav
            aria-label="Footer navigation"
            className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs font-medium text-[color:var(--ink-2)] sm:justify-end"
          >
            {isHubCategoryEnabled(spa, "TREATMENTS") && (
              <Link href={spaPortalHref(slug, "/treatments", { location: selectedLocCode })} className="transition hover:text-[color:var(--brand-text)]">
                Treatments
              </Link>
            )}
            {isHubCategoryEnabled(spa, "PRODUCTS") && (
              <Link href={spaPortalHref(slug, "/products", { location: selectedLocCode })} className="transition hover:text-[color:var(--brand-text)]">
                Products
              </Link>
            )}
            {isHubCategoryEnabled(spa, "SALON") && (
              <Link href={spaPortalHref(slug, "/salon", { location: selectedLocCode })} className="transition hover:text-[color:var(--brand-text)]">
                Salon
              </Link>
            )}
            {isHubCategoryEnabled(spa, "BEAUTY_MAINTENANCE") && (
              <Link href={spaPortalHref(slug, "/beauty-maintenance", { location: selectedLocCode })} className="transition hover:text-[color:var(--brand-text)]">
                Beauty &amp; Maintenance
              </Link>
            )}
            {isHubCategoryEnabled(spa, "BARBER") && (
              <Link href={spaPortalHref(slug, "/barber", { location: selectedLocCode })} className="transition hover:text-[color:var(--brand-text)]">
                Barber
              </Link>
            )}
            {isHubCategoryEnabled(spa, "PACKAGES") && (
              <Link href={spaPortalHref(slug, "/packages", { location: selectedLocCode })} className="transition hover:text-[color:var(--brand-text)]">
                Packages
              </Link>
            )}
            <Link href={spaPortalHref(slug, "/my-bookings", { location: selectedLocCode })} className="transition hover:text-[color:var(--brand-text)]">
              My Bookings
            </Link>
            <Link href={spaPortalHref(slug, "/support", { location: selectedLocCode })} className="transition hover:text-[color:var(--brand-text)]">
              Support
            </Link>
          </nav>
        </div>

        <div className="mt-5 flex justify-center border-t border-[color:var(--line)] pt-4">
          <a
            href="https://lodgecore.zubplug.com.ng"
            target="_blank"
            rel="noopener noreferrer"
            className="spa-focus group inline-flex items-center gap-2 rounded-full border border-[color:var(--line-strong)] bg-white/85 px-3.5 py-1.5 text-[11px] text-[color:var(--muted)] shadow-[0_6px_18px_-14px_rgba(22,36,30,0.45)] transition hover:border-[color:var(--brand-line)] hover:bg-white hover:text-[color:var(--ink)]"
          >
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[color:var(--champagne)]" aria-hidden="true" />
            <span>
              Powered by{" "}
              <span className="font-semibold tracking-[0.02em] text-[color:var(--ink)]">LodgeCore</span>
            </span>
            <svg
              className="h-3 w-3 shrink-0 opacity-55 transition group-hover:translate-x-[1px] group-hover:-translate-y-[1px] group-hover:opacity-100"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M7 17 17 7M7 7h10v10" />
            </svg>
          </a>
        </div>
      </footer>

      {/* ── G. Floating Consultation Shortcut ───────────────────────── */}
      {consultationEnabled && tab !== "CONSULTATION" && tab !== "BOOK" && !detailService && !notifOpen && (
        <Link
          href={spaPortalHref(slug, "/consultations", { location: selectedLocCode })}
          id="floating-consultation-btn"
          aria-label="Open Consultation"
          className="spa-fab"
        >
          <IconChat className="h-4.5 w-4.5 text-[#ead8b5]" />
          <span>Consult</span>
        </Link>
      )}

      {/* ── H. Mobile Bottom Navigation ─────────────────────────────── */}
      <nav aria-label="Spa portal mobile navigation" className="spa-bottom-nav lg:hidden">
        <button
          type="button"
          onClick={() => navigateTab("HOME")}
          aria-current={tab === "HOME" ? "page" : undefined}
          className={`spa-bottom-tab ${tab === "HOME" ? "spa-bottom-tab-active" : ""}`}
        >
          <IconHome className="h-5 w-5" />
          <span>Home</span>
        </button>
        {firstServicePath && (
          <Link
            href={spaPortalHref(slug, firstServicePath, { location: selectedLocCode })}
            className={`spa-bottom-tab ${tab === "EXPLORE" || tab === "SHOP" || tab === "BOOK" ? "spa-bottom-tab-active" : ""}`}
          >
            <IconCompass className="h-5 w-5" />
            <span>Services</span>
          </Link>
        )}
        <Link
          href={spaPortalHref(slug, "/my-bookings", { location: selectedLocCode })}
          className="spa-bottom-tab"
        >
          <IconCalendar className="h-5 w-5" />
          <span>Bookings</span>
        </Link>
        {consultationEnabled ? (
          <Link
            href={spaPortalHref(slug, "/consultations", { location: selectedLocCode })}
            className="spa-bottom-tab"
          >
            <IconChat className="h-5 w-5" />
            <span>Consult</span>
          </Link>
        ) : (
          <Link
            href={spaPortalHref(slug, "/support", { location: selectedLocCode })}
            className="spa-bottom-tab"
          >
            <IconLifeBuoy className="h-5 w-5" />
            <span>Support</span>
          </Link>
        )}
        <button
          type="button"
          onClick={() => navigateTab("PROFILE")}
          aria-current={tab === "PROFILE" ? "page" : undefined}
          className={`spa-bottom-tab ${tab === "PROFILE" ? "spa-bottom-tab-active" : ""}`}
        >
          <IconUser className="h-5 w-5" />
          <span>Profile</span>
        </button>
      </nav>

      {/* Modals / Drawers */}
      <ServiceDetailSheet
        service={detailService}
        supportsHotelGuests={supportsHotelGuests}
        onClose={() => setDetailService(null)}
        onBook={(svc) => openBookService(svc)}
      />
      <NotificationsDrawer
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
        portalData={portalData}
        onNavigate={navigateTab}
      />
      <InstallPrompt slug={slug} displaySpaName={displaySpaName} logoUrl={spa.logoUrl} />
    </div>
  );
}
