/**
 * LodgeCore Spa & Wellness Launch Catalogue (v1).
 *
 * Keeps Standalone Spa plans and Hotel Spa add-ons cleanly separated from
 * legacy Hotel PMS rows while reusing BillingPlan, BillingProduct, and BillingPrice.
 */
export const SPA_CATALOG_VERSION = 1;

export type SpaCatalogProduct = {
  code: string;
  name: string;
  type: 'BASE' | 'ADDON';
  metadata: Record<string, unknown>;
};

export type SpaCatalogPrice = {
  productCode: string;
  interval: 'month' | 'year' | 'one_time';
  amount: number;
  currency: string;
};

export type SpaCatalogPlan = {
  code: string;
  name: string;
  description: string;
  displayOrder: number;
  metadata: Record<string, unknown>;
  products: Array<{ code: string; quantity: number | null; required: boolean }>;
};

const spaMeta = {
  launchCatalog: true,
  productFamily: 'SPA',
  catalogVersion: SPA_CATALOG_VERSION,
};

const spaIncludedCore = [
  'Spa appointments & calendar',
  'Therapists & treatment rooms',
  'Treatments & service catalogue',
  'Retail products & stock control',
  'Offline-first Desktop Reception & Spa POS',
  'Standard spa revenue & operational reports',
];

export const spaProducts: SpaCatalogProduct[] = [
  // Standalone Spa base plan products
  {
    code: 'PLAN_SPA_STARTER_2026',
    name: 'Spa Starter subscription',
    type: 'BASE',
    metadata: { ...spaMeta, family: 'PLAN', spaTier: 'STARTER' },
  },
  {
    code: 'PLAN_SPA_MOBILE_2026',
    name: 'Mobile Spa subscription',
    type: 'BASE',
    metadata: { ...spaMeta, family: 'PLAN', spaTier: 'MOBILE', operatingMode: 'MOBILE_ONLY' },
  },
  {
    code: 'PLAN_SPA_PROFESSIONAL_2026',
    name: 'Spa Professional subscription',
    type: 'BASE',
    metadata: { ...spaMeta, family: 'PLAN', spaTier: 'PROFESSIONAL' },
  },
  {
    code: 'PLAN_SPA_BUSINESS_2026',
    name: 'Spa Business subscription',
    type: 'BASE',
    metadata: { ...spaMeta, family: 'PLAN', spaTier: 'BUSINESS' },
  },
  {
    code: 'PLAN_SPA_ENTERPRISE_2026',
    name: 'Spa Enterprise subscription',
    type: 'BASE',
    metadata: { ...spaMeta, family: 'PLAN', spaTier: 'ENTERPRISE', customPricing: true },
  },

  // Granular Spa capability modules
  {
    code: 'MODULE_SPA_CORE',
    name: 'Spa Core Operations & POS',
    type: 'BASE',
    metadata: { ...spaMeta, family: 'MODULE', offlineCapable: true },
  },
  {
    code: 'MODULE_SPA_PACKAGES',
    name: 'Spa Memberships & Prepaid Packages',
    type: 'BASE',
    metadata: { ...spaMeta, family: 'MODULE', offlineCapable: true, requiresSpaTier: 'PROFESSIONAL' },
  },
  {
    code: 'MODULE_SPA_COMMISSIONS',
    name: 'Therapist Commissions & Payroll Bridge',
    type: 'BASE',
    metadata: { ...spaMeta, family: 'MODULE', offlineCapable: false, requiresSpaTier: 'PROFESSIONAL' },
  },
  {
    code: 'MODULE_SPA_CONSUMABLES',
    name: 'Treatment Consumables & Batch Expiry',
    type: 'BASE',
    metadata: { ...spaMeta, family: 'MODULE', offlineCapable: true, requiresSpaTier: 'PROFESSIONAL' },
  },
  {
    code: 'MODULE_SPA_ONLINE_BOOKING',
    name: 'Spa Online Booking Widget',
    type: 'BASE',
    metadata: { ...spaMeta, family: 'MODULE', offlineCapable: false, requiresSpaTier: 'PROFESSIONAL' },
  },
  {
    code: 'MODULE_SPA_MULTI_BRANCH',
    name: 'Multi-Location Spa & Central Inventory',
    type: 'BASE',
    metadata: { ...spaMeta, family: 'MODULE', offlineCapable: true, requiresSpaTier: 'BUSINESS' },
  },
  {
    code: 'MODULE_SPA_MOBILE_ONLY',
    name: 'Mobile-Only Spa Dispatch Mode',
    type: 'BASE',
    metadata: { ...spaMeta, family: 'MODULE', offlineCapable: false, operatingMode: 'MOBILE_ONLY' },
  },
  {
    code: 'MODULE_SPA_MOBILE_DISPATCH',
    name: 'Mobile Dispatch & Specialist Marketplace',
    type: 'BASE',
    metadata: { ...spaMeta, family: 'MODULE', offlineCapable: false },
  },
  {
    code: 'ADDON_SPA_MOBILE_DISPATCH',
    name: 'Mobile Dispatch Add-on',
    type: 'ADDON',
    metadata: {
      ...spaMeta,
      family: 'SPA_ADDON',
      unit: 'PROPERTY',
      sellable: true,
      offlineCapable: false,
      requiresApproval: false,
      includedModules: ['MODULE_SPA_MOBILE_DISPATCH'],
      billingDescription:
        'Add zone-matched mobile therapist dispatch, specialist applications, escrow confirmation, Flutterwave commission payouts, and live multi-currency FX to your existing physical or hotel spa without changing your operating mode.',
    },
  },

  // Hotel PMS + Spa add-ons (tier-matched to Hotel subscription)
  {
    code: 'ADDON_HOTEL_SPA_STARTER',
    name: 'Hotel Spa & Wellness (Starter)',
    type: 'ADDON',
    metadata: {
      ...spaMeta,
      family: 'SPA_ADDON',
      unit: 'PROPERTY',
      sellable: true,
      offlineCapable: true,
      requiresApproval: false,
      requiredPlanCodes: ['STARTER_LAUNCH_2026', 'ESSENTIAL'],
      includedModules: ['MODULE_SPA_CORE'],
      billingDescription: 'Activate Spa & Wellness inside your Starter hotel property with unified Guest Folio charging and offline Spa POS.',
    },
  },
  {
    code: 'ADDON_HOTEL_SPA_PRO',
    name: 'Hotel Spa & Wellness (Professional)',
    type: 'ADDON',
    metadata: {
      ...spaMeta,
      family: 'SPA_ADDON',
      unit: 'PROPERTY',
      sellable: true,
      offlineCapable: true,
      requiresApproval: false,
      recommended: true,
      requiredPlanCodes: ['PROFESSIONAL_LAUNCH_2026', 'PROFESSIONAL'],
      includedModules: [
        'MODULE_SPA_CORE',
        'MODULE_SPA_PACKAGES',
        'MODULE_SPA_COMMISSIONS',
        'MODULE_SPA_CONSUMABLES',
        'MODULE_SPA_ONLINE_BOOKING',
      ],
      billingDescription: 'Complete hotel spa operations including commissions, memberships/packages, consumable tracking, online booking, and room folio billing.',
    },
  },
  {
    code: 'ADDON_HOTEL_SPA_BUSINESS',
    name: 'Hotel Spa & Wellness (Business)',
    type: 'ADDON',
    metadata: {
      ...spaMeta,
      family: 'SPA_ADDON',
      unit: 'PROPERTY',
      sellable: true,
      offlineCapable: true,
      requiresApproval: false,
      requiredPlanCodes: ['BUSINESS_LAUNCH_2026', 'BUSINESS'],
      includedModules: [
        'MODULE_SPA_CORE',
        'MODULE_SPA_PACKAGES',
        'MODULE_SPA_COMMISSIONS',
        'MODULE_SPA_CONSUMABLES',
        'MODULE_SPA_ONLINE_BOOKING',
        'MODULE_SPA_MULTI_BRANCH',
      ],
      billingDescription: 'Multi-property hotel spa suite with centralized inventory, branch analytics, packages, commissions, and Guest Folio integration.',
    },
  },
  {
    code: 'ADDON_HOTEL_SPA_ENTERPRISE',
    name: 'Hotel Spa & Wellness (Enterprise)',
    type: 'ADDON',
    metadata: {
      ...spaMeta,
      family: 'SPA_ADDON',
      unit: 'PROPERTY',
      sellable: true,
      offlineCapable: true,
      requiresApproval: true,
      customPricing: true,
      requiredPlanCodes: ['ENTERPRISE_LAUNCH_2026', 'ENTERPRISE', 'ENTERPRISE_PLUS'],
      includedModules: [
        'MODULE_SPA_CORE',
        'MODULE_SPA_PACKAGES',
        'MODULE_SPA_COMMISSIONS',
        'MODULE_SPA_CONSUMABLES',
        'MODULE_SPA_ONLINE_BOOKING',
        'MODULE_SPA_MULTI_BRANCH',
      ],
      billingDescription: 'Enterprise hotel-group spa operations with custom limits, APIs, and dedicated onboarding.',
    },
  },
];

export const spaPrices: SpaCatalogPrice[] = [
  // Standalone Spa Plans (kobo; annual = 10x monthly)
  { productCode: 'PLAN_SPA_STARTER_2026', interval: 'month', amount: 2000000, currency: 'ngn' },
  { productCode: 'PLAN_SPA_STARTER_2026', interval: 'year', amount: 20000000, currency: 'ngn' },
  { productCode: 'PLAN_SPA_MOBILE_2026', interval: 'month', amount: 2500000, currency: 'ngn' },
  { productCode: 'PLAN_SPA_MOBILE_2026', interval: 'year', amount: 25000000, currency: 'ngn' },
  { productCode: 'PLAN_SPA_PROFESSIONAL_2026', interval: 'month', amount: 3500000, currency: 'ngn' },
  { productCode: 'PLAN_SPA_PROFESSIONAL_2026', interval: 'year', amount: 35000000, currency: 'ngn' },
  { productCode: 'PLAN_SPA_BUSINESS_2026', interval: 'month', amount: 6500000, currency: 'ngn' },
  { productCode: 'PLAN_SPA_BUSINESS_2026', interval: 'year', amount: 65000000, currency: 'ngn' },
  { productCode: 'PLAN_SPA_ENTERPRISE_2026', interval: 'month', amount: 15000000, currency: 'ngn' },

  // Hotel Spa Add-ons (kobo; annual = 10x monthly)
  { productCode: 'ADDON_HOTEL_SPA_STARTER', interval: 'month', amount: 1500000, currency: 'ngn' },
  { productCode: 'ADDON_HOTEL_SPA_STARTER', interval: 'year', amount: 15000000, currency: 'ngn' },
  { productCode: 'ADDON_HOTEL_SPA_PRO', interval: 'month', amount: 2000000, currency: 'ngn' },
  { productCode: 'ADDON_HOTEL_SPA_PRO', interval: 'year', amount: 20000000, currency: 'ngn' },
  { productCode: 'ADDON_HOTEL_SPA_BUSINESS', interval: 'month', amount: 3000000, currency: 'ngn' },
  { productCode: 'ADDON_HOTEL_SPA_BUSINESS', interval: 'year', amount: 30000000, currency: 'ngn' },
  { productCode: 'ADDON_HOTEL_SPA_ENTERPRISE', interval: 'month', amount: 6000000, currency: 'ngn' },

  // Mobile Dispatch Add-on for physical & hotel spas (₦12,000/mo · ₦120,000/yr = 2 months free)
  { productCode: 'ADDON_SPA_MOBILE_DISPATCH', interval: 'month', amount: 1200000, currency: 'ngn' },
  { productCode: 'ADDON_SPA_MOBILE_DISPATCH', interval: 'year', amount: 12000000, currency: 'ngn' },
];

export const spaPlans: SpaCatalogPlan[] = [
  {
    code: 'SPA_STARTER_2026',
    name: 'Spa Starter',
    description: 'For independent massage centres and boutique spas (1 location, up to 3 therapists, 2 treatment rooms).',
    displayOrder: 201,
    metadata: {
      ...spaMeta,
      includedCore: spaIncludedCore,
      maxSpaLocations: 1,
      maxTherapists: 3,
      maxTreatmentRooms: 2,
      maxProperties: 1,
      maxOutlets: 1,
      maxTerminals: 1,
      maxUsers: 6,
    },
    products: [
      { code: 'PLAN_SPA_STARTER_2026', quantity: 1, required: true },
      { code: 'MODULE_SPA_CORE', quantity: 1, required: true },
    ],
  },
  {
    code: 'SPA_MOBILE_2026',
    name: 'Mobile Spa',
    description: 'For mobile-only home, office, and hotel-callout wellness businesses with no physical treatment rooms.',
    displayOrder: 202,
    metadata: {
      ...spaMeta,
      operatingMode: 'MOBILE_ONLY',
      includedCore: [
        'Online booking and storefront',
        'Mobile therapist dispatch',
        'Delivery zones and automatic travel fees',
        'Therapist commissions',
        'Client management',
        'Appointment calendar',
        'Mobile service reporting',
        'Customer location and navigation',
      ],
      defaultTravelBufferMinutes: 45,
      defaultOnlinePaymentMode: 'PAY_ONLINE',
      maxSpaLocations: 1,
      maxTherapists: 10,
      maxTreatmentRooms: 0,
      maxProperties: 1,
      maxOutlets: 1,
      maxTerminals: 1,
      maxUsers: 15,
    },
    products: [
      { code: 'PLAN_SPA_MOBILE_2026', quantity: 1, required: true },
      { code: 'MODULE_SPA_CORE', quantity: 1, required: true },
      { code: 'MODULE_SPA_ONLINE_BOOKING', quantity: 1, required: true },
      { code: 'MODULE_SPA_COMMISSIONS', quantity: 1, required: true },
      { code: 'MODULE_SPA_MOBILE_ONLY', quantity: 1, required: true },
    ],
  },
  {
    code: 'SPA_PROFESSIONAL_2026',
    name: 'Spa Professional',
    description: 'For established spas & wellness centres (up to 10 therapists, 5 rooms, commissions, packages & consumables).',
    displayOrder: 203,
    metadata: {
      ...spaMeta,
      includedCore: spaIncludedCore,
      recommended: true,
      maxSpaLocations: 1,
      maxTherapists: 10,
      maxTreatmentRooms: 5,
      maxProperties: 1,
      maxOutlets: 1,
      maxTerminals: 3,
      maxUsers: 20,
    },
    products: [
      { code: 'PLAN_SPA_PROFESSIONAL_2026', quantity: 1, required: true },
      { code: 'MODULE_SPA_CORE', quantity: 1, required: true },
      { code: 'MODULE_SPA_PACKAGES', quantity: 1, required: true },
      { code: 'MODULE_SPA_COMMISSIONS', quantity: 1, required: true },
      { code: 'MODULE_SPA_CONSUMABLES', quantity: 1, required: true },
      { code: 'MODULE_SPA_ONLINE_BOOKING', quantity: 1, required: true },
    ],
  },
  {
    code: 'SPA_BUSINESS_2026',
    name: 'Spa Business',
    description: 'Multi-branch wellness businesses (up to 3 locations, 25 therapists, 15 rooms & central inventory).',
    displayOrder: 203,
    metadata: {
      ...spaMeta,
      includedCore: spaIncludedCore,
      maxSpaLocations: 3,
      maxTherapists: 25,
      maxTreatmentRooms: 15,
      maxProperties: 3,
      maxOutlets: 3,
      maxTerminals: 8,
      maxUsers: 60,
    },
    products: [
      { code: 'PLAN_SPA_BUSINESS_2026', quantity: 3, required: true },
      { code: 'MODULE_SPA_CORE', quantity: 3, required: true },
      { code: 'MODULE_SPA_PACKAGES', quantity: 3, required: true },
      { code: 'MODULE_SPA_COMMISSIONS', quantity: 3, required: true },
      { code: 'MODULE_SPA_CONSUMABLES', quantity: 3, required: true },
      { code: 'MODULE_SPA_ONLINE_BOOKING', quantity: 3, required: true },
      { code: 'MODULE_SPA_MULTI_BRANCH', quantity: 3, required: true },
    ],
  },
  {
    code: 'SPA_ENTERPRISE_2026',
    name: 'Spa Enterprise',
    description: 'Custom multi-branch spa chains with custom limits, APIs, and dedicated onboarding.',
    displayOrder: 205,
    metadata: {
      ...spaMeta,
      includedCore: spaIncludedCore,
      customPricing: true,
      maxSpaLocations: null,
      maxTherapists: null,
      maxTreatmentRooms: null,
      maxProperties: null,
      maxOutlets: null,
      maxTerminals: null,
      maxUsers: null,
    },
    products: [
      { code: 'PLAN_SPA_ENTERPRISE_2026', quantity: null, required: true },
      { code: 'MODULE_SPA_CORE', quantity: null, required: true },
      { code: 'MODULE_SPA_PACKAGES', quantity: null, required: true },
      { code: 'MODULE_SPA_COMMISSIONS', quantity: null, required: true },
      { code: 'MODULE_SPA_CONSUMABLES', quantity: null, required: true },
      { code: 'MODULE_SPA_ONLINE_BOOKING', quantity: null, required: true },
      { code: 'MODULE_SPA_MULTI_BRANCH', quantity: null, required: true },
    ],
  },
];
