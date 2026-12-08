/**
 * Phase 2 launch catalogue.
 *
 * These are deliberately new codes.  Legacy plan/product rows are historical
 * commercial agreements and must not be updated by the Phase 2 sync.
 */
export const PHASE2_CATALOG_VERSION = 5;

export type Phase2Product = {
  code: string;
  name: string;
  type: 'BASE' | 'ADDON';
  metadata: Record<string, unknown>;
};

export type Phase2Price = {
  productCode: string;
  interval: 'month' | 'year' | 'one_time';
  amount: number;
  currency: string;
};

export type Phase2Plan = {
  code: string;
  name: string;
  description: string;
  displayOrder: number;
  metadata: Record<string, unknown>;
  products: Array<{ code: string; quantity: number | null; required: boolean }>;
};

const launch = { launchCatalog: true, catalogVersion: PHASE2_CATALOG_VERSION };
const includedCore = ['Front Desk', 'Reservations', 'Guest folios', 'Housekeeping', 'Night audit', 'Basic accounting', 'Standard reports', 'Offline Desktop Front Desk', 'Offline Desktop POS', 'Standard updates, security and backups'];

export const phase2Products: Phase2Product[] = [
  { code: 'PLAN_STARTER_LAUNCH_2026', name: 'Starter subscription — 2026 launch', type: 'BASE', metadata: { ...launch, family: 'PLAN' } },
  { code: 'PLAN_PROFESSIONAL_LAUNCH_2026', name: 'Professional subscription — 2026 launch', type: 'BASE', metadata: { ...launch, family: 'PLAN' } },
  { code: 'PLAN_BUSINESS_LAUNCH_2026', name: 'Business subscription — 2026 launch', type: 'BASE', metadata: { ...launch, family: 'PLAN' } },
  { code: 'PLAN_ENTERPRISE_LAUNCH_2026', name: 'Enterprise subscription — 2026 launch', type: 'BASE', metadata: { ...launch, family: 'PLAN', customPricing: true } },
  { code: 'MODULE_ADVANCED_INVENTORY', name: 'Advanced inventory operations', type: 'BASE', metadata: { ...launch, family: 'MODULE', offlineCapable: true, requiresPlanTier: 'PROFESSIONAL' } },
  { code: 'MODULE_CORPORATE', name: 'Corporate accounts and city ledger', type: 'BASE', metadata: { ...launch, family: 'MODULE', offlineCapable: true, requiresPlanTier: 'PROFESSIONAL' } },
  { code: 'MODULE_ADVANCED_FNB', name: 'Advanced food and beverage operations', type: 'BASE', metadata: { ...launch, family: 'MODULE', offlineCapable: true, requiresPlanTier: 'PROFESSIONAL' } },
  { code: 'SERVICE_STANDARD_SETUP', name: 'Standard property setup', type: 'ADDON', metadata: { ...launch, family: 'SERVICES', unit: 'PROJECT', sellable: true, oneTime: true, requestBased: true, requiresApproval: true, description: 'Optional assisted setup. Self-service setup and the standard setup guide are included with every plan. Each approved request is billed separately.' } },
  { code: 'SERVICE_PROFESSIONAL_ONBOARDING', name: 'Professional onboarding', type: 'ADDON', metadata: { ...launch, family: 'SERVICES', unit: 'PROJECT', sellable: true, oneTime: true, requestBased: true, requiresApproval: true, description: 'Guided implementation and go-live support. Each approved engagement is billed separately.' } },
  { code: 'SERVICE_ENTERPRISE_ONBOARDING', name: 'Enterprise onboarding', type: 'ADDON', metadata: { ...launch, family: 'SERVICES', unit: 'PROJECT', sellable: true, oneTime: true, requestBased: true, requiresApproval: true, description: 'Contracted implementation with agreed milestones. Each approved engagement is billed separately.' } },
  { code: 'SERVICE_DATA_MIGRATION', name: 'Data migration', type: 'ADDON', metadata: { ...launch, family: 'SERVICES', unit: 'PROJECT', sellable: true, oneTime: true, requestBased: true, requiresApproval: true, description: 'Scoped data preparation and import. Each approved migration request is billed separately.' } },
  { code: 'SERVICE_ONSITE_TRAINING', name: 'On-site training day', type: 'ADDON', metadata: { ...launch, family: 'SERVICES', unit: 'DAY', sellable: true, oneTime: true, requestBased: true, requiresApproval: true, description: 'On-site staff training delivered after an approved schedule and scope. Each approved training request is billed separately.' } },
  { code: 'SERVICE_CUSTOM_REPORTS', name: 'Custom report development', type: 'ADDON', metadata: { ...launch, family: 'SERVICES', unit: 'PROJECT', sellable: true, oneTime: true, requestBased: true, requiresApproval: true, description: 'Scoped report development with agreed acceptance criteria. Each approved request is billed separately.' } },
  { code: 'SERVICE_CUSTOM_INTEGRATION', name: 'Custom integration', type: 'ADDON', metadata: { ...launch, family: 'SERVICES', unit: 'PROJECT', sellable: true, oneTime: true, requestBased: true, requiresApproval: true, description: 'Scoped integration project with agreed milestones. Each approved request is billed separately.' } },
  { code: 'SERVICE_PREMIUM_SUPPORT', name: 'Premium support', type: 'ADDON', metadata: { ...launch, family: 'SERVICES', unit: 'FLAT', sellable: true, requiresApproval: true, recurring: true, description: 'Optional high-touch support billed monthly after approval.' } },
  { code: 'SERVICE_ACCOUNT_MANAGER', name: 'Dedicated account manager', type: 'ADDON', metadata: { ...launch, family: 'SERVICES', unit: 'FLAT', sellable: true, requiresApproval: true, recurring: true, description: 'Optional dedicated account management billed monthly after approval.' } },
];

export const phase2Prices: Phase2Price[] = [
  { productCode: 'PLAN_STARTER_LAUNCH_2026', interval: 'month', amount: 2500000, currency: 'ngn' },
  { productCode: 'PLAN_STARTER_LAUNCH_2026', interval: 'year', amount: 25000000, currency: 'ngn' },
  { productCode: 'PLAN_PROFESSIONAL_LAUNCH_2026', interval: 'month', amount: 4500000, currency: 'ngn' },
  { productCode: 'PLAN_PROFESSIONAL_LAUNCH_2026', interval: 'year', amount: 45000000, currency: 'ngn' },
  { productCode: 'PLAN_BUSINESS_LAUNCH_2026', interval: 'month', amount: 8500000, currency: 'ngn' },
  { productCode: 'PLAN_BUSINESS_LAUNCH_2026', interval: 'year', amount: 85000000, currency: 'ngn' },
  { productCode: 'PLAN_ENTERPRISE_LAUNCH_2026', interval: 'month', amount: 15000000, currency: 'ngn' },
  { productCode: 'SERVICE_STANDARD_SETUP', interval: 'one_time', amount: 5000000, currency: 'ngn' },
  { productCode: 'SERVICE_PROFESSIONAL_ONBOARDING', interval: 'one_time', amount: 10000000, currency: 'ngn' },
  { productCode: 'SERVICE_ENTERPRISE_ONBOARDING', interval: 'one_time', amount: 20000000, currency: 'ngn' },
  { productCode: 'SERVICE_DATA_MIGRATION', interval: 'one_time', amount: 5000000, currency: 'ngn' },
  { productCode: 'SERVICE_ONSITE_TRAINING', interval: 'one_time', amount: 7500000, currency: 'ngn' },
  { productCode: 'SERVICE_CUSTOM_REPORTS', interval: 'one_time', amount: 5000000, currency: 'ngn' },
  { productCode: 'SERVICE_CUSTOM_INTEGRATION', interval: 'one_time', amount: 15000000, currency: 'ngn' },
  { productCode: 'SERVICE_PREMIUM_SUPPORT', interval: 'month', amount: 2500000, currency: 'ngn' },
  { productCode: 'SERVICE_ACCOUNT_MANAGER', interval: 'month', amount: 5000000, currency: 'ngn' },
];

export const phase2Plans: Phase2Plan[] = [
  { code: 'STARTER_LAUNCH_2026', name: 'Starter', description: 'Core hotel operations for properties with up to 20 rooms.', displayOrder: 101, metadata: { ...launch, includedCore, maxRooms: 20, maxProperties: 1, maxUsers: 10, maxOutlets: 1, maxTerminals: 2 }, products: [{ code: 'PLAN_STARTER_LAUNCH_2026', quantity: 20, required: true }, { code: 'MODULE_PMS', quantity: 20, required: true }, { code: 'MODULE_OPERATIONS', quantity: 2, required: true }] },
  { code: 'PROFESSIONAL_LAUNCH_2026', name: 'Professional', description: 'The recommended operating platform for growing hotels with up to 50 rooms.', displayOrder: 102, metadata: { ...launch, includedCore, recommended: true, maxRooms: 50, maxProperties: 1, maxUsers: 30, maxOutlets: 5, maxTerminals: 8 }, products: [{ code: 'PLAN_PROFESSIONAL_LAUNCH_2026', quantity: 50, required: true }, { code: 'MODULE_PMS', quantity: 50, required: true }, { code: 'MODULE_OPERATIONS', quantity: 8, required: true }, { code: 'MODULE_ADVANCED_INVENTORY', quantity: 1, required: true }, { code: 'MODULE_CORPORATE', quantity: 1, required: true }, { code: 'MODULE_ADVANCED_FNB', quantity: 1, required: true }] },
  { code: 'BUSINESS_LAUNCH_2026', name: 'Business', description: 'Multi-property operations for portfolios with up to 100 rooms per property.', displayOrder: 103, metadata: { ...launch, includedCore, maxRooms: 100, maxProperties: 3, maxUsers: 75, maxOutlets: 10, maxTerminals: 20 }, products: [{ code: 'PLAN_BUSINESS_LAUNCH_2026', quantity: 100, required: true }, { code: 'MODULE_PMS', quantity: 100, required: true }, { code: 'MODULE_OPERATIONS', quantity: 20, required: true }, { code: 'MODULE_ENTERPRISE', quantity: 3, required: true }, { code: 'MODULE_ADVANCED_INVENTORY', quantity: 1, required: true }, { code: 'MODULE_CORPORATE', quantity: 1, required: true }, { code: 'MODULE_ADVANCED_FNB', quantity: 1, required: true }] },
  { code: 'ENTERPRISE_LAUNCH_2026', name: 'Enterprise', description: 'Contract-based controls and support for hotel groups.', displayOrder: 104, metadata: { ...launch, includedCore, maxRooms: null, maxProperties: null, maxUsers: null, maxOutlets: null, maxTerminals: null, customPricing: true }, products: [{ code: 'PLAN_ENTERPRISE_LAUNCH_2026', quantity: null, required: true }, { code: 'MODULE_PMS', quantity: null, required: true }, { code: 'MODULE_OPERATIONS', quantity: null, required: true }, { code: 'MODULE_ENTERPRISE', quantity: null, required: true }, { code: 'MODULE_ADVANCED_INVENTORY', quantity: null, required: true }, { code: 'MODULE_CORPORATE', quantity: null, required: true }, { code: 'MODULE_ADVANCED_FNB', quantity: null, required: true }] },
];
