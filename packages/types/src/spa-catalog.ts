import { z } from 'zod';

/**
 * Shared Spa, Salon, Barber, Nails and Beauty catalogue definitions.
 * Web, API and website must import these lists instead of hardcoding local copies.
 */

export const SPA_DEPARTMENTS = [
  'SPA',
  'SALON',
  'BARBER',
  'NAILS',
  'BEAUTY',
  'MAKEUP',
  'WELLNESS',
] as const;

export type SpaDepartment = (typeof SPA_DEPARTMENTS)[number];

export const SPA_DEPARTMENT_LABELS: Record<SpaDepartment, string> = {
  SPA: 'Spa',
  SALON: 'Salon',
  BARBER: 'Barber',
  NAILS: 'Nails',
  BEAUTY: 'Beauty',
  MAKEUP: 'Makeup',
  WELLNESS: 'Wellness',
};

export const SPA_SERVICE_TYPES = [
  // Existing Spa values. Keep these codes so old rows and clients stay valid.
  'MASSAGE',
  'FACIAL',
  'BODY_TREATMENT',
  'SCRUB',
  'AROMATHERAPY',
  'HYDROTHERAPY',
  'OTHER',
  // Salon, barber, nails and beauty values.
  'HAIR',
  'BARBER',
  'NAIL',
  'WAXING',
  'MAKEUP',
  'LASH_BROW',
  'AESTHETIC',
  'WELLNESS',
] as const;

export type SpaServiceType = (typeof SPA_SERVICE_TYPES)[number];

export const SPA_SERVICE_TYPE_LABELS: Record<SpaServiceType, string> = {
  MASSAGE: 'Massage',
  FACIAL: 'Facial',
  BODY_TREATMENT: 'Body Treatment',
  SCRUB: 'Scrub',
  AROMATHERAPY: 'Aromatherapy',
  HYDROTHERAPY: 'Hydrotherapy',
  OTHER: 'Other',
  HAIR: 'Hair',
  BARBER: 'Barber',
  NAIL: 'Nails',
  WAXING: 'Waxing',
  MAKEUP: 'Makeup',
  LASH_BROW: 'Lash & Brow',
  AESTHETIC: 'Aesthetic',
  WELLNESS: 'Wellness',
};

/** Default department for each service type. Used when old rows have no department. */
export const SPA_SERVICE_TYPE_DEFAULT_DEPARTMENT: Record<SpaServiceType, SpaDepartment> = {
  MASSAGE: 'SPA',
  FACIAL: 'SPA',
  BODY_TREATMENT: 'SPA',
  SCRUB: 'SPA',
  AROMATHERAPY: 'SPA',
  HYDROTHERAPY: 'SPA',
  OTHER: 'SPA',
  HAIR: 'SALON',
  BARBER: 'BARBER',
  NAIL: 'NAILS',
  WAXING: 'BEAUTY',
  MAKEUP: 'MAKEUP',
  LASH_BROW: 'BEAUTY',
  AESTHETIC: 'BEAUTY',
  WELLNESS: 'WELLNESS',
};

export const SPA_ROOM_TYPES = ['SINGLE', 'COUPLES', 'SUITE', 'STEAM_SAUNA', 'HYDRO'] as const;

export type SpaRoomType = (typeof SPA_ROOM_TYPES)[number];

export const SPA_ROOM_TYPE_LABELS: Record<SpaRoomType, string> = {
  SINGLE: 'Single Room',
  COUPLES: 'Couples Suite',
  SUITE: 'VIP Suite',
  STEAM_SAUNA: 'Steam / Sauna',
  HYDRO: 'Hydrotherapy',
};

export const SPA_RESOURCE_KINDS = [
  'TREATMENT_ROOM',
  'HAIR_CHAIR',
  'BARBER_CHAIR',
  'NAIL_STATION',
  'LASH_BED',
  'MAKEUP_STATION',
  'WAX_ROOM',
  'HYDRO',
  'SAUNA',
  'EQUIPMENT',
  'OTHER',
] as const;

export type SpaResourceKind = (typeof SPA_RESOURCE_KINDS)[number];

export const SPA_RESOURCE_KIND_LABELS: Record<SpaResourceKind, string> = {
  TREATMENT_ROOM: 'Treatment Room',
  HAIR_CHAIR: 'Hair Chair',
  BARBER_CHAIR: 'Barber Chair',
  NAIL_STATION: 'Nail Station',
  LASH_BED: 'Lash Bed',
  MAKEUP_STATION: 'Makeup Station',
  WAX_ROOM: 'Wax Room',
  HYDRO: 'Hydrotherapy',
  SAUNA: 'Sauna / Steam',
  EQUIPMENT: 'Equipment',
  OTHER: 'Other',
};

/** Legacy SpaRoom.roomType used when a resource maps to an existing room. */
export const SPA_RESOURCE_KIND_LEGACY_ROOM_TYPE: Partial<Record<SpaResourceKind, SpaRoomType>> = {
  TREATMENT_ROOM: 'SINGLE',
  WAX_ROOM: 'SINGLE',
  HYDRO: 'HYDRO',
  SAUNA: 'STEAM_SAUNA',
};

export const SPA_RESOURCE_STATUSES = ['AVAILABLE', 'OCCUPIED', 'CLEANING', 'MAINTENANCE'] as const;

export type SpaResourceStatus = (typeof SPA_RESOURCE_STATUSES)[number];

export const SPA_SERVICE_FORM_FIELD_TYPES = [
  'TEXT',
  'TEXTAREA',
  'SELECT',
  'CHECKBOX',
  'DATE',
  'NUMBER',
] as const;

export type SpaServiceFormFieldType = (typeof SPA_SERVICE_FORM_FIELD_TYPES)[number];

export const SPA_APPOINTMENT_STEP_STATUSES = ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'SKIPPED'] as const;

export type SpaAppointmentStepStatus = (typeof SPA_APPOINTMENT_STEP_STATUSES)[number];

// Zod schemas for API validation.
export const spaDepartmentSchema = z.enum(SPA_DEPARTMENTS);
export const spaServiceTypeSchema = z.enum(SPA_SERVICE_TYPES);
export const spaRoomTypeSchema = z.enum(SPA_ROOM_TYPES);
export const spaResourceKindSchema = z.enum(SPA_RESOURCE_KINDS);
export const spaResourceStatusSchema = z.enum(SPA_RESOURCE_STATUSES);
export const spaServiceFormFieldTypeSchema = z.enum(SPA_SERVICE_FORM_FIELD_TYPES);

export function isSpaServiceType(value: unknown): value is SpaServiceType {
  return typeof value === 'string' && (SPA_SERVICE_TYPES as readonly string[]).includes(value);
}

export function isSpaDepartment(value: unknown): value is SpaDepartment {
  return typeof value === 'string' && (SPA_DEPARTMENTS as readonly string[]).includes(value);
}

export function isSpaResourceKind(value: unknown): value is SpaResourceKind {
  return typeof value === 'string' && (SPA_RESOURCE_KINDS as readonly string[]).includes(value);
}

/** Resolve a department from an explicit value, a service type, or a legacy treatment type. */
export function resolveSpaDepartment(params: {
  department?: string | null;
  serviceType?: string | null;
  treatmentType?: string | null;
}): SpaDepartment {
  if (isSpaDepartment(params.department)) return params.department;
  const type = params.serviceType || params.treatmentType;
  if (isSpaServiceType(type)) return SPA_SERVICE_TYPE_DEFAULT_DEPARTMENT[type] || 'SPA';
  return 'SPA';
}

/**
 * Normalize old treatment types into the new service type list.
 * Old codes are already valid service types, so they return unchanged.
 */
export function normalizeSpaServiceType(params: {
  serviceType?: string | null;
  treatmentType?: string | null;
}): SpaServiceType {
  if (isSpaServiceType(params.serviceType)) return params.serviceType;
  if (isSpaServiceType(params.treatmentType)) return params.treatmentType;
  return 'OTHER';
}

export type SpaPricingVariant = {
  id?: string;
  name?: string;
  price: number | string;
  durationMinutes: number;
  bufferMinutes?: number | null;
  isDefault?: boolean;
};

export type SpaPricingAddon = {
  id?: string;
  name?: string;
  price: number | string;
  durationMinutes?: number | null;
  bufferMinutes?: number | null;
};

/**
 * Shared client and server pricing rule for one service line.
 * Variant replaces the base price and duration. Each add-on adds price, duration and buffer.
 */
export function resolveSpaVariantUnitPrice(
  basePrice: number | string | null | undefined,
  variantPrice: number | string | null | undefined,
): number {
  const servicePrice = Number(basePrice ?? 0);
  const optionPrice = variantPrice == null ? NaN : Number(variantPrice);
  if (Number.isFinite(optionPrice) && optionPrice > 0) return optionPrice;
  return Number.isFinite(servicePrice) ? servicePrice : 0;
}

export function computeSpaServiceSelectionPricing(params: {
  basePrice: number | string;
  baseDurationMinutes: number;
  baseBufferMinutes?: number | null;
  variant?: SpaPricingVariant | null;
  addons?: SpaPricingAddon[] | null;
}) {
  const basePrice = resolveSpaVariantUnitPrice(params.basePrice, params.variant?.price);
  const baseDuration = Number(params.variant?.durationMinutes ?? params.baseDurationMinutes ?? 0);
  const baseBuffer = Number(params.variant?.bufferMinutes ?? params.baseBufferMinutes ?? 0);
  const addons = params.addons ?? [];

  const addonsTotal = addons.reduce((sum, addon) => sum + Number(addon.price ?? 0), 0);
  const addonDuration = addons.reduce((sum, addon) => sum + Number(addon.durationMinutes ?? 0), 0);
  const addonBuffer = addons.reduce((sum, addon) => sum + Number(addon.bufferMinutes ?? 0), 0);

  return {
    basePrice: Math.round((basePrice + Number.EPSILON) * 100) / 100,
    addonsTotal: Math.round((addonsTotal + Number.EPSILON) * 100) / 100,
    unitPrice: Math.round((basePrice + addonsTotal + Number.EPSILON) * 100) / 100,
    durationMinutes: baseDuration + addonDuration,
    bufferMinutes: baseBuffer + addonBuffer,
    addonCount: addons.length,
  };
}

export type SpaRequirementLike = {
  resourceKind: string;
  resourceId?: string | null;
  variantId?: string | null;
  addonId?: string | null;
  quantity?: number;
  allowFallback?: boolean;
};

/**
 * Picks the resource requirements that apply to one booking selection.
 * Add-on rows apply when the add-on is selected. Variant rows replace base service rows for the same kind.
 */
export function selectSpaResourceRequirements<T extends SpaRequirementLike>(
  requirements: T[] | null | undefined,
  params: { variantId?: string | null; addonIds?: string[] | null },
): T[] {
  if (!requirements || requirements.length === 0) return [];
  const addonIds = new Set(params.addonIds ?? []);
  const variantId = params.variantId ?? null;
  const active = requirements.filter((req) => {
    if (req.addonId) return addonIds.has(req.addonId);
    return req.variantId == null || req.variantId === variantId;
  });
  const byKind = new Map<string, T[]>();
  for (const req of active) {
    const list = byKind.get(req.resourceKind) ?? [];
    list.push(req);
    byKind.set(req.resourceKind, list);
  }
  const selected: T[] = [];
  for (const list of byKind.values()) {
    const variantRows = variantId ? list.filter((req) => req.variantId === variantId) : [];
    if (variantRows.length > 0) {
      selected.push(...variantRows);
    } else {
      selected.push(...list.filter((req) => !req.variantId));
    }
  }
  return selected;
}

export type SpaStepTemplateLike = {
  id?: string;
  sequence?: number | null;
  name: string;
  durationMinutes: number;
  requiresTherapist?: boolean | null;
  holdsTherapist?: boolean | null;
  holdsResource?: boolean | null;
  resourceKind?: string | null;
  isActive?: boolean | null;
  variantId?: string | null;
};

export type SpaStepTimelineEntry = {
  sequence: number;
  name: string;
  durationMinutes: number;
  scheduledStart: string;
  scheduledEnd: string;
  requiresTherapist: boolean;
  holdsTherapist: boolean;
  holdsResource: boolean;
  resourceKind: string | null;
};

/**
 * Picks active step templates for a booking selection. Variant-specific steps replace base service steps.
 */
export function selectSpaStepsForSelection<T extends SpaStepTemplateLike>(
  steps: T[] | null | undefined,
  params: { variantId?: string | null },
): T[] {
  const active = (steps ?? []).filter((step) => step.isActive !== false);
  const variantId = params.variantId ?? null;
  const variantSteps = variantId ? active.filter((step) => step.variantId === variantId) : [];
  const selected = variantSteps.length > 0 ? variantSteps : active.filter((step) => !step.variantId);
  return [...selected].sort((a, b) => Number(a.sequence ?? 0) - Number(b.sequence ?? 0));
}

/**
 * Builds the processing timeline for one appointment item.
 * If the service has no active steps, returns one step that matches the old single-step behavior.
 */
export function buildSpaStepTimeline(params: {
  steps: SpaStepTemplateLike[] | null | undefined;
  variantId?: string | null;
  start: Date | string | number;
  fallbackName: string;
  fallbackDurationMinutes: number;
}): SpaStepTimelineEntry[] {
  const startMs = new Date(params.start).getTime();
  const selected = selectSpaStepsForSelection(params.steps, { variantId: params.variantId ?? null })
    .filter((step) => Number(step.durationMinutes) > 0);
  if (selected.length === 0) {
    const duration = Math.max(1, Number(params.fallbackDurationMinutes || 0));
    return [
      {
        sequence: 1,
        name: params.fallbackName,
        durationMinutes: duration,
        scheduledStart: new Date(startMs).toISOString(),
        scheduledEnd: new Date(startMs + duration * 60_000).toISOString(),
        requiresTherapist: true,
        holdsTherapist: true,
        holdsResource: true,
        resourceKind: null,
      },
    ];
  }
  let cursor = startMs;
  return selected.map((step, index) => {
    const duration = Math.max(1, Number(step.durationMinutes || 0));
    const stepStart = cursor;
    const stepEnd = stepStart + duration * 60_000;
    cursor = stepEnd;
    return {
      sequence: Number(step.sequence ?? index + 1),
      name: step.name,
      durationMinutes: duration,
      scheduledStart: new Date(stepStart).toISOString(),
      scheduledEnd: new Date(stepEnd).toISOString(),
      requiresTherapist: step.requiresTherapist !== false,
      holdsTherapist: step.holdsTherapist !== false,
      holdsResource: step.holdsResource !== false,
      resourceKind: step.resourceKind ?? null,
    };
  });
}

export function spaStepTotalDurationMinutes(
  steps: SpaStepTemplateLike[] | null | undefined,
  params: { variantId?: string | null },
): number {
  return selectSpaStepsForSelection(steps, params).reduce(
    (sum, step) => sum + Math.max(0, Number(step.durationMinutes || 0)),
    0,
  );
}

export type SpaFormFieldLike = {
  id?: string;
  fieldKey: string;
  label: string;
  fieldType?: string | null;
  options?: unknown;
  required?: boolean | null;
  isSafety?: boolean | null;
  sortOrder?: number | null;
  isActive?: boolean | null;
  variantId?: string | null;
};

export type SpaConsentTemplateLike = {
  id?: string;
  title: string;
  body: string;
  version?: string | null;
  requiresSignature?: boolean | null;
  isActive?: boolean | null;
  variantId?: string | null;
};

export type SpaIntakeAnswerLike = { fieldKey: string; value?: string | null };
export type SpaConsentSignatureLike = { templateId?: string | null; title?: string | null; signedName?: string | null };

function selectActiveByVariant<T extends { variantId?: string | null; isActive?: boolean | null }>(
  rows: T[] | null | undefined,
  variantId?: string | null,
): T[] {
  const active = (rows ?? []).filter((row) => row.isActive !== false);
  if (variantId) {
    const variantRows = active.filter((row) => row.variantId === variantId);
    if (variantRows.length > 0) return variantRows;
  }
  return active.filter((row) => !row.variantId);
}

/** Active intake fields for the selection. Variant-specific fields replace base fields. */
export function selectSpaFormFieldsForVariant<T extends SpaFormFieldLike>(
  fields: T[] | null | undefined,
  variantId?: string | null,
): T[] {
  return selectActiveByVariant(fields, variantId).sort(
    (a, b) => Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0),
  );
}

/** Active consent templates for the selection. Variant-specific templates replace base templates. */
export function selectSpaConsentTemplatesForVariant<T extends SpaConsentTemplateLike>(
  templates: T[] | null | undefined,
  variantId?: string | null,
): T[] {
  return selectActiveByVariant(templates, variantId);
}

export function validateSpaIntakeAndConsents(params: {
  fields: SpaFormFieldLike[] | null | undefined;
  consentTemplates?: SpaConsentTemplateLike[] | null;
  intakes: SpaIntakeAnswerLike[] | null | undefined;
  consents?: SpaConsentSignatureLike[] | null;
}): string[] {
  const errors: string[] = [];
  const answers = new Map<string, string>();
  for (const answer of params.intakes ?? []) {
    const key = (answer.fieldKey || '').trim();
    if (!key) continue;
    const value = String(answer.value ?? '').trim();
    if (value) answers.set(key, value);
  }
  for (const field of params.fields ?? []) {
    if (!field.required) continue;
    const value = answers.get(field.fieldKey) ?? '';
    if (!value) {
      errors.push(`${field.label} is required`);
      continue;
    }
    if ((field.fieldType || '').toUpperCase() === 'CHECKBOX' && !['true', 'on', 'yes', '1'].includes(value.toLowerCase())) {
      errors.push(`${field.label} must be checked`);
    }
  }
  for (const template of params.consentTemplates ?? []) {
    if (template.requiresSignature === false) continue;
    const signed = (params.consents ?? []).some((consent) => {
      const match = template.id
        ? consent.templateId === template.id
        : (consent.title || '') === template.title;
      return match && Boolean((consent.signedName ?? '').trim());
    });
    if (!signed) {
      errors.push(`Consent "${template.title}" needs a signed name`);
    }
  }
  return errors;
}

export type SpaPatchTestStatus = 'NOT_REQUIRED' | 'OK' | 'MISSING' | 'TOO_RECENT';

export function checkSpaPatchTestWarning(params: {
  patchTestRequiredHours?: number | null;
  patchTestDate?: string | Date | null;
  now?: string | Date;
}): { required: boolean; status: SpaPatchTestStatus; message: string | null } {
  const hours = Number(params.patchTestRequiredHours || 0);
  if (!Number.isFinite(hours) || hours <= 0) {
    return { required: false, status: 'NOT_REQUIRED', message: null };
  }
  const rawDate = params.patchTestDate;
  const parsed = rawDate ? new Date(rawDate) : null;
  if (!parsed || Number.isNaN(parsed.getTime())) {
    return {
      required: true,
      status: 'MISSING',
      message: `Patch test is required at least ${hours} hours before this treatment. No patch test date is recorded.`,
    };
  }
  const now = params.now ? new Date(params.now) : new Date();
  const diffHours = (now.getTime() - parsed.getTime()) / 3_600_000;
  if (!Number.isFinite(diffHours) || diffHours < hours) {
    return {
      required: true,
      status: 'TOO_RECENT',
      message: `Patch test must be done at least ${hours} hours before this treatment.`,
    };
  }
  return { required: true, status: 'OK', message: null };
}

export const SPA_CATALOG = {
  departments: SPA_DEPARTMENTS.map((code) => ({ code, label: SPA_DEPARTMENT_LABELS[code] })),
  serviceTypes: SPA_SERVICE_TYPES.map((code) => ({
    code,
    label: SPA_SERVICE_TYPE_LABELS[code],
    defaultDepartment: SPA_SERVICE_TYPE_DEFAULT_DEPARTMENT[code],
  })),
  roomTypes: SPA_ROOM_TYPES.map((code) => ({ code, label: SPA_ROOM_TYPE_LABELS[code] })),
  resourceKinds: SPA_RESOURCE_KINDS.map((code) => ({ code, label: SPA_RESOURCE_KIND_LABELS[code] })),
  resourceStatuses: [...SPA_RESOURCE_STATUSES],
} as const;

export const SPA_SERVICE_HUB_KEYS = [
  'TREATMENTS',
  'PRODUCTS',
  'CONSULTATIONS',
  'SALON',
  'BEAUTY_MAINTENANCE',
  'BARBER',
  'PACKAGES',
] as const;

export type SpaServiceHubKey = (typeof SPA_SERVICE_HUB_KEYS)[number];

export const spaServiceHubKeySchema = z.enum(SPA_SERVICE_HUB_KEYS);

export const SPA_SERVICE_HUB_META: Record<
  SpaServiceHubKey,
  { label: string; shortLabel: string; description: string; path: string }
> = {
  TREATMENTS: {
    label: 'Spa Treatments',
    shortLabel: 'Treatments',
    description: 'Massages, facials, scrubs & wellness rituals',
    path: '/treatments',
  },
  PRODUCTS: {
    label: 'Products',
    shortLabel: 'Products',
    description: 'Skincare, beauty & curated retail essentials',
    path: '/products',
  },
  CONSULTATIONS: {
    label: 'Consultation',
    shortLabel: 'Consult',
    description: 'Virtual video, chat or in-person specialists',
    path: '/consultations',
  },
  SALON: {
    label: 'Salon & Beauty',
    shortLabel: 'Salon',
    description: 'Hair styling, treatments, makeup & beauty care',
    path: '/salon',
  },
  BEAUTY_MAINTENANCE: {
    label: 'Beauty & Maintenance',
    shortLabel: 'Beauty',
    description: 'Pedicure, manicure, nail fixing, lashes & brow tinting',
    path: '/beauty-maintenance',
  },
  BARBER: {
    label: 'Barber Services',
    shortLabel: 'Barber',
    description: 'Precision cuts, grooming & beard sculpting',
    path: '/barber',
  },
  PACKAGES: {
    label: 'Packages & VIP',
    shortLabel: 'VIP',
    description: 'Bundles, memberships & special offers',
    path: '/packages',
  },
};

export const SPA_DELIVERY_FEE_KEYS = ['IN_SPA', 'HOTEL_ROOM', 'HOME_SERVICE', 'OFFICE_SERVICE', 'PRODUCT_DELIVERY'] as const;

/**
 * Extracts explicit admin-configured Service Hub categories from SpaLocation.deliveryFeeConfig.
 * Returns null when unconfigured (meaning "Auto" mode: show only categories with active items).
 */
export function extractEnabledHubCategories(config: unknown): SpaServiceHubKey[] | null {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return null;
  const raw = (config as Record<string, unknown>).enabledHubCategories;
  if (!Array.isArray(raw)) return null;
  const validSet = new Set<string>(SPA_SERVICE_HUB_KEYS);
  const seen = new Set<SpaServiceHubKey>();
  for (const item of raw) {
    if (typeof item === 'string') {
      const normalized = item.trim().toUpperCase();
      if (validSet.has(normalized)) seen.add(normalized as SpaServiceHubKey);
    }
  }
  return Array.from(seen);
}

/** Extracts strictly numeric delivery surcharge entries without non-numeric metadata keys. */
export function extractDeliveryFeeNumbers(config: unknown): Record<string, number> {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return {};
  const src = config as Record<string, unknown>;
  const out: Record<string, number> = {};
  for (const key of SPA_DELIVERY_FEE_KEYS) {
    const val = src[key];
    if (val !== undefined && val !== null && Number.isFinite(Number(val))) {
      out[key] = Math.max(0, Number(val));
    }
  }
  return out;
}

export const spaDeliveryZoneSchema = z.object({
  id: z.string().trim().min(1).max(64),
  name: z.string().trim().min(2).max(100),
  deliveryFee: z.coerce.number().min(0),
  estimatedMinutes: z.coerce.number().int().min(5).max(1440).nullable().optional(),
  travelBufferMinutes: z.coerce.number().int().min(0).max(240).nullable().optional(),
  matchKeywords: z.array(z.string().trim().min(2).max(80)).max(30).default([]),
  postalCodes: z.array(z.string().trim().min(2).max(24)).max(20).optional().default([]),
  isActive: z.boolean().optional().default(true),
});

export type SpaDeliveryZone = z.infer<typeof spaDeliveryZoneSchema>;

/** Extracts active/configured location-based delivery zones stored in SpaLocation.deliveryFeeConfig. */
export function extractSpaDeliveryZones(config: unknown): SpaDeliveryZone[] {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return [];
  const raw = (config as Record<string, unknown>).deliveryZones;
  if (!Array.isArray(raw)) return [];
  const out: SpaDeliveryZone[] = [];
  for (const item of raw) {
    const parsed = spaDeliveryZoneSchema.safeParse(item);
    if (parsed.success) {
      out.push(parsed.data);
    }
  }
  return out;
}

/**
 * Matches a customer delivery address against configured Spa delivery zones using
 * the same deterministic postal-code / keyword matching as online food ordering.
 */
export function matchSpaDeliveryZone(
  zones: SpaDeliveryZone[],
  address: string,
  selectedZoneId?: string | null,
): { zone: SpaDeliveryZone | null; matches: SpaDeliveryZone[]; autoMatched: boolean } {
  const activeZones = zones.filter((z) => z.isActive !== false);
  const normalizedAddress = address.trim().toLowerCase();
  const matches = normalizedAddress
    ? activeZones.filter((candidate) => {
        const keywordHit = (candidate.matchKeywords ?? []).some((kw) => {
          const clean = kw.trim().toLowerCase();
          return clean.length > 0 && normalizedAddress.includes(clean);
        });
        const postalHit = (candidate.postalCodes ?? []).some((code) => {
          const clean = code.trim().toLowerCase();
          return clean.length > 0 && normalizedAddress.includes(clean);
        });
        return keywordHit || postalHit;
      })
    : [];

  if (selectedZoneId) {
    const picked = activeZones.find((z) => z.id === selectedZoneId) ?? null;
    if (picked) {
      return { zone: picked, matches, autoMatched: false };
    }
  }
  if (matches.length === 1) {
    return { zone: matches[0], matches, autoMatched: true };
  }
  return { zone: null, matches, autoMatched: false };
}

export const SPA_ONLINE_PAYMENT_MODES = ['PAY_ONLINE', 'PAY_AT_SPA', 'BOTH'] as const;
export const spaOnlinePaymentModeSchema = z.enum(SPA_ONLINE_PAYMENT_MODES);
export type SpaOnlinePaymentMode = z.infer<typeof spaOnlinePaymentModeSchema>;

/** Extracts admin-configured online checkout payment policy from SpaLocation.deliveryFeeConfig (default: PAY_ONLINE). */
export function extractSpaOnlinePaymentMode(config: unknown): SpaOnlinePaymentMode {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return 'PAY_ONLINE';
  const raw = (config as Record<string, unknown>).onlinePaymentMode;
  const parsed = spaOnlinePaymentModeSchema.safeParse(raw);
  return parsed.success ? parsed.data : 'PAY_ONLINE';
}

export const SPA_OPERATING_MODES = ['IN_SPA_ONLY', 'HYBRID', 'MOBILE_ONLY'] as const;
export const spaOperatingModeSchema = z.enum(SPA_OPERATING_MODES);
export type SpaOperatingModeType = z.infer<typeof spaOperatingModeSchema>;

export const DEFAULT_MOBILE_TRAVEL_BUFFER_MINUTES = 45;

export const SPA_MOBILE_COVERAGE_MODES = ['ZONES', 'NATIONWIDE', 'INTERNATIONAL'] as const;
export const spaMobileCoverageModeSchema = z.enum(SPA_MOBILE_COVERAGE_MODES);
export type SpaMobileCoverageMode = z.infer<typeof spaMobileCoverageModeSchema>;

export const SPA_MOBILE_TRAVEL_FEE_MODES = ['ALL_INCLUSIVE', 'FLAT', 'ZONE_BASED'] as const;
export const spaMobileTravelFeeModeSchema = z.enum(SPA_MOBILE_TRAVEL_FEE_MODES);
export type SpaMobileTravelFeeMode = z.infer<typeof spaMobileTravelFeeModeSchema>;

export const SPA_MOBILE_PAYOUT_MODES = ['MANUAL', 'AUTO'] as const;
export const spaMobilePayoutModeSchema = z.enum(SPA_MOBILE_PAYOUT_MODES);
export type SpaMobilePayoutMode = z.infer<typeof spaMobilePayoutModeSchema>;

export const spaMobileDispatchConfigSchema = z.object({
  defaultTravelBufferMinutes: z.coerce.number().int().min(0).max(240).default(DEFAULT_MOBILE_TRAVEL_BUFFER_MINUTES),
  requireArrivalPin: z.boolean().default(false),
  emergencyDispatchContact: z.string().trim().max(120).nullable().optional().default(null),
  coverageMode: spaMobileCoverageModeSchema.default('ZONES'),
  travelFeeMode: spaMobileTravelFeeModeSchema.default('ALL_INCLUSIVE'),
  flatCalloutFee: z.coerce.number().min(0).default(0),
  payoutMode: spaMobilePayoutModeSchema.default('MANUAL'),
});

export type SpaMobileDispatchConfig = z.infer<typeof spaMobileDispatchConfigSchema>;

const DEFAULT_MOBILE_DISPATCH_CONFIG: SpaMobileDispatchConfig = {
  defaultTravelBufferMinutes: DEFAULT_MOBILE_TRAVEL_BUFFER_MINUTES,
  requireArrivalPin: false,
  emergencyDispatchContact: null,
  coverageMode: 'ZONES',
  travelFeeMode: 'ALL_INCLUSIVE',
  flatCalloutFee: 0,
  payoutMode: 'MANUAL',
};

/** Extracts the Spa location operating mode from SpaLocation.deliveryFeeConfig (default: HYBRID). */
export function extractSpaOperatingMode(config: unknown): SpaOperatingModeType {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return 'HYBRID';
  const raw = (config as Record<string, unknown>).operatingMode;
  const parsed = spaOperatingModeSchema.safeParse(raw);
  return parsed.success ? parsed.data : 'HYBRID';
}

/** Extracts mobile dispatch settings (travel buffer, optional arrival PIN, emergency contact, coverage & travel fee modes). */
export function extractSpaMobileDispatchConfig(config: unknown): SpaMobileDispatchConfig {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    return { ...DEFAULT_MOBILE_DISPATCH_CONFIG };
  }
  const raw = (config as Record<string, unknown>).mobileDispatch;
  const parsed = spaMobileDispatchConfigSchema.safeParse(raw && typeof raw === 'object' ? raw : {});
  return parsed.success ? parsed.data : { ...DEFAULT_MOBILE_DISPATCH_CONFIG };
}

/** Resolves effective travel buffer minutes using per-zone override when set, else defaultTravelBufferMinutes (45m). */
export function resolveTravelBufferMinutes(config: unknown, zone?: Pick<SpaDeliveryZone, 'travelBufferMinutes'> | null): number {
  if (zone && typeof zone.travelBufferMinutes === 'number' && Number.isFinite(zone.travelBufferMinutes) && zone.travelBufferMinutes >= 0) {
    return zone.travelBufferMinutes;
  }
  return extractSpaMobileDispatchConfig(config).defaultTravelBufferMinutes;
}

/** Resolves the mobile treatment travel/callout fee according to the admin's selected Travel Fee Model. */
export function resolveMobileTravelFee(params: {
  config: unknown;
  zone?: Pick<SpaDeliveryZone, 'deliveryFee'> | null;
  baseSurcharge?: number;
}): number {
  const mobileConfig = extractSpaMobileDispatchConfig(params.config);
  if (mobileConfig.travelFeeMode === 'ALL_INCLUSIVE') {
    return 0;
  }
  if (mobileConfig.travelFeeMode === 'FLAT') {
    return Math.max(0, Number(mobileConfig.flatCalloutFee || 0));
  }
  return Math.max(0, Number(params.baseSurcharge || 0)) + Math.max(0, Number(params.zone?.deliveryFee || 0));
}

/**
 * Computes the default SpaLocation / PosOutlet name for a property without
 * appending a redundant trailing "Spa" when the property name already mentions Spa.
 */
export function formatDefaultSpaLocationName(propertyName: string): string {
  const trimmed = propertyName.trim();
  if (!trimmed) return 'Main Spa';
  return /\bspa\b/i.test(trimmed) ? trimmed : `${trimmed} Spa`;
}

/** Computes the default Spa Warehouse name without duplicating "Spa". */
export function formatDefaultSpaStoreName(propertyName: string): string {
  const trimmed = propertyName.trim();
  if (!trimmed) return 'Spa Store';
  return /\bspa\b/i.test(trimmed) ? `${trimmed} Store` : `${trimmed} Spa Store`;
}

/**
 * Normalizes a Spa location display name so legacy auto-generated names like
 * "Psyche Therapy Aesthetics Spa and Wellness Spa" render cleanly as
 * "Psyche Therapy Aesthetics Spa and Wellness", while preserving intentional
 * names like "Grand Horizon Hotel Spa" or custom branch names.
 */
export function resolveDisplaySpaName(
  locationName: string | null | undefined,
  propertyName?: string | null,
): string {
  const loc = (locationName || '').trim();
  const prop = (propertyName || '').trim();
  if (!loc) return prop || 'Spa & Wellness';

  // Exact match for legacy `${propertyName} Spa` when propertyName already contains "Spa"
  if (
    prop &&
    /\bspa\b/i.test(prop) &&
    loc.toLowerCase() === `${prop.toLowerCase()} spa`
  ) {
    return prop;
  }

  // Collapse repeated trailing "Spa Spa" -> "Spa"
  const collapsed = loc.replace(/\s+Spa\s+Spa$/i, ' Spa').trim();

  // If the name ends with a redundant trailing " Spa" and already contains "Spa" earlier
  // (e.g. "Psyche Therapy Aesthetics Spa and Wellness Spa"), drop the trailing duplicate.
  const withoutTrailingSpa = collapsed.replace(/\s+Spa$/i, '').trim();
  if (
    withoutTrailingSpa !== collapsed &&
    withoutTrailingSpa.length > 0 &&
    /\bspa\b/i.test(withoutTrailingSpa)
  ) {
    return withoutTrailingSpa;
  }

  return collapsed;
}
