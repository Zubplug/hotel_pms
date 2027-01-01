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

/**
 * Extracts admin-configured custom Service Hub cover image URLs from SpaLocation.deliveryFeeConfig.
 */
export function extractHubImages(config: unknown): Partial<Record<SpaServiceHubKey, string>> {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return {};
  const raw = (config as Record<string, unknown>).hubImages;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const validSet = new Set<string>(SPA_SERVICE_HUB_KEYS);
  const out: Partial<Record<SpaServiceHubKey, string>> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const normalized = k.trim().toUpperCase();
    if (validSet.has(normalized) && typeof v === 'string' && v.trim()) {
      out[normalized as SpaServiceHubKey] = v.trim();
    }
  }
  return out;
}

/**
 * Extracts admin-configured custom portal Hero banner image URL from SpaLocation.deliveryFeeConfig.
 */
export function extractHeroImageUrl(config: unknown): string | null {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return null;
  const raw = (config as Record<string, unknown>).heroImageUrl;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
}

/**
 * Extracts admin-configured custom portal header logo URL from SpaLocation.deliveryFeeConfig.
 */
export function extractSpaLogoUrl(config: unknown): string | null {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return null;
  const raw = (config as Record<string, unknown>).logoUrl;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
}

/**
 * Extracts admin-configured custom PWA install/app icon URL from SpaLocation.deliveryFeeConfig.
 */
export function extractSpaAppIconUrl(config: unknown): string | null {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return null;
  const raw = (config as Record<string, unknown>).appIconUrl;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
}

/**
 * Extracts admin-configured custom portal opening/social-share image URL from SpaLocation.deliveryFeeConfig.
 */
export function extractSpaOpeningImageUrl(config: unknown): string | null {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return null;
  const raw = (config as Record<string, unknown>).openingImageUrl;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
}

export const SPA_PAYROLL_PAYOUT_MODES = [
  'MANUAL_RECORD',
  'CLICK_FLUTTERWAVE',
  'AUTO_FLUTTERWAVE',
] as const;

export type SpaPayrollPayoutMode = (typeof SPA_PAYROLL_PAYOUT_MODES)[number];

export const spaPayrollPayoutModeSchema = z.enum(SPA_PAYROLL_PAYOUT_MODES);

export const SPA_COMMISSION_APPROVAL_MODES = [
  'MANUAL',
  'AUTO_IMMEDIATE',
  'AUTO_AFTER_HOLD',
] as const;

export type SpaCommissionApprovalMode = (typeof SPA_COMMISSION_APPROVAL_MODES)[number];

export const spaCommissionApprovalModeSchema = z.enum(SPA_COMMISSION_APPROVAL_MODES);

export const SPA_PAYROLL_TAX_REGIMES = ['NTA_2026', 'PITA_2011'] as const;
export const spaPayrollTaxRegimeSchema = z.enum(SPA_PAYROLL_TAX_REGIMES);
export type SpaPayrollTaxRegime = z.infer<typeof spaPayrollTaxRegimeSchema>;

export const spaPayrollConfigSchema = z.object({
  payoutMode: spaPayrollPayoutModeSchema.default('MANUAL_RECORD'),
  paydayDayOfMonth: z.coerce.number().int().min(1).max(28).default(28),
  maxTransferAmount: z.coerce.number().min(0).default(500000),
  dailyPayoutCap: z.coerce.number().min(0).default(2000000),
  bankChangeCooldownHours: z.coerce.number().int().min(0).max(168).default(24),
  commissionApprovalMode: spaCommissionApprovalModeSchema.default('AUTO_AFTER_HOLD'),
  approvalHoldHours: z.coerce.number().int().min(0).max(720).default(48),
  holdFormerStaffForReview: z.boolean().default(true),
  // Opt-in Nigerian Statutory Payroll (OFF by default for full backward compatibility)
  statutoryEnabled: z.boolean().default(false),
  taxRegime: spaPayrollTaxRegimeSchema.default('NTA_2026'),
  payeEnabled: z.boolean().default(true),
  pensionEnabled: z.boolean().default(true),
  nhfEnabled: z.boolean().default(false),
  nsitfEnabled: z.boolean().default(true),
  itfEnabled: z.boolean().default(false),
  minimumWageFloor: z.coerce.number().min(0).default(70000),
});

export type SpaPayrollConfig = z.infer<typeof spaPayrollConfigSchema>;

export const DEFAULT_SPA_PAYROLL_CONFIG: SpaPayrollConfig = {
  payoutMode: 'MANUAL_RECORD',
  paydayDayOfMonth: 28,
  maxTransferAmount: 500000,
  dailyPayoutCap: 2000000,
  bankChangeCooldownHours: 24,
  commissionApprovalMode: 'AUTO_AFTER_HOLD',
  approvalHoldHours: 48,
  holdFormerStaffForReview: true,
  statutoryEnabled: false,
  taxRegime: 'NTA_2026',
  payeEnabled: true,
  pensionEnabled: true,
  nhfEnabled: false,
  nsitfEnabled: true,
  itfEnabled: false,
  minimumWageFloor: 70000,
};

/** Extracts standalone Spa payroll payout config from SpaLocation.deliveryFeeConfig. */
export function extractSpaPayrollConfig(config: unknown): SpaPayrollConfig {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    return { ...DEFAULT_SPA_PAYROLL_CONFIG };
  }
  const raw = (config as Record<string, unknown>).payrollConfig;
  const parsed = spaPayrollConfigSchema.safeParse(raw);
  return parsed.success ? parsed.data : { ...DEFAULT_SPA_PAYROLL_CONFIG };
}

export type SpaPayrollAdjustment = {
  id: string;
  staffId: string | null;
  therapistId: string | null;
  recipientName: string;
  periodKey: string; // YYYY-MM
  type: 'BONUS' | 'PENALTY';
  category: string;
  amount: number;
  reason: string;
  createdAt: string;
  createdByName?: string | null;
  appliedPayslipId?: string | null;
};

/** Extracts payroll bonuses & penalties stored inside SpaLocation.deliveryFeeConfig. */
export function extractSpaPayrollAdjustments(config: unknown): SpaPayrollAdjustment[] {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return [];
  const raw = (config as Record<string, unknown>).payrollAdjustments;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      id: String(item.id || ''),
      staffId: typeof item.staffId === 'string' && item.staffId ? item.staffId : null,
      therapistId: typeof item.therapistId === 'string' && item.therapistId ? item.therapistId : null,
      recipientName: typeof item.recipientName === 'string' ? item.recipientName : 'Team Member',
      periodKey: typeof item.periodKey === 'string' ? item.periodKey : '',
      type: item.type === 'PENALTY' ? ('PENALTY' as const) : ('BONUS' as const),
      category: typeof item.category === 'string' ? item.category : 'Adjustment',
      amount: Math.max(0, Number(item.amount) || 0),
      reason: typeof item.reason === 'string' ? item.reason : '',
      createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
      createdByName: typeof item.createdByName === 'string' ? item.createdByName : null,
      appliedPayslipId: typeof item.appliedPayslipId === 'string' ? item.appliedPayslipId : null,
    }))
    .filter((a) => a.id && a.periodKey && a.amount > 0);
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

export const SPA_DELIVERY_ZONE_SCOPES = ['BOTH', 'PRODUCT_SHIPPING', 'THERAPIST_DISPATCH'] as const;
export const spaDeliveryZoneScopeSchema = z.enum(SPA_DELIVERY_ZONE_SCOPES);
export type SpaDeliveryZoneScope = z.infer<typeof spaDeliveryZoneScopeSchema>;

export const spaDeliveryZoneSchema = z.object({
  id: z.string().trim().min(1).max(64),
  name: z.string().trim().min(2).max(100),
  deliveryFee: z.coerce.number().min(0),
  estimatedMinutes: z.coerce.number().int().min(5).max(1440).nullable().optional(),
  travelBufferMinutes: z.coerce.number().int().min(0).max(240).nullable().optional(),
  matchKeywords: z.array(z.string().trim().min(2).max(80)).max(30).default([]),
  postalCodes: z.array(z.string().trim().min(2).max(24)).max(20).optional().default([]),
  isActive: z.boolean().optional().default(true),
  /** Controls whether this zone is for courier product shipping, reachable city therapist dispatch, or both. */
  scope: spaDeliveryZoneScopeSchema.optional().default('BOTH'),
  country: z.string().trim().min(2).max(80).nullable().optional(),
  city: z.string().trim().min(2).max(80).nullable().optional(),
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

/** Zones valid for retail product courier shipping (city metros + regional/country tiers). */
export function extractProductDeliveryZones(config: unknown): SpaDeliveryZone[] {
  return extractSpaDeliveryZones(config).filter((z) => z.scope !== 'THERAPIST_DISPATCH');
}

/** Zones valid for human therapist physical dispatch (strictly city/metro level — never whole continents/regions). */
export function extractTherapistDispatchZones(config: unknown): SpaDeliveryZone[] {
  return extractSpaDeliveryZones(config).filter((z) => z.scope !== 'PRODUCT_SHIPPING');
}

function normalizeCountryLabel(raw: string | null | undefined): string | null {
  const clean = (raw ?? '').trim();
  if (!clean) return null;
  if (clean.length === 2) {
    try {
      const display = new Intl.DisplayNames(['en'], { type: 'region' }).of(clean.toUpperCase());
      if (display) return display.trim().toLowerCase();
    } catch {
      // ignore invalid ISO-2 region codes
    }
  }
  return clean.toLowerCase();
}

let cachedCountryNameToIso2: Map<string, string> | null = null;

/**
 * Resolves either an ISO-2 country code (e.g. "GB") or an English country name
 * (e.g. "United Kingdom") to an uppercase ISO-2 code using Intl.DisplayNames.
 */
export function resolveCountryIso2(raw: string | null | undefined): string | null {
  const clean = (raw ?? '').trim();
  if (!clean) return null;
  if (clean.length === 2 && /^[a-zA-Z]{2}$/.test(clean)) {
    return clean.toUpperCase();
  }
  if (!cachedCountryNameToIso2) {
    cachedCountryNameToIso2 = new Map<string, string>();
    try {
      const dn = new Intl.DisplayNames(['en'], { type: 'region' });
      const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
      for (let i = 0; i < letters.length; i += 1) {
        for (let j = 0; j < letters.length; j += 1) {
          const code = letters[i] + letters[j];
          const name = dn.of(code);
          if (name && name !== code && !name.toLowerCase().includes('unknown region')) {
            cachedCountryNameToIso2.set(name.trim().toLowerCase(), code);
          }
        }
      }
    } catch {
      // ignore if Intl.DisplayNames unavailable
    }
  }
  const lower = clean.toLowerCase();
  const exact = cachedCountryNameToIso2.get(lower);
  if (exact) return exact;
  for (const [name, code] of cachedCountryNameToIso2.entries()) {
    if (name.includes(lower) || lower.includes(name)) return code;
  }
  return null;
}

/**
 * Filters delivery/dispatch zones to match the visitor's detected country
 * (ISO-2 code like "NG"/"GB"/"US" or full name like "Nigeria").
 * Safely returns all zones when country is unknown or has zero matching zones.
 */
export function filterZonesByVisitorCountry(
  zones: SpaDeliveryZone[],
  visitorCountry: string | null | undefined,
): { zones: SpaDeliveryZone[]; matchedCountry: string | null; isFiltered: boolean } {
  const target = normalizeCountryLabel(visitorCountry);
  if (!target) {
    return { zones, matchedCountry: null, isFiltered: false };
  }
  const filtered = zones.filter((z) => {
    const zCountry = normalizeCountryLabel(z.country);
    if (!zCountry) return false;
    return zCountry === target || zCountry.includes(target) || target.includes(zCountry);
  });
  if (filtered.length === 0) {
    return { zones, matchedCountry: null, isFiltered: false };
  }
  const displayCountry = filtered[0].country ?? visitorCountry ?? null;
  return { zones: filtered, matchedCountry: displayCountry, isFiltered: true };
}

function matchesBoundaryToken(haystack: string, rawToken: string): boolean {
  const clean = rawToken.trim().toLowerCase();
  if (!clean) return false;
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(haystack);
}

/**
 * Matches a customer delivery address against configured Spa delivery zones using
 * word-boundary postal-code / keyword matching so short names (e.g. "Niger", "Oman",
 * "Mali") never collide with unrelated words (e.g. "Nigeria", "Romania", "Somalia").
 * When both a specific city/metro zone and a broader PRODUCT_SHIPPING tier match,
 * the specific city zone wins automatically.
 */
export function matchSpaDeliveryZone(
  zones: SpaDeliveryZone[],
  address: string,
  selectedZoneId?: string | null,
): { zone: SpaDeliveryZone | null; matches: SpaDeliveryZone[]; autoMatched: boolean } {
  const activeZones = zones.filter((z) => z.isActive !== false);
  const normalizedAddress = address.trim().toLowerCase();
  const rawMatches = normalizedAddress
    ? activeZones.filter((candidate) => {
        const keywordHit = (candidate.matchKeywords ?? []).some((kw) =>
          matchesBoundaryToken(normalizedAddress, kw),
        );
        const postalHit = (candidate.postalCodes ?? []).some((code) =>
          matchesBoundaryToken(normalizedAddress, code),
        );
        return keywordHit || postalHit;
      })
    : [];

  // Prefer specific city/metro zones over broad PRODUCT_SHIPPING regional fallback tiers.
  const specificMatches = rawMatches.filter((z) => z.scope !== 'PRODUCT_SHIPPING');
  const matches = specificMatches.length > 0 ? specificMatches : rawMatches;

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

export const SPA_SUPPORTED_CURRENCIES = [
  'NGN', 'GHS', 'KES', 'ZAR', 'UGX', 'TZS', 'RWF', 'XOF', 'XAF',
  'EGP', 'MAD', 'ZMW', 'MWK', 'SLL', 'ETB',
  'USD', 'GBP', 'EUR', 'CAD', 'AUD', 'AED', 'JPY', 'INR', 'CNY', 'CHF', 'BRL', 'MXN',
] as const;
export const spaCurrencyCodeSchema = z.enum(SPA_SUPPORTED_CURRENCIES);
export type SpaCurrencyCode = z.infer<typeof spaCurrencyCodeSchema>;

/** Currencies supported for Flutterwave automated transfers/payouts. */
export const FLW_PAYOUT_CURRENCIES: readonly SpaCurrencyCode[] = [
  'NGN', 'GHS', 'KES', 'ZAR', 'UGX', 'TZS', 'RWF', 'XOF', 'XAF',
  'USD', 'GBP', 'EUR',
];

export const SPA_CURRENCY_META: Record<SpaCurrencyCode, { symbol: string; name: string; countries: string[] }> = {
  NGN: { symbol: '₦', name: 'Nigerian Naira', countries: ['NG', 'NIGERIA'] },
  GHS: { symbol: 'GH₵', name: 'Ghanaian Cedi', countries: ['GH', 'GHANA'] },
  KES: { symbol: 'KSh', name: 'Kenyan Shilling', countries: ['KE', 'KENYA'] },
  ZAR: { symbol: 'R', name: 'South African Rand', countries: ['ZA', 'SOUTH AFRICA'] },
  UGX: { symbol: 'USh', name: 'Ugandan Shilling', countries: ['UG', 'UGANDA'] },
  TZS: { symbol: 'TSh', name: 'Tanzanian Shilling', countries: ['TZ', 'TANZANIA'] },
  RWF: { symbol: 'RF', name: 'Rwandan Franc', countries: ['RW', 'RWANDA'] },
  XOF: {
    symbol: 'CFA',
    name: 'West African CFA Franc',
    countries: ['SN', 'SENEGAL', 'CI', 'IVORY COAST', "COTE D'IVOIRE", 'BJ', 'BENIN', 'TG', 'TOGO', 'BF', 'BURKINA FASO', 'ML', 'MALI', 'NE', 'NIGER', 'GW', 'GUINEA-BISSAU'],
  },
  XAF: {
    symbol: 'FCFA',
    name: 'Central African CFA Franc',
    countries: ['CM', 'CAMEROON', 'GA', 'GABON', 'CG', 'CONGO', 'TD', 'CHAD', 'CF', 'GQ'],
  },
  EGP: { symbol: 'E£', name: 'Egyptian Pound', countries: ['EG', 'EGYPT'] },
  MAD: { symbol: 'DH', name: 'Moroccan Dirham', countries: ['MA', 'MOROCCO'] },
  ZMW: { symbol: 'ZK', name: 'Zambian Kwacha', countries: ['ZM', 'ZAMBIA'] },
  MWK: { symbol: 'MK', name: 'Malawian Kwacha', countries: ['MW', 'MALAWI'] },
  SLL: { symbol: 'Le', name: 'Sierra Leonean Leone', countries: ['SL', 'SIERRA LEONE'] },
  ETB: { symbol: 'Br', name: 'Ethiopian Birr', countries: ['ET', 'ETHIOPIA'] },
  USD: { symbol: '$', name: 'US Dollar', countries: ['US', 'USA', 'UNITED STATES', 'UNITED STATES OF AMERICA'] },
  GBP: { symbol: '£', name: 'British Pound', countries: ['GB', 'UK', 'UNITED KINGDOM', 'GREAT BRITAIN'] },
  EUR: {
    symbol: '€',
    name: 'Euro',
    countries: [
      'EU', 'DE', 'GERMANY', 'FR', 'FRANCE', 'ES', 'SPAIN', 'IT', 'ITALY', 'NL', 'NETHERLANDS',
      'IE', 'IRELAND', 'PT', 'PORTUGAL', 'BE', 'BELGIUM', 'AT', 'AUSTRIA', 'FI', 'FINLAND', 'GR', 'GREECE',
    ],
  },
  CAD: { symbol: 'CA$', name: 'Canadian Dollar', countries: ['CA', 'CANADA'] },
  AUD: { symbol: 'A$', name: 'Australian Dollar', countries: ['AU', 'AUSTRALIA'] },
  AED: { symbol: 'AED ', name: 'UAE Dirham', countries: ['AE', 'UAE', 'UNITED ARAB EMIRATES'] },
  JPY: { symbol: '¥', name: 'Japanese Yen', countries: ['JP', 'JAPAN'] },
  INR: { symbol: '₹', name: 'Indian Rupee', countries: ['IN', 'INDIA'] },
  CNY: { symbol: '¥', name: 'Chinese Yuan', countries: ['CN', 'CHINA'] },
  CHF: { symbol: 'CHF ', name: 'Swiss Franc', countries: ['CH', 'SWITZERLAND'] },
  BRL: { symbol: 'R$', name: 'Brazilian Real', countries: ['BR', 'BRAZIL'] },
  MXN: { symbol: 'MX$', name: 'Mexican Peso', countries: ['MX', 'MEXICO'] },
};

/** Detects supported currency from an ISO-2 country code (e.g. from geo headers) or full country name. */
export function detectCurrencyFromCountry(
  countryOrIso?: string | null,
  fallback: SpaCurrencyCode = 'NGN',
): SpaCurrencyCode {
  const normalized = String(countryOrIso || '').trim().toUpperCase();
  if (!normalized) return fallback;
  for (const code of SPA_SUPPORTED_CURRENCIES) {
    if (SPA_CURRENCY_META[code].countries.includes(normalized)) {
      return code;
    }
  }
  return fallback;
}

/**
 * Resolves the currency to send to Flutterwave checkout:
 * - If the requested currency or detected country maps to a Flutterwave-supported currency, use it.
 * - If a visitor's country/currency is present but NOT supported by Flutterwave, fall back to USD.
 * - If neither country nor currency is present, fall back to the property's baseCurrency.
 */
export function resolveFlutterwaveCheckoutCurrency(params: {
  requestedCurrency?: string | null;
  detectedCountry?: string | null;
  baseCurrency?: string | null;
}): SpaCurrencyCode {
  const base = String(params.baseCurrency || 'NGN').trim().toUpperCase();
  const baseCode: SpaCurrencyCode = SPA_SUPPORTED_CURRENCIES.includes(base as SpaCurrencyCode)
    ? (base as SpaCurrencyCode)
    : 'NGN';

  const reqCur = String(params.requestedCurrency || '').trim().toUpperCase();
  if (reqCur) {
    return SPA_SUPPORTED_CURRENCIES.includes(reqCur as SpaCurrencyCode)
      ? (reqCur as SpaCurrencyCode)
      : 'USD';
  }

  const country = String(params.detectedCountry || '').trim().toUpperCase();
  if (country) {
    for (const code of SPA_SUPPORTED_CURRENCIES) {
      if (SPA_CURRENCY_META[code].countries.includes(country)) {
        return code;
      }
    }
    return 'USD';
  }

  return baseCode;
}

const FX_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const liveFxCache = new Map<string, { fetchedAt: number; rates: Record<string, number> }>();

/**
 * Fetches live exchange rates from the free, keyless ExchangeRate-API open endpoint
 * (`https://open.er-api.com/v6/latest/{BASE}`), where `rates[CODE]` = how many units of `CODE` equal 1 `BASE`.
 * Cached in-memory for 1 hour with graceful fallback to stale cache on network errors.
 */
export async function getLiveFxRates(baseCurrency: string = 'NGN'): Promise<{
  rates: Record<string, number>;
  source: 'LIVE_API' | 'CACHE' | 'UNAVAILABLE';
}> {
  const base = baseCurrency.toUpperCase();
  const cached = liveFxCache.get(base);
  const now = Date.now();
  if (cached && now - cached.fetchedAt < FX_CACHE_TTL_MS) {
    return { rates: cached.rates, source: 'CACHE' };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const res = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(base)}`, {
      signal: controller.signal,
      cache: 'no-store',
    }).finally(() => clearTimeout(timer));
    const json = (await res.json().catch(() => null)) as {
      result?: string;
      rates?: Record<string, number>;
    } | null;
    if (res.ok && json?.result === 'success' && json.rates && typeof json.rates === 'object') {
      liveFxCache.set(base, { fetchedAt: now, rates: json.rates });
      return { rates: json.rates, source: 'LIVE_API' };
    }
  } catch {
    // Fall back to stale cache if available
  }

  if (cached) return { rates: cached.rates, source: 'CACHE' };
  return { rates: {}, source: 'UNAVAILABLE' };
}

/**
 * Converts an amount from `baseCurrency` (or any currency) using live ExchangeRate-API rates
 * where `rates[CODE]` = units of `CODE` per 1 `baseCurrency`.
 */
export async function convertWithLiveFx(params: {
  amount: number;
  fromCurrency: string;
  toCurrency: string;
  baseCurrency?: string;
}): Promise<{
  amount: number;
  currency: string;
  rate: number;
  converted: boolean;
  source: 'IDENTITY' | 'LIVE_API' | 'CACHE' | 'UNAVAILABLE';
}> {
  const from = params.fromCurrency.toUpperCase();
  const to = params.toCurrency.toUpperCase();
  const base = (params.baseCurrency || from).toUpperCase();
  if (from === to) {
    return {
      amount: Math.round(params.amount * 100) / 100,
      currency: to,
      rate: 1,
      converted: true,
      source: 'IDENTITY',
    };
  }
  const { rates, source } = await getLiveFxRates(base);
  const fromRate = from === base ? 1 : Number(rates[from]);
  const toRate = to === base ? 1 : Number(rates[to]);
  if (!Number.isFinite(fromRate) || fromRate <= 0 || !Number.isFinite(toRate) || toRate <= 0) {
    return {
      amount: Math.round(params.amount * 100) / 100,
      currency: from,
      rate: 1,
      converted: false,
      source: 'UNAVAILABLE',
    };
  }
  const effectiveRate = toRate / fromRate;
  const convertedAmount = Math.round(params.amount * effectiveRate * 100) / 100;
  return {
    amount: convertedAmount,
    currency: to,
    rate: effectiveRate,
    converted: true,
    source,
  };
}

/**
 * Converts an amount using explicit FX rates where `fxRates[CODE]` equals the
 * value of 1 unit of `CODE` in `baseCurrency` (e.g. `baseCurrency = 'NGN'`, `fxRates = { USD: 1600 }`).
 */
export function convertCurrencyAmount(params: {
  amount: number;
  fromCurrency: string;
  toCurrency: string;
  baseCurrency: string;
  fxRates?: Record<string, number> | null;
}): { amount: number; currency: string; converted: boolean } {
  const from = params.fromCurrency.toUpperCase();
  const to = params.toCurrency.toUpperCase();
  const base = params.baseCurrency.toUpperCase();
  if (from === to) {
    return { amount: Math.round(params.amount * 100) / 100, currency: to, converted: true };
  }
  const rates = params.fxRates ?? {};
  const rateOf = (code: string): number | null => {
    if (code === base) return 1;
    const val = Number(rates[code]);
    return Number.isFinite(val) && val > 0 ? val : null;
  };
  const fromRate = rateOf(from);
  const toRate = rateOf(to);
  if (!fromRate || !toRate) {
    return { amount: Math.round(params.amount * 100) / 100, currency: from, converted: false };
  }
  const inBase = params.amount * fromRate;
  const out = Math.round((inBase / toRate) * 100) / 100;
  return { amount: out, currency: to, converted: true };
}

/** Formats a monetary value with the proper currency symbol and locale grouping. */
export function formatSpaMoney(amount: number | string, currency: string = 'NGN'): string {
  const num = Number(amount || 0);
  const code = currency.toUpperCase() as SpaCurrencyCode;
  const meta = SPA_CURRENCY_META[code];
  const noDecimals = ['NGN', 'JPY', 'UGX', 'TZS', 'RWF', 'XOF', 'XAF'].includes(code);
  const decimals = noDecimals ? 0 : 2;
  const formatted = num.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${meta?.symbol ?? `${code} `}${formatted}`;
}

export const spaMobileDispatchConfigSchema = z.object({
  defaultTravelBufferMinutes: z.coerce.number().int().min(0).max(240).default(DEFAULT_MOBILE_TRAVEL_BUFFER_MINUTES),
  requireArrivalPin: z.boolean().default(false),
  autoAssignEnabled: z.boolean().default(true),
  autoAssignStrategy: z.enum(['LEAST_BUSY', 'HIGHEST_RATED']).default('LEAST_BUSY'),
  emergencyDispatchContact: z.string().trim().max(120).nullable().optional().default(null),
  coverageMode: spaMobileCoverageModeSchema.default('ZONES'),
  travelFeeMode: spaMobileTravelFeeModeSchema.default('ALL_INCLUSIVE'),
  flatCalloutFee: z.coerce.number().min(0).default(0),
  travelFeePassThroughPercent: z.coerce.number().min(0).max(100).default(100),
  payoutMode: spaMobilePayoutModeSchema.default('MANUAL'),
  minPayoutAmount: z.coerce.number().min(0).default(5000),
  maxAutoPayoutAmount: z.coerce.number().min(0).default(250000),
  dailyAutoPayoutCap: z.coerce.number().min(0).default(1000000),
  bankChangeCooldownHours: z.coerce.number().int().min(0).max(168).default(24),
  enableMultiCurrency: z.boolean().default(false),
  baseCurrency: spaCurrencyCodeSchema.default('NGN'),
  fxRates: z.record(z.string(), z.coerce.number().positive()).default({}),
});

export type SpaMobileDispatchConfig = z.infer<typeof spaMobileDispatchConfigSchema>;

const DEFAULT_MOBILE_DISPATCH_CONFIG: SpaMobileDispatchConfig = {
  defaultTravelBufferMinutes: DEFAULT_MOBILE_TRAVEL_BUFFER_MINUTES,
  requireArrivalPin: false,
  autoAssignEnabled: true,
  autoAssignStrategy: 'LEAST_BUSY',
  emergencyDispatchContact: null,
  coverageMode: 'ZONES',
  travelFeeMode: 'ALL_INCLUSIVE',
  flatCalloutFee: 0,
  travelFeePassThroughPercent: 100,
  payoutMode: 'MANUAL',
  minPayoutAmount: 5000,
  maxAutoPayoutAmount: 250000,
  dailyAutoPayoutCap: 1000000,
  bankChangeCooldownHours: 24,
  enableMultiCurrency: false,
  baseCurrency: 'NGN',
  fxRates: {},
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

const WELLNESS_BRAND_WORD_RE =
  /\b(spa|wellness|centre|center|clinic|studio|lounge|salon|sanctuary|aesthetics|therapy|barber|beauty|massage)\b/i;

/**
 * Computes the default SpaLocation / PosOutlet name for a property without
 * appending a redundant trailing "Spa" when the property name already describes
 * a spa, wellness centre, clinic, studio, salon, or beauty brand.
 */
export function formatDefaultSpaLocationName(propertyName: string): string {
  const trimmed = propertyName.trim();
  if (!trimmed) return 'Main Spa';
  return WELLNESS_BRAND_WORD_RE.test(trimmed) ? trimmed : `${trimmed} Spa`;
}

/** Computes the default Spa Warehouse name without duplicating "Spa". */
export function formatDefaultSpaStoreName(propertyName: string): string {
  const trimmed = propertyName.trim();
  if (!trimmed) return 'Spa Store';
  return WELLNESS_BRAND_WORD_RE.test(trimmed) ? `${trimmed} Store` : `${trimmed} Spa Store`;
}

/**
 * Normalizes a Spa location display name so legacy auto-generated names like
 * "Psyche Therapy Aesthetics Spa and Wellness Spa" or
 * "MIA Integrated Wellness Centre Spa" render cleanly without the redundant
 * trailing "Spa", while preserving intentional names like "Grand Horizon Hotel Spa".
 */
export function resolveDisplaySpaName(
  locationName: string | null | undefined,
  propertyName?: string | null,
): string {
  const loc = (locationName || '').trim();
  const prop = (propertyName || '').trim();
  if (!loc) return prop || 'Spa & Wellness';

  // Exact match for legacy `${propertyName} Spa` when propertyName already describes a wellness/spa brand
  if (
    prop &&
    WELLNESS_BRAND_WORD_RE.test(prop) &&
    loc.toLowerCase() === `${prop.toLowerCase()} spa`
  ) {
    return prop;
  }

  // Collapse repeated trailing "Spa Spa" -> "Spa"
  const collapsed = loc.replace(/\s+Spa\s+Spa$/i, ' Spa').trim();

  // If the name ends with a redundant trailing " Spa" and already contains a spa/wellness word
  // earlier, drop the trailing duplicate.
  const withoutTrailingSpa = collapsed.replace(/\s+Spa$/i, '').trim();
  if (
    withoutTrailingSpa !== collapsed &&
    withoutTrailingSpa.length > 0 &&
    WELLNESS_BRAND_WORD_RE.test(withoutTrailingSpa)
  ) {
    return withoutTrailingSpa;
  }

  return collapsed;
}

export type ApplicationKycMeta = {
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
  phoneCountryCode?: string | null;
  idDocumentType?: string | null;
  idDocumentUrl?: string | null;
  idNumber?: string | null;
  photos: string[];
  portfolioUrl?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  residentialAddress?: string | null;
  countryVerificationField?: string | null;
  countryVerificationValue?: string | null;
  backgroundConsent?: boolean;
};

const APPLICATION_KYC_RE = /\[\[APPLICATION_KYC:(\{[\s\S]*?\})\]\]/;
const THERAPIST_PHOTOS_RE = /\[\[THERAPIST_PHOTOS:(\{[\s\S]*?\})\]\]/;

/** Extracts structured KYC fields and strips the internal marker from applicant bio. */
export function extractApplicationKyc(bio: string | null | undefined): {
  cleanBio: string;
  kyc: ApplicationKycMeta | null;
} {
  const raw = bio || '';
  const match = raw.match(APPLICATION_KYC_RE);
  const cleanBio = raw.replace(APPLICATION_KYC_RE, '').replace(THERAPIST_PHOTOS_RE, '').trim();
  if (!match) return { cleanBio, kyc: null };
  try {
    const parsed = JSON.parse(match[1]) as Record<string, unknown>;
    const photos = Array.isArray(parsed.photos)
      ? parsed.photos.filter((u): u is string => typeof u === 'string' && u.trim().length > 0).slice(0, 5)
      : [];
    return {
      cleanBio,
      kyc: {
        firstName: typeof parsed.firstName === 'string' ? parsed.firstName : null,
        middleName: typeof parsed.middleName === 'string' ? parsed.middleName : null,
        lastName: typeof parsed.lastName === 'string' ? parsed.lastName : null,
        phoneCountryCode: typeof parsed.phoneCountryCode === 'string' ? parsed.phoneCountryCode : null,
        idDocumentType: typeof parsed.idDocumentType === 'string' ? parsed.idDocumentType : null,
        idDocumentUrl: typeof parsed.idDocumentUrl === 'string' ? parsed.idDocumentUrl : null,
        idNumber: typeof parsed.idNumber === 'string' ? parsed.idNumber : null,
        photos,
        portfolioUrl: typeof parsed.portfolioUrl === 'string' ? parsed.portfolioUrl : null,
        emergencyContactName: typeof parsed.emergencyContactName === 'string' ? parsed.emergencyContactName : null,
        emergencyContactPhone: typeof parsed.emergencyContactPhone === 'string' ? parsed.emergencyContactPhone : null,
        residentialAddress: typeof parsed.residentialAddress === 'string' ? parsed.residentialAddress : null,
        countryVerificationField: typeof parsed.countryVerificationField === 'string' ? parsed.countryVerificationField : null,
        countryVerificationValue: typeof parsed.countryVerificationValue === 'string' ? parsed.countryVerificationValue : null,
        backgroundConsent: Boolean(parsed.backgroundConsent),
      },
    };
  } catch {
    return { cleanBio, kyc: null };
  }
}

export type TherapistPhotoMeta = {
  /** Admin-approved photos visible to clients (max 5). */
  approved: string[];
  /** Submitted photo set awaiting admin approval (never shown publicly). */
  pending: string[] | null;
  pendingSubmittedAt: string | null;
  pendingRejectedReason?: string | null;
};

/** Extracts therapist approved/pending photo gallery metadata and returns clean human bio. */
export function extractTherapistPhotoMeta(
  bio: string | null | undefined,
  fallbackPrimaryUrl?: string | null,
): { cleanBio: string; meta: TherapistPhotoMeta } {
  const raw = bio || '';
  const match = raw.match(THERAPIST_PHOTOS_RE);
  const cleanBio = raw.replace(THERAPIST_PHOTOS_RE, '').replace(APPLICATION_KYC_RE, '').trim();
  if (match) {
    try {
      const parsed = JSON.parse(match[1]) as Record<string, unknown>;
      const approved = Array.isArray(parsed.approved)
        ? parsed.approved.filter((u): u is string => typeof u === 'string' && u.trim().length > 0).slice(0, 5)
        : [];
      const pending = Array.isArray(parsed.pending)
        ? parsed.pending.filter((u): u is string => typeof u === 'string' && u.trim().length > 0).slice(0, 5)
        : null;
      return {
        cleanBio,
        meta: {
          approved: approved.length > 0 ? approved : fallbackPrimaryUrl ? [fallbackPrimaryUrl] : [],
          pending,
          pendingSubmittedAt:
            typeof parsed.pendingSubmittedAt === 'string' ? parsed.pendingSubmittedAt : null,
          pendingRejectedReason:
            typeof parsed.pendingRejectedReason === 'string' ? parsed.pendingRejectedReason : null,
        },
      };
    } catch {
      // fall through to default
    }
  }
  return {
    cleanBio,
    meta: {
      approved: fallbackPrimaryUrl ? [fallbackPrimaryUrl] : [],
      pending: null,
      pendingSubmittedAt: null,
      pendingRejectedReason: null,
    },
  };
}

/** Encodes therapist photo gallery metadata inside bio while preserving clean bio text. */
export function serializeTherapistPhotoMeta(
  cleanBio: string | null | undefined,
  meta: TherapistPhotoMeta,
): string {
  const clean = (cleanBio || '').replace(THERAPIST_PHOTOS_RE, '').replace(APPLICATION_KYC_RE, '').trim();
  const payload: TherapistPhotoMeta = {
    approved: meta.approved.filter(Boolean).slice(0, 5),
    pending: meta.pending ? meta.pending.filter(Boolean).slice(0, 5) : null,
    pendingSubmittedAt: meta.pendingSubmittedAt ?? null,
    pendingRejectedReason: meta.pendingRejectedReason ?? null,
  };
  const tag = `[[THERAPIST_PHOTOS:${JSON.stringify(payload)}]]`;
  return clean ? `${clean}\n\n${tag}` : tag;
}

