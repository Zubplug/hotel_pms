import { SPA_SERVICE_HUB_META, resolveDisplaySpaName, type SpaServiceHubKey } from "@hotel-pms/types";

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
  | "BEAUTY_MAINTENANCE"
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
  appIconUrl?: string | null;
  openingImageUrl?: string | null;
  primaryColor: string;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  operatingHours?: OperatingHoursMap | null;
  deliveryFeeConfig?: Record<string, number> | null;
  deliveryZones?: Array<{
    id: string;
    name: string;
    deliveryFee: number;
    estimatedMinutes?: number | null;
    matchKeywords: string[];
    postalCodes?: string[];
    isActive?: boolean;
    scope?: "BOTH" | "PRODUCT_SHIPPING" | "THERAPIST_DISPATCH";
    country?: string | null;
    city?: string | null;
  }>;
  onlinePaymentMode?: "PAY_ONLINE" | "PAY_AT_SPA" | "BOTH";
  operatingMode?: "IN_SPA_ONLY" | "HYBRID" | "MOBILE_ONLY";
  requireArrivalPin?: boolean;
  travelFeeMode?: "ALL_INCLUSIVE" | "FLAT" | "ZONE_BASED";
  flatCalloutFee?: number;
  visitorCountry?: string | null;
  enabledHubCategories?: SpaServiceHubKey[] | null;
  activeHubCategories?: SpaServiceHubKey[];
  hubImages?: Partial<Record<SpaServiceHubKey, string>>;
  heroImageUrl?: string | null;
};

export function isHubCategoryEnabled(
  spa: Pick<SpaInfo, "activeHubCategories">,
  key: SpaServiceHubKey,
): boolean {
  if (!spa.activeHubCategories) return true;
  return spa.activeHubCategories.includes(key);
}

export function getFirstEnabledHubPath(spa: Pick<SpaInfo, "activeHubCategories">): string | null {
  const keys = spa.activeHubCategories ?? [];
  const order: SpaServiceHubKey[] = [
    "TREATMENTS",
    "SALON",
    "BEAUTY_MAINTENANCE",
    "BARBER",
    "PRODUCTS",
    "PACKAGES",
    "CONSULTATIONS",
  ];
  for (const k of order) {
    if (keys.includes(k)) return SPA_SERVICE_HUB_META[k].path;
  }
  return null;
}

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
  qualifiedTherapistIds?: string[];
  variants?: ServiceVariant[];
  formFields?: ServiceFormField[];
  consentTemplates?: ServiceConsentTemplate[];
  addons?: ServiceAddon[];
};

export type TherapistWorkingDay = {
  dayOfWeek: number;
  startTime: string | null;
  endTime: string | null;
};

export type TherapistItem = {
  id: string;
  displayName: string;
  specialties: string[];
  bio?: string | null;
  acceptingWalkIns?: boolean;
  isConsultant?: boolean;
  consultationChannels?: string[];
  languages?: string[];
  consultantBio?: string | null;
  consultantPhotoUrl?: string | null;
  photos?: string[];
  verificationBadges?: string[];
  consultantRatingAvg?: number | null;
  consultantRatingCount?: number;
  qualifiedServiceIds?: string[];
  workingDays?: TherapistWorkingDay[];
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

export type PackageEligibleItem = {
  id: string;
  serviceId?: string | null;
  serviceName?: string | null;
  variantName?: string | null;
  durationMinutes?: number | null;
  department?: string | null;
  serviceType?: string | null;
};

export type PackageItem = {
  id: string;
  name: string;
  description?: string | null;
  packageType: string;
  totalCredits: number;
  validityDays: number;
  price: number;
  isShareable?: boolean;
  eligibleServiceName?: string | null;
  eligibleItems?: PackageEligibleItem[];
};

export type MembershipPlanItem = {
  id: string;
  name: string;
  description?: string | null;
  billingCycle: string;
  includedCreditsPerCycle: number;
  discountPercent: number;
  price: number;
  eligibleServiceTypes?: string[];
};

export type RetailProductItem = {
  id: string;
  name: string;
  brand?: string | null;
  variantLabel?: string | null;
  description?: string | null;
  categoryName?: string | null;
  sku?: string | null;
  imageUrl?: string | null;
  price: number;
  availableQty: number;
  inStock?: boolean;
  unitLabel?: string | null;
};

export type SupportTicketItem = {
  id: string;
  number: string;
  subject: string;
  status: string;
  priority: string;
  source: string;
  category: string;
  bookingNumber?: string | null;
  channelLabel?: string | null;
  preferredDate?: string | null;
  timeWindowLabel?: string | null;
  preferredSpecialistName?: string | null;
  locationName?: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string | null;
};

export type StorefrontCartLine = {
  type: "PACKAGE" | "MEMBERSHIP" | "RETAIL";
  id: string;
  name: string;
  unitPrice: number;
  quantity: number;
  maxQty?: number;
  imageUrl?: string | null;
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

export type PortalAppointmentRating = {
  id: string;
  rating: number;
  tags: string[];
  review?: string | null;
  createdAt: string;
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
  rating?: PortalAppointmentRating | null;
  consultationChannel?: string | null;
  consultationRoom?: {
    id: string;
    status: string;
    channel: string;
    scheduledStart: string;
    scheduledEnd: string;
    accessToken?: string | null;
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
      currentTierMinPoints?: number;
      nextTierMinPoints?: number | null;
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
    memberSince?: string | null;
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
  salon: "/spa-portal/cat-salon.jpg",
  beautyMaintenance: "/spa-portal/cat-beauty-maintenance.jpg",
  products: "/spa-portal/cat-products.jpg",
  consultation: "/spa-portal/cat-consultation.jpg",
  barber: "/spa-portal/cat-barber.jpg",
  packages: "/spa-portal/cat-packages.jpg",
  bannerTreatments: "/spa-portal/banner-treatments.jpg",
  bannerSalon: "/spa-portal/banner-salon.jpg",
  bannerBeautyMaintenance: "/spa-portal/banner-beauty-maintenance.jpg",
  bannerBarber: "/spa-portal/banner-barber.jpg",
  bannerVip: "/spa-portal/banner-vip.jpg",
} as const;

export function spaPortalHref(
  slug: string,
  subpath = "",
  params?: Record<string, string | null | undefined>,
): string {
  const cleanSub = subpath
    ? subpath.startsWith("/")
      ? subpath
      : `/${subpath}`
    : "";
  const base = `/spa-book/${encodeURIComponent(slug)}${cleanSub}`;
  if (!params) return base;
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== null && v !== undefined && v !== "") qs.set(k, v);
  }
  const str = qs.toString();
  return str ? `${base}?${str}` : base;
}

export function getQualifiedSpecialists(
  service: Pick<ServiceItem, "id" | "qualifiedTherapistIds">,
  therapists: TherapistItem[],
): TherapistItem[] {
  const ids = service.qualifiedTherapistIds ?? [];
  if (ids.length === 0) {
    // When a service has no explicit restriction, any active specialist qualified for
    // no specific subset (or all active specialists) can serve it.
    return therapists.filter(
      (t) =>
        !t.qualifiedServiceIds ||
        t.qualifiedServiceIds.length === 0 ||
        t.qualifiedServiceIds.includes(service.id),
    );
  }
  const set = new Set(ids);
  return therapists.filter((t) => set.has(t.id));
}

export type BeautyMaintenancePillar = "MANI_PEDI" | "NAIL_FIXING" | "LASH_BROW";

const BEAUTY_MAINT_LASH_BROW_RE =
  /\b(lash|lashes|eyelash|eyelashes|brow|brows|eyebrow|eyebrows|microblad\w*|brow\s*tint\w*|lash\s*tint\w*|brow\s*lamination|lash\s*lift)\b/i;
const BEAUTY_MAINT_NAIL_FIX_RE =
  /\b(fix(?:ing)?\s+(?:of\s+)?nails?|nail\s+fix\w*|nail\s+repair\w*|nail\s+ext\w*|nail\s+art|nail\s+design\w*|acrylics?|builder\s+gel|biab|poly\s*gel|gel\s*[- ]?x|soft\s*gel|hard\s*gel|soak\s*[- ]?off|infill|refill\s+nails?|french\s+tip\w*|nail\s+overlay\w*|dip\s+powder|chrome\s+nails?|press\s*[- ]?on)\b/i;
const BEAUTY_MAINT_MANI_PEDI_RE =
  /\b(pedicure|pedi|manicure|mani|mani\s*[-&/]\s*pedi|cuticle\s+care|callus|foot\s+spa|hand\s+spa|gel\s+polish|shellac)\b/i;

export function isBarberService(service: Pick<ServiceItem, "department" | "serviceType" | "treatmentType">): boolean {
  const dept = (service.department || "").toUpperCase();
  const type = (service.serviceType || service.treatmentType || "").toUpperCase();
  return dept === "BARBER" || type === "BARBER";
}

export function isBeautyMaintenanceService(
  service: Pick<ServiceItem, "department" | "serviceType" | "treatmentType" | "name" | "categoryName" | "description">,
): boolean {
  if (isBarberService(service)) return false;
  const dept = (service.department || "").toUpperCase();
  const type = (service.serviceType || service.treatmentType || "").toUpperCase();
  if (dept === "NAILS" || type === "NAIL" || type === "LASH_BROW") return true;

  const hay = `${service.name || ""} ${service.categoryName || ""} ${service.description || ""}`;
  return (
    BEAUTY_MAINT_LASH_BROW_RE.test(hay) ||
    BEAUTY_MAINT_NAIL_FIX_RE.test(hay) ||
    BEAUTY_MAINT_MANI_PEDI_RE.test(hay) ||
    /\b(beauty\s*(?:&|and)\s*maintenance|nail\s+studio|nail\s+care|nails)\b/i.test(`${service.categoryName || ""} ${service.name || ""}`)
  );
}

export function classifyBeautyMaintenanceService(
  service: Pick<ServiceItem, "department" | "serviceType" | "treatmentType" | "name" | "categoryName" | "description">,
): BeautyMaintenancePillar {
  const type = (service.serviceType || service.treatmentType || "").toUpperCase();
  const hay = `${service.name || ""} ${service.categoryName || ""} ${service.description || ""}`;

  if (type === "LASH_BROW" || BEAUTY_MAINT_LASH_BROW_RE.test(hay)) {
    return "LASH_BROW";
  }
  if (BEAUTY_MAINT_NAIL_FIX_RE.test(hay)) {
    return "NAIL_FIXING";
  }
  return "MANI_PEDI";
}

export function getServiceFallbackImage(
  service: Pick<ServiceItem, "department" | "serviceType" | "treatmentType" | "isConsultation" | "name" | "categoryName" | "description">,
): string {
  if (service.isConsultation) return SPA_ASSETS.consultation;
  const dept = (service.department || "").toUpperCase();
  const type = (service.serviceType || "").toUpperCase();
  if (dept === "BARBER" || type === "BARBER") return SPA_ASSETS.barber;
  if (isBeautyMaintenanceService(service)) return SPA_ASSETS.beautyMaintenance;
  if (
    ["SALON", "BEAUTY", "MAKEUP"].includes(dept) ||
    ["HAIR", "WAXING", "MAKEUP", "AESTHETIC"].includes(type)
  ) {
    return SPA_ASSETS.salon;
  }
  return SPA_ASSETS.treatments;
}

export function isSalonBeautyService(
  service: Pick<ServiceItem, "department" | "serviceType" | "treatmentType" | "name" | "categoryName" | "description">,
): boolean {
  if (isBarberService(service) || isBeautyMaintenanceService(service)) return false;
  const dept = (service.department || "").toUpperCase();
  const type = (service.serviceType || service.treatmentType || "").toUpperCase();
  return (
    ["SALON", "BEAUTY", "MAKEUP"].includes(dept) ||
    ["HAIR", "WAXING", "MAKEUP", "AESTHETIC"].includes(type)
  );
}

export function isSpaTreatmentService(service: ServiceItem): boolean {
  return (
    !service.isConsultation &&
    !isBarberService(service) &&
    !isBeautyMaintenanceService(service) &&
    !isSalonBeautyService(service)
  );
}

export function formatWorkingDaysSummary(days?: TherapistWorkingDay[]): string | null {
  if (!days || days.length === 0) return null;
  const labels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const sorted = Array.from(new Set(days.map((d) => d.dayOfWeek))).sort((a, b) => a - b);
  if (sorted.length === 7) return "Available daily";
  return sorted.map((d) => labels[d] ?? "").filter(Boolean).join(" · ");
}

export function formatWorkingHoursSummary(days?: TherapistWorkingDay[]): string | null {
  if (!days || days.length === 0) return null;
  const first = days.find((d) => d.startTime && d.endTime);
  if (!first?.startTime || !first?.endTime) return null;
  return `${first.startTime} – ${first.endTime}`;
}

export function getTherapistInitials(displayName: string): string {
  return (
    displayName
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((p) => p[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "SP"
  );
}

/**
 * Extracts a concise real experience badge when an admin mentions years of experience
 * in the therapist's bio or consultantBio (e.g. "8 years experience" -> "8 yrs exp").
 * Never fabricates experience when none is provided.
 */
export function extractTherapistExperience(
  t: Pick<TherapistItem, "bio" | "consultantBio">,
): string | null {
  const text = `${t.bio || ""} ${t.consultantBio || ""}`.trim();
  if (!text) return null;
  const m = text.match(/(\d{1,2})\s*(\+)?\s*(?:years?|yrs?)\b/i);
  if (!m) return null;
  return `${m[1]}${m[2] ?? ""} yrs exp`;
}

export function getTherapistSummary(
  t: Pick<TherapistItem, "bio" | "consultantBio" | "specialties" | "isConsultant">,
  preferConsultant = false,
): string | null {
  const primary = preferConsultant ? t.consultantBio || t.bio : t.bio || t.consultantBio;
  const trimmed = primary?.trim();
  if (trimmed) return trimmed;
  if (t.specialties && t.specialties.length > 0) return t.specialties.join(" · ");
  return null;
}

export function getTherapistQualifiedServices(
  t: Pick<TherapistItem, "id" | "qualifiedServiceIds">,
  services: ServiceItem[],
): ServiceItem[] {
  const ids = t.qualifiedServiceIds ?? [];
  if (ids.length > 0) {
    const set = new Set(ids);
    return services.filter((s) => set.has(s.id));
  }
  return services.filter((s) => {
    const svcIds = s.qualifiedTherapistIds ?? [];
    return svcIds.length === 0 || svcIds.includes(t.id);
  });
}

export type TherapistRateInfo = {
  min: number;
  max: number;
  label: string;
  isFree: boolean;
};

/**
 * Computes a therapist's real rate range from active services in the catalog.
 * Returns null when no applicable services exist (never invents placeholder rates).
 */
export function getTherapistRateInfo(
  t: Pick<TherapistItem, "id" | "qualifiedServiceIds">,
  services: ServiceItem[],
  opts?: { consultationsOnly?: boolean; fallbackAllServices?: boolean },
): TherapistRateInfo | null {
  const pool = opts?.consultationsOnly
    ? services.filter((s) => Boolean(s.isConsultation))
    : services;
  let matched = getTherapistQualifiedServices(t, pool);
  if (matched.length === 0 && opts?.fallbackAllServices !== false) {
    matched = pool;
  }
  const prices = matched
    .map((s) => Number(s.price))
    .filter((n) => Number.isFinite(n) && n >= 0);
  if (prices.length === 0) return null;
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  if (max === 0) {
    return { min: 0, max: 0, label: "Complimentary", isFree: true };
  }
  if (min === 0) {
    return { min, max, label: `From Free · up to ${fmtNaira(max)}`, isFree: false };
  }
  if (min === max) {
    return { min, max, label: fmtNaira(min), isFree: false };
  }
  return { min, max, label: `From ${fmtNaira(min)}`, isFree: false };
}

export function formatConsultChannelLabel(channel: string): string {
  const upper = (channel || "").toUpperCase();
  if (upper === "VIDEO") return "Video";
  if (upper === "VOICE") return "Voice";
  if (upper === "CHAT") return "Chat";
  if (upper === "IN_PERSON") return "In-Person";
  return channel;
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

export function getDisplaySpaName(spaName: string, propertyName?: string | null): string {
  return resolveDisplaySpaName(spaName, propertyName);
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

