"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  SPA_DEPARTMENT_LABELS,
  SPA_SERVICE_TYPE_LABELS,
  computeSpaServiceSelectionPricing,
  selectSpaConsentTemplatesForVariant,
  selectSpaFormFieldsForVariant,
  validateSpaIntakeAndConsents,
  type SpaDepartment,
  type SpaServiceType,
} from "@hotel-pms/types";

type PortalTab = "BOOK" | "SHOP" | "ACCOUNT";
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
  serviceType?: string | null;
  department?: string | null;
  durationMinutes: number;
  requiredTherapists?: number;
  supportedDeliveryModes?: string[];
  deliverySurcharges?: Record<string, number> | null;
  price: number;
  categoryName: string;
  variants?: Array<{
    id: string;
    name: string;
    code: string;
    description?: string | null;
    durationMinutes: number;
    bufferMinutes: number;
    price: number;
    isDefault: boolean;
    patchTestRequiredHours?: number | null;
  }>;
  formFields?: Array<{
    id: string;
    variantId?: string | null;
    fieldKey: string;
    label: string;
    fieldType: string;
    options?: unknown;
    required: boolean;
    isSafety: boolean;
    sortOrder: number;
  }>;
  consentTemplates?: Array<{
    id: string;
    variantId?: string | null;
    title: string;
    body: string;
    version: string;
    requiresSignature: boolean;
  }>;
  patchTestRequiredHours?: number | null;
  addons?: Array<{
    id: string;
    linkId: string;
    variantId?: string | null;
    name: string;
    code: string;
    description?: string | null;
    price: number;
    durationMinutes: number;
  }>;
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
  resourceId?: string | null;
  resourceName?: string | null;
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

/* ── Small helpers ─────────────────────────────────────────── */

function fmtNaira(n: number): string {
  return `₦${Math.round(n || 0).toLocaleString("en-NG")}`;
}

function toLocalDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function buildUpcomingDates(count: number): string[] {
  const out: string[] = [];
  const base = new Date();
  base.setHours(12, 0, 0, 0);
  for (let i = 0; i < count; i += 1) {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    out.push(toLocalDateStr(d));
  }
  return out;
}

function formatDateChip(ds: string): { weekday: string; day: string; month: string } {
  const d = new Date(`${ds}T12:00:00`);
  if (Number.isNaN(d.getTime())) return { weekday: "", day: ds, month: "" };
  return {
    weekday: d.toLocaleDateString([], { weekday: "short" }),
    day: d.toLocaleDateString([], { day: "2-digit" }),
    month: d.toLocaleDateString([], { month: "short" }),
  };
}

function formatLongDate(ds: string): string {
  const d = new Date(`${ds}T12:00:00`);
  if (Number.isNaN(d.getTime())) return ds;
  return d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
}

function statusBadgeClass(status: string): string {
  switch (status) {
    case "CONFIRMED":
    case "COMPLETED":
    case "ACTIVE":
      return "spa-badge spa-badge-success";
    case "CANCELLED":
    case "NO_SHOW":
    case "EXPIRED":
      return "spa-badge spa-badge-danger";
    case "BOOKED":
    case "PENDING":
      return "spa-badge spa-badge-soft";
    default:
      return "spa-badge spa-badge-ink";
  }
}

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

/* ── Inline icons (no extra dependency) ────────────────────── */

function IconBase({ children, className = "h-4 w-4" }: { children: React.ReactNode; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

const IconLeaf = ({ className }: { className?: string }) => (
  <IconBase className={className}>
    <path d="M19 5c-6.5.3-11.5 2.7-13.6 7.2C3.8 15.6 5.4 19 9.2 19c5 0 8.8-4.7 9.8-14Z" />
    <path d="M5 19c2-6 5.5-9.5 10-11.5" />
  </IconBase>
);
const IconSparkle = ({ className }: { className?: string }) => (
  <IconBase className={className}>
    <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z" />
    <path d="M18.5 15l.7 1.9 1.8.6-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.6.7-1.9Z" />
  </IconBase>
);
const IconCalendar = ({ className }: { className?: string }) => (
  <IconBase className={className}>
    <rect x="3.5" y="5" width="17" height="15" rx="3" />
    <path d="M8 3.5v3M16 3.5v3M3.5 10h17" />
  </IconBase>
);
const IconClock = ({ className }: { className?: string }) => (
  <IconBase className={className}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 1.8" />
  </IconBase>
);
const IconUser = ({ className }: { className?: string }) => (
  <IconBase className={className}>
    <circle cx="12" cy="8" r="3.6" />
    <path d="M5 20c.8-3.4 3.6-5.2 7-5.2s6.2 1.8 7 5.2" />
  </IconBase>
);
const IconBag = ({ className }: { className?: string }) => (
  <IconBase className={className}>
    <path d="M5.5 8.5h13l1 11.5h-15l1-11.5Z" />
    <path d="M9 8.5V7a3 3 0 0 1 6 0v1.5" />
  </IconBase>
);
const IconCheck = ({ className }: { className?: string }) => (
  <IconBase className={className}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </IconBase>
);
const IconArrow = ({ className }: { className?: string }) => (
  <IconBase className={className}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </IconBase>
);
const IconPin = ({ className }: { className?: string }) => (
  <IconBase className={className}>
    <path d="M12 21s6.5-5.4 6.5-10.3A6.5 6.5 0 0 0 5.5 10.7C5.5 15.6 12 21 12 21Z" />
    <circle cx="12" cy="10.5" r="2.3" />
  </IconBase>
);
const IconShield = ({ className }: { className?: string }) => (
  <IconBase className={className}>
    <path d="M12 3l7 3v6c0 4.2-2.9 7.6-7 9-4.1-1.4-7-4.8-7-9V6l7-3Z" />
    <path d="M9 12l2.2 2.2L15 10.5" />
  </IconBase>
);
const IconPlus = ({ className }: { className?: string }) => (
  <IconBase className={className}>
    <path d="M12 5v14M5 12h14" />
  </IconBase>
);
const IconMinus = ({ className }: { className?: string }) => (
  <IconBase className={className}>
    <path d="M5 12h14" />
  </IconBase>
);
const IconTrash = ({ className }: { className?: string }) => (
  <IconBase className={className}>
    <path d="M4.5 7h15M9.5 7V4.8h5V7M6.5 7l.8 12.2h9.4L17.5 7" />
  </IconBase>
);
const IconLogout = ({ className }: { className?: string }) => (
  <IconBase className={className}>
    <path d="M10 4.5H5.5v15H10M14.5 8l4 4-4 4M9 12h9.5" />
  </IconBase>
);
const IconGift = ({ className }: { className?: string }) => (
  <IconBase className={className}>
    <rect x="4" y="8" width="16" height="4" rx="1" />
    <path d="M5.5 12v7.5h13V12M12 8v11.5M12 8c-1.5-3-5-3-5-1 0 1.2 2 1 5 1Zm0 0c1.5-3 5-3 5-1 0 1.2-2 1-5 1Z" />
  </IconBase>
);

/* ── In-spa helpers ───────────────────────────────────────── */

function sanitizeZone(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw.trim().replace(/[^a-zA-Z0-9 _-]/g, "").slice(0, 60);
}

/* ── Main component ────────────────────────────────────────── */

export function SpaBookingClient(props: {
  slug: string;
  source?: string | null;
  zone?: string | null;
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
    source,
    zone,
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

  const isInSpaMode = source === "qr";
  const safeZone = sanitizeZone(zone);

  const [tab, setTab] = useState<PortalTab>("BOOK");
  const [selectedLocCode, setSelectedLocCode] = useState(spa.code);
  const [selectedServiceId, setSelectedServiceId] = useState(services[0]?.id ?? "");
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>([]);
  const [activeCategory, setActiveCategory] = useState("ALL");
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>("IN_SPA");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [selectedEquipmentId, setSelectedEquipmentId] = useState("");
  const [preferredTherapistId, setPreferredTherapistId] = useState("");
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
        massagePressure?: "LIGHT" | "MEDIUM" | "FIRM" | "DEEP";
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

  const brandColor = useMemo(() => {
    const raw = (spa.primaryColor || "").trim();
    return /^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(raw) ? raw : "#0f766e";
  }, [spa.primaryColor]);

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
  }, [slug, loadCustomerPortal]);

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
    void fetchSlots();
  }, [fetchSlots]);

  useEffect(() => {
    setSelectedVariantId(null);
    setSelectedAddonIds([]);
  }, [selectedServiceId]);

  const selectedService = services.find((s) => s.id === selectedServiceId) ?? null;
  const selectedVariant = selectedService
    ? (selectedVariantId
        ? selectedService.variants?.find((v) => v.id === selectedVariantId)
        : selectedService.variants?.find((v) => v.isDefault) ?? selectedService.variants?.[0]) ?? null
    : null;
  const availableAddons = (selectedService?.addons ?? []).filter(
    (addon) => !addon.variantId || addon.variantId === selectedVariant?.id,
  );
  const selectedAddons = availableAddons.filter((addon) => selectedAddonIds.includes(addon.id));
  const selectedFormFields = useMemo(
    () => selectSpaFormFieldsForVariant(selectedService?.formFields ?? [], selectedVariant?.id ?? null),
    [selectedService, selectedVariant],
  );
  const selectedConsentTemplates = useMemo(
    () => selectSpaConsentTemplatesForVariant(selectedService?.consentTemplates ?? [], selectedVariant?.id ?? null),
    [selectedService, selectedVariant],
  );
  const selectionPricing = computeSpaServiceSelectionPricing({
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
    addons: selectedAddons.map((addon) => ({
      id: addon.id,
      name: addon.name,
      price: addon.price,
      durationMinutes: addon.durationMinutes,
    })),
  });
  const selectedServicePrice = selectionPricing.unitPrice;
  const selectedServiceDuration = selectionPricing.durationMinutes || selectedService?.durationMinutes || 0;

  const supportedDeliveryModes = useMemo<DeliveryMode[]>(() => {
    if (isInSpaMode) return ["IN_SPA"];
    const raw = selectedService?.supportedDeliveryModes;
    if (Array.isArray(raw) && raw.length > 0) {
      const valid = raw.filter((m): m is DeliveryMode => m in DELIVERY_MODE_META);
      if (valid.length > 0) return valid;
    }
    return ["IN_SPA"];
  }, [isInSpaMode, selectedService]);

  useEffect(() => {
    if (supportedDeliveryModes.length > 0 && !supportedDeliveryModes.includes(deliveryMode)) {
      setDeliveryMode(supportedDeliveryModes[0]);
    }
  }, [supportedDeliveryModes, deliveryMode]);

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
  const bookTotalAmount = selectedServicePrice + deliverySurcharge + equipmentFee;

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

  const serviceCategories = useMemo(
    () => Array.from(new Set(services.map((s) => s.categoryName).filter(Boolean))),
    [services],
  );
  const visibleServices =
    activeCategory === "ALL" ? services : services.filter((s) => s.categoryName === activeCategory);

  const upcomingDates = useMemo(() => buildUpcomingDates(10), []);

  const cartCount = cart.reduce((s, c) => s + c.quantity, 0);
  const onlineRetailCount = retailProducts.length;
  const boutiqueCount = retailProducts.length + packages.length + membershipPlans.length;

  const displaySpaName = spa.name.replace(/\s+Spa\s+Spa$/i, " Spa");

  const bookSubmitLabel =
    bookPayMode === "PAY_ONLINE"
      ? bookPointsPreview && bookPointsPreview.remainingPayable === 0 && bookPointsPreview.pointsUsed > 0
        ? `Book & cover 100% with ${bookPointsPreview.pointsUsed.toLocaleString()} points`
        : bookPointsPreview && bookPointsPreview.pointsUsed > 0 && selectedService
          ? `Book & pay ${fmtNaira(bookPointsPreview.remainingPayable)} now`
          : "Book & pay now online"
      : "Confirm spa appointment";

  const shopSubmitLabel = shopPaying
    ? "Processing order…"
    : shopNetPayable === 0 && shopPointsPreview && shopPointsPreview.pointsUsed > 0
      ? `Complete order with ${shopPointsPreview.pointsUsed.toLocaleString()} points (₦0)`
      : shopPointsPreview && shopPointsPreview.pointsUsed > 0
        ? `Pay ${fmtNaira(shopNetPayable)} & complete order`
        : "Pay online & complete order";

  function goTab(next: PortalTab) {
    setTab(next);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  function changeLocation(code: string) {
    if (!code || code === selectedLocCode) return;
    setSelectedLocCode(code);
    setChosenSlot(null);
    if (typeof window !== "undefined") {
      // Reload the portal for the chosen branch so its treatments, therapists and
      // online products are loaded from the server, not left over from the first branch.
      const url = new URL(window.location.href);
      url.pathname = `/spa-book/${encodeURIComponent(slug)}`;
      url.searchParams.set("location", code);
      window.location.assign(url.toString());
    }
  }

  function jumpToNextDate() {
    const base = new Date(`${dateStr}T12:00:00`);
    if (Number.isNaN(base.getTime())) {
      setDateStr(toLocalDateStr(new Date()));
      return;
    }
    base.setDate(base.getDate() + 1);
    setDateStr(toLocalDateStr(base));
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

  function decCartLine(type: StorefrontCartLine["type"], id: string) {
    setCart((prev) =>
      prev
        .map((c) => (c.type === type && c.id === id ? { ...c, quantity: c.quantity - 1 } : c))
        .filter((c) => c.quantity > 0),
    );
  }

  function removeCartLine(type: StorefrontCartLine["type"], id: string) {
    setCart((prev) => prev.filter((c) => !(c.type === type && c.id === id)));
  }

  function qtyInCart(type: StorefrontCartLine["type"], id: string): number {
    return cart.find((c) => c.type === type && c.id === id)?.quantity ?? 0;
  }

  function renderBagControl(
    type: StorefrontCartLine["type"],
    id: string,
    name: string,
    unitPrice: number,
    maxQty: number | undefined,
    label: string,
  ) {
    const qty = qtyInCart(type, id);
    if (qty === 0) {
      return (
        <button
          type="button"
          onClick={() => addToCart({ type, id, name, unitPrice, maxQty })}
          className="spa-button spa-button-ink spa-button-sm w-full"
        >
          <IconPlus className="h-3.5 w-3.5" /> {label}
        </button>
      );
    }
    return (
      <div className="flex items-center justify-between gap-2 rounded-full border border-[color:var(--line-strong)] bg-white p-1">
        <button
          type="button"
          aria-label={`Remove one ${name}`}
          onClick={() => decCartLine(type, id)}
          className="spa-icon-button h-8 w-8"
        >
          <IconMinus className="h-3.5 w-3.5" />
        </button>
        <span className="text-xs font-semibold tabular-nums text-[color:var(--ink)]">{qty} in bag</span>
        <button
          type="button"
          aria-label={`Add one ${name}`}
          onClick={() => addToCart({ type, id, name, unitPrice, maxQty })}
          disabled={Boolean(maxQty && qty >= maxQty)}
          className="spa-icon-button h-8 w-8 disabled:opacity-40"
        >
          <IconPlus className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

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
    const intakesForSubmit = selectedFormFields.map((field) => ({
      fieldKey: field.fieldKey,
      label: field.label,
      value: intakeValues[field.fieldKey] ?? "",
    }));
    const consentsForSubmit = selectedConsentTemplates.map((template) => ({
      templateId: template.id,
      title: template.title,
      body: template.body,
      version: template.version,
      signedName: consentSigned[template.id] ?? "",
    }));
    const intakeErrors = validateSpaIntakeAndConsents({
      fields: selectedFormFields,
      consentTemplates: selectedConsentTemplates,
      intakes: intakesForSubmit,
      consents: consentsForSubmit,
    });
    if (intakeErrors.length > 0) {
      setBookError(intakeErrors[0]);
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
            zone: safeZone || undefined,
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
              variantId: selectedVariant?.id ?? null,
              addonIds: selectedAddons.map((addon) => addon.id),
              therapistId: chosenSlot.therapistId,
              roomId: chosenSlot.roomId,
              resourceId: chosenSlot.resourceId ?? null,
              equipmentId: selectedEquipmentId || null,
              deliveryMode,
              deliveryAddress:
                deliveryMode === "HOME_SERVICE" || deliveryMode === "OFFICE_SERVICE"
                  ? deliveryAddress.trim()
                  : null,
              scheduledStartIso: chosenSlot.startIso,
              customerType,
              roomNumber: customerType === "HOTEL_GUEST" ? roomNumber : null,
              notes: [notes?.trim(), safeZone ? `Zone: ${safeZone}` : null].filter(Boolean).join(" | ") || null,
              consultationChannel: "CHAT",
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
          addonIds: selectedAddons.map((addon) => addon.id),
          therapistId: chosenSlot.therapistId,
          roomId: chosenSlot.roomId,
          resourceId: chosenSlot.resourceId ?? null,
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
          consultationChannel: "CHAT",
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
      });
    } catch (err) {
      setBookError(err instanceof Error ? err.message : "Booking failed");
    } finally {
      setSubmitting(false);
    }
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
          zone: safeZone || undefined,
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

  const navTabs: Array<{ key: PortalTab; label: string }> = [
    { key: "BOOK", label: "Book a ritual" },
    { key: "SHOP", label: "Boutique" },
    {
      key: "ACCOUNT",
      label: portalData?.authenticated
        ? activeLoyaltyProgram?.isEnabled && walletBalance > 0
          ? `My wellness · ${walletBalance.toLocaleString()} pts`
          : "My wellness"
        : "Sign in",
    },
  ];

  return (
    <div
      className="spa-portal"
      style={{ "--brand": brandColor } as React.CSSProperties}
    >
      {/* ── Header ─────────────────────────────────────────── */}
      <header className="sticky top-0 z-30 border-b border-[color:var(--line)] bg-[rgba(250,247,240,0.86)] backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <button type="button" onClick={() => goTab("BOOK")} className="spa-focus flex min-w-0 items-center gap-3 rounded-2xl text-left">
            <span
              className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-2xl text-white shadow-lg"
              style={{ background: "linear-gradient(135deg, #10241d 0%, var(--brand-deep) 100%)" }}
            >
              <IconLeaf className="h-5 w-5 text-[#efe2c4]" />
            </span>
            <span className="min-w-0">
              <span className="spa-eyebrow block truncate text-[9px] text-[color:var(--muted)] sm:text-[10px]">
                {spa.organizationName}
              </span>
              <span className="spa-display block truncate text-[15px] font-semibold leading-tight text-[color:var(--ink)] sm:text-base">
                {displaySpaName}
              </span>
            </span>
          </button>

          <nav
            aria-label="Spa portal sections"
            className="hidden items-center gap-1 rounded-full border border-[color:var(--line)] bg-white/70 p-1 shadow-sm backdrop-blur md:inline-flex"
          >
            {navTabs.map((t) => (
              <button
                key={t.key}
                type="button"
                aria-current={tab === t.key ? "page" : undefined}
                onClick={() => goTab(t.key)}
                className={`inline-flex min-h-[38px] items-center gap-2 rounded-full px-4 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--brand)] ${
                  tab === t.key
                    ? "bg-[linear-gradient(120deg,#10241d_0%,#1a4033_100%)] text-[#fffdf7] shadow-[0_12px_24px_-16px_rgba(12,34,26,0.9)]"
                    : "text-[color:var(--ink-2)] hover:bg-white"
                }`}
              >
                {t.label}
                {t.key === "SHOP" && cartCount > 0 && (
                  <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[color:var(--brand-deep)] px-1.5 text-[10px] font-bold text-white">
                    {cartCount}
                  </span>
                )}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            {locations.length > 1 && (
              <label className="hidden items-center gap-2 sm:flex">
                <span className="sr-only">Spa branch</span>
                <IconPin className="h-4 w-4 text-[color:var(--muted)]" />
                <select
                  value={selectedLocCode}
                  onChange={(e) => changeLocation(e.target.value)}
                  className="spa-field spa-field-select max-w-[190px] py-2 text-xs"
                >
                  {locations.map((l) => (
                    <option key={l.id} value={l.code}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button
              type="button"
              onClick={() => goTab("ACCOUNT")}
              className="spa-button spa-button-outline spa-button-sm hidden md:inline-flex"
            >
              <IconUser className="h-4 w-4" />
              {portalData?.authenticated ? "My wellness" : "Sign in"}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-4 pb-28 pt-5 sm:px-6 sm:pt-8 md:pb-16">
        {isInSpaMode && (
          <section className="spa-surface spa-rise mb-5 flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <span className="spa-eyebrow text-[color:var(--brand-text)]">Welcome to {displaySpaName}</span>
              <h2 className="spa-display mt-1 text-lg font-semibold sm:text-xl">
                You are in our spa. Browse, book, and shop from your phone.
              </h2>
              {safeZone && (
                <p className="text-xs text-[color:var(--muted)]">You are viewing the menu for: {safeZone}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => goTab("BOOK")}
              className="spa-button spa-button-ink spa-button-sm self-start sm:self-auto"
            >
              Book a ritual
            </button>
          </section>
        )}
        {locations.length > 1 && (
          <div className="mb-4 sm:hidden">
            <label className="spa-label" htmlFor="spa-branch-mobile">Spa branch</label>
            <select
              id="spa-branch-mobile"
              value={selectedLocCode}
              onChange={(e) => changeLocation(e.target.value)}
              className="spa-field spa-field-select text-sm"
            >
              {locations.map((l) => (
                <option key={l.id} value={l.code}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {verifyingPayment ? (
          <section className="spa-surface spa-rise mx-auto flex max-w-xl flex-col items-center gap-4 p-10 text-center">
            <span className="spa-spin h-8 w-8 rounded-full border-2 border-[color:var(--line)] border-t-[color:var(--brand-deep)]" />
            <h2 className="spa-display text-xl font-semibold">Confirming your payment</h2>
            <p className="max-w-sm text-sm leading-relaxed text-[color:var(--muted)]">
              We are verifying the transaction with the payment provider and preparing your Spa pass or booking.
            </p>
          </section>
        ) : paidReceipt ? (
          /* ── Paid receipt ─────────────────────────────────── */
          <section className="spa-surface spa-rise mx-auto max-w-2xl space-y-5 p-6 sm:p-8">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-3.5">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#e8f5ee] text-[#1c6a4a]">
                  <IconCheck className="h-5 w-5" />
                </span>
                <div>
                  <span className="spa-eyebrow text-[#1c6a4a]">Payment confirmed</span>
                  <h2 className="spa-display mt-1 text-2xl font-semibold">Order #{paidReceipt.orderNumber}</h2>
                  <p className="mt-1 text-xs text-[color:var(--muted)]">
                    {paidReceipt.customerName} · {paidReceipt.locationName} · Ref {paidReceipt.reference} ({paidReceipt.provider})
                  </p>
                </div>
              </div>
              <div className="shrink-0 rounded-2xl bg-[#e8f5ee] px-4 py-3 text-left sm:text-right">
                <div className="spa-display text-xl font-semibold text-[#1c6a4a]">{fmtNaira(paidReceipt.amount)}</div>
                <div className="text-[11px] text-[#3f7f63]">
                  {paidReceipt.provider === "LOYALTY_POINTS" ? "Paid 100% with points" : "Paid online"}
                </div>
              </div>
            </div>

            {paidReceipt.loyalty &&
              (paidReceipt.loyalty.redeemedPoints > 0 || paidReceipt.loyalty.pointsEarned > 0) && (
                <div className="space-y-1.5 rounded-2xl border border-[#ead6b2] bg-[#fbf5e8] p-4 text-xs">
                  <div className="font-bold text-[#6d4f1b]">
                    {activeLoyaltyProgram?.programName || "Wellness Rewards"} summary
                  </div>
                  {paidReceipt.loyalty.redeemedPoints > 0 && (
                    <div className="flex justify-between gap-3 text-[#6d4f1b]">
                      <span>Points redeemed</span>
                      <span className="font-semibold tabular-nums">
                        -{paidReceipt.loyalty.redeemedPoints.toLocaleString()} pts (-{fmtNaira(paidReceipt.loyalty.discountAmount)})
                      </span>
                    </div>
                  )}
                  {paidReceipt.loyalty.pointsEarned > 0 && (
                    <div className="flex justify-between gap-3 text-[#1c6a4a]">
                      <span>Points earned ({paidReceipt.loyalty.tierName || "BRONZE"})</span>
                      <span className="font-semibold tabular-nums">+{paidReceipt.loyalty.pointsEarned.toLocaleString()} pts</span>
                    </div>
                  )}
                  {paidReceipt.loyalty.pointsBalance != null && (
                    <div className="flex justify-between gap-3 border-t border-[#ead6b2] pt-1.5 font-bold text-[color:var(--ink)]">
                      <span>Updated points balance</span>
                      <span className="tabular-nums">{Number(paidReceipt.loyalty.pointsBalance).toLocaleString()} pts</span>
                    </div>
                  )}
                </div>
              )}

            {paidReceipt.appointment && (
              <div className="spa-surface-soft space-y-2.5 p-4 text-xs">
                <div className="spa-display text-sm font-semibold text-[color:var(--ink)]">
                  Appointment {paidReceipt.appointment.appointmentNumber} · {paidReceipt.appointment.serviceName}
                </div>
                <div className="text-[color:var(--ink-2)]">
                  {new Date(paidReceipt.appointment.scheduledStart).toLocaleString([], {
                    dateStyle: "full",
                    timeStyle: "short",
                  })}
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
                  className="spa-button spa-button-ink spa-button-sm"
                >
                  <IconCalendar className="h-3.5 w-3.5" /> Add to calendar (.ics)
                </button>
              </div>
            )}

            {paidReceipt.items?.length > 0 && (
              <div className="space-y-2 text-xs">
                <div className="spa-label mb-0">Order items</div>
                <div className="spa-surface-soft space-y-2 p-4">
                  {paidReceipt.items.map((it, i) => (
                    <div key={`${it.label}-${i}`} className="flex items-center justify-between gap-3">
                      <span className="text-[color:var(--ink-2)]">
                        {it.label} <span className="text-[color:var(--muted)]">× {it.quantity}</span>
                      </span>
                      <span className="font-semibold tabular-nums text-[color:var(--ink)]">
                        {fmtNaira(it.unitPrice * it.quantity)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {(paidReceipt.issuedPackages?.length || 0) > 0 && (
              <div className="space-y-2 text-xs">
                <div className="spa-label mb-0">Issued prepaid package codes</div>
                {paidReceipt.issuedPackages!.map((pkg) => (
                  <div key={pkg.id} className="spa-surface-soft flex flex-wrap items-center justify-between gap-2 p-3.5">
                    <div>
                      <div className="font-semibold text-[color:var(--ink)]">{pkg.name}</div>
                      <div className="text-[color:var(--muted)]">
                        {pkg.totalCredits} sessions
                        {pkg.expiresAt ? ` · Expires ${new Date(pkg.expiresAt).toLocaleDateString()}` : ""}
                      </div>
                    </div>
                    <span className="spa-badge spa-badge-soft font-mono">{pkg.packageCode}</span>
                  </div>
                ))}
              </div>
            )}

            {(paidReceipt.issuedMemberships?.length || 0) > 0 && (
              <div className="space-y-2 text-xs">
                <div className="spa-label mb-0">Activated spa memberships</div>
                {paidReceipt.issuedMemberships!.map((mbr) => (
                  <div key={mbr.id} className="spa-surface-soft flex flex-wrap items-center justify-between gap-2 p-3.5">
                    <div>
                      <div className="font-semibold text-[color:var(--ink)]">{mbr.name}</div>
                      <div className="text-[color:var(--muted)]">
                        {mbr.credits} cycle credits · Valid until {new Date(mbr.endDate).toLocaleDateString()}
                      </div>
                    </div>
                    <span className="spa-badge spa-badge-soft font-mono">{mbr.membershipNumber}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end pt-1">
              <button type="button" onClick={() => setPaidReceipt(null)} className="spa-button spa-button-ink">
                Done
              </button>
            </div>
          </section>
        ) : tab === "SHOP" ? (
          /* ── Boutique ─────────────────────────────────────── */
          <div className="space-y-6">
            <section className="spa-surface spa-rise p-6 sm:p-8">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <span className="spa-eyebrow text-[color:var(--brand-text)]">The boutique</span>
                  <h1 className="spa-display mt-2 text-3xl font-semibold leading-tight sm:text-4xl">
                    Take the ritual home.
                  </h1>
                  <p className="mt-2 max-w-xl text-sm leading-relaxed text-[color:var(--muted)]">
                    Curated skincare, prepaid treatment packages and wellness memberships. Pay securely online and
                    collect at {displaySpaName}.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {onlineRetailCount > 0 && (
                    <span className="spa-badge spa-badge-soft">{onlineRetailCount} product{onlineRetailCount === 1 ? "" : "s"}</span>
                  )}
                  {packages.length > 0 && (
                    <span className="spa-badge spa-badge-soft">{packages.length} package{packages.length === 1 ? "" : "s"}</span>
                  )}
                  {membershipPlans.length > 0 && (
                    <span className="spa-badge spa-badge-soft">{membershipPlans.length} membership{membershipPlans.length === 1 ? "" : "s"}</span>
                  )}
                </div>
              </div>
            </section>

            {boutiqueCount === 0 && (
              <section className="spa-surface flex flex-col items-center gap-3 p-8 text-center sm:p-12">
                <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[color:var(--brand-soft)] text-[color:var(--brand-text)]">
                  <IconBag className="h-6 w-6" />
                </span>
                <h2 className="spa-display text-xl font-semibold">The online boutique is being curated</h2>
                <p className="max-w-md text-sm leading-relaxed text-[color:var(--muted)]">
                  Our team is preparing products, packages and memberships for online purchase. Please speak with Spa
                  Reception to buy today, or check back again soon.
                </p>
              </section>
            )}

            {boutiqueCount > 0 && (
              <div className="grid items-start gap-6 lg:grid-cols-[1.18fr_0.82fr]">
                <div className="space-y-6">
                  {retailProducts.length > 0 ? (
                    <section className="spa-surface p-5 sm:p-7">
                      <div className="flex items-end justify-between gap-3">
                        <div>
                          <span className="spa-eyebrow text-[color:var(--brand-text)]">Spa retail &amp; skincare</span>
                          <h2 className="spa-display mt-1.5 text-2xl font-semibold">Boutique products</h2>
                        </div>
                      </div>
                      <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                        {retailProducts.map((prod) => {
                          return (
                            <article key={prod.id} className="spa-select-card flex flex-col overflow-hidden">
                              <div className="relative h-40 w-full overflow-hidden">
                                {prod.imageUrl ? (
                                  <img src={prod.imageUrl} alt={prod.name} className="h-full w-full object-cover" />
                                ) : (
                                  <div className="spa-image-fallback flex h-full w-full items-center justify-center">
                                    <IconLeaf className="h-9 w-9 text-[color:var(--brand-text)] opacity-45" />
                                  </div>
                                )}
                                <span
                                  className={`spa-badge absolute left-3 top-3 shadow-sm ${
                                    prod.availableQty <= 5 ? "spa-badge-gold" : "spa-badge-success"
                                  }`}
                                >
                                  {prod.availableQty <= 5 ? `Only ${prod.availableQty} left` : "In stock"}
                                </span>
                              </div>
                              <div className="flex flex-1 flex-col gap-3 p-4">
                                <div className="flex-1">
                                  <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[color:var(--muted)]">
                                    {[prod.brand, prod.variantLabel].filter(Boolean).join(" · ") || "Spa selection"}
                                  </div>
                                  <h3 className="spa-display mt-1 text-[15px] font-semibold leading-snug text-[color:var(--ink)]">
                                    {prod.name}
                                  </h3>
                                  <div className="spa-display mt-2 text-lg font-semibold text-[color:var(--ink)]">
                                    {fmtNaira(prod.price)}
                                  </div>
                                </div>
                                {renderBagControl("RETAIL", prod.id, prod.name, prod.price, prod.availableQty, "Add to bag")}
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    </section>
                  ) : (
                    (packages.length > 0 || membershipPlans.length > 0) && (
                      <section className="spa-surface-soft p-4 text-xs text-[color:var(--muted)]">
                        No retail products are published online yet. Spa Reception can help you with products in person.
                      </section>
                    )
                  )}

                  {packages.length > 0 && (
                    <section className="spa-surface p-5 sm:p-7">
                      <span className="spa-eyebrow text-[color:var(--brand-text)]">Save with intention</span>
                      <h2 className="spa-display mt-1.5 text-2xl font-semibold">Prepaid ritual packages</h2>
                      <p className="mt-1.5 text-xs text-[color:var(--muted)]">
                        Pay once, then book your sessions whenever you are ready.
                      </p>
                      <div className="mt-5 grid gap-4 sm:grid-cols-2">
                        {packages.map((pkg) => (
                          <article key={pkg.id} className="spa-surface-solid flex flex-col gap-3 p-5">
                            <div className="flex items-start justify-between gap-3">
                              <div>
                                <span className="spa-badge spa-badge-soft">Prepaid package</span>
                                <h3 className="spa-display mt-2 text-lg font-semibold leading-snug text-[color:var(--ink)]">
                                  {pkg.name}
                                </h3>
                              </div>
                              <div className="spa-display shrink-0 text-lg font-semibold text-[color:var(--ink)]">
                                {fmtNaira(pkg.price)}
                              </div>
                            </div>
                            {pkg.description && (
                              <p className="text-xs leading-relaxed text-[color:var(--muted)]">{pkg.description}</p>
                            )}
                            <div className="flex flex-wrap gap-2 text-[11px] font-semibold text-[color:var(--ink-2)]">
                              <span className="spa-badge spa-badge-ink">{pkg.totalCredits} sessions</span>
                              <span className="spa-badge spa-badge-ink">Valid {pkg.validityDays} days</span>
                            </div>
                            <div className="mt-auto pt-1">
                              {renderBagControl("PACKAGE", pkg.id, pkg.name, pkg.price, undefined, "Add package")}
                            </div>
                          </article>
                        ))}
                      </div>
                    </section>
                  )}

                  {membershipPlans.length > 0 && (
                    <section className="spa-surface p-5 sm:p-7">
                      <span className="spa-eyebrow text-[color:var(--brand-text)]">Wellness circles</span>
                      <h2 className="spa-display mt-1.5 text-2xl font-semibold">Memberships</h2>
                      <p className="mt-1.5 text-xs text-[color:var(--muted)]">
                        A rhythm of self-care with monthly credits and member perks.
                      </p>
                      <div className="mt-5 grid gap-4 sm:grid-cols-2">
                        {membershipPlans.map((plan) => (
                          <article key={plan.id} className="spa-surface-solid flex flex-col gap-3 p-5">
                            <div className="flex items-start justify-between gap-3">
                              <div>
                                <span className="spa-badge spa-badge-gold">Membership</span>
                                <h3 className="spa-display mt-2 text-lg font-semibold leading-snug text-[color:var(--ink)]">
                                  {plan.name}
                                </h3>
                              </div>
                              <div className="shrink-0 text-right">
                                <div className="spa-display text-lg font-semibold text-[color:var(--ink)]">
                                  {fmtNaira(plan.price)}
                                </div>
                                <div className="text-[10px] uppercase tracking-[0.12em] text-[color:var(--muted)]">
                                  per {plan.billingCycle.toLowerCase()}
                                </div>
                              </div>
                            </div>
                            {plan.description && (
                              <p className="text-xs leading-relaxed text-[color:var(--muted)]">{plan.description}</p>
                            )}
                            <div className="flex flex-wrap gap-2 text-[11px] font-semibold text-[color:var(--ink-2)]">
                              <span className="spa-badge spa-badge-ink">{plan.includedCreditsPerCycle} credits / cycle</span>
                              <span className="spa-badge spa-badge-ink">{plan.discountPercent}% retail discount</span>
                            </div>
                            <div className="mt-auto pt-1">
                              {renderBagControl(
                                "MEMBERSHIP",
                                plan.id,
                                `${plan.name} Membership`,
                                plan.price,
                                undefined,
                                "Join membership",
                              )}
                            </div>
                          </article>
                        ))}
                      </div>
                    </section>
                  )}
                </div>

                {/* Bag & checkout */}
                <form
                  onSubmit={handleStorefrontCheckout}
                  className="spa-surface space-y-4 p-5 sm:p-7 lg:sticky lg:top-24"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <span className="spa-eyebrow text-[color:var(--brand-text)]">Checkout</span>
                      <h2 className="spa-display mt-1 text-xl font-semibold">Your bag</h2>
                    </div>
                    <span className="spa-badge spa-badge-ink">{cartCount} item{cartCount === 1 ? "" : "s"}</span>
                  </div>

                  {cart.length === 0 ? (
                    <div className="spa-surface-soft flex flex-col items-center gap-2 px-4 py-7 text-center">
                      <IconBag className="h-6 w-6 text-[color:var(--muted)]" />
                      <p className="text-xs leading-relaxed text-[color:var(--muted)]">
                        Your bag is empty. Add a product, package or membership to continue.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {cart.map((line) => (
                        <div key={`${line.type}-${line.id}`} className="spa-surface-soft flex items-center gap-3 p-3">
                          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-[color:var(--brand-text)] shadow-sm">
                            {line.type === "RETAIL" ? (
                              <IconLeaf className="h-5 w-5" />
                            ) : line.type === "PACKAGE" ? (
                              <IconGift className="h-5 w-5" />
                            ) : (
                              <IconSparkle className="h-5 w-5" />
                            )}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-semibold text-[color:var(--ink)]">{line.name}</div>
                            <div className="mt-0.5 text-[11px] text-[color:var(--muted)]">
                              {fmtNaira(line.unitPrice)} × {line.quantity} ={" "}
                              <span className="font-semibold text-[color:var(--ink-2)]">
                                {fmtNaira(line.unitPrice * line.quantity)}
                              </span>
                            </div>
                            <div className="mt-1.5 flex items-center gap-2">
                              <button
                                type="button"
                                aria-label={`Remove one ${line.name}`}
                                onClick={() => decCartLine(line.type, line.id)}
                                className="spa-icon-button h-7 w-7"
                              >
                                <IconMinus className="h-3 w-3" />
                              </button>
                              <span className="min-w-5 text-center text-xs font-semibold tabular-nums">{line.quantity}</span>
                              <button
                                type="button"
                                aria-label={`Add one ${line.name}`}
                                onClick={() =>
                                  addToCart({
                                    type: line.type,
                                    id: line.id,
                                    name: line.name,
                                    unitPrice: line.unitPrice,
                                    maxQty: line.maxQty,
                                  })
                                }
                                disabled={Boolean(line.maxQty && line.quantity >= line.maxQty)}
                                className="spa-icon-button h-7 w-7 disabled:opacity-40"
                              >
                                <IconPlus className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Remove ${line.name} from bag`}
                                onClick={() => removeCartLine(line.type, line.id)}
                                className="ml-auto inline-flex h-7 w-7 items-center justify-center rounded-full text-[color:var(--muted)] transition hover:bg-[#fdecea] hover:text-[#a13a34]"
                              >
                                <IconTrash className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}

                      {activeLoyaltyProgram?.isEnabled && portalData?.authenticated && walletBalance > 0 && (
                        <div className="space-y-2 rounded-2xl border border-[#ead6b2] bg-[#fbf5e8] p-3.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-[#6d4f1b]">
                              <input
                                type="checkbox"
                                checked={useShopPoints}
                                onChange={(e) => {
                                  setUseShopPoints(e.target.checked);
                                  if (!e.target.checked) setRequestedShopPoints("");
                                }}
                                className="h-3.5 w-3.5 accent-[#8a6520]"
                              />
                              Use {activeLoyaltyProgram.programName} points
                            </label>
                            <span className="shrink-0 font-bold text-[#6d4f1b]">{walletBalance.toLocaleString()} pts</span>
                          </div>
                          {useShopPoints && (
                            <div className="space-y-1.5">
                              <div className="flex items-center gap-2">
                                <input
                                  type="number"
                                  min={0}
                                  max={walletBalance}
                                  value={requestedShopPoints}
                                  onChange={(e) => setRequestedShopPoints(e.target.value)}
                                  placeholder={`Max needed (${shopPointsPreview?.maxRedeemablePoints ?? walletBalance} pts)`}
                                  className="spa-field px-2.5 py-1.5 text-[11px]"
                                />
                                <button
                                  type="button"
                                  onClick={() => setRequestedShopPoints("")}
                                  className="spa-badge spa-badge-gold shrink-0"
                                >
                                  Use max
                                </button>
                              </div>
                              {shopPointsPreview && shopPointsPreview.pointsUsed > 0 && (
                                <div className="flex justify-between gap-2 text-[11px] text-[#1c6a4a]">
                                  <span>
                                    Applying <strong>{shopPointsPreview.pointsUsed.toLocaleString()} pts</strong> (
                                    {(walletBalance - shopPointsPreview.pointsUsed).toLocaleString()} kept)
                                  </span>
                                  <span className="shrink-0 font-semibold">-{fmtNaira(shopPointsPreview.discountAmount)}</span>
                                </div>
                              )}
                              {shopPointsPreview?.reason && (
                                <div className="text-[11px] text-[#7c5a1f]">{shopPointsPreview.reason}</div>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {activeLoyaltyProgram?.isEnabled && !portalData?.authenticated && (
                        <div className="spa-surface-soft flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-[11px] text-[color:var(--ink-2)]">
                          <span>Sign in to redeem {activeLoyaltyProgram.programName} points on your bag.</span>
                          <button type="button" onClick={() => goTab("ACCOUNT")} className="spa-link shrink-0">
                            Sign in
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {cart.length > 0 && (
                    <div className="space-y-1.5 rounded-2xl bg-[color:var(--canvas)] p-4 text-xs">
                      <div className="flex justify-between text-[color:var(--ink-2)]">
                        <span>Subtotal</span>
                        <span className="tabular-nums">{fmtNaira(shopSubtotal)}</span>
                      </div>
                      {shopPointsPreview && shopPointsPreview.discountAmount > 0 && (
                        <div className="flex justify-between text-[#1c6a4a]">
                          <span>Points discount</span>
                          <span className="tabular-nums">-{fmtNaira(shopPointsPreview.discountAmount)}</span>
                        </div>
                      )}
                      <div className="spa-divider my-1.5" />
                      <div className="flex items-baseline justify-between">
                        <span className="font-semibold text-[color:var(--ink)]">Total payable</span>
                        <span className="spa-display text-xl font-semibold text-[color:var(--ink)]">{fmtNaira(shopNetPayable)}</span>
                      </div>
                    </div>
                  )}

                  <div className="space-y-3">
                    <div>
                      <label className="spa-label" htmlFor="shop-name">Full name</label>
                      <input
                        id="shop-name"
                        required
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Amaka Okafor"
                        className="spa-field"
                      />
                    </div>
                    <div>
                      <label className="spa-label" htmlFor="shop-phone">Phone number</label>
                      <input
                        id="shop-phone"
                        required
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="+234 800 000 0000"
                        className="spa-field"
                      />
                    </div>
                    <div>
                      <label className="spa-label" htmlFor="shop-email">Email address (required for payment)</label>
                      <input
                        id="shop-email"
                        type="email"
                        required
                        value={customerEmail}
                        onChange={(e) => setCustomerEmail(e.target.value)}
                        placeholder="guest@example.com"
                        className="spa-field"
                      />
                    </div>
                  </div>

                  {shopError && (
                    <div className="rounded-2xl border border-[#f6cfcb] bg-[#fdecea] p-3.5 text-xs leading-relaxed text-[#8c2f2a]">
                      {shopError}
                    </div>
                  )}
                  {!onlinePaymentAvailable && !(shopNetPayable === 0 && (shopPointsPreview?.pointsUsed ?? 0) > 0) && (
                    <div className="rounded-2xl border border-[#ead6b2] bg-[#fbf5e8] p-3.5 text-xs leading-relaxed text-[#6d4f1b]">
                      Online card payments are not configured for this spa yet. Please complete purchases in person at
                      Spa Reception.
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={
                      shopPaying ||
                      cart.length === 0 ||
                      (!onlinePaymentAvailable && !(shopNetPayable === 0 && (shopPointsPreview?.pointsUsed ?? 0) > 0))
                    }
                    className="spa-button spa-button-ink w-full"
                  >
                    {shopPaying && (
                      <span className="spa-spin h-4 w-4 rounded-full border-2 border-white/35 border-t-white" />
                    )}
                    {shopSubmitLabel}
                  </button>

                  <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-[color:var(--muted)]">
                    <IconShield className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    Secure checkout. Your receipt and package codes appear in My Wellness after payment.
                  </p>
                </form>
              </div>
            )}
          </div>
        ) : tab === "ACCOUNT" ? (
          /* ── Account / My Wellness ────────────────────────── */
          <div className="space-y-5">
            {portalLoading ? (
              <section className="spa-surface flex flex-col items-center gap-4 p-10 text-center">
                <span className="spa-spin h-7 w-7 rounded-full border-2 border-[color:var(--line)] border-t-[color:var(--brand-deep)]" />
                <p className="text-xs text-[color:var(--muted)]">Opening your wellness space…</p>
              </section>
            ) : portalData?.authenticated ? (
              <div className="space-y-5">
                {/* Hero */}
                <section className="spa-ink-panel spa-rise p-6 sm:p-8">
                  <svg
                    className="pointer-events-none absolute -right-14 -top-16 h-64 w-64 text-white/10"
                    viewBox="0 0 200 200"
                    fill="none"
                    aria-hidden="true"
                  >
                    <circle cx="100" cy="100" r="92" stroke="currentColor" />
                    <circle cx="100" cy="100" r="64" stroke="currentColor" />
                    <circle cx="100" cy="100" r="36" stroke="currentColor" />
                  </svg>
                  <div className="relative z-10 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
                    <div>
                      <span className="spa-eyebrow text-[#dcc9a1]">
                        My wellness · {displaySpaName}
                      </span>
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <h1 className="spa-display text-3xl font-semibold leading-tight text-[#f7f3ea] sm:text-4xl">
                          Welcome back, {portalData.guest?.firstName || portalData.email}
                        </h1>
                        {portalData.guest?.isVip && (
                          <span className="spa-badge spa-badge-gold">VIP {portalData.guest.vipLevel || ""}</span>
                        )}
                      </div>
                      <p className="mt-2 text-xs text-white/65">
                        {portalData.email}
                        {portalData.guest?.phone ? ` · ${portalData.guest.phone}` : ""}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handlePortalLogout()}
                      className="spa-button spa-button-ghost-light spa-button-sm self-start lg:self-auto"
                    >
                      <IconLogout className="h-3.5 w-3.5" /> Sign out
                    </button>
                  </div>

                  <div className="relative z-10 mt-6 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    {activeLoyaltyProgram?.isEnabled && (
                      <div className="rounded-2xl border border-white/10 bg-white/[0.06] px-4 py-3 backdrop-blur">
                        <div className="text-[10px] uppercase tracking-[0.16em] text-white/55">
                          {activeLoyaltyProgram.programName} · {portalData.loyalty?.account?.tierName || "BRONZE"}
                        </div>
                        <div className="spa-display mt-1 text-xl font-semibold text-[#f7f3ea]">
                          {walletBalance.toLocaleString()} pts
                        </div>
                        <div className="text-[11px] text-[#e6d2ab]">
                          Worth {fmtNaira(portalData.loyalty?.account?.nairaValue ?? 0)}
                        </div>
                      </div>
                    )}
                    <div className="rounded-2xl border border-white/10 bg-white/[0.06] px-4 py-3 backdrop-blur">
                      <div className="text-[10px] uppercase tracking-[0.16em] text-white/55">Remaining credits</div>
                      <div className="spa-display mt-1 text-xl font-semibold text-[#f7f3ea]">
                        {portalData.memberships
                          .filter((m) => m.status === "ACTIVE")
                          .reduce((s, m) => s + m.remainingCycleCredits, 0) +
                          portalData.packages
                            .filter((p) => p.status === "ACTIVE")
                            .reduce((s, p) => s + p.remainingCredits, 0)}
                      </div>
                      <div className="text-[11px] text-white/55">Sessions ready to book</div>
                    </div>
                    <div className="rounded-2xl border border-white/10 bg-white/[0.06] px-4 py-3 backdrop-blur">
                      <div className="text-[10px] uppercase tracking-[0.16em] text-white/55">Upcoming visits</div>
                      <div className="spa-display mt-1 text-xl font-semibold text-[#f7f3ea]">
                        {
                          portalData.appointments.filter(
                            (a) =>
                              ["BOOKED", "CONFIRMED"].includes(a.status) &&
                              new Date(a.scheduledStart).getTime() >= Date.now(),
                          ).length
                        }
                      </div>
                      <div className="text-[11px] text-white/55">Reserved for you</div>
                    </div>
                  </div>
                </section>

                {authError && (
                  <div className="rounded-2xl border border-[#f6cfcb] bg-[#fdecea] p-3.5 text-xs text-[#8c2f2a]">{authError}</div>
                )}

                {activeLoyaltyProgram?.isEnabled && portalData.loyalty && (
                  <section className="spa-surface space-y-4 p-5 sm:p-7">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <span className="spa-eyebrow text-[color:var(--brand-text)]">
                          {activeLoyaltyProgram.programName} · {portalData.loyalty.account.tierName} tier ·{" "}
                          {portalData.loyalty.account.multiplier}x earn
                        </span>
                        <h2 className="spa-display mt-2 text-2xl font-semibold">
                          {walletBalance.toLocaleString()} points ready to redeem
                        </h2>
                        <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-[color:var(--muted)]">
                          Earn {activeLoyaltyProgram.earnPointsPerUnit} pts per {fmtNaira(activeLoyaltyProgram.earnCurrencyUnit)}{" "}
                          paid · 1 pt = {fmtNaira(activeLoyaltyProgram.nairaPerPoint)} off any treatment or retail purchase
                          {portalData.loyalty.account.nextTier
                            ? ` · ${portalData.loyalty.account.pointsToNextTier.toLocaleString()} lifetime pts to ${portalData.loyalty.account.nextTier}`
                            : " · Top tier unlocked"}
                        </p>
                      </div>
                      <button type="button" onClick={() => goTab("BOOK")} className="spa-button spa-button-ink spa-button-sm shrink-0">
                        Redeem on a ritual <IconArrow className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {portalData.loyalty.transactions.length > 0 && (
                      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                        {portalData.loyalty.transactions.slice(0, 6).map((t) => (
                          <div key={t.id} className="spa-surface-soft flex items-center justify-between gap-2 px-3.5 py-3 text-xs">
                            <div className="min-w-0 pr-2">
                              <div className="truncate font-semibold text-[color:var(--ink)]">{t.description || t.type}</div>
                              <div className="mt-0.5 text-[10px] text-[color:var(--muted)]">
                                {new Date(t.createdAt).toLocaleDateString()} · Bal: {t.balanceAfter.toLocaleString()}
                              </div>
                            </div>
                            <span
                              className={`shrink-0 font-semibold tabular-nums ${
                                t.points >= 0 ? "text-[#1c6a4a]" : "text-[#8a6520]"
                              }`}
                            >
                              {t.points >= 0 ? "+" : ""}
                              {t.points.toLocaleString()} pts
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                )}

                <div className="grid gap-5 lg:grid-cols-2">
                  {/* Appointments */}
                  <section className="spa-surface space-y-3 p-5 sm:p-7">
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="spa-display text-xl font-semibold">My appointments</h2>
                      <button type="button" onClick={() => goTab("BOOK")} className="spa-link text-xs">
                        + Book new
                      </button>
                    </div>
                    {portalData.appointments.length === 0 ? (
                      <div className="spa-surface-soft px-4 py-6 text-center text-xs text-[color:var(--muted)]">
                        No appointments yet. Your next moment of calm is one booking away.
                      </div>
                    ) : (
                      <div className="space-y-2.5 text-xs">
                        {portalData.appointments.map((a) => (
                          <div key={a.id} className="spa-surface-soft space-y-2.5 p-4">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="spa-display text-sm font-semibold text-[color:var(--ink)]">
                                  {a.appointmentNumber}
                                </div>
                                <div className="mt-0.5 text-[color:var(--ink-2)]">
                                  {new Date(a.scheduledStart).toLocaleString([], {
                                    dateStyle: "medium",
                                    timeStyle: "short",
                                  })}
                                </div>
                              </div>
                              <div className="flex flex-wrap justify-end gap-1.5">
                                {a.isPaid && <span className="spa-badge spa-badge-success">Paid</span>}
                                <span className={statusBadgeClass(a.status)}>{a.status}</span>
                              </div>
                            </div>
                            <div className="leading-relaxed text-[color:var(--muted)]">
                              {a.treatments
                                .map(
                                  (t) =>
                                    `${t.name}${t.therapist ? ` · ${t.therapist}` : ""}${t.room ? ` (${t.room})` : ""}`,
                                )
                                .join(", ")}
                            </div>
                            <div className="flex flex-wrap gap-2 pt-0.5">
                              <button
                                type="button"
                                onClick={() => {
                                  const first = a.treatments[0];
                                  if (first?.spaServiceId) setSelectedServiceId(first.spaServiceId);
                                  if (first?.therapistId) setPreferredTherapistId(first.therapistId);
                                  goTab("BOOK");
                                }}
                                className="spa-button spa-button-soft spa-button-sm"
                              >
                                Rebook
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const blob = new Blob([a.confirmationIcs], {
                                    type: "text/calendar;charset=utf-8",
                                  });
                                  const url = URL.createObjectURL(blob);
                                  const el = document.createElement("a");
                                  el.href = url;
                                  el.download = `${a.appointmentNumber}.ics`;
                                  el.click();
                                  URL.revokeObjectURL(url);
                                }}
                                className="spa-button spa-button-outline spa-button-sm"
                              >
                                <IconCalendar className="h-3.5 w-3.5" /> Calendar
                              </button>
                              {a.canCancel && (
                                <button
                                  type="button"
                                  onClick={() => void handleSelfCancel(a.id)}
                                  className="spa-button spa-button-sm border border-[#f6cfcb] bg-[#fdecea] text-[#8c2f2a] hover:bg-[#fbdcd8]"
                                >
                                  Cancel visit
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  {/* Memberships & packages */}
                  <section className="spa-surface space-y-3 p-5 sm:p-7">
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="spa-display text-xl font-semibold">Wallet &amp; memberships</h2>
                      {(packages.length > 0 || membershipPlans.length > 0) && (
                        <button type="button" onClick={() => goTab("SHOP")} className="spa-link text-xs">
                          + Buy or join
                        </button>
                      )}
                    </div>
                    {portalData.memberships.length === 0 && portalData.packages.length === 0 ? (
                      <div className="spa-surface-soft px-4 py-6 text-center text-xs text-[color:var(--muted)]">
                        No active memberships or prepaid session bundles yet.
                      </div>
                    ) : (
                      <div className="space-y-2.5 text-xs">
                        {portalData.memberships.map((m) => {
                          const pct =
                            m.totalCycleCredits > 0
                              ? Math.min(100, Math.round((m.remainingCycleCredits / m.totalCycleCredits) * 100))
                              : 0;
                          return (
                            <div key={m.id} className="spa-surface-soft space-y-2 p-4">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-semibold text-[color:var(--ink)]">{m.planName}</span>
                                <span className="spa-badge spa-badge-soft">
                                  {m.remainingCycleCredits}/{m.totalCycleCredits} credits
                                </span>
                              </div>
                              <div className="h-1.5 overflow-hidden rounded-full bg-[color:var(--line)]">
                                <div
                                  className="h-full rounded-full bg-[color:var(--brand-deep)]"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              <div className="text-[11px] leading-relaxed text-[color:var(--muted)]">
                                {m.membershipNumber} · {m.billingCycle} · {m.discountPercent}% retail perk · Valid until{" "}
                                {new Date(m.endDate).toLocaleDateString()} ({m.status})
                              </div>
                            </div>
                          );
                        })}
                        {portalData.packages.map((p) => {
                          const pct =
                            p.totalCredits > 0
                              ? Math.min(100, Math.round((p.remainingCredits / p.totalCredits) * 100))
                              : 0;
                          return (
                            <div key={p.id} className="spa-surface-soft space-y-2 p-4">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-semibold text-[color:var(--ink)]">{p.packageName}</span>
                                <span className="spa-badge spa-badge-soft font-mono">{p.packageCode}</span>
                              </div>
                              <div className="h-1.5 overflow-hidden rounded-full bg-[color:var(--line)]">
                                <div
                                  className="h-full rounded-full bg-[color:var(--brand-deep)]"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[color:var(--muted)]">
                                <span>
                                  {p.remainingCredits}/{p.totalCredits} sessions left
                                  {p.expiresAt ? ` · Expires ${new Date(p.expiresAt).toLocaleDateString()}` : ""}
                                </span>
                                {p.status === "ACTIVE" && p.remainingCredits > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (p.eligibleServiceId) setSelectedServiceId(p.eligibleServiceId);
                                      setNotes(`Redeeming package ${p.packageCode}`);
                                      goTab("BOOK");
                                    }}
                                    className="spa-button spa-button-soft spa-button-sm"
                                  >
                                    Use credit to book
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>

                  {/* Orders */}
                  <section className="spa-surface space-y-3 p-5 sm:p-7">
                    <h2 className="spa-display text-xl font-semibold">Orders &amp; receipts</h2>
                    {portalData.orders.length === 0 ? (
                      <div className="spa-surface-soft px-4 py-6 text-center text-xs text-[color:var(--muted)]">
                        No completed purchases or receipts yet.
                      </div>
                    ) : (
                      <div className="space-y-2.5 text-xs">
                        {portalData.orders.map((ord) => (
                          <div key={ord.id} className="spa-surface-soft space-y-1.5 p-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-[color:var(--ink)]">Order #{ord.orderNumber}</span>
                              <span className="font-semibold tabular-nums text-[#1c6a4a]">{fmtNaira(ord.total)}</span>
                            </div>
                            <div className="text-[11px] text-[color:var(--muted)]">
                              {new Date(ord.createdAt).toLocaleDateString()} · {ord.paymentStatus}
                            </div>
                            <div className="leading-relaxed text-[color:var(--ink-2)]">
                              {ord.items.map((it) => `${it.name} × ${it.quantity}`).join(", ")}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  {/* Profile */}
                  <section className="spa-surface space-y-3 p-5 sm:p-7">
                    <div>
                      <h2 className="spa-display text-xl font-semibold">Wellness profile</h2>
                      <p className="mt-1 text-xs text-[color:var(--muted)]">
                        Saved preferences are shared with your therapist before each visit.
                      </p>
                    </div>
                    <form onSubmit={handleSaveProfile} className="space-y-3 text-xs">
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="spa-label" htmlFor="profile-first">First name</label>
                          <input
                            id="profile-first"
                            required
                            value={profileForm.firstName}
                            onChange={(e) => setProfileForm((f) => ({ ...f, firstName: e.target.value }))}
                            className="spa-field"
                          />
                        </div>
                        <div>
                          <label className="spa-label" htmlFor="profile-last">Last name</label>
                          <input
                            id="profile-last"
                            required
                            value={profileForm.lastName}
                            onChange={(e) => setProfileForm((f) => ({ ...f, lastName: e.target.value }))}
                            className="spa-field"
                          />
                        </div>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label className="spa-label" htmlFor="profile-phone">Phone number</label>
                          <input
                            id="profile-phone"
                            value={profileForm.phone}
                            onChange={(e) => setProfileForm((f) => ({ ...f, phone: e.target.value }))}
                            className="spa-field"
                          />
                        </div>
                        <div>
                          <label className="spa-label" htmlFor="profile-pressure">Massage pressure</label>
                          <select
                            id="profile-pressure"
                            value={profileForm.massagePressure}
                            onChange={(e) =>
                              setProfileForm((f) => ({ ...f, massagePressure: e.target.value as typeof f.massagePressure }))
                            }
                            className="spa-field spa-field-select"
                          >
                            <option value="LIGHT">Light pressure</option>
                            <option value="MEDIUM">Medium pressure</option>
                            <option value="FIRM">Firm pressure</option>
                            <option value="DEEP">Deep tissue</option>
                          </select>
                        </div>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label className="spa-label" htmlFor="profile-scent">Preferred aromatherapy scent</label>
                          <input
                            id="profile-scent"
                            value={profileForm.favoriteScent}
                            onChange={(e) => setProfileForm((f) => ({ ...f, favoriteScent: e.target.value }))}
                            placeholder="Lavender, eucalyptus…"
                            className="spa-field"
                          />
                        </div>
                        <div>
                          <label className="spa-label" htmlFor="profile-allergies">Allergies / sensitivities</label>
                          <input
                            id="profile-allergies"
                            value={profileForm.allergies}
                            onChange={(e) => setProfileForm((f) => ({ ...f, allergies: e.target.value }))}
                            placeholder="Nut oils, heat sensitivity…"
                            className="spa-field"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="spa-label" htmlFor="profile-notes">Notes for your therapist</label>
                        <input
                          id="profile-notes"
                          value={profileForm.notes}
                          onChange={(e) => setProfileForm((f) => ({ ...f, notes: e.target.value }))}
                          placeholder="Focus areas, health notes, or special requests"
                          className="spa-field"
                        />
                      </div>
                      {profileNotice && (
                        <div className="rounded-2xl bg-[color:var(--brand-soft)] px-3.5 py-2.5 text-[color:var(--brand-text)]">
                          {profileNotice}
                        </div>
                      )}
                      <button type="submit" disabled={profileSaving} className="spa-button spa-button-ink spa-button-sm">
                        {profileSaving ? "Saving…" : "Save preferences"}
                      </button>
                    </form>
                  </section>
                </div>
              </div>
            ) : (
              <div className="grid gap-5 lg:grid-cols-[0.92fr_1.08fr] lg:items-start">
                {/* Brand promise panel */}
                <section className="spa-ink-panel spa-rise p-7 sm:p-9">
                  <svg
                    className="pointer-events-none absolute -bottom-20 -left-16 h-72 w-72 text-white/10"
                    viewBox="0 0 200 200"
                    fill="none"
                    aria-hidden="true"
                  >
                    <circle cx="100" cy="100" r="92" stroke="currentColor" />
                    <circle cx="100" cy="100" r="66" stroke="currentColor" />
                    <circle cx="100" cy="100" r="40" stroke="currentColor" />
                  </svg>
                  <div className="relative z-10">
                    <span className="spa-eyebrow text-[#dcc9a1]">My wellness</span>
                    <h2 className="spa-display mt-3 text-3xl font-semibold leading-[1.05] text-[#f7f3ea] sm:text-4xl">
                      Your wellness,
                      <span className="block text-[#e6d2ab]">beautifully remembered.</span>
                    </h2>
                    <p className="mt-4 max-w-md text-sm leading-relaxed text-white/65">
                      One calm place for your visits, prepaid credits and the little details that make every treatment
                      feel like yours.
                    </p>
                    <ul className="mt-7 space-y-3.5 text-sm text-white/80">
                      {[
                        ["Reserve and rebook treatments in a few taps", <IconCalendar key="cal" className="h-4 w-4" />],
                        ["Track package credits, memberships and reward points", <IconGift key="gift" className="h-4 w-4" />],
                        ["Download receipts and add visits to your calendar", <IconCheck key="check" className="h-4 w-4" />],
                        ["Save pressure, scent and allergy preferences", <IconLeaf key="leaf" className="h-4 w-4" />],
                      ].map(([label, icon]) => (
                        <li key={String(label)} className="flex items-start gap-3">
                          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/10 text-[#e6d2ab]">
                            {icon}
                          </span>
                          <span className="leading-relaxed">{label}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </section>

                <div className="space-y-5">
                  {/* Passwordless OTP sign-in */}
                  <section className="spa-surface space-y-4 p-6 sm:p-8">
                    <div>
                      <span className="spa-eyebrow text-[color:var(--brand-text)]">Customer portal</span>
                      <h2 className="spa-display mt-2 text-2xl font-semibold">Sign in to My Wellness</h2>
                      <p className="mt-1.5 text-xs leading-relaxed text-[color:var(--muted)]">
                        Enter your email and we will send a one-time 6-digit code. No password needed.
                      </p>
                    </div>
                    {!otpSent ? (
                      <form onSubmit={handleRequestOtp} className="space-y-3">
                        <div>
                          <label className="spa-label" htmlFor="otp-email">Email address</label>
                          <input
                            id="otp-email"
                            type="email"
                            required
                            value={otpEmail}
                            onChange={(e) => setOtpEmail(e.target.value)}
                            placeholder="you@example.com"
                            className="spa-field"
                          />
                        </div>
                        {authError && <div className="text-xs text-[#8c2f2a]">{authError}</div>}
                        <button type="submit" disabled={authBusy} className="spa-button spa-button-ink w-full">
                          {authBusy ? "Sending code…" : "Send 6-digit sign-in code"}
                        </button>
                      </form>
                    ) : (
                      <form onSubmit={handleVerifyOtp} className="space-y-3">
                        <p className="text-xs leading-relaxed text-[color:var(--ink-2)]">
                          Enter the 6-digit code sent to <strong>{otpEmail}</strong>.
                        </p>
                        {otpDevHint && (
                          <div className="rounded-2xl border border-[#ead6b2] bg-[#fbf5e8] p-3 text-xs text-[#6d4f1b]">
                            Dev preview code (no Resend API key): <strong className="font-mono">{otpDevHint}</strong>
                          </div>
                        )}
                        <input
                          type="text"
                          required
                          inputMode="numeric"
                          maxLength={6}
                          value={otpCode}
                          onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                          placeholder="000000"
                          aria-label="6-digit verification code"
                          className="spa-field text-center font-mono text-xl tracking-[0.45em]"
                        />
                        {authError && <div className="text-xs text-[#8c2f2a]">{authError}</div>}
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setOtpSent(false);
                              setOtpCode("");
                              setAuthError(null);
                            }}
                            className="spa-button spa-button-outline"
                          >
                            Back
                          </button>
                          <button
                            type="submit"
                            disabled={authBusy || otpCode.length !== 6}
                            className="spa-button spa-button-ink flex-1"
                          >
                            {authBusy ? "Verifying…" : "Verify & open My Wellness"}
                          </button>
                        </div>
                      </form>
                    )}
                  </section>

                  {/* Quick code lookup */}
                  <section className="spa-surface space-y-4 p-5 sm:p-6">
                    <div>
                      <span className="spa-eyebrow text-[color:var(--muted)]">Quick balance check</span>
                      <h3 className="spa-display mt-1.5 text-xl font-semibold">Check a package or membership code</h3>
                      <p className="mt-1.5 text-xs leading-relaxed text-[color:var(--muted)]">
                        Have a gift voucher, the exact phone number, a membership number or a <code>PKG-…</code> code?
                        Check your remaining session credits right away.
                      </p>
                    </div>
                    <form onSubmit={handleLookupAccount} className="space-y-3">
                      <input
                        required
                        value={lookupQuery}
                        onChange={(e) => setLookupQuery(e.target.value)}
                        placeholder="Exact phone, membership # or PKG-… code"
                        aria-label="Membership, package code or phone number"
                        className="spa-field"
                      />
                      <button type="submit" disabled={lookupLoading} className="spa-button spa-button-outline w-full">
                        {lookupLoading ? "Checking…" : "Check balance"}
                      </button>
                    </form>
                    {lookupError && (
                      <div className="rounded-2xl border border-[#f6cfcb] bg-[#fdecea] p-3 text-xs text-[#8c2f2a]">
                        {lookupError}
                      </div>
                    )}
                    {accountData && (
                      <div className="space-y-2.5 border-t border-[color:var(--line)] pt-4 text-xs">
                        {accountData.memberships.map((m) => (
                          <div key={m.id} className="spa-surface-soft p-3.5">
                            <div className="flex flex-wrap justify-between gap-2 font-semibold text-[color:var(--ink)]">
                              <span>{m.planName} ({m.membershipNumber})</span>
                              <span className="text-[color:var(--brand-text)]">
                                {m.remainingCycleCredits}/{m.totalCycleCredits} credits
                              </span>
                            </div>
                          </div>
                        ))}
                        {accountData.packages.map((p) => (
                          <div key={p.id} className="spa-surface-soft p-3.5">
                            <div className="flex flex-wrap justify-between gap-2 font-semibold text-[color:var(--ink)]">
                              <span>{p.packageName} ({p.packageCode})</span>
                              <span className="text-[color:var(--brand-text)]">
                                {p.remainingCredits}/{p.totalCredits} sessions
                              </span>
                            </div>
                          </div>
                        ))}
                        {accountData.appointments.map((a) => (
                          <div key={a.id} className="spa-surface-soft p-3.5">
                            <div className="flex flex-wrap justify-between gap-2 font-semibold text-[color:var(--ink)]">
                              <span>{a.appointmentNumber}</span>
                              <span className={statusBadgeClass(a.status)}>{a.status}</span>
                            </div>
                            <div className="mt-1 text-[color:var(--muted)]">
                              {new Date(a.scheduledStart).toLocaleString([], {
                                dateStyle: "medium",
                                timeStyle: "short",
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              </div>
            )}
          </div>
        ) : confirmed ? (
          /* ── Booking confirmed ────────────────────────────── */
          <section className="spa-surface spa-rise mx-auto max-w-2xl overflow-hidden">
            <div className="spa-ink-panel rounded-none border-0 p-7 text-center sm:p-9">
              <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-white/15 bg-white/10 text-[#e6d2ab]">
                <IconCheck className="h-6 w-6" />
              </span>
              <span className="spa-eyebrow mt-4 justify-center text-[#dcc9a1]">Appointment confirmed</span>
              <h2 className="spa-display mt-2 text-3xl font-semibold text-[#f7f3ea]">{confirmed.appointmentNumber}</h2>
              <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-white/70">
                Your <strong className="font-semibold text-white">{confirmed.serviceName}</strong> is reserved for{" "}
                <strong className="font-semibold text-white">
                  {new Date(confirmed.scheduledStart).toLocaleString([], { dateStyle: "full", timeStyle: "short" })}
                </strong>
                .
              </p>
            </div>
            <div className="space-y-4 p-6 text-center sm:p-8">
              <p className="text-xs leading-relaxed text-[color:var(--muted)]">
                A member of our team will be ready for you. Arrive 10 minutes early to settle in, and sign in to My
                Wellness to manage this visit.
              </p>
              <div className="flex flex-wrap justify-center gap-3">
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
                  className="spa-button spa-button-ink"
                >
                  <IconCalendar className="h-4 w-4" /> Add to calendar (.ics)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmed(null);
                    void fetchSlots();
                  }}
                  className="spa-button spa-button-outline"
                >
                  Book another ritual
                </button>
              </div>
            </div>
          </section>
        ) : (
          /* ── Book a ritual ────────────────────────────────── */
          <>
            <section className="spa-ink-panel spa-rise mb-5 p-6 sm:mb-7 sm:p-10">
              <svg
                className="pointer-events-none absolute -right-16 -top-20 h-80 w-80 text-white/10"
                viewBox="0 0 200 200"
                fill="none"
                aria-hidden="true"
              >
                <circle cx="100" cy="100" r="92" stroke="currentColor" />
                <circle cx="100" cy="100" r="66" stroke="currentColor" />
                <circle cx="100" cy="100" r="40" stroke="currentColor" />
              </svg>
              <div className="relative z-10 grid gap-8 lg:grid-cols-[1.35fr_0.65fr] lg:items-end">
                <div>
                  <span className="spa-eyebrow text-[#dcc9a1]">Online booking · {displaySpaName}</span>
                  <h1 className="spa-display mt-4 text-[2.5rem] font-semibold leading-[0.98] text-[#f7f3ea] sm:text-6xl">
                    Step into calm.
                    <span className="block text-[#e6d2ab]">Book your ritual.</span>
                  </h1>
                  <p className="mt-5 max-w-xl text-sm leading-relaxed text-white/70">
                    Choose a treatment, pick a time that fits your day, and let our therapists take care of the rest.
                    Instant confirmation. No account needed.
                  </p>
                  <div className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-xs text-white/75">
                    {[
                      "Instant confirmation",
                      "Certified therapists",
                      onlinePaymentAvailable ? "Pay at the spa or online" : "Pay at the spa",
                    ].map((item) => (
                      <span key={item} className="inline-flex items-center gap-1.5">
                        <IconCheck className="h-3.5 w-3.5 text-[#e6d2ab]" />
                        {item}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2.5 rounded-3xl border border-white/10 bg-white/[0.07] p-4 backdrop-blur-md">
                  <div className="text-center">
                    <div className="spa-display text-2xl font-semibold text-[#f7f3ea]">{services.length}</div>
                    <div className="mt-0.5 text-[10px] uppercase tracking-[0.14em] text-white/55">Rituals</div>
                  </div>
                  <div className="border-x border-white/10 text-center">
                    <div className="spa-display text-2xl font-semibold text-[#f7f3ea]">{therapists.length}</div>
                    <div className="mt-0.5 text-[10px] uppercase tracking-[0.14em] text-white/55">Therapists</div>
                  </div>
                  <div className="text-center">
                    <div className="spa-display text-2xl font-semibold text-[#f7f3ea]">{boutiqueCount}</div>
                    <div className="mt-0.5 text-[10px] uppercase tracking-[0.14em] text-white/55">Boutique</div>
                  </div>
                </div>
              </div>
            </section>

            {/* Stepper */}
            <div className="mb-5 flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 sm:mb-6">
              {[
                { n: 1, label: "Choose a ritual", done: Boolean(selectedServiceId), active: !selectedServiceId },
                { n: 2, label: "Pick a moment", done: Boolean(chosenSlot), active: Boolean(selectedServiceId) && !chosenSlot },
                { n: 3, label: "Your details", done: false, active: Boolean(chosenSlot) },
              ].map((s, idx) => (
                <React.Fragment key={s.n}>
                  {idx > 0 && <span className="h-px min-w-4 flex-1 bg-[color:var(--line-strong)]" />}
                  <span
                    className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-[11px] font-semibold ${
                      s.done || s.active
                        ? "border-transparent bg-white text-[color:var(--ink)] shadow-sm"
                        : "border-[color:var(--line)] bg-white/40 text-[color:var(--muted)]"
                    }`}
                  >
                    <span
                      className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] ${
                        s.done
                          ? "bg-[color:var(--brand-deep)] text-white"
                          : s.active
                            ? "bg-[color:var(--ink)] text-white"
                            : "bg-[color:var(--line)] text-[color:var(--muted)]"
                      }`}
                    >
                      {s.done ? <IconCheck className="h-3 w-3" /> : s.n}
                    </span>
                    {s.label}
                  </span>
                </React.Fragment>
              ))}
            </div>

            <div className="grid items-start gap-6 lg:grid-cols-[1.15fr_0.85fr]">
              {/* Left: treatment + date + slot */}
              <div className="space-y-5">
                <section className="spa-surface p-5 sm:p-7">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                      <span className="spa-eyebrow text-[color:var(--brand-text)]">Step 01</span>
                      <h2 className="spa-display mt-1.5 text-2xl font-semibold sm:text-[1.7rem]">Choose your ritual</h2>
                      <p className="mt-1 text-xs text-[color:var(--muted)]">
                        Every treatment is guided by a certified therapist.
                      </p>
                    </div>
                    {services.length > 0 && (
                      <span className="spa-badge spa-badge-ink">
                        {services.length} available
                      </span>
                    )}
                  </div>

                  {services.length === 0 ? (
                    <div className="spa-surface-soft mt-5 flex flex-col items-center gap-2 p-8 text-center">
                      <IconLeaf className="h-7 w-7 text-[color:var(--muted)]" />
                      <p className="spa-display text-base font-semibold text-[color:var(--ink)]">
                        No online treatments published yet
                      </p>
                      <p className="max-w-sm text-xs leading-relaxed text-[color:var(--muted)]">
                        Treatments will appear here as soon as the spa team activates its online service menu.
                      </p>
                    </div>
                  ) : (
                    <>
                      {serviceCategories.length > 1 && (
                        <div className="mt-5 flex gap-2 overflow-x-auto no-scrollbar pb-1">
                          <button
                            type="button"
                            onClick={() => setActiveCategory("ALL")}
                            aria-pressed={activeCategory === "ALL"}
                            className={`spa-pill shrink-0 ${activeCategory === "ALL" ? "spa-pill-active" : ""}`}
                          >
                            All rituals
                          </button>
                          {serviceCategories.map((cat) => (
                            <button
                              key={cat}
                              type="button"
                              onClick={() => setActiveCategory(cat)}
                              aria-pressed={activeCategory === cat}
                              className={`spa-pill shrink-0 ${activeCategory === cat ? "spa-pill-active" : ""}`}
                            >
                              {cat}
                            </button>
                          ))}
                        </div>
                      )}

                      <div className="mt-5 grid gap-3.5 sm:grid-cols-2">
                        {visibleServices.map((svc) => {
                          const active = selectedServiceId === svc.id;
                          const defaultVariant = svc.variants?.find((v) => v.isDefault) ?? null;
                          const displayPrice = Number(defaultVariant?.price ?? svc.price);
                          const displayDuration = defaultVariant?.durationMinutes ?? svc.durationMinutes;
                          const departmentLabel =
                            (svc.department && SPA_DEPARTMENT_LABELS[svc.department as SpaDepartment]) || svc.department;
                          const serviceTypeLabel =
                            (svc.serviceType && SPA_SERVICE_TYPE_LABELS[svc.serviceType as SpaServiceType]) || svc.serviceType;
                          const reqTeam = svc.requiredTherapists || 1;
                          const modeCount = Array.isArray(svc.supportedDeliveryModes)
                            ? svc.supportedDeliveryModes.length
                            : 0;
                          return (
                            <button
                              key={svc.id}
                              type="button"
                              onClick={() => setSelectedServiceId(svc.id)}
                              aria-pressed={active}
                              className={`spa-select-card group flex flex-col overflow-hidden text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--brand)] ${
                                active ? "spa-select-card-active" : ""
                              }`}
                            >
                              <div className="relative h-36 w-full overflow-hidden">
                                {svc.imageUrl ? (
                                  <img
                                    src={svc.imageUrl}
                                    alt={svc.name}
                                    className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.04]"
                                  />
                                ) : (
                                  <div className="spa-image-fallback flex h-full w-full items-center justify-center">
                                    <IconLeaf className="h-9 w-9 text-[color:var(--brand-text)] opacity-50" />
                                  </div>
                                )}
                                <span className="spa-badge absolute left-3 top-3 bg-white/95 text-[color:var(--ink)] shadow-sm">
                                  <IconClock className="h-3 w-3" /> {displayDuration} min
                                </span>
                                <span className="absolute right-3 top-3 rounded-full bg-[rgba(15,28,23,0.78)] px-3 py-1 text-[11px] font-semibold text-white backdrop-blur">
                                  {fmtNaira(displayPrice)}
                                </span>
                                <span className="spa-check-dot absolute bottom-3 right-3 shadow-sm">
                                  <IconCheck className="h-3.5 w-3.5" />
                                </span>
                              </div>
                              <div className="flex flex-1 flex-col p-4">
                                <span className="spa-display text-[15px] font-semibold leading-snug text-[color:var(--ink)]">
                                  {svc.name}
                                </span>
                                {svc.description && (
                                  <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[color:var(--muted)]">
                                    {svc.description}
                                  </p>
                                )}
                                <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[10px] font-semibold text-[color:var(--muted)]">
                                  <span className="spa-badge spa-badge-ink">{svc.categoryName}</span>
                                  {departmentLabel && <span className="spa-badge spa-badge-soft">{departmentLabel}</span>}
                                  {serviceTypeLabel && <span className="spa-badge spa-badge-soft">{serviceTypeLabel}</span>}
                                  {(svc.variants?.length ?? 0) > 0 && (
                                    <span className="spa-badge spa-badge-soft">{svc.variants!.length} options</span>
                                  )}
                                  {reqTeam > 1 && (
                                    <span className="spa-badge spa-badge-soft">{reqTeam} therapists</span>
                                  )}
                                  {modeCount > 1 && <span className="spa-badge spa-badge-soft">In-spa &amp; callout</span>}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}
                </section>

                <section className="spa-surface space-y-5 p-5 sm:p-7">
                  <div>
                    <span className="spa-eyebrow text-[color:var(--brand-text)]">Step 02</span>
                    <h2 className="spa-display mt-1.5 text-2xl font-semibold sm:text-[1.7rem]">
                      Pick your moment
                    </h2>
                    <p className="mt-1 text-xs text-[color:var(--muted)]">
                      Live availability updates as you choose.
                    </p>
                  </div>

                  {supportedDeliveryModes.length > 1 && (
                    <div>
                      <span className="spa-label">Where would you like your treatment?</span>
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        {supportedDeliveryModes.map((mode) => {
                          const fee = computeDeliveryFeeForMode(mode);
                          const active = deliveryMode === mode;
                          return (
                            <button
                              key={mode}
                              type="button"
                              onClick={() => setDeliveryMode(mode)}
                              aria-pressed={active}
                              className={`spa-select-card flex items-center justify-between gap-3 px-4 py-3 text-left ${
                                active ? "spa-select-card-active" : ""
                              }`}
                            >
                              <span className="text-xs font-semibold text-[color:var(--ink)]">
                                {DELIVERY_MODE_META[mode].label}
                              </span>
                              <span
                                className={`text-[11px] font-semibold ${
                                  fee > 0 ? "text-[#8a6520]" : "text-[color:var(--muted)]"
                                }`}
                              >
                                {fee > 0 ? `+${fmtNaira(fee)}` : "Included"}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="spa-label mb-0">Choose a date</span>
                      <div className="flex items-center gap-2">
                        <IconCalendar className="h-3.5 w-3.5 text-[color:var(--muted)]" />
                        <input
                          type="date"
                          min={toLocalDateStr(new Date())}
                          value={dateStr}
                          onChange={(e) => setDateStr(e.target.value)}
                          aria-label="Choose another date"
                          className="rounded-xl border border-[color:var(--line-strong)] bg-white px-3 py-1.5 text-xs text-[color:var(--ink)] outline-none focus:border-[color:var(--brand)]"
                        />
                      </div>
                    </div>
                    <div className="spa-scroll-snap mt-3 flex gap-2 overflow-x-auto no-scrollbar pb-1">
                      {upcomingDates.map((ds) => {
                        const active = ds === dateStr;
                        const c = formatDateChip(ds);
                        return (
                          <button
                            key={ds}
                            type="button"
                            onClick={() => setDateStr(ds)}
                            aria-pressed={active}
                            aria-label={formatLongDate(ds)}
                            className={`flex w-[70px] shrink-0 flex-col items-center rounded-2xl border px-2 py-2.5 transition ${
                              active
                                ? "border-transparent bg-[color:var(--ink)] text-white shadow-lg"
                                : "border-[color:var(--line)] bg-white/70 text-[color:var(--ink-2)] hover:border-[color:var(--brand-line)] hover:bg-white"
                            }`}
                          >
                            <span
                              className={`text-[10px] font-semibold uppercase tracking-[0.12em] ${
                                active ? "text-white/60" : "text-[color:var(--muted)]"
                              }`}
                            >
                              {c.weekday}
                            </span>
                            <span className="spa-display text-lg font-semibold leading-tight">{c.day}</span>
                            <span className={`text-[10px] ${active ? "text-white/60" : "text-[color:var(--muted)]"}`}>
                              {c.month}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {therapists.length > 0 && (
                    <div>
                      <span className="spa-label">Preferred therapist</span>
                      <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                        <button
                          type="button"
                          onClick={() => setPreferredTherapistId("")}
                          aria-pressed={preferredTherapistId === ""}
                          className={`spa-pill shrink-0 ${preferredTherapistId === "" ? "spa-pill-active" : ""}`}
                        >
                          Any therapist
                        </button>
                        {therapists.map((th) => (
                          <button
                            key={th.id}
                            type="button"
                            onClick={() => setPreferredTherapistId(th.id)}
                            title={th.specialties?.length ? th.specialties.join(", ") : undefined}
                            aria-pressed={preferredTherapistId === th.id}
                            className={`spa-pill shrink-0 ${preferredTherapistId === th.id ? "spa-pill-active" : ""}`}
                          >
                            {th.displayName}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {equipment.length > 0 && (
                    <div>
                      <label className="spa-label" htmlFor="spa-equipment">
                        Optional equipment or modality add-on
                      </label>
                      <select
                        id="spa-equipment"
                        value={selectedEquipmentId}
                        onChange={(e) => setSelectedEquipmentId(e.target.value)}
                        className="spa-field spa-field-select"
                      >
                        <option value="">Standard setup (no extra equipment)</option>
                        {equipment.map((eq) => (
                          <option key={eq.id} value={eq.id}>
                            {eq.name}
                            {Number(eq.extraFee) > 0
                              ? ` (+${fmtNaira(Number(eq.extraFee))})`
                              : " (Complimentary)"}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="spa-label mb-0">Available times</span>
                      <span className="text-[11px] text-[color:var(--muted)]">
                        {loadingSlots
                          ? "Checking live availability…"
                          : `${slots.length} slot${slots.length === 1 ? "" : "s"}`}
                      </span>
                    </div>

                    {loadingSlots ? (
                      <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3" aria-live="polite">
                        {Array.from({ length: 6 }).map((_, i) => (
                          <div key={i} className="spa-skeleton h-[78px]" />
                        ))}
                      </div>
                    ) : slots.length === 0 ? (
                      <div className="spa-surface-soft mt-3 flex flex-col items-center gap-3 px-4 py-7 text-center">
                        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-[color:var(--brand-text)] shadow-sm">
                          <IconClock className="h-5 w-5" />
                        </span>
                        <p className="text-sm font-medium text-[color:var(--ink)]">
                          {services.length === 0
                            ? "Choose a ritual above to see open times."
                            : `No open times on ${formatLongDate(dateStr)}.`}
                        </p>
                        {services.length > 0 && (
                          <>
                            <p className="max-w-xs text-xs leading-relaxed text-[color:var(--muted)]">
                              Try another date or choose any therapist for more options.
                            </p>
                            <button
                              type="button"
                              onClick={jumpToNextDate}
                              className="spa-button spa-button-soft spa-button-sm"
                            >
                              Check the next day <IconArrow className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    ) : (
                      <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                        {slots.map((slot) => {
                          const active =
                            chosenSlot?.startIso === slot.startIso && chosenSlot.therapistId === slot.therapistId;
                          return (
                            <button
                              key={`${slot.startIso}-${slot.therapistId}`}
                              type="button"
                              onClick={() => setChosenSlot(slot)}
                              aria-pressed={active}
                              className={`spa-select-card px-3.5 py-3 text-left ${
                                active ? "spa-select-card-active" : ""
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="spa-display text-[17px] font-semibold leading-none tabular-nums">
                                  {slot.label}
                                </span>
                                <span className="spa-check-dot h-5 w-5">
                                  <IconCheck className="h-3 w-3" />
                                </span>
                              </div>
                              <div className="mt-2 flex items-center gap-1.5 truncate text-[11px] font-medium text-[color:var(--brand-text)]">
                                <IconUser className="h-3 w-3 shrink-0" />
                                {slot.therapistName}
                              </div>
                              <div className="mt-0.5 flex items-center gap-1.5 truncate text-[10px] text-[color:var(--muted)]">
                                <IconPin className="h-3 w-3 shrink-0" />
                                {slot.roomName}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </section>
              </div>

              {/* Right: guest details */}
              <form
                onSubmit={handleConfirmBooking}
                className="spa-surface space-y-5 p-5 sm:p-7 lg:sticky lg:top-24"
              >
                <div>
                  <span className="spa-eyebrow text-[color:var(--brand-text)]">Step 03</span>
                  <h2 className="spa-display mt-1.5 text-2xl font-semibold sm:text-[1.7rem]">Your details</h2>
                </div>

                {/* Selection summary */}
                <div className="space-y-3">
                  {selectedService ? (
                    <div className="spa-surface-soft flex items-center gap-3 p-3.5">
                      <span className="h-12 w-12 shrink-0 overflow-hidden rounded-xl">
                        {selectedService.imageUrl ? (
                          <img
                            src={selectedService.imageUrl}
                            alt={selectedService.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span className="spa-image-fallback flex h-full w-full items-center justify-center">
                            <IconLeaf className="h-5 w-5 text-[color:var(--brand-text)] opacity-60" />
                          </span>
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-[color:var(--ink)]">
                          {selectedService.name}
                          {selectedVariant ? ` — ${selectedVariant.name}` : ""}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[color:var(--muted)]">
                          {selectedServiceDuration} min · {selectedService.categoryName}
                          {selectedService.department
                            ? ` · ${SPA_DEPARTMENT_LABELS[selectedService.department as SpaDepartment] || selectedService.department}`
                            : ""}
                        </div>
                      </div>
                      <span className="spa-display shrink-0 text-sm font-semibold text-[color:var(--ink)]">
                        {fmtNaira(selectedServicePrice)}
                      </span>
                    </div>
                  ) : (
                    <div className="spa-surface-soft p-4 text-xs text-[color:var(--muted)]">
                      Choose a ritual to begin your reservation.
                    </div>
                  )}

                  {selectedService &&
                  ((selectedService.variants?.length ?? 0) > 0 || availableAddons.length > 0) && (
                    <div className="spa-surface-soft space-y-2.5 p-3.5 text-xs">
                      {(selectedService.variants?.length ?? 0) > 0 && (
                        <div>
                          <label className="spa-label" htmlFor="book-variant">
                            Option
                          </label>
                          <select
                            id="book-variant"
                            value={selectedVariant?.id ?? ""}
                            onChange={(e) => {
                              const nextId = e.target.value;
                              setSelectedVariantId(nextId || null);
                              setSelectedAddonIds((prev) =>
                                prev.filter((id) => {
                                  const addon = selectedService.addons?.find((a) => a.id === id);
                                  return !addon?.variantId || addon.variantId === nextId;
                                }),
                              );
                            }}
                            className="spa-field mt-1 w-full px-2.5 py-1.5 text-xs"
                          >
                            {selectedService.variants!.map((variant) => (
                              <option key={variant.id} value={variant.id}>
                                {variant.name} · {variant.durationMinutes} min · {fmtNaira(variant.price)}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                      {availableAddons.length > 0 && (
                        <div>
                          <div className="spa-label">Add-ons</div>
                          <div className="mt-1 flex flex-wrap gap-1.5">
                            {availableAddons.map((addon) => {
                              const checked = selectedAddonIds.includes(addon.id);
                              return (
                                <label
                                  key={addon.id}
                                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] ${
                                    checked
                                      ? "border-[color:var(--brand)] bg-[rgba(16,36,29,0.08)] font-semibold text-[color:var(--ink)]"
                                      : "border-[color:var(--line-strong)] text-[color:var(--ink-2)]"
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    className="h-3 w-3"
                                    checked={checked}
                                    onChange={(e) =>
                                      setSelectedAddonIds((prev) =>
                                        e.target.checked
                                          ? Array.from(new Set([...prev, addon.id]))
                                          : prev.filter((id) => id !== addon.id),
                                      )
                                    }
                                  />
                                  {addon.name} (+{fmtNaira(addon.price)})
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <div
                    className={`flex items-center gap-3 rounded-2xl p-3.5 ${
                      chosenSlot ? "bg-[rgba(16,36,29,0.95)] text-white" : "border border-dashed border-[color:var(--line-strong)] text-[color:var(--muted)]"
                    }`}
                  >
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                        chosenSlot ? "bg-white/10 text-[#e6d2ab]" : "bg-[color:var(--line)]"
                      }`}
                    >
                      <IconCalendar className="h-4 w-4" />
                    </span>
                    {chosenSlot ? (
                      <div className="min-w-0">
                        <div className="text-xs font-semibold">
                          {new Date(chosenSlot.startIso).toLocaleDateString([], {
                            weekday: "short",
                            day: "numeric",
                            month: "short",
                          })}{" "}
                          at {chosenSlot.label}
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-white/65">
                          {chosenSlot.therapistName} · {chosenSlot.roomName}
                        </div>
                      </div>
                    ) : (
                      <span className="text-xs">Select an available time slot first</span>
                    )}
                  </div>

                  {selectedService && (
                    <div className="space-y-1.5 px-1 text-xs">
                      <div className="flex justify-between gap-3 text-[color:var(--ink-2)]">
                        <span>
                          Treatment{selectedVariant ? ` · ${selectedVariant.name}` : ""}
                          {selectedAddons.length > 0 ? ` + ${selectedAddons.length} add-on${selectedAddons.length > 1 ? "s" : ""}` : ""}
                        </span>
                        <span className="tabular-nums">{fmtNaira(selectedServicePrice)}</span>
                      </div>
                      {equipmentFee > 0 && selectedEquipment && (
                        <div className="flex justify-between gap-3 text-[color:var(--ink-2)]">
                          <span>Equipment · {selectedEquipment.name}</span>
                          <span className="tabular-nums">+{fmtNaira(equipmentFee)}</span>
                        </div>
                      )}
                      {deliverySurcharge > 0 && (
                        <div className="flex justify-between gap-3 text-[color:var(--ink-2)]">
                          <span>{DELIVERY_MODE_META[deliveryMode].short} fee</span>
                          <span className="tabular-nums">+{fmtNaira(deliverySurcharge)}</span>
                        </div>
                      )}
                      <div className="spa-divider my-1.5" />
                      <div className="flex items-baseline justify-between">
                        <span className="font-semibold text-[color:var(--ink)]">Estimated total</span>
                        <span className="spa-display text-xl font-semibold text-[color:var(--ink)]">
                          {fmtNaira(bookTotalAmount)}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {(deliveryMode === "HOME_SERVICE" || deliveryMode === "OFFICE_SERVICE") && (
                  <div>
                    <label className="spa-label" htmlFor="book-address">
                      {deliveryMode === "HOME_SERVICE"
                        ? "Home service street address *"
                        : "Office / corporate location address *"}
                    </label>
                    <input
                      id="book-address"
                      required
                      value={deliveryAddress}
                      onChange={(e) => setDeliveryAddress(e.target.value)}
                      placeholder="Plot / house no., street, district & landmark"
                      className="spa-field"
                    />
                  </div>
                )}

                {spa.propertyType !== "STANDALONE_SPA" && (
                  <div>
                    <span className="spa-label">Guest type</span>
                    <div className="grid grid-cols-2 gap-2.5 text-xs">
                      <button
                        type="button"
                        onClick={() => setCustomerType("EXTERNAL")}
                        aria-pressed={customerType === "EXTERNAL"}
                        className={`spa-select-card px-3 py-2.5 text-center font-semibold ${
                          customerType === "EXTERNAL" ? "spa-select-card-active" : ""
                        }`}
                      >
                        Day spa visitor
                      </button>
                      <button
                        type="button"
                        onClick={() => setCustomerType("HOTEL_GUEST")}
                        aria-pressed={customerType === "HOTEL_GUEST"}
                        className={`spa-select-card px-3 py-2.5 text-center font-semibold ${
                          customerType === "HOTEL_GUEST" ? "spa-select-card-active" : ""
                        }`}
                      >
                        In-house hotel guest
                      </button>
                    </div>
                  </div>
                )}

                {customerType === "HOTEL_GUEST" && (
                  <div>
                    <label className="spa-label" htmlFor="book-room">Hotel room number (optional)</label>
                    <input
                      id="book-room"
                      value={roomNumber}
                      onChange={(e) => setRoomNumber(e.target.value)}
                      placeholder="e.g. 204"
                      className="spa-field"
                    />
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="spa-label" htmlFor="book-name">Full name</label>
                    <input
                      id="book-name"
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Amaka Okafor"
                      className="spa-field"
                    />
                  </div>
                  <div>
                    <label className="spa-label" htmlFor="book-phone">Phone number</label>
                    <input
                      id="book-phone"
                      required
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="+234 800 000 0000"
                      className="spa-field"
                    />
                  </div>
                </div>

                <div>
                  <label className="spa-label" htmlFor="book-email">Email (optional)</label>
                  <input
                    id="book-email"
                    type="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="guest@example.com"
                    className="spa-field"
                  />
                </div>

                <div>
                  <label className="spa-label" htmlFor="book-notes">Preferences / allergies</label>
                  <input
                    id="book-notes"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Medium pressure, unscented oil…"
                    className="spa-field"
                  />
                </div>

                {selectedFormFields.length > 0 && (
                  <div className="space-y-2">
                    <span className="spa-label">Safety intake</span>
                    {selectedFormFields.map((field) => (
                      <div key={field.id}>
                        <label className="spa-label" htmlFor={`intake-${field.fieldKey}`}>
                          {field.label}
                          {field.required ? " *" : ""}
                        </label>
                        {field.fieldType === "TEXTAREA" ? (
                          <textarea
                            id={`intake-${field.fieldKey}`}
                            value={intakeValues[field.fieldKey] ?? ""}
                            onChange={(e) =>
                              setIntakeValues((prev) => ({ ...prev, [field.fieldKey]: e.target.value }))
                            }
                            className="spa-field"
                          />
                        ) : field.fieldType === "CHECKBOX" ? (
                          <label className="flex items-center gap-2 text-sm">
                            <input
                              type="checkbox"
                              checked={intakeValues[field.fieldKey] === "true"}
                              onChange={(e) =>
                                setIntakeValues((prev) => ({
                                  ...prev,
                                  [field.fieldKey]: e.target.checked ? "true" : "false",
                                }))
                              }
                            />
                            {field.label}
                          </label>
                        ) : field.fieldType === "SELECT" ? (
                          <select
                            id={`intake-${field.fieldKey}`}
                            value={intakeValues[field.fieldKey] ?? ""}
                            onChange={(e) =>
                              setIntakeValues((prev) => ({ ...prev, [field.fieldKey]: e.target.value }))
                            }
                            className="spa-field"
                          >
                            <option value="">Select…</option>
                            {(Array.isArray(field.options) ? field.options : []).map((option) => (
                              <option key={String(option)} value={String(option)}>
                                {String(option)}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            id={`intake-${field.fieldKey}`}
                            type={
                              field.fieldType === "NUMBER"
                                ? "number"
                                : field.fieldType === "DATE"
                                  ? "date"
                                  : "text"
                            }
                            value={intakeValues[field.fieldKey] ?? ""}
                            onChange={(e) =>
                              setIntakeValues((prev) => ({ ...prev, [field.fieldKey]: e.target.value }))
                            }
                            className="spa-field"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {selectedConsentTemplates.length > 0 && (
                  <div className="space-y-2">
                    <span className="spa-label">Consent</span>
                    {selectedConsentTemplates.map((template) => (
                      <div key={template.id} className="rounded-lg border border-white/10 p-3">
                        <p className="text-xs font-semibold text-white">{template.title}</p>
                        <p className="mt-1 text-[11px] text-slate-300">{template.body}</p>
                        {template.requiresSignature && (
                          <input
                            value={consentSigned[template.id] ?? ""}
                            onChange={(e) =>
                              setConsentSigned((prev) => ({ ...prev, [template.id]: e.target.value }))
                            }
                            placeholder="Type your full name to sign"
                            className="spa-field mt-2"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <div>
                  <label className="spa-label" htmlFor="patch-test-date">Patch test date (optional)</label>
                  <input
                    id="patch-test-date"
                    type="date"
                    value={patchTestDate}
                    onChange={(e) => setPatchTestDate(e.target.value)}
                    className="spa-field"
                  />
                </div>

                {(onlinePaymentAvailable ||
                  (portalData?.authenticated && activeLoyaltyProgram?.isEnabled && walletBalance > 0)) && (
                  <div className="space-y-3">
                    <span className="spa-label">Payment preference</span>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => setBookPayMode("PAY_AT_SPA")}
                        aria-pressed={bookPayMode === "PAY_AT_SPA"}
                        className={`spa-select-card px-4 py-3 text-left ${
                          bookPayMode === "PAY_AT_SPA" ? "spa-select-card-active" : ""
                        }`}
                      >
                        <span className="block text-xs font-semibold text-[color:var(--ink)]">Pay at the spa</span>
                        <span className="mt-0.5 block text-[11px] text-[color:var(--muted)]">
                          Cash, card or room charge
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setBookPayMode("PAY_ONLINE")}
                        aria-pressed={bookPayMode === "PAY_ONLINE"}
                        className={`spa-select-card px-4 py-3 text-left ${
                          bookPayMode === "PAY_ONLINE" ? "spa-select-card-active" : ""
                        }`}
                      >
                        <span className="block text-xs font-semibold text-[color:var(--ink)]">
                          {onlinePaymentAvailable ? "Pay online now" : "Pay with points"}
                        </span>
                        <span className="mt-0.5 block text-[11px] text-[color:var(--muted)]">
                          {onlinePaymentAvailable ? "Secure checkout or points" : "Use your reward points"}
                        </span>
                      </button>
                    </div>

                    {bookPayMode === "PAY_ONLINE" &&
                      activeLoyaltyProgram?.isEnabled &&
                      portalData?.authenticated &&
                      walletBalance > 0 &&
                      selectedService && (
                        <div className="space-y-2 rounded-2xl border border-[#ead6b2] bg-[#fbf5e8] p-3.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-[#6d4f1b]">
                              <input
                                type="checkbox"
                                checked={useBookPoints}
                                onChange={(e) => {
                                  setUseBookPoints(e.target.checked);
                                  if (!e.target.checked) setRequestedBookPoints("");
                                }}
                                className="h-3.5 w-3.5 accent-[#8a6520]"
                              />
                              Apply {activeLoyaltyProgram.programName} points
                            </label>
                            <span className="shrink-0 font-bold text-[#6d4f1b]">
                              {walletBalance.toLocaleString()} pts
                            </span>
                          </div>
                          {useBookPoints && (
                            <div className="space-y-1.5">
                              <div className="flex items-center gap-2">
                                <input
                                  type="number"
                                  min={0}
                                  max={walletBalance}
                                  value={requestedBookPoints}
                                  onChange={(e) => setRequestedBookPoints(e.target.value)}
                                  placeholder={`Max needed (${bookPointsPreview?.maxRedeemablePoints ?? walletBalance} pts)`}
                                  className="spa-field px-2.5 py-1.5 text-[11px]"
                                />
                                <button
                                  type="button"
                                  onClick={() => setRequestedBookPoints("")}
                                  className="spa-badge spa-badge-gold shrink-0"
                                >
                                  Use max
                                </button>
                              </div>
                              {bookPointsPreview && bookPointsPreview.pointsUsed > 0 && (
                                <div className="flex flex-wrap justify-between gap-2 text-[11px] text-[#1c6a4a]">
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
                                <div className="text-[11px] text-[#7c5a1f]">{bookPointsPreview.reason}</div>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                  </div>
                )}

                {activeLoyaltyProgram?.isEnabled && !portalData?.authenticated && (
                  <div className="spa-surface-soft flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-[11px] text-[color:var(--ink-2)]">
                    <span>Sign in to My Wellness to spend reward points on this booking.</span>
                    <button type="button" onClick={() => goTab("ACCOUNT")} className="spa-link shrink-0">
                      Sign in
                    </button>
                  </div>
                )}

                {bookError && (
                  <div className="rounded-2xl border border-[#f6cfcb] bg-[#fdecea] p-3.5 text-xs leading-relaxed text-[#8c2f2a]">
                    {bookError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting || !chosenSlot}
                  className="spa-button spa-button-ink w-full"
                >
                  {submitting && (
                    <span className="spa-spin h-4 w-4 rounded-full border-2 border-white/35 border-t-white" />
                  )}
                  {submitting
                    ? bookPayMode === "PAY_ONLINE"
                      ? "Processing booking…"
                      : "Confirming booking…"
                    : bookSubmitLabel}
                </button>

                <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-[color:var(--muted)]">
                  <IconShield className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  Instant confirmation. You can view, reschedule or cancel this visit from My Wellness.
                </p>
              </form>
            </div>
          </>
        )}
      </main>

      {isInSpaMode && (
        <button
          type="button"
          onClick={() => goTab("BOOK")}
          aria-label="Book a treatment"
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full bg-[linear-gradient(120deg,#10241d_0%,#1a4033_100%)] px-5 py-3 text-sm font-semibold text-white shadow-[0_16px_32px_-12px_rgba(12,34,26,0.9)] md:hidden"
        >
          <IconCalendar className="h-4 w-4" />
          Book now
        </button>
      )}

      <footer className="mx-auto max-w-6xl px-4 pb-28 sm:px-6 md:pb-10">
        <div className="spa-divider mb-4" />
        <p className="text-center text-[11px] leading-relaxed text-[color:var(--muted)]">
          {displaySpaName} · Online booking by {spa.organizationName}. Instant confirmation. Manage or cancel your visit
          in My Wellness.
        </p>
      </footer>

      {/* ── Mobile bottom navigation ─────────────────────────── */}
      <nav aria-label="Spa portal navigation" className="spa-bottom-nav md:hidden">
        <button
          type="button"
          onClick={() => goTab("BOOK")}
          aria-current={tab === "BOOK" ? "page" : undefined}
          className={`spa-bottom-tab ${tab === "BOOK" ? "spa-bottom-tab-active" : ""}`}
        >
          <IconSparkle className="h-5 w-5" />
          Book
        </button>
        <button
          type="button"
          onClick={() => goTab("SHOP")}
          aria-current={tab === "SHOP" ? "page" : undefined}
          className={`spa-bottom-tab relative ${tab === "SHOP" ? "spa-bottom-tab-active" : ""}`}
        >
          <span className="relative">
            <IconBag className="h-5 w-5" />
            {cartCount > 0 && (
              <span className="absolute -right-2.5 -top-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[color:var(--brand-deep)] px-1 text-[9px] font-bold text-white">
                {cartCount}
              </span>
            )}
          </span>
          Boutique
        </button>
        <button
          type="button"
          onClick={() => goTab("ACCOUNT")}
          aria-current={tab === "ACCOUNT" ? "page" : undefined}
          className={`spa-bottom-tab ${tab === "ACCOUNT" ? "spa-bottom-tab-active" : ""}`}
        >
          <IconUser className="h-5 w-5" />
          {portalData?.authenticated ? "My wellness" : "Sign in"}
        </button>
      </nav>
    </div>
  );
}
