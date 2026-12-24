export type PortalTab =
  | "HOME"
  | "EXPLORE"
  | "BOOK"
  | "SHOP"
  | "CONSULTATION"
  | "BOOKINGS"
  | "PROFILE"
  | "SUPPORT";

export type ExploreFilter =
  | "ALL"
  | "SPA"
  | "SALON_BEAUTY"
  | "BARBER"
  | "CONSULTATION"
  | "PRODUCTS"
  | "PACKAGES";

export type DeliveryMode = "IN_SPA" | "HOTEL_ROOM" | "HOME_SERVICE" | "OFFICE_SERVICE";

export const DELIVERY_MODE_META: Record<DeliveryMode, { label: string; short: string; desc: string }> = {
  IN_SPA: { label: "In-Spa Sanctuary", short: "At Spa", desc: "Enjoy full sanctuary amenities" },
  HOTEL_ROOM: { label: "Hotel Room / In-Suite", short: "In-Suite", desc: "Delivered privately to your room" },
  HOME_SERVICE: { label: "Home Service", short: "Home Callout", desc: "Certified specialist comes to you" },
  OFFICE_SERVICE: { label: "Office / Corporate", short: "Office Callout", desc: "On-site wellness at your workplace" },
};

export type OperatingHoursMap = Record<string, { open?: string; close?: string; closed?: boolean }>;

export type SpaInfo = {
  name: string;
  code: string;
  propertyType: string;
  organizationName: string;
  logoUrl?: string | null;
  primaryColor: string;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  operatingHours?: OperatingHoursMap | null;
  deliveryFeeConfig?: Record<string, number> | null;
};

export type ServiceVariant = {
  id: string;
  name: string;
  code: string;
  description?: string | null;
  durationMinutes: number;
  bufferMinutes: number;
  price: number;
  isDefault: boolean;
  patchTestRequiredHours?: number | null;
};

export type ServiceAddon = {
  id: string;
  linkId: string;
  variantId?: string | null;
  name: string;
  code: string;
  description?: string | null;
  price: number;
  durationMinutes: number;
};

export type ServiceFormField = {
  id: string;
  variantId?: string | null;
  fieldKey: string;
  label: string;
  fieldType: string;
  options?: unknown;
  required: boolean;
  isSafety: boolean;
  sortOrder: number;
};

export type ServiceConsentTemplate = {
  id: string;
  variantId?: string | null;
  title: string;
  body: string;
  version: string;
  requiresSignature: boolean;
};

export type ServiceItem = {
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
  patchTestRequiredHours?: number | null;
  isConsultation?: boolean;
  consultationTier?: string | null;
  consultationChannels?: string[];
  consultationDurationOptions?: number[];
  price: number;
  categoryName: string;
  variants?: ServiceVariant[];
  formFields?: ServiceFormField[];
  consentTemplates?: ServiceConsentTemplate[];
  addons?: ServiceAddon[];
};

export type TherapistItem = {
  id: string;
  displayName: string;
  specialties: string[];
  bio?: string | null;
  isConsultant?: boolean;
  consultationChannels?: string[];
  languages?: string[];
  consultantBio?: string | null;
  consultantPhotoUrl?: string | null;
  consultantRatingAvg?: number | null;
  consultantRatingCount?: number;
};

export type EquipmentItem = {
  id: string;
  name: string;
  category?: string | null;
  extraFee: number;
  availableUnits: number;
};

export type SlotOption = {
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

export type PackageItem = {
  id: string;
  name: string;
  description?: string | null;
  packageType: string;
  totalCredits: number;
  validityDays: number;
  price: number;
};

export type MembershipPlanItem = {
  id: string;
  name: string;
  description?: string | null;
  billingCycle: string;
  includedCreditsPerCycle: number;
  discountPercent: number;
  price: number;
};

export type RetailProductItem = {
  id: string;
  name: string;
  brand?: string | null;
  variantLabel?: string | null;
  imageUrl?: string | null;
  price: number;
  availableQty: number;
};

export type StorefrontCartLine = {
  type: "PACKAGE" | "MEMBERSHIP" | "RETAIL";
  id: string;
  name: string;
  unitPrice: number;
  quantity: number;
  maxQty?: number;
};

export type LoyaltyProgramPublic = {
  isEnabled: boolean;
  programName: string;
  earnCurrencyUnit: number;
  earnPointsPerUnit: number;
  nairaPerPoint: number;
  minRedeemPoints: number;
  maxRedeemPercentOfBill: number;
  allowPartialRedemption: boolean;
};

export type PortalAppointment = {
  id: string;
  appointmentNumber: string;
  locationName: string;
  customerName: string;
  status: string;
  isPaid: boolean;
  scheduledStart: string;
  scheduledEnd: string;
  canCancel: boolean;
  canReschedule?: boolean;
  consultationChannel?: string | null;
  consultationRoom?: {
    id: string;
    status: string;
    channel: string;
    scheduledStart: string;
    scheduledEnd: string;
  } | null;
  confirmationIcs: string;
  treatments: Array<{
    spaServiceId: string;
    name: string;
    variantName?: string | null;
    department?: string | null;
    serviceType?: string | null;
    isConsultation?: boolean;
    therapistId?: string | null;
    therapist?: string | null;
    room?: string | null;
    price: number;
  }>;
};

export type PortalNotification = {
  id: string;
  subject: string;
  body: string;
  status: string;
  createdAt: string;
};

export type PortalData = {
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
  appointments: PortalAppointment[];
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
  notifications?: PortalNotification[];
};

export type AccountLookupResult = {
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

export type PaidReceiptPayload = {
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
  items: Array<{ label: string; quantity: number; unitPrice: number }>;
};

export const SPA_ASSETS = {
  hero: "/spa-portal/hero-sanctuary.jpg",
  treatments: "/spa-portal/cat-treatments.jpg",
  products: "/spa-portal/cat-products.jpg",
  consultation: "/spa-portal/cat-consultation.jpg",
  barber: "/spa-portal/cat-barber.jpg",
  packages: "/spa-portal/cat-packages.jpg",
} as const;

export function getServiceFallbackImage(service: Pick<ServiceItem, "department" | "serviceType" | "isConsultation">): string {
  if (service.isConsultation) return SPA_ASSETS.consultation;
  const dept = (service.department || "").toUpperCase();
  const type = (service.serviceType || "").toUpperCase();
  if (dept === "BARBER" || type === "BARBER") return SPA_ASSETS.barber;
  if (dept === "SALON" || dept === "NAILS" || dept === "BEAUTY" || dept === "MAKEUP") return SPA_ASSETS.hero;
  return SPA_ASSETS.treatments;
}

export function isSalonBeautyService(service: Pick<ServiceItem, "department" | "serviceType" | "treatmentType">): boolean {
  const dept = (service.department || "").toUpperCase();
  const type = (service.serviceType || service.treatmentType || "").toUpperCase();
  return (
    ["SALON", "NAILS", "BEAUTY", "MAKEUP"].includes(dept) ||
    ["HAIR", "NAIL", "WAXING", "MAKEUP", "LASH_BROW", "AESTHETIC"].includes(type)
  );
}

export function isBarberService(service: Pick<ServiceItem, "department" | "serviceType" | "treatmentType">): boolean {
  const dept = (service.department || "").toUpperCase();
  const type = (service.serviceType || service.treatmentType || "").toUpperCase();
  return dept === "BARBER" || type === "BARBER";
}

export function isSpaTreatmentService(service: ServiceItem): boolean {
  return !service.isConsultation && !isBarberService(service) && !isSalonBeautyService(service);
}

export function fmtNaira(n: number): string {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 0,
  }).format(Number.isFinite(n) ? n : 0);
}

export function toLocalDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function buildUpcomingDates(count: number): string[] {
  const out: string[] = [];
  const base = new Date();
  for (let i = 0; i < count; i++) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
    out.push(toLocalDateStr(d));
  }
  return out;
}

export function formatDateChip(ds: string): { weekday: string; day: string; month: string } {
  const d = new Date(`${ds}T12:00:00`);
  if (Number.isNaN(d.getTime())) return { weekday: "—", day: "—", month: "" };
  return {
    weekday: d.toLocaleDateString([], { weekday: "short" }),
    day: String(d.getDate()),
    month: d.toLocaleDateString([], { month: "short" }),
  };
}

export function formatLongDate(ds: string): string {
  const d = new Date(`${ds}T12:00:00`);
  if (Number.isNaN(d.getTime())) return ds;
  return d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
}

export function getGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

export function statusBadgeClass(status: string): string {
  switch (status.toUpperCase()) {
    case "CONFIRMED":
    case "ACTIVE":
    case "COMPLETED":
    case "PAID":
    case "ENDED":
      return "spa-badge spa-badge-success";
    case "CANCELLED":
    case "NO_SHOW":
    case "EXPIRED":
    case "REFUNDED":
      return "spa-badge spa-badge-danger";
    case "WAITING":
    case "IN_PROGRESS":
    case "CHECKED_IN":
    case "PENDING":
    case "PARTIAL":
      return "spa-badge spa-badge-gold";
    default:
      return "spa-badge spa-badge-soft";
  }
}

export function downloadIcs(ics: string, filename: string) {
  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".ics") ? filename : `${filename}.ics`;
  a.click();
  URL.revokeObjectURL(url);
}

export function computeOnlinePointsPreview(params: {
  billTotal: number;
  pointsBalance: number;
  requestedPoints: number | null;
  program: LoyaltyProgramPublic | null;
}) {
  const { billTotal, pointsBalance, requestedPoints, program } = params;
  if (!program || !program.isEnabled || pointsBalance <= 0 || billTotal <= 0) return null;
  const maxAllowedByPercent = Math.floor((billTotal * (program.maxRedeemPercentOfBill / 100)) / program.nairaPerPoint);
  const maxRedeemable = Math.max(0, Math.min(pointsBalance, maxAllowedByPercent));
  if (maxRedeemable < program.minRedeemPoints) return null;

  let pointsUsed = requestedPoints !== null && Number.isFinite(requestedPoints) ? Math.floor(requestedPoints) : maxRedeemable;
  if (!program.allowPartialRedemption) pointsUsed = maxRedeemable;
  pointsUsed = Math.max(0, Math.min(pointsUsed, maxRedeemable));
  if (pointsUsed > 0 && pointsUsed < program.minRedeemPoints) {
    return {
      pointsUsed: 0,
      discountAmount: 0,
      remainingPayable: billTotal,
      maxRedeemable,
      belowMin: true,
    };
  }

  const discountAmount = Math.min(billTotal, Number((pointsUsed * program.nairaPerPoint).toFixed(2)));
  return {
    pointsUsed,
    discountAmount,
    remainingPayable: Math.max(0, Number((billTotal - discountAmount).toFixed(2))),
    maxRedeemable,
    belowMin: false,
  };
}

export function sanitizeZone(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw.replace(/[^a-zA-Z0-9\s\-_#/.]/g, "").trim().slice(0, 60);
}

export function getDisplaySpaName(spaName: string): string {
  return spaName.replace(/\s+Spa\s+Spa$/i, " Spa").trim();
}

export function shouldShowOrganizationEyebrow(
  organizationName: string | null | undefined,
  displaySpaName: string,
): boolean {
  const org = (organizationName || "").trim();
  if (!org) return false;
  const normalize = (value: string) =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const orgNorm = normalize(org);
  const spaNorm = normalize(displaySpaName);
  if (!orgNorm || orgNorm === spaNorm) return false;
  if (spaNorm.startsWith(orgNorm) || orgNorm.startsWith(spaNorm)) return false;
  return true;
}

