"use client";

import React, { useCallback, useEffect, useState } from "react";

type DeliveryMode = "IN_SPA" | "HOTEL_ROOM" | "HOME_SERVICE" | "OFFICE_SERVICE";

const DELIVERY_MODE_META: Record<DeliveryMode, { label: string; short: string }> = {
  IN_SPA: { label: "In-Spa Sanctuary", short: "At Spa" },
  HOTEL_ROOM: { label: "Hotel Room / In-Suite", short: "In-Suite" },
  HOME_SERVICE: { label: "Home Service", short: "Home Callout" },
  OFFICE_SERVICE: { label: "Office / Corporate Callout", short: "Office Callout" },
};

type ServiceItem = {
  id: string;
  name: string;
  description?: string | null;
  imageUrl?: string | null;
  treatmentType: string;
  durationMinutes: number;
  requiredTherapists?: number;
  supportedDeliveryModes?: string[];
  deliverySurcharges?: Record<string, number> | null;
  price: number;
  categoryName: string;
};

type TherapistItem = {
  id: string;
  displayName: string;
  specialties: string[];
  bio?: string | null;
};

type EquipmentItem = {
  id: string;
  name: string;
  category?: string | null;
  extraFee: number;
  availableUnits: number;
};

type SlotOption = {
  startIso: string;
  endIso: string;
  label: string;
  therapistId: string;
  therapistIds?: string[];
  therapistName: string;
  roomId: string | null;
  roomName: string;
};

type AccountLookupResult = {
  appointments: Array<{
    id: string;
    appointmentNumber: string;
    customerName: string;
    status: string;
    scheduledStart: string;
    treatments: Array<{ name: string; therapist?: string | null }>;
  }>;
  memberships: Array<{
    id: string;
    membershipNumber: string;
    planName: string;
    status: string;
    remainingCycleCredits: number;
    totalCycleCredits: number;
    endDate: string;
  }>;
  packages: Array<{
    id: string;
    packageCode: string;
    packageName: string;
    status: string;
    remainingCredits: number;
    totalCredits: number;
    expiresAt?: string | null;
  }>;
};

function fmtNaira(n: number): string {
  return `₦${Math.round(n || 0).toLocaleString("en-NG")}`;
}

type PackageItem = {
  id: string;
  name: string;
  description?: string | null;
  packageType: string;
  totalCredits: number;
  validityDays: number;
  price: number;
};

type MembershipPlanItem = {
  id: string;
  name: string;
  description?: string | null;
  billingCycle: string;
  includedCreditsPerCycle: number;
  discountPercent: number;
  price: number;
};

type RetailProductItem = {
  id: string;
  name: string;
  brand?: string | null;
  variantLabel?: string | null;
  imageUrl?: string | null;
  price: number;
  availableQty: number;
};

type StorefrontCartLine = {
  type: "PACKAGE" | "MEMBERSHIP" | "RETAIL";
  id: string;
  name: string;
  unitPrice: number;
  quantity: number;
  maxQty?: number;
};

type LoyaltyProgramPublic = {
  isEnabled: boolean;
  programName: string;
  earnCurrencyUnit: number;
  earnPointsPerUnit: number;
  nairaPerPoint: number;
  minRedeemPoints: number;
  maxRedeemPercentOfBill: number;
  allowPartialRedemption: boolean;
};

function computeOnlinePointsPreview(params: {
  billTotal: number;
  pointsBalance: number;
  requestedPoints?: number | null;
  program: LoyaltyProgramPublic;
}) {
  const bill = Math.max(0, Math.round((Number(params.billTotal) + Number.EPSILON) * 100) / 100);
  const balance = Math.max(0, Math.floor(Number(params.pointsBalance) || 0));
  const rate = Math.max(0, Number(params.program.nairaPerPoint) || 0);
  const minPts = Math.max(0, Math.floor(Number(params.program.minRedeemPoints) || 0));
  const maxPct = Math.min(100, Math.max(1, Number(params.program.maxRedeemPercentOfBill) || 100));

  if (!params.program.isEnabled || rate <= 0 || bill <= 0) {
    return { eligible: false, pointsUsed: 0, discountAmount: 0, remainingPayable: bill, maxRedeemablePoints: 0, reason: "" };
  }
  const maxAllowedDiscount = Math.round(((bill * maxPct) / 100 + Number.EPSILON) * 100) / 100;
  const maxRedeemablePoints = Math.min(balance, Math.ceil(maxAllowedDiscount / rate));
  if (balance < minPts || maxRedeemablePoints < minPts) {
    return {
      eligible: false,
      pointsUsed: 0,
      discountAmount: 0,
      remainingPayable: bill,
      maxRedeemablePoints: 0,
      reason: `Minimum ${minPts.toLocaleString()} pts needed to redeem`,
    };
  }
  const rawReq = params.requestedPoints == null ? maxRedeemablePoints : Math.floor(Number(params.requestedPoints) || 0);
  if (rawReq <= 0) {
    return { eligible: true, pointsUsed: 0, discountAmount: 0, remainingPayable: bill, maxRedeemablePoints, reason: "" };
  }
  if (rawReq < minPts) {
    return {
      eligible: true,
      pointsUsed: 0,
      discountAmount: 0,
      remainingPayable: bill,
      maxRedeemablePoints,
      reason: `Enter at least ${minPts.toLocaleString()} pts`,
    };
  }
  const clamped = Math.min(rawReq, maxRedeemablePoints);
  const discountAmount = Math.min(maxAllowedDiscount, Math.round((clamped * rate + Number.EPSILON) * 100) / 100);
  const pointsUsed = Math.min(clamped, Math.ceil(discountAmount / rate));
  const remainingPayable = Math.max(0, Math.round((bill - discountAmount + Number.EPSILON) * 100) / 100);
  return { eligible: true, pointsUsed, discountAmount, remainingPayable, maxRedeemablePoints, reason: "" };
}

type PaidReceiptPayload = {
  orderNumber: string;
  provider: string;
  reference: string;
  amount: number;
  grossAmount?: number;
  loyaltyDiscountAmount?: number;
  currency: string;
  customerName: string;
  locationName: string;
  paidAt: string;
  issuedPackages?: Array<{ id: string; packageCode: string; name: string; totalCredits: number; expiresAt: string | null }>;
  issuedMemberships?: Array<{ id: string; membershipNumber: string; name: string; credits: number; endDate: string }>;
  appointment?: {
    id: string;
    appointmentNumber: string;
    serviceName: string;
    scheduledStart: string;
    confirmationIcs: string;
  } | null;
  loyalty?: {
    redeemedPoints: number;
    discountAmount: number;
    pointsEarned: number;
    tierName?: string | null;
    pointsBalance?: number | null;
  };
  items: Array<{ label: string; kind: string; quantity: number; unitPrice: number }>;
};

export function SpaBookingClient(props: {
  slug: string;
  spa: {
    name: string;
    code: string;
    propertyType: string;
    organizationName: string;
    primaryColor: string;
    deliveryFeeConfig?: Record<string, number> | null;
  };
  locations: Array<{ id: string; name: string; code: string }>;
  services: ServiceItem[];
  therapists: TherapistItem[];
  equipment?: EquipmentItem[];
  packages?: PackageItem[];
  membershipPlans?: MembershipPlanItem[];
  retailProducts?: RetailProductItem[];
  onlinePaymentAvailable?: boolean;
  loyaltyProgram?: LoyaltyProgramPublic | null;
}) {
  const {
    slug,
    spa,
    locations,
    services,
    therapists,
    equipment = [],
    packages = [],
    membershipPlans = [],
    retailProducts = [],
    onlinePaymentAvailable = false,
    loyaltyProgram = null,
  } = props;

  const [tab, setTab] = useState<"BOOK" | "SHOP" | "ACCOUNT">("BOOK");
  const [selectedLocCode, setSelectedLocCode] = useState(spa.code);
  const [selectedServiceId, setSelectedServiceId] = useState(services[0]?.id ?? "");
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>("IN_SPA");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [selectedEquipmentId, setSelectedEquipmentId] = useState("");
  const [preferredTherapistId, setPreferredTherapistId] = useState("");
  const [dateStr, setDateStr] = useState(() => new Date().toISOString().slice(0, 10));
  const [slots, setSlots] = useState<SlotOption[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [chosenSlot, setChosenSlot] = useState<SlotOption | null>(null);

  const [customerType, setCustomerType] = useState<"EXTERNAL" | "HOTEL_GUEST">("EXTERNAL");
  const [roomNumber, setRoomNumber] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [notes, setNotes] = useState("");
  const [bookPayMode, setBookPayMode] = useState<"PAY_AT_SPA" | "PAY_ONLINE">("PAY_AT_SPA");
  const [submitting, setSubmitting] = useState(false);
  const [bookError, setBookError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<{
    appointmentNumber: string;
    serviceName: string;
    scheduledStart: string;
    confirmationIcs: string;
  } | null>(null);

  // Storefront shopping bag & online payment receipt
  const [cart, setCart] = useState<StorefrontCartLine[]>([]);
  const [shopError, setShopError] = useState<string | null>(null);
  const [shopPaying, setShopPaying] = useState(false);
  const [verifyingPayment, setVerifyingPayment] = useState(false);
  const [paidReceipt, setPaidReceipt] = useState<PaidReceiptPayload | null>(null);
  const [useBookPoints, setUseBookPoints] = useState(false);
  const [requestedBookPoints, setRequestedBookPoints] = useState("");
  const [useShopPoints, setUseShopPoints] = useState(false);
  const [requestedShopPoints, setRequestedShopPoints] = useState("");

  // Customer Portal OTP session & dashboard state
  const [portalLoading, setPortalLoading] = useState(false);
  const [portalData, setPortalData] = useState<{
    authenticated: boolean;
    email: string;
    loyalty?: {
      program: LoyaltyProgramPublic | null;
      account: {
        pointsBalance: number;
        lifetimePointsEarned: number;
        lifetimePointsRedeemed: number;
        nairaValue: number;
        tierName: string;
        multiplier: number;
        nextTier: string | null;
        pointsToNextTier: number;
      };
      transactions: Array<{
        id: string;
        type: string;
        points: number;
        nairaValue: number;
        balanceAfter: number;
        description?: string | null;
        createdAt: string;
      }>;
    };
    guest: {
      id: string;
      firstName: string;
      lastName: string;
      email?: string | null;
      phone?: string | null;
      isVip?: boolean;
      vipLevel?: string | null;
      notes?: string | null;
      preferences?: {
        massagePressure?: 'LIGHT' | 'MEDIUM' | 'FIRM' | 'DEEP';
        favoriteScent?: string;
        allergies?: string;
        marketingOptIn?: boolean;
      };
    } | null;
    appointments: Array<{
      id: string;
      appointmentNumber: string;
      locationName: string;
      customerName: string;
      status: string;
      isPaid: boolean;
      scheduledStart: string;
      scheduledEnd: string;
      canCancel: boolean;
      confirmationIcs: string;
      treatments: Array<{ spaServiceId: string; name: string; therapistId?: string | null; therapist?: string | null; room?: string | null; price: number }>;
    }>;
    memberships: Array<{
      id: string;
      membershipNumber: string;
      planName: string;
      billingCycle: string;
      discountPercent: number;
      status: string;
      remainingCycleCredits: number;
      totalCycleCredits: number;
      endDate: string;
    }>;
    packages: Array<{
      id: string;
      packageCode: string;
      packageName: string;
      packageType: string;
      eligibleServiceId?: string | null;
      status: string;
      remainingCredits: number;
      totalCredits: number;
      expiresAt?: string | null;
    }>;
    orders: Array<{
      id: string;
      orderNumber: string;
      status: string;
      paymentStatus: string;
      total: number;
      createdAt: string;
      items: Array<{ id: string; name: string; quantity: number; total: number }>;
      payments: Array<{ method: string; amount: number; reference?: string | null }>;
    }>;
  } | null>(null);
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

  // Quick unauthenticated code lookup fallback
  const [lookupQuery, setLookupQuery] = useState("");
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [accountData, setAccountData] = useState<AccountLookupResult | null>(null);

  const loadCustomerPortal = useCallback(async () => {
    setPortalLoading(true);
    try {
      const res = await fetch(`/api/public/spa/${encodeURIComponent(slug)}/portal?location=${encodeURIComponent(selectedLocCode)}`);
      if (!res.ok) {
        setPortalData(null);
        return;
      }
      const json = await res.json();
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
        setCustomerName((prev) => prev || `${json.guest.firstName || ""} ${json.guest.lastName || ""}`.trim());
        setCustomerPhone((prev) => prev || json.guest.phone || "");
        setCustomerEmail((prev) => prev || json.guest.email || json.email || "");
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
          setCart([]);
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
  }, [slug]);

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
      const res = await fetch(`/api/public/spa/${encodeURIComponent(slug)}?${qs.toString()}`);
      const json = await res.json();
      setSlots(json.suggestions ?? []);
    } catch {
      setSlots([]);
    } finally {
      setLoadingSlots(false);
    }
  }, [slug, selectedLocCode, selectedServiceId, dateStr, preferredTherapistId, deliveryMode]);

  useEffect(() => {
    void fetchSlots();
  }, [fetchSlots]);

  const selectedService = services.find((s) => s.id === selectedServiceId) ?? null;
  const supportedDeliveryModes: DeliveryMode[] = (() => {
    const raw = selectedService?.supportedDeliveryModes;
    if (Array.isArray(raw) && raw.length > 0) {
      return raw.filter((m): m is DeliveryMode => m in DELIVERY_MODE_META);
    }
    return ["IN_SPA"];
  })();

  useEffect(() => {
    if (supportedDeliveryModes.length > 0 && !supportedDeliveryModes.includes(deliveryMode)) {
      setDeliveryMode(supportedDeliveryModes[0]);
    }
  }, [selectedServiceId, supportedDeliveryModes, deliveryMode]);

  const computeDeliveryFeeForMode = (mode: DeliveryMode): number => {
    if (mode === "IN_SPA") return 0;
    const svcOverride = selectedService?.deliverySurcharges?.[mode];
    if (svcOverride !== undefined && svcOverride !== null && Number.isFinite(Number(svcOverride))) {
      return Number(svcOverride);
    }
    const locFee = spa.deliveryFeeConfig?.[mode];
    if (locFee !== undefined && locFee !== null && Number.isFinite(Number(locFee))) {
      return Number(locFee);
    }
    return 0;
  };

  const deliverySurcharge = computeDeliveryFeeForMode(deliveryMode);
  const selectedEquipment = equipment.find((eq) => eq.id === selectedEquipmentId) ?? null;
  const equipmentFee = selectedEquipment ? Number(selectedEquipment.extraFee || 0) : 0;
  const bookTotalAmount = (selectedService?.price ?? 0) + deliverySurcharge + equipmentFee;

  const activeLoyaltyProgram = portalData?.loyalty?.program ?? loyaltyProgram;
  const walletBalance = portalData?.authenticated ? Number(portalData.loyalty?.account?.pointsBalance ?? 0) : 0;

  const bookPointsPreview =
    useBookPoints && activeLoyaltyProgram?.isEnabled && selectedService && walletBalance > 0
      ? computeOnlinePointsPreview({
          billTotal: bookTotalAmount,
          pointsBalance: walletBalance,
          requestedPoints: requestedBookPoints.trim() ? Number(requestedBookPoints) : null,
          program: activeLoyaltyProgram,
        })
      : null;

  const shopSubtotal = cart.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0);
  const shopPointsPreview =
    useShopPoints && activeLoyaltyProgram?.isEnabled && shopSubtotal > 0 && walletBalance > 0
      ? computeOnlinePointsPreview({
          billTotal: shopSubtotal,
          pointsBalance: walletBalance,
          requestedPoints: requestedShopPoints.trim() ? Number(requestedShopPoints) : null,
          program: activeLoyaltyProgram,
        })
      : null;
  const shopNetPayable = shopPointsPreview ? shopPointsPreview.remainingPayable : shopSubtotal;

  async function handleConfirmBooking(e: React.FormEvent) {
    e.preventDefault();
    if (!chosenSlot || !selectedService) {
      setBookError("Please select an available time slot.");
      return;
    }
    if ((deliveryMode === "HOME_SERVICE" || deliveryMode === "OFFICE_SERVICE") && !deliveryAddress.trim()) {
      setBookError("Please provide your street or office address for callout service.");
      return;
    }
    if (bookPayMode === "PAY_ONLINE" && !customerEmail.trim()) {
      setBookError("Email address is required for online payment receipt and verification.");
      return;
    }
    setSubmitting(true);
    setBookError(null);
    try {
      if (bookPayMode === "PAY_ONLINE") {
        const res = await fetch(`/api/public/spa/${encodeURIComponent(slug)}/checkout`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            locationCode: selectedLocCode,
            kind: "APPOINTMENT_PREPAY",
            customerName,
            customerPhone,
            customerEmail: customerEmail.trim(),
            redeemPoints:
              useBookPoints && bookPointsPreview && bookPointsPreview.pointsUsed > 0
                ? bookPointsPreview.pointsUsed
                : undefined,
            appointment: {
              spaServiceId: selectedService.id,
              therapistId: chosenSlot.therapistId,
              roomId: chosenSlot.roomId,
              equipmentId: selectedEquipmentId || null,
              deliveryMode,
              deliveryAddress:
                deliveryMode === "HOME_SERVICE" || deliveryMode === "OFFICE_SERVICE"
                  ? deliveryAddress.trim()
                  : null,
              scheduledStartIso: chosenSlot.startIso,
              customerType,
              roomNumber: customerType === "HOTEL_GUEST" ? roomNumber : null,
              notes: notes || null,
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
          therapistId: chosenSlot.therapistId,
          roomId: chosenSlot.roomId,
          equipmentId: selectedEquipmentId || null,
          deliveryMode,
          deliveryAddress:
            deliveryMode === "HOME_SERVICE" || deliveryMode === "OFFICE_SERVICE"
              ? deliveryAddress.trim()
              : null,
          scheduledStartIso: chosenSlot.startIso,
          customerType,
          customerName,
          customerPhone,
          customerEmail: customerEmail || null,
          roomNumber: customerType === "HOTEL_GUEST" ? roomNumber : null,
          notes: notes || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to complete booking");
      setConfirmed({
        appointmentNumber: json.appointment.appointmentNumber,
        serviceName: json.appointment.serviceName,
        scheduledStart: json.appointment.scheduledStart,
        confirmationIcs: json.confirmationIcs,
      });
    } catch (err) {
      setBookError(err instanceof Error ? err.message : "Booking failed");
    } finally {
      setSubmitting(false);
    }
  }

  function addToCart(line: Omit<StorefrontCartLine, "quantity">) {
    setCart((prev) => {
      const existing = prev.find((c) => c.type === line.type && c.id === line.id);
      if (existing) {
        if (existing.maxQty && existing.quantity >= existing.maxQty) return prev;
        return prev.map((c) => (c.type === line.type && c.id === line.id ? { ...c, quantity: c.quantity + 1 } : c));
      }
      return [...prev, { ...line, quantity: 1 }];
    });
  }

  async function handleStorefrontCheckout(e: React.FormEvent) {
    e.preventDefault();
    if (cart.length === 0) {
      setShopError("Add at least one package, membership, or retail product to your bag.");
      return;
    }
    if (!customerEmail.trim()) {
      setShopError("Email address is required for online checkout.");
      return;
    }
    setShopPaying(true);
    setShopError(null);
    try {
      const res = await fetch(`/api/public/spa/${encodeURIComponent(slug)}/checkout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locationCode: selectedLocCode,
          kind: "STOREFRONT_CART",
          customerName,
          customerPhone,
          customerEmail: customerEmail.trim(),
          redeemPoints:
            useShopPoints && shopPointsPreview && shopPointsPreview.pointsUsed > 0
              ? shopPointsPreview.pointsUsed
              : undefined,
          items: cart.map((c) => ({ type: c.type, id: c.id, quantity: c.quantity })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to initiate online checkout");
      if (json.instantPaidByPoints && json.receipt) {
        setPaidReceipt(json.receipt);
        setCart([]);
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
    setOtpDevHint(null);
    try {
      const res = await fetch(`/api/public/spa/${encodeURIComponent(slug)}/auth`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "REQUEST_OTP", email: otpEmail.trim(), locationCode: selectedLocCode }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to send sign-in code");
      setOtpSent(true);
      if (json.devPreviewCode) setOtpDevHint(json.devPreviewCode);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Failed to send verification code");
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
      if (!res.ok) throw new Error(json.error || "Invalid verification code");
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

  async function handlePortalLogout() {
    await fetch(`/api/public/spa/${encodeURIComponent(slug)}/auth`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "LOGOUT" }),
    });
    setPortalData(null);
  }

  async function handleSelfCancel(appointmentId: string) {
    if (!window.confirm("Cancel this Spa appointment?")) return;
    const res = await fetch(
      `/api/public/spa/${encodeURIComponent(slug)}/portal/appointments/${encodeURIComponent(appointmentId)}/cancel?location=${encodeURIComponent(selectedLocCode)}`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) },
    );
    const json = await res.json();
    if (!res.ok) {
      setAuthError(json.error || "Unable to cancel appointment");
      return;
    }
    await loadCustomerPortal();
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setProfileSaving(true);
    setProfileNotice(null);
    try {
      const res = await fetch(`/api/public/spa/${encodeURIComponent(slug)}/portal?location=${encodeURIComponent(selectedLocCode)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstName: profileForm.firstName,
          lastName: profileForm.lastName,
          phone: profileForm.phone || null,
          notes: profileForm.notes || null,
          preferences: {
            massagePressure: profileForm.massagePressure,
            favoriteScent: profileForm.favoriteScent || undefined,
            allergies: profileForm.allergies || undefined,
          },
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save profile");
      setProfileNotice("Wellness preferences saved and synced to Spa reception.");
      await loadCustomerPortal();
    } catch (err) {
      setProfileNotice(err instanceof Error ? err.message : "Unable to update profile");
    } finally {
      setProfileSaving(false);
    }
  }

  async function handleLookupAccount(e: React.FormEvent) {
    e.preventDefault();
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

  const displaySpaName = spa.name.replace(/\s+Spa\s+Spa$/i, " Spa");

  function jumpToNextDate() {
    const base = new Date(`${dateStr}T12:00:00Z`);
    base.setUTCDate(base.getUTCDate() + 1);
    setDateStr(base.toISOString().slice(0, 10));
  }

  return (
    <div className="min-h-screen bg-[#060d15] bg-[radial-gradient(ellipse_80%_45%_at_50%_-10%,rgba(20,184,166,0.16),transparent)] text-slate-100">
      <header className="border-b border-white/10 bg-slate-950/75 backdrop-blur-md">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-6 flex flex-col md:flex-row md:items-center md:justify-between gap-5">
          <div className="flex items-start sm:items-center gap-4">
            <div
              aria-hidden="true"
              className="hidden sm:flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-teal-400/30 bg-teal-500/15 text-lg font-bold tracking-tight text-teal-300 shadow-inner"
            >
              {displaySpaName.slice(0, 2).toUpperCase()}
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-teal-400">
                {spa.organizationName} • Online Wellness Portal
              </p>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white mt-1">
                {displaySpaName}
              </h1>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="Spa portal sections"
            className="inline-flex flex-wrap items-center gap-1.5 rounded-2xl border border-white/10 bg-slate-900/80 p-1.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === "BOOK"}
              onClick={() => setTab("BOOK")}
              className={`rounded-xl px-4 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 ${
                tab === "BOOK"
                  ? "bg-teal-400 text-slate-950 shadow-sm shadow-teal-400/25"
                  : "text-slate-300 hover:bg-white/5 hover:text-white"
              }`}
            >
              Book a Treatment
            </button>
            {(packages.length > 0 || membershipPlans.length > 0 || retailProducts.length > 0) && (
              <button
                type="button"
                role="tab"
                aria-selected={tab === "SHOP"}
                onClick={() => setTab("SHOP")}
                className={`rounded-xl px-4 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 ${
                  tab === "SHOP"
                    ? "bg-teal-400 text-slate-950 shadow-sm shadow-teal-400/25"
                    : "text-slate-300 hover:bg-white/5 hover:text-white"
                }`}
              >
                Shop &amp; Packages {cart.length > 0 ? `(${cart.reduce((s, c) => s + c.quantity, 0)})` : ""}
              </button>
            )}
            <button
              type="button"
              role="tab"
              aria-selected={tab === "ACCOUNT"}
              onClick={() => setTab("ACCOUNT")}
              className={`rounded-xl px-4 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 ${
                tab === "ACCOUNT"
                  ? "bg-teal-400 text-slate-950 shadow-sm shadow-teal-400/25"
                  : "text-slate-300 hover:bg-white/5 hover:text-white"
              }`}
            >
              {portalData?.authenticated
                ? activeLoyaltyProgram?.isEnabled
                  ? `My Dashboard • ${walletBalance.toLocaleString()} pts`
                  : "My Dashboard"
                : "Customer Portal / Sign In"}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 sm:px-6 py-8 sm:py-10">
        {verifyingPayment ? (
          <div className="rounded-2xl border border-teal-500/30 bg-teal-500/10 p-8 text-center text-sm text-teal-200 max-w-xl mx-auto">
            Verifying your online payment with gateway and issuing your Spa pass / booking…
          </div>
        ) : paidReceipt ? (
          <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-7 space-y-5 max-w-2xl mx-auto">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-xs font-bold uppercase tracking-widest text-emerald-300">Payment Verified &amp; Confirmed</div>
                <h2 className="text-2xl font-bold text-white mt-1">Order #{paidReceipt.orderNumber}</h2>
                <p className="text-xs text-slate-300 mt-1">
                  {paidReceipt.customerName} • {paidReceipt.locationName} • Ref {paidReceipt.reference} ({paidReceipt.provider})
                </p>
              </div>
              <div className="text-right">
                <div className="text-lg font-bold text-emerald-300">{fmtNaira(paidReceipt.amount)}</div>
                <div className="text-[11px] text-slate-400">
                  {paidReceipt.provider === "LOYALTY_POINTS" ? "Paid 100% with Points" : "Paid Online"}
                </div>
              </div>
            </div>

            {paidReceipt.loyalty &&
              (paidReceipt.loyalty.redeemedPoints > 0 || paidReceipt.loyalty.pointsEarned > 0) && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs space-y-1">
                  <div className="font-bold text-amber-200">
                    {activeLoyaltyProgram?.programName || "Wellness Rewards"} Summary
                  </div>
                  {paidReceipt.loyalty.redeemedPoints > 0 && (
                    <div className="flex justify-between text-amber-100">
                      <span>Points Redeemed</span>
                      <span>
                        -{paidReceipt.loyalty.redeemedPoints.toLocaleString()} pts (-
                        {fmtNaira(paidReceipt.loyalty.discountAmount)})
                      </span>
                    </div>
                  )}
                  {paidReceipt.loyalty.pointsEarned > 0 && (
                    <div className="flex justify-between text-emerald-300">
                      <span>Points Earned ({paidReceipt.loyalty.tierName || "BRONZE"})</span>
                      <span>+{paidReceipt.loyalty.pointsEarned.toLocaleString()} pts</span>
                    </div>
                  )}
                  {paidReceipt.loyalty.pointsBalance != null && (
                    <div className="flex justify-between font-bold text-white pt-1 border-t border-amber-500/20">
                      <span>Updated Points Balance</span>
                      <span>{Number(paidReceipt.loyalty.pointsBalance).toLocaleString()} pts</span>
                    </div>
                  )}
                </div>
              )}

            {paidReceipt.appointment && (
              <div className="rounded-xl border border-teal-500/35 bg-slate-950 p-4 space-y-2 text-xs">
                <div className="font-bold text-white">
                  Appointment {paidReceipt.appointment.appointmentNumber} — {paidReceipt.appointment.serviceName}
                </div>
                <div className="text-slate-300">
                  {new Date(paidReceipt.appointment.scheduledStart).toLocaleString([], { dateStyle: "full", timeStyle: "short" })}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const appt = paidReceipt.appointment!;
                    const blob = new Blob([appt.confirmationIcs], { type: "text/calendar;charset=utf-8" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = `${appt.appointmentNumber}.ics`;
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  className="rounded-lg bg-teal-500 px-3 py-1.5 font-bold text-slate-950 hover:bg-teal-400"
                >
                  Add to Calendar (.ics)
                </button>
              </div>
            )}

            {(paidReceipt.issuedPackages?.length || 0) > 0 && (
              <div className="space-y-2 text-xs">
                <div className="font-bold uppercase tracking-wider text-indigo-300">Issued Prepaid Package Codes</div>
                {paidReceipt.issuedPackages!.map((pkg) => (
                  <div key={pkg.id} className="flex items-center justify-between rounded-xl border border-indigo-500/35 bg-slate-950 p-3">
                    <div>
                      <div className="font-bold text-white">{pkg.name}</div>
                      <div className="text-slate-400">
                        {pkg.totalCredits} sessions{pkg.expiresAt ? ` • Expires ${new Date(pkg.expiresAt).toLocaleDateString()}` : ""}
                      </div>
                    </div>
                    <span className="rounded-lg bg-indigo-500/20 px-2.5 py-1 font-mono font-bold text-indigo-200">
                      {pkg.packageCode}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {(paidReceipt.issuedMemberships?.length || 0) > 0 && (
              <div className="space-y-2 text-xs">
                <div className="font-bold uppercase tracking-wider text-teal-300">Activated Spa Memberships</div>
                {paidReceipt.issuedMemberships!.map((mbr) => (
                  <div key={mbr.id} className="flex items-center justify-between rounded-xl border border-teal-500/35 bg-slate-950 p-3">
                    <div>
                      <div className="font-bold text-white">{mbr.name}</div>
                      <div className="text-slate-400">
                        {mbr.credits} cycle credits • Valid until {new Date(mbr.endDate).toLocaleDateString()}
                      </div>
                    </div>
                    <span className="rounded-lg bg-teal-500/20 px-2.5 py-1 font-mono font-bold text-teal-200">
                      {mbr.membershipNumber}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPaidReceipt(null)}
                className="rounded-xl bg-teal-500 px-5 py-2.5 text-xs font-bold text-slate-950 hover:bg-teal-400"
              >
                Done
              </button>
            </div>
          </div>
        ) : tab === "SHOP" ? (
          <div className="grid gap-6 lg:grid-cols-[1.25fr_1fr]">
            <div className="space-y-6">
              {packages.length > 0 && (
                <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
                  <h2 className="text-sm font-bold text-white">Prepaid Treatment Packages</h2>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {packages.map((pkg) => (
                      <div key={pkg.id} className="rounded-xl border border-slate-800 bg-slate-950 p-4 flex flex-col justify-between gap-3">
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-semibold text-white text-sm">{pkg.name}</span>
                            <span className="text-xs font-bold text-teal-300 shrink-0">{fmtNaira(pkg.price)}</span>
                          </div>
                          <p className="text-[11px] text-slate-400 mt-1">
                            {pkg.totalCredits} sessions • Valid {pkg.validityDays} days
                          </p>
                          {pkg.description && <p className="text-[11px] text-slate-500 mt-1">{pkg.description}</p>}
                        </div>
                        <button
                          type="button"
                          onClick={() => addToCart({ type: "PACKAGE", id: pkg.id, name: pkg.name, unitPrice: pkg.price })}
                          className="w-full rounded-lg border border-teal-500/40 bg-teal-500/15 py-1.5 text-xs font-semibold text-teal-200 hover:bg-teal-500/25"
                        >
                          + Add Package
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {membershipPlans.length > 0 && (
                <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
                  <h2 className="text-sm font-bold text-white">Wellness Memberships</h2>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {membershipPlans.map((plan) => (
                      <div key={plan.id} className="rounded-xl border border-slate-800 bg-slate-950 p-4 flex flex-col justify-between gap-3">
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-semibold text-white text-sm">{plan.name}</span>
                            <span className="text-xs font-bold text-teal-300 shrink-0">{fmtNaira(plan.price)}</span>
                          </div>
                          <p className="text-[11px] text-slate-400 mt-1">
                            {plan.billingCycle} • {plan.includedCreditsPerCycle} credits/cycle • {plan.discountPercent}% retail discount
                          </p>
                          {plan.description && <p className="text-[11px] text-slate-500 mt-1">{plan.description}</p>}
                        </div>
                        <button
                          type="button"
                          onClick={() => addToCart({ type: "MEMBERSHIP", id: plan.id, name: `${plan.name} Membership`, unitPrice: plan.price })}
                          className="w-full rounded-lg border border-indigo-500/40 bg-indigo-500/15 py-1.5 text-xs font-semibold text-indigo-200 hover:bg-indigo-500/25"
                        >
                          + Join Membership
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {retailProducts.length > 0 && (
                <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
                  <h2 className="text-sm font-bold text-white">Spa Retail &amp; Skincare Products</h2>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {retailProducts.map((prod) => (
                      <div key={prod.id} className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden flex flex-col justify-between gap-3">
                        {prod.imageUrl && (
                          <div className="h-36 w-full overflow-hidden border-b border-slate-800 bg-slate-900">
                            <img src={prod.imageUrl} alt={prod.name} className="h-full w-full object-cover" />
                          </div>
                        )}
                        <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <span className="font-semibold text-white text-sm">{prod.name}</span>
                              <span className="text-xs font-bold text-teal-300 shrink-0">{fmtNaira(prod.price)}</span>
                            </div>
                            <p className="text-[11px] text-slate-400 mt-1">
                              {[prod.brand, prod.variantLabel].filter(Boolean).join(" • ") || "Ready for Spa pickup"}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => addToCart({ type: "RETAIL", id: prod.id, name: prod.name, unitPrice: prod.price, maxQty: prod.availableQty })}
                            className="w-full rounded-lg border border-emerald-500/40 bg-emerald-500/15 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
                          >
                            + Add to Bag
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>

            <form onSubmit={handleStorefrontCheckout} className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-4 self-start">
              <h2 className="text-sm font-bold text-white">Your Online Bag</h2>
              {cart.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-800 p-4 text-center text-xs text-slate-500">
                  Add packages, memberships, or skincare items from the catalog.
                </p>
              ) : (
                <div className="space-y-2">
                  {cart.map((line) => (
                    <div key={`${line.type}-${line.id}`} className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs">
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">{line.name}</div>
                        <div className="text-[11px] text-slate-400">{fmtNaira(line.unitPrice)} × {line.quantity}</div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setCart((prev) =>
                              prev
                                .map((c) => (c.type === line.type && c.id === line.id ? { ...c, quantity: c.quantity - 1 } : c))
                                .filter((c) => c.quantity > 0),
                            )
                          }
                          className="rounded border border-slate-700 px-2 py-0.5 text-slate-300"
                        >
                          -
                        </button>
                        <button
                          type="button"
                          onClick={() => addToCart({ type: line.type, id: line.id, name: line.name, unitPrice: line.unitPrice, maxQty: line.maxQty })}
                          className="rounded border border-slate-700 px-2 py-0.5 text-slate-300"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  ))}
                  {activeLoyaltyProgram?.isEnabled && portalData?.authenticated && walletBalance > 0 && (
                    <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-amber-200">
                          <input
                            type="checkbox"
                            checked={useShopPoints}
                            onChange={(e) => {
                              setUseShopPoints(e.target.checked);
                              if (!e.target.checked) setRequestedShopPoints("");
                            }}
                            className="h-3.5 w-3.5 accent-amber-400"
                          />
                          Use {activeLoyaltyProgram.programName} Points
                        </label>
                        <span className="font-bold text-amber-300">{walletBalance.toLocaleString()} pts avail.</span>
                      </div>
                      {useShopPoints && (
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min={0}
                              max={walletBalance}
                              value={requestedShopPoints}
                              onChange={(e) => setRequestedShopPoints(e.target.value)}
                              placeholder={`Max needed (${shopPointsPreview?.maxRedeemablePoints ?? walletBalance} pts)`}
                              className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-white"
                            />
                            <button
                              type="button"
                              onClick={() => setRequestedShopPoints("")}
                              className="rounded-lg border border-amber-400/40 px-2.5 py-1 text-[10px] font-semibold text-amber-200"
                            >
                              Use Max
                            </button>
                          </div>
                          {shopPointsPreview && shopPointsPreview.pointsUsed > 0 && (
                            <div className="flex justify-between text-emerald-300 text-[11px]">
                              <span>
                                Applying <strong>{shopPointsPreview.pointsUsed.toLocaleString()} pts</strong> (
                                {(walletBalance - shopPointsPreview.pointsUsed).toLocaleString()} pts kept)
                              </span>
                              <span>-{fmtNaira(shopPointsPreview.discountAmount)}</span>
                            </div>
                          )}
                          {shopPointsPreview?.reason && (
                            <div className="text-[11px] text-amber-200">{shopPointsPreview.reason}</div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {activeLoyaltyProgram?.isEnabled && !portalData?.authenticated && (
                    <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-[11px] text-slate-300">
                      <span>Sign in to redeem {activeLoyaltyProgram.programName} points on your bag.</span>
                      <button
                        type="button"
                        onClick={() => setTab("ACCOUNT")}
                        className="font-semibold text-amber-300 hover:underline shrink-0 ml-2"
                      >
                        Sign In
                      </button>
                    </div>
                  )}

                  <div className="flex justify-between border-t border-slate-800 pt-3 text-sm font-bold text-white">
                    <span>Total Payable</span>
                    <span className="text-teal-300">{fmtNaira(shopNetPayable)}</span>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs text-slate-400 mb-1">Full Name</label>
                <input
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Amaka Okafor"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Phone Number</label>
                <input
                  required
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="+234 800 000 0000"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Email Address (Required for Payment)</label>
                <input
                  type="email"
                  required
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  placeholder="guest@example.com"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>

              {shopError && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">{shopError}</div>
              )}
              {!onlinePaymentAvailable && !(shopNetPayable === 0 && (shopPointsPreview?.pointsUsed ?? 0) > 0) && (
                <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-200">
                  Online card payments are not configured for this Spa yet. Please complete purchases in person at Spa Reception.
                </div>
              )}

              <button
                type="submit"
                disabled={
                  shopPaying ||
                  cart.length === 0 ||
                  (!onlinePaymentAvailable && !(shopNetPayable === 0 && (shopPointsPreview?.pointsUsed ?? 0) > 0))
                }
                className="w-full rounded-xl bg-teal-500 py-3 text-sm font-bold text-slate-950 hover:bg-teal-400 disabled:opacity-50"
              >
                {shopPaying
                  ? "Processing Order..."
                  : shopNetPayable === 0 && shopPointsPreview && shopPointsPreview.pointsUsed > 0
                    ? `Complete Order with ${shopPointsPreview.pointsUsed.toLocaleString()} Points (₦0)`
                    : shopPointsPreview && shopPointsPreview.pointsUsed > 0
                      ? `Pay ${fmtNaira(shopNetPayable)} & Complete Order`
                      : "Pay Online & Complete Order"}
              </button>
            </form>
          </div>
        ) : tab === "ACCOUNT" ? (
          <div className="space-y-6">
            {portalLoading ? (
              <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-8 text-center text-xs text-slate-400">
                Loading your Customer Portal…
              </div>
            ) : portalData?.authenticated ? (
              <div className="space-y-6">
                {/* Dashboard Hero & KPIs */}
                <div className="rounded-2xl border border-teal-500/30 bg-slate-900/70 p-5 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold uppercase tracking-widest text-teal-400">Wellness Member Portal</span>
                      {portalData.guest?.isVip && (
                        <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                          VIP {portalData.guest.vipLevel || ""}
                        </span>
                      )}
                    </div>
                    <h2 className="text-xl font-bold text-white mt-1">
                      Welcome back, {portalData.guest?.firstName || portalData.email}
                    </h2>
                    <p className="text-xs text-slate-400">{portalData.email}{portalData.guest?.phone ? ` • ${portalData.guest.phone}` : ""}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    {activeLoyaltyProgram?.isEnabled && (
                      <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2 text-center">
                        <div className="text-[10px] uppercase text-amber-300">
                          {activeLoyaltyProgram.programName} ({portalData.loyalty?.account?.tierName || "BRONZE"})
                        </div>
                        <div className="text-base font-bold text-amber-200">
                          {walletBalance.toLocaleString()} pts ({fmtNaira(portalData.loyalty?.account?.nairaValue ?? 0)})
                        </div>
                      </div>
                    )}
                    <div className="rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2 text-center">
                      <div className="text-[10px] uppercase text-slate-400">Remaining Credits</div>
                      <div className="text-base font-bold text-teal-300">
                        {portalData.memberships.filter((m) => m.status === "ACTIVE").reduce((s, m) => s + m.remainingCycleCredits, 0) +
                          portalData.packages.filter((p) => p.status === "ACTIVE").reduce((s, p) => s + p.remainingCredits, 0)}
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2 text-center">
                      <div className="text-[10px] uppercase text-slate-400">Upcoming</div>
                      <div className="text-base font-bold text-white">
                        {portalData.appointments.filter((a) => ["BOOKED", "CONFIRMED"].includes(a.status) && new Date(a.scheduledStart).getTime() >= Date.now()).length}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handlePortalLogout()}
                      className="rounded-xl border border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
                    >
                      Sign Out
                    </button>
                  </div>
                </div>

                {authError && (
                  <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">{authError}</div>
                )}

                {activeLoyaltyProgram?.isEnabled && portalData.loyalty && (
                  <section className="rounded-2xl border border-amber-500/30 bg-slate-900/70 p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-widest text-amber-400">
                          {activeLoyaltyProgram.programName} • {portalData.loyalty.account.tierName} Tier (
                          {portalData.loyalty.account.multiplier}x earn)
                        </span>
                        <h3 className="text-base font-bold text-white mt-0.5">
                          {walletBalance.toLocaleString()} pts available — Worth{" "}
                          <span className="text-amber-300">{fmtNaira(portalData.loyalty.account.nairaValue)}</span>
                        </h3>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Earn {activeLoyaltyProgram.earnPointsPerUnit} pts per{" "}
                          {fmtNaira(activeLoyaltyProgram.earnCurrencyUnit)} paid • 1 pt ={" "}
                          {fmtNaira(activeLoyaltyProgram.nairaPerPoint)} off any treatment or retail purchase
                          {portalData.loyalty.account.nextTier
                            ? ` • ${portalData.loyalty.account.pointsToNextTier.toLocaleString()} lifetime pts to ${portalData.loyalty.account.nextTier}`
                            : " • Top Tier Unlocked"}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setTab("BOOK")}
                          className="rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-300"
                        >
                          Redeem on Treatment
                        </button>
                      </div>
                    </div>

                    {portalData.loyalty.transactions.length > 0 && (
                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {portalData.loyalty.transactions.slice(0, 6).map((t) => (
                          <div
                            key={t.id}
                            className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs"
                          >
                            <div className="min-w-0 pr-2">
                              <div className="font-semibold text-white truncate">{t.description || t.type}</div>
                              <div className="text-[10px] text-slate-500">
                                {new Date(t.createdAt).toLocaleDateString()} • Bal: {t.balanceAfter.toLocaleString()}
                              </div>
                            </div>
                            <span className={`font-bold shrink-0 ${t.points >= 0 ? "text-emerald-300" : "text-amber-300"}`}>
                              {t.points >= 0 ? "+" : ""}
                              {t.points.toLocaleString()} pts
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                )}

                <div className="grid gap-6 lg:grid-cols-2">
                  {/* Appointments Card */}
                  <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold text-white">My Appointments</h3>
                      <button
                        type="button"
                        onClick={() => setTab("BOOK")}
                        className="text-xs font-semibold text-teal-300 hover:text-teal-200"
                      >
                        + Book New Treatment
                      </button>
                    </div>
                    {portalData.appointments.length === 0 ? (
                      <p className="text-xs text-slate-400 py-4">No appointments on record yet.</p>
                    ) : (
                      <div className="space-y-2.5 text-xs">
                        {portalData.appointments.map((a) => (
                          <div key={a.id} className="rounded-xl border border-slate-800 bg-slate-950 p-3.5 space-y-2">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="font-bold text-white">{a.appointmentNumber}</div>
                                <div className="text-slate-300">
                                  {new Date(a.scheduledStart).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5">
                                {a.isPaid && (
                                  <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                                    Paid
                                  </span>
                                )}
                                <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-teal-300">
                                  {a.status}
                                </span>
                              </div>
                            </div>
                            <div className="text-slate-400">
                              {a.treatments.map((t) => `${t.name}${t.therapist ? ` • ${t.therapist}` : ""}${t.room ? ` (${t.room})` : ""}`).join(", ")}
                            </div>
                            <div className="flex flex-wrap gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => {
                                  const first = a.treatments[0];
                                  if (first?.spaServiceId) setSelectedServiceId(first.spaServiceId);
                                  if (first?.therapistId) setPreferredTherapistId(first.therapistId);
                                  setTab("BOOK");
                                }}
                                className="rounded-lg border border-teal-500/40 bg-teal-500/10 px-2.5 py-1 text-[11px] font-semibold text-teal-200 hover:bg-teal-500/20"
                              >
                                Rebook
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const blob = new Blob([a.confirmationIcs], { type: "text/calendar;charset=utf-8" });
                                  const url = URL.createObjectURL(blob);
                                  const el = document.createElement("a");
                                  el.href = url;
                                  el.download = `${a.appointmentNumber}.ics`;
                                  el.click();
                                  URL.revokeObjectURL(url);
                                }}
                                className="rounded-lg border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                              >
                                Calendar (.ics)
                              </button>
                              {a.canCancel && (
                                <button
                                  type="button"
                                  onClick={() => void handleSelfCancel(a.id)}
                                  className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/20"
                                >
                                  Cancel Visit
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  {/* Memberships & Package Wallet */}
                  <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold text-white">Memberships &amp; Prepaid Packages</h3>
                      {(packages.length > 0 || membershipPlans.length > 0) && (
                        <button
                          type="button"
                          onClick={() => setTab("SHOP")}
                          className="text-xs font-semibold text-indigo-300 hover:text-indigo-200"
                        >
                          + Buy Package / Join
                        </button>
                      )}
                    </div>
                    {portalData.memberships.length === 0 && portalData.packages.length === 0 ? (
                      <p className="text-xs text-slate-400 py-4">No active memberships or prepaid session bundles yet.</p>
                    ) : (
                      <div className="space-y-2.5 text-xs">
                        {portalData.memberships.map((m) => (
                          <div key={m.id} className="rounded-xl border border-teal-500/30 bg-slate-950 p-3.5 space-y-1.5">
                            <div className="flex justify-between font-bold text-white">
                              <span>{m.planName} ({m.membershipNumber})</span>
                              <span className="text-teal-300">{m.remainingCycleCredits}/{m.totalCycleCredits} credits</span>
                            </div>
                            <div className="text-slate-400">
                              {m.billingCycle} • {m.discountPercent}% retail perk • Valid until {new Date(m.endDate).toLocaleDateString()} ({m.status})
                            </div>
                          </div>
                        ))}
                        {portalData.packages.map((p) => (
                          <div key={p.id} className="rounded-xl border border-indigo-500/30 bg-slate-950 p-3.5 space-y-2">
                            <div className="flex justify-between font-bold text-white">
                              <span>{p.packageName}</span>
                              <span className="font-mono text-indigo-300">{p.packageCode}</span>
                            </div>
                            <div className="flex items-center justify-between text-slate-400">
                              <span>
                                {p.remainingCredits}/{p.totalCredits} sessions left
                                {p.expiresAt ? ` • Expires ${new Date(p.expiresAt).toLocaleDateString()}` : ""}
                              </span>
                              {p.status === "ACTIVE" && p.remainingCredits > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (p.eligibleServiceId) setSelectedServiceId(p.eligibleServiceId);
                                    setNotes(`Redeeming package ${p.packageCode}`);
                                    setTab("BOOK");
                                  }}
                                  className="rounded-lg border border-indigo-400/40 bg-indigo-500/15 px-2.5 py-1 text-[11px] font-semibold text-indigo-200 hover:bg-indigo-500/25"
                                >
                                  Use Credit to Book
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  {/* Purchase Receipts */}
                  <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
                    <h3 className="text-sm font-bold text-white">Orders &amp; Payment Receipts</h3>
                    {portalData.orders.length === 0 ? (
                      <p className="text-xs text-slate-400 py-4">No completed purchases or receipts yet.</p>
                    ) : (
                      <div className="space-y-2.5 text-xs">
                        {portalData.orders.map((ord) => (
                          <div key={ord.id} className="rounded-xl border border-slate-800 bg-slate-950 p-3.5 space-y-1.5">
                            <div className="flex justify-between font-bold text-white">
                              <span>Order #{ord.orderNumber}</span>
                              <span className="text-emerald-300">{fmtNaira(ord.total)}</span>
                            </div>
                            <div className="text-slate-400">
                              {new Date(ord.createdAt).toLocaleDateString()} • {ord.paymentStatus}
                            </div>
                            <div className="text-slate-300">
                              {ord.items.map((it) => `${it.name} × ${it.quantity}`).join(", ")}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  {/* Wellness Profile & Preferences */}
                  <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-3">
                    <h3 className="text-sm font-bold text-white">Wellness Profile &amp; Preferences</h3>
                    <form onSubmit={handleSaveProfile} className="space-y-3 text-xs">
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-slate-400 mb-1">First Name</label>
                          <input
                            required
                            value={profileForm.firstName}
                            onChange={(e) => setProfileForm((f) => ({ ...f, firstName: e.target.value }))}
                            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-400 mb-1">Last Name</label>
                          <input
                            required
                            value={profileForm.lastName}
                            onChange={(e) => setProfileForm((f) => ({ ...f, lastName: e.target.value }))}
                            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-slate-400 mb-1">Phone Number</label>
                          <input
                            value={profileForm.phone}
                            onChange={(e) => setProfileForm((f) => ({ ...f, phone: e.target.value }))}
                            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-400 mb-1">Massage Pressure</label>
                          <select
                            value={profileForm.massagePressure}
                            onChange={(e) => setProfileForm((f) => ({ ...f, massagePressure: e.target.value as any }))}
                            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
                          >
                            <option value="LIGHT">Light Pressure</option>
                            <option value="MEDIUM">Medium Pressure</option>
                            <option value="FIRM">Firm Pressure</option>
                            <option value="DEEP">Deep Tissue</option>
                          </select>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-slate-400 mb-1">Preferred Aromatherapy Scent</label>
                          <input
                            value={profileForm.favoriteScent}
                            onChange={(e) => setProfileForm((f) => ({ ...f, favoriteScent: e.target.value }))}
                            placeholder="Lavender, Eucalyptus..."
                            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-400 mb-1">Allergies / Sensitivities</label>
                          <input
                            value={profileForm.allergies}
                            onChange={(e) => setProfileForm((f) => ({ ...f, allergies: e.target.value }))}
                            placeholder="Nut oils, heat sensitivity..."
                            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
                          />
                        </div>
                      </div>
                      {profileNotice && <div className="text-teal-300">{profileNotice}</div>}
                      <button
                        type="submit"
                        disabled={profileSaving}
                        className="rounded-xl bg-teal-500 px-4 py-2 font-bold text-slate-950 hover:bg-teal-400 disabled:opacity-50"
                      >
                        {profileSaving ? "Saving…" : "Save Preferences"}
                      </button>
                    </form>
                  </section>
                </div>
              </div>
            ) : (
              <div className="grid gap-6 md:grid-cols-2">
                {/* Passwordless Email OTP Sign-In */}
                <div className="rounded-2xl border border-teal-500/30 bg-slate-900/70 p-6 space-y-4">
                  <div>
                    <span className="text-xs font-semibold uppercase tracking-widest text-teal-400">Customer Portal Login</span>
                    <h2 className="text-lg font-bold text-white mt-1">Sign in to Your Wellness Dashboard</h2>
                    <p className="text-xs text-slate-400 mt-1">
                      Enter your email to receive a one-time 6-digit code — no password needed. Manage appointments, view package credits, download receipts, and save therapist preferences.
                    </p>
                  </div>
                  {!otpSent ? (
                    <form onSubmit={handleRequestOtp} className="space-y-3">
                      <input
                        type="email"
                        required
                        value={otpEmail}
                        onChange={(e) => setOtpEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-2.5 text-sm text-white"
                      />
                      {authError && <div className="text-xs text-rose-300">{authError}</div>}
                      <button
                        type="submit"
                        disabled={authBusy}
                        className="w-full rounded-xl bg-teal-500 py-2.5 text-sm font-bold text-slate-950 hover:bg-teal-400 disabled:opacity-50"
                      >
                        {authBusy ? "Sending Code…" : "Send 6-Digit Sign-In Code"}
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={handleVerifyOtp} className="space-y-3">
                      <div className="text-xs text-slate-300">
                        Enter the 6-digit verification code sent to <strong>{otpEmail}</strong>.
                      </div>
                      {otpDevHint && (
                        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-200">
                          Dev preview code (no Resend API key): <strong className="font-mono">{otpDevHint}</strong>
                        </div>
                      )}
                      <input
                        type="text"
                        required
                        maxLength={6}
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                        placeholder="6-digit code"
                        className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-2.5 text-center font-mono text-lg tracking-widest text-white"
                      />
                      {authError && <div className="text-xs text-rose-300">{authError}</div>}
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setOtpSent(false);
                            setOtpCode("");
                            setAuthError(null);
                          }}
                          className="rounded-xl border border-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-300"
                        >
                          Back
                        </button>
                        <button
                          type="submit"
                          disabled={authBusy || otpCode.length !== 6}
                          className="flex-1 rounded-xl bg-teal-500 py-2.5 text-sm font-bold text-slate-950 hover:bg-teal-400 disabled:opacity-50"
                        >
                          {authBusy ? "Verifying…" : "Verify & Open Dashboard"}
                        </button>
                      </div>
                    </form>
                  )}
                </div>

                {/* Quick Code Lookup Fallback */}
                <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 space-y-4">
                  <div>
                    <span className="text-xs font-semibold uppercase tracking-widest text-slate-400">Quick Credit Check</span>
                    <h3 className="text-lg font-bold text-white mt-1">Check a Package or Membership Code</h3>
                    <p className="text-xs text-slate-400 mt-1">
                      Have a gift voucher, exact phone number, membership #, or <code className="text-slate-200">PKG-…</code> code handy? Look up your remaining session credits right away.
                    </p>
                  </div>
                  <form onSubmit={handleLookupAccount} className="space-y-3">
                    <input
                      required
                      value={lookupQuery}
                      onChange={(e) => setLookupQuery(e.target.value)}
                      placeholder="Exact phone, membership # or PKG-… code"
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-2.5 text-sm text-white"
                    />
                    <button
                      type="submit"
                      disabled={lookupLoading}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 text-sm font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                    >
                      {lookupLoading ? "Checking..." : "Check Code Balance"}
                    </button>
                  </form>
                  {lookupError && (
                    <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">{lookupError}</div>
                  )}
                  {accountData && (
                    <div className="space-y-2.5 text-xs pt-2 border-t border-slate-800">
                      {accountData.memberships.map((m) => (
                        <div key={m.id} className="rounded-xl border border-teal-500/30 bg-slate-950 p-3">
                          <div className="flex justify-between font-semibold text-white">
                            <span>{m.planName} ({m.membershipNumber})</span>
                            <span className="text-teal-300">{m.remainingCycleCredits}/{m.totalCycleCredits} credits</span>
                          </div>
                        </div>
                      ))}
                      {accountData.packages.map((p) => (
                        <div key={p.id} className="rounded-xl border border-indigo-500/30 bg-slate-950 p-3">
                          <div className="flex justify-between font-semibold text-white">
                            <span>{p.packageName} ({p.packageCode})</span>
                            <span className="text-indigo-300">{p.remainingCredits}/{p.totalCredits} sessions</span>
                          </div>
                        </div>
                      ))}
                      {accountData.appointments.map((a) => (
                        <div key={a.id} className="rounded-xl border border-slate-800 bg-slate-950 p-3">
                          <div className="flex justify-between font-semibold text-white">
                            <span>{a.appointmentNumber}</span>
                            <span className="text-teal-300">{a.status}</span>
                          </div>
                          <div className="text-slate-400 mt-0.5">
                            {new Date(a.scheduledStart).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : confirmed ? (
          <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-8 text-center space-y-4 max-w-xl mx-auto">
            <div className="text-xs font-bold uppercase tracking-widest text-emerald-300">Appointment Confirmed</div>
            <h2 className="text-2xl font-bold text-white">{confirmed.appointmentNumber}</h2>
            <p className="text-sm text-slate-200">
              Your <strong>{confirmed.serviceName}</strong> is reserved for{" "}
              <strong>{new Date(confirmed.scheduledStart).toLocaleString([], { dateStyle: "full", timeStyle: "short" })}</strong>.
            </p>
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  const blob = new Blob([confirmed.confirmationIcs], { type: "text/calendar;charset=utf-8" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = `${confirmed.appointmentNumber}.ics`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="rounded-xl bg-teal-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-teal-400"
              >
                Add to Calendar (.ics)
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmed(null);
                  void fetchSlots();
                }}
                className="rounded-xl border border-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
              >
                Book Another Treatment
              </button>
            </div>
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[1.25fr_1fr] items-start">
            {/* Left: Treatment + Date + Slot Selector */}
            <div className="space-y-6">
              {locations.length > 1 && (
                <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-5 shadow-lg shadow-black/20">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                    Spa Branch
                  </label>
                  <select
                    value={selectedLocCode}
                    onChange={(e) => setSelectedLocCode(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-teal-400 focus:outline-none focus:ring-2 focus:ring-teal-400/25"
                  >
                    {locations.map((l) => (
                      <option key={l.id} value={l.code}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <section className="rounded-2xl border border-white/10 bg-slate-900/70 p-5 sm:p-6 space-y-4 shadow-lg shadow-black/20">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-teal-400/15 text-[11px] font-bold text-teal-300 border border-teal-400/30">
                      1
                    </span>
                    <h2 className="text-base font-bold text-white">Choose a Treatment</h2>
                  </div>
                  {services.length > 0 && (
                    <span className="text-[11px] text-slate-400 tabular-nums">{services.length} available</span>
                  )}
                </div>

                {services.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-700 bg-slate-950/70 p-6 text-center space-y-1.5">
                    <p className="text-sm font-medium text-slate-200">No online treatments published for this branch yet.</p>
                    <p className="text-xs text-slate-400">
                      Treatments will appear here as soon as the Spa team activates its service menu.
                    </p>
                  </div>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {services.map((svc) => {
                      const active = selectedServiceId === svc.id;
                      const reqTeam = svc.requiredTherapists || 1;
                      return (
                        <button
                          key={svc.id}
                          type="button"
                          onClick={() => setSelectedServiceId(svc.id)}
                          className={`rounded-xl border overflow-hidden text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 flex flex-col ${
                            active
                              ? "border-teal-400 bg-teal-500/15 shadow-md shadow-teal-500/10"
                              : "border-slate-800 bg-slate-950/80 hover:border-slate-600"
                          }`}
                        >
                          {svc.imageUrl && (
                            <div className="h-32 w-full overflow-hidden border-b border-slate-800 bg-slate-900">
                              <img src={svc.imageUrl} alt={svc.name} className="h-full w-full object-cover" />
                            </div>
                          )}
                          <div className="p-4 flex-1 flex flex-col justify-between w-full">
                            <div>
                              <div className="flex items-start justify-between gap-3">
                                <span className="text-sm font-semibold text-white leading-snug">{svc.name}</span>
                                <span className="text-xs font-bold text-teal-300 shrink-0 tabular-nums">{fmtNaira(svc.price)}</span>
                              </div>
                              {svc.description && (
                                <p className="text-xs text-slate-400 mt-1.5 line-clamp-2 leading-relaxed">{svc.description}</p>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400 mt-2.5">
                              <span className="rounded-md bg-white/5 px-2 py-0.5 text-slate-300 tabular-nums">
                                {svc.durationMinutes} mins
                              </span>
                              {reqTeam > 1 && (
                                <span className="rounded-md bg-indigo-500/20 px-2 py-0.5 text-indigo-300 font-semibold">
                                  {reqTeam} Therapists
                                </span>
                              )}
                              <span className="truncate">{svc.categoryName}</span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="rounded-2xl border border-white/10 bg-slate-900/70 p-5 sm:p-6 space-y-4 shadow-lg shadow-black/20">
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-teal-400/15 text-[11px] font-bold text-teal-300 border border-teal-400/30">
                    2
                  </span>
                  <h2 className="text-base font-bold text-white">Service Location, Date &amp; Time Slot</h2>
                </div>

                {supportedDeliveryModes.length > 1 && (
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">Where would you like your treatment?</label>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {supportedDeliveryModes.map((mode) => {
                        const fee = computeDeliveryFeeForMode(mode);
                        const active = deliveryMode === mode;
                        return (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => setDeliveryMode(mode)}
                            className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-xs transition ${
                              active
                                ? "border-teal-400 bg-teal-500/15 text-white"
                                : "border-slate-800 bg-slate-950/80 text-slate-300 hover:border-slate-600"
                            }`}
                          >
                            <span className="font-semibold">{DELIVERY_MODE_META[mode].label}</span>
                            <span className={fee > 0 ? "text-amber-300 font-semibold tabular-nums" : "text-slate-400"}>
                              {fee > 0 ? `+${fmtNaira(fee)}` : "Included"}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="grid gap-3.5 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">Preferred Date</label>
                    <input
                      type="date"
                      min={new Date().toISOString().slice(0, 10)}
                      value={dateStr}
                      onChange={(e) => setDateStr(e.target.value)}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-teal-400 focus:outline-none focus:ring-2 focus:ring-teal-400/25"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">Preferred Therapist</label>
                    <select
                      value={preferredTherapistId}
                      onChange={(e) => setPreferredTherapistId(e.target.value)}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-teal-400 focus:outline-none focus:ring-2 focus:ring-teal-400/25"
                    >
                      <option value="">Any Qualified Therapist (Recommended)</option>
                      {therapists.map((th) => (
                        <option key={th.id} value={th.id}>
                          {th.displayName}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {equipment.length > 0 && (
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">Optional Equipment / Modalities Add-On</label>
                    <select
                      value={selectedEquipmentId}
                      onChange={(e) => setSelectedEquipmentId(e.target.value)}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-teal-400 focus:outline-none focus:ring-2 focus:ring-teal-400/25"
                    >
                      <option value="">Standard setup (no extra equipment)</option>
                      {equipment.map((eq) => (
                        <option key={eq.id} value={eq.id}>
                          {eq.name}
                          {Number(eq.extraFee) > 0 ? ` (+${fmtNaira(Number(eq.extraFee))})` : " (Complimentary)"}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {loadingSlots ? (
                  <div className="rounded-xl border border-slate-800 bg-slate-950/70 py-8 text-center text-xs text-slate-400">
                    Checking live therapist{deliveryMode === "IN_SPA" ? " & treatment room" : ""} availability...
                  </div>
                ) : slots.length === 0 ? (
                  <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-5 text-center space-y-3">
                    <p className="text-xs text-slate-300">
                      {services.length === 0
                        ? "Select a published treatment above to check open appointment slots."
                        : `No open slots left on ${dateStr}. Try another date or switch therapist preference.`}
                    </p>
                    {services.length > 0 && (
                      <button
                        type="button"
                        onClick={jumpToNextDate}
                        className="inline-flex items-center justify-center rounded-xl border border-teal-400/35 bg-teal-500/10 px-4 py-2 text-xs font-semibold text-teal-300 hover:bg-teal-500/20 transition"
                      >
                        Check Next Day →
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    {slots.map((slot) => {
                      const active = chosenSlot?.startIso === slot.startIso && chosenSlot.therapistId === slot.therapistId;
                      return (
                        <button
                          key={`${slot.startIso}-${slot.therapistId}`}
                          type="button"
                          onClick={() => setChosenSlot(slot)}
                          className={`rounded-xl border px-3.5 py-3 text-left text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 ${
                            active
                              ? "border-teal-400 bg-teal-500/20 text-white shadow-md shadow-teal-500/10"
                              : "border-slate-800 bg-slate-950/80 text-slate-300 hover:border-slate-600"
                          }`}
                        >
                          <div className="font-bold text-white tabular-nums">{slot.label}</div>
                          <div className="text-[11px] text-teal-300 truncate mt-0.5">{slot.therapistName}</div>
                          <div className="text-[10px] text-slate-400 truncate">{slot.roomName}</div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>

            {/* Right: Guest Details & Submit */}
            <form
              onSubmit={handleConfirmBooking}
              className="rounded-2xl border border-white/10 bg-slate-900/75 p-5 sm:p-6 space-y-4 lg:sticky lg:top-6 shadow-xl shadow-black/30"
            >
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-teal-400/15 text-[11px] font-bold text-teal-300 border border-teal-400/30">
                  3
                </span>
                <h2 className="text-base font-bold text-white">Your Details &amp; Confirmation</h2>
              </div>

              {selectedService && (
                <div className="rounded-xl border border-teal-500/25 bg-slate-950/90 p-4 text-xs space-y-1.5">
                  <div className="flex justify-between gap-2 font-semibold text-white">
                    <span>{selectedService.name}</span>
                    <span className="text-teal-300 tabular-nums shrink-0">{fmtNaira(selectedService.price)}</span>
                  </div>
                  {equipmentFee > 0 && selectedEquipment && (
                    <div className="flex justify-between gap-2 text-slate-300">
                      <span>Equipment: {selectedEquipment.name}</span>
                      <span className="tabular-nums shrink-0">+{fmtNaira(equipmentFee)}</span>
                    </div>
                  )}
                  {deliverySurcharge > 0 && (
                    <div className="flex justify-between gap-2 text-amber-300">
                      <span>{DELIVERY_MODE_META[deliveryMode].label} Fee</span>
                      <span className="tabular-nums shrink-0">+{fmtNaira(deliverySurcharge)}</span>
                    </div>
                  )}
                  {(equipmentFee > 0 || deliverySurcharge > 0) && (
                    <div className="flex justify-between gap-2 border-t border-slate-800 pt-1.5 font-bold text-white">
                      <span>Estimated Total</span>
                      <span className="text-teal-300 tabular-nums shrink-0">{fmtNaira(bookTotalAmount)}</span>
                    </div>
                  )}
                  <div className="text-slate-400">
                    {chosenSlot
                      ? `${dateStr} at ${chosenSlot.label} • ${chosenSlot.therapistName} (${chosenSlot.roomName})`
                      : "Select an available time slot on the left"}
                  </div>
                </div>
              )}

              {(deliveryMode === "HOME_SERVICE" || deliveryMode === "OFFICE_SERVICE") && (
                <div>
                  <label className="block text-xs font-medium text-amber-300 mb-1.5">
                    {deliveryMode === "HOME_SERVICE" ? "Home Service Street Address *" : "Office / Corporate Location Address *"}
                  </label>
                  <input
                    required
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                    placeholder="Plot / House No., Street, District & Landmark"
                    className="w-full rounded-xl border border-amber-500/40 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-400/25"
                  />
                </div>
              )}

              {spa.propertyType !== "STANDALONE_SPA" && (
                <div className="space-y-2">
                  <label className="block text-xs text-slate-400">Guest Type</label>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setCustomerType("EXTERNAL")}
                      className={`rounded-lg border py-2 font-semibold ${
                        customerType === "EXTERNAL" ? "border-teal-400 bg-teal-500/15 text-white" : "border-slate-800 text-slate-400"
                      }`}
                    >
                      Day Spa Visitor
                    </button>
                    <button
                      type="button"
                      onClick={() => setCustomerType("HOTEL_GUEST")}
                      className={`rounded-lg border py-2 font-semibold ${
                        customerType === "HOTEL_GUEST" ? "border-teal-400 bg-teal-500/15 text-white" : "border-slate-800 text-slate-400"
                      }`}
                    >
                      In-House Hotel Guest
                    </button>
                  </div>
                </div>
              )}

              {customerType === "HOTEL_GUEST" && (
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Hotel Room Number (Optional)</label>
                  <input
                    value={roomNumber}
                    onChange={(e) => setRoomNumber(e.target.value)}
                    placeholder="e.g. 204"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Full Name</label>
                <input
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Amaka Okafor"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-teal-400 focus:outline-none focus:ring-2 focus:ring-teal-400/25"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Phone Number</label>
                <input
                  required
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="+234 800 000 0000"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-teal-400 focus:outline-none focus:ring-2 focus:ring-teal-400/25"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Email (Optional)</label>
                <input
                  type="email"
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  placeholder="guest@example.com"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-teal-400 focus:outline-none focus:ring-2 focus:ring-teal-400/25"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Preferences / Allergies</label>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Medium pressure, unscented oil..."
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-teal-400 focus:outline-none focus:ring-2 focus:ring-teal-400/25"
                />
              </div>

              {bookError && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">{bookError}</div>
              )}

              {(onlinePaymentAvailable ||
                (portalData?.authenticated && activeLoyaltyProgram?.isEnabled && walletBalance > 0)) && (
                <div className="space-y-2">
                  <label className="block text-xs text-slate-400">Settlement Option</label>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setBookPayMode("PAY_AT_SPA")}
                      className={`rounded-lg border py-2 font-semibold ${
                        bookPayMode === "PAY_AT_SPA" ? "border-teal-400 bg-teal-500/15 text-white" : "border-slate-800 text-slate-400"
                      }`}
                    >
                      Pay at Spa / Room Folio
                    </button>
                    <button
                      type="button"
                      onClick={() => setBookPayMode("PAY_ONLINE")}
                      className={`rounded-lg border py-2 font-semibold ${
                        bookPayMode === "PAY_ONLINE" ? "border-teal-400 bg-teal-500/15 text-white" : "border-slate-800 text-slate-400"
                      }`}
                    >
                      {onlinePaymentAvailable ? "Pay Now Online / Points" : "Pay with Points"}
                    </button>
                  </div>

                  {bookPayMode === "PAY_ONLINE" &&
                    activeLoyaltyProgram?.isEnabled &&
                    portalData?.authenticated &&
                    walletBalance > 0 &&
                    selectedService && (
                      <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-amber-200">
                            <input
                              type="checkbox"
                              checked={useBookPoints}
                              onChange={(e) => {
                                setUseBookPoints(e.target.checked);
                                if (!e.target.checked) setRequestedBookPoints("");
                              }}
                              className="h-3.5 w-3.5 accent-amber-400"
                            />
                            Apply {activeLoyaltyProgram.programName} Points
                          </label>
                          <span className="font-bold text-amber-300">{walletBalance.toLocaleString()} pts avail.</span>
                        </div>
                        {useBookPoints && (
                          <div className="space-y-1.5">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                min={0}
                                max={walletBalance}
                                value={requestedBookPoints}
                                onChange={(e) => setRequestedBookPoints(e.target.value)}
                                placeholder={`Max needed (${bookPointsPreview?.maxRedeemablePoints ?? walletBalance} pts)`}
                                className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-white"
                              />
                              <button
                                type="button"
                                onClick={() => setRequestedBookPoints("")}
                                className="rounded-lg border border-amber-400/40 px-2.5 py-1 text-[10px] font-semibold text-amber-200"
                              >
                                Use Max
                              </button>
                            </div>
                            {bookPointsPreview && bookPointsPreview.pointsUsed > 0 && (
                              <div className="flex justify-between text-emerald-300 text-[11px]">
                                <span>
                                  Using <strong>{bookPointsPreview.pointsUsed.toLocaleString()} pts</strong> (-
                                  {fmtNaira(bookPointsPreview.discountAmount)})
                                </span>
                                <span>
                                  Pay: <strong>{fmtNaira(bookPointsPreview.remainingPayable)}</strong>
                                </span>
                              </div>
                            )}
                            {bookPointsPreview?.reason && (
                              <div className="text-[11px] text-amber-200">{bookPointsPreview.reason}</div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                </div>
              )}

              {activeLoyaltyProgram?.isEnabled && !portalData?.authenticated && (
                <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-[11px] text-slate-300">
                  <span>Sign in to My Dashboard to spend existing points on this booking.</span>
                  <button
                    type="button"
                    onClick={() => setTab("ACCOUNT")}
                    className="font-semibold text-amber-300 hover:underline shrink-0 ml-2"
                  >
                    Sign In
                  </button>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !chosenSlot}
                className="w-full rounded-xl bg-teal-400 px-4 py-3.5 text-sm font-bold text-slate-950 shadow-lg shadow-teal-500/20 transition hover:bg-teal-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {submitting
                  ? bookPayMode === "PAY_ONLINE"
                    ? "Processing Booking..."
                    : "Confirming Booking..."
                  : bookPayMode === "PAY_ONLINE"
                    ? bookPointsPreview && bookPointsPreview.remainingPayable === 0 && bookPointsPreview.pointsUsed > 0
                      ? `Book & Cover 100% with ${bookPointsPreview.pointsUsed.toLocaleString()} Points`
                      : bookPointsPreview && bookPointsPreview.pointsUsed > 0 && selectedService
                        ? `Book & Pay ${fmtNaira(bookPointsPreview.remainingPayable)} Now`
                        : "Book & Pay Now Online"
                    : "Confirm Spa Appointment"}
              </button>
            </form>
          </div>
        )}
      </main>
    </div>
  );
}
