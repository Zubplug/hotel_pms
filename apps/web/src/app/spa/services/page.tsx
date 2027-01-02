'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import {
  Brush,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  FolderPlus,
  HeartPulse,
  Layers,
  ListChecks,
  Pencil,
  Plus,
  Scissors,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  Users,
  Video,
  Wand2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { SpaImageInput } from '@/components/spa/SpaImageInput';
import { SpaStarterCatalogModal } from '@/components/spa/SpaStarterCatalogModal';
import {
  SpaEmptyState,
  SpaKpiCard,
  SpaPageHeader,
} from '@/components/spa/admin/SpaAdminPrimitives';
import { SpaSelect, type SpaSelectOption } from '@/components/spa/admin/SpaSelect';
import { generateSpaCode, generateSpaFieldKey } from '@/lib/spa/code-gen';
import { SPA_DELIVERY_MODE_LABELS, type SpaDeliveryMode } from '@/lib/spa/phase2-types';
import {
  SPA_DEPARTMENTS,
  SPA_DEPARTMENT_LABELS,
  SPA_RESOURCE_KINDS,
  SPA_RESOURCE_KIND_LABELS,
  SPA_ROOM_TYPES,
  SPA_ROOM_TYPE_LABELS,
  SPA_SERVICE_TYPES,
  SPA_SERVICE_TYPE_LABELS,
  resolveSpaDepartment,
  type SpaDepartment,
  type SpaResourceKind,
  type SpaServiceType,
} from '@hotel-pms/types';
import { cn } from '@/lib/utils';

type Category = { id: string; name: string; sortOrder: number; isActive: boolean };
type SpaServiceItem = {
  id: string;
  name: string;
  code: string;
  description: string | null;
  treatmentType: string;
  serviceType?: string | null;
  department?: string | null;
  durationMinutes: number;
  bufferMinutes: number;
  price: string | number;
  taxRate: string | number;
  taxTreatment: string;
  requiresRoomType: string | null;
  imageUrl?: string | null;
  supportedDeliveryModes?: string[];
  deliverySurcharges?: Partial<Record<SpaDeliveryMode, number>> | null;
  requiredTherapists?: number;
  allowPause: boolean;
  isActive: boolean;
  isConsultation?: boolean;
  consultationTier?: string | null;
  consultationChannels?: string[];
  category: { id: string; name: string } | null;
  posProduct: { id: string; itemCode: string | null; isActive: boolean } | null;
  variants?: Array<{
    id: string;
    name: string;
    code: string;
    price: string | number;
    durationMinutes: number;
    isDefault: boolean;
    isActive: boolean;
  }>;
  addonLinks?: Array<{
    id: string;
    addonId: string;
    variantId?: string | null;
    addon: { id: string; name: string; code: string; price: string | number; durationMinutes: number };
  }>;
  resourceRequirements?: Array<{
    id: string;
    variantId?: string | null;
    addonId?: string | null;
    resourceKind: string;
    resourceId?: string | null;
    quantity: number;
    allowFallback: boolean;
  }>;
  steps?: Array<{
    id: string;
    variantId?: string | null;
    sequence: number;
    name: string;
    durationMinutes: number;
    requiresTherapist: boolean;
    holdsTherapist: boolean;
    holdsResource: boolean;
    resourceKind?: string | null;
    isActive: boolean;
  }>;
  formFields?: Array<{
    id: string;
    variantId?: string | null;
    fieldKey: string;
    label: string;
    fieldType: string;
    required: boolean;
    isSafety: boolean;
    sortOrder: number;
    isActive?: boolean;
  }>;
  consentTemplates?: Array<{
    id: string;
    variantId?: string | null;
    title: string;
    body: string;
    version: string;
    requiresSignature: boolean;
    isActive?: boolean;
  }>;
  patchTestRequiredHours?: number | null;
};

type ResourceOption = { id: string; name: string; code: string; kind: string; status: string; isActive?: boolean };

type ServiceArchetypeKey =
  | 'SPA'
  | 'SALON'
  | 'BARBER'
  | 'NAILS'
  | 'BEAUTY'
  | 'MAKEUP'
  | 'WELLNESS'
  | 'CONSULTATION';

type OptionsTab = 'VARIANTS' | 'STATIONS' | 'STEPS' | 'SAFETY';

type ServiceFormState = {
  archetype: ServiceArchetypeKey;
  name: string;
  code: string;
  categoryId: string;
  department: SpaDepartment;
  treatmentType: SpaServiceType;
  durationMinutes: number;
  bufferMinutes: number;
  price: number;
  taxRate: number;
  taxTreatment: 'STANDARD' | 'ZERO_RATED' | 'EXEMPT';
  requiresRoomType: string;
  imageUrl: string;
  supportedDeliveryModes: SpaDeliveryMode[];
  deliverySurcharges: Record<string, string>;
  requiredTherapists: number;
  description: string;
  isConsultation: boolean;
  consultationTier: 'STANDARD' | 'PROFESSIONAL';
  consultationChannels: string[];
};

const DELIVERY_MODE_KEYS: SpaDeliveryMode[] = ['IN_SPA', 'HOTEL_ROOM', 'HOME_SERVICE', 'OFFICE_SERVICE'];

const ROOM_BASED_DEPARTMENTS = new Set<SpaDepartment>(['SPA', 'WELLNESS', 'BEAUTY', 'MAKEUP']);

const ARCHETYPES: Array<{
  key: ServiceArchetypeKey;
  label: string;
  shortDesc: string;
  icon: React.ComponentType<{ className?: string }>;
  department: SpaDepartment;
  defaultType: SpaServiceType;
  isConsultation: boolean;
  defaultDuration: number;
  defaultBuffer: number;
  defaultRoomType: string;
  allowedTypes: SpaServiceType[];
  defaultResourceKind: SpaResourceKind;
  relevantResourceKinds: SpaResourceKind[];
  defaultTabs: OptionsTab[];
  showPractitionersField: boolean;
  showDeliveryModesByDefault: boolean;
  showPatchTestRule: boolean;
  variantHint: string;
  variantPlaceholder: string;
  addonHint: string;
  addonPlaceholder: string;
  stepPlaceholder: string;
  namePlaceholder: string;
  codePrefix: string;
}> = [
  {
    key: 'SPA',
    label: 'Spa Treatment',
    shortDesc: 'Massages, facials & body rituals',
    icon: Sparkles,
    department: 'SPA',
    defaultType: 'MASSAGE',
    isConsultation: false,
    defaultDuration: 60,
    defaultBuffer: 15,
    defaultRoomType: 'SINGLE',
    allowedTypes: ['MASSAGE', 'FACIAL', 'BODY_TREATMENT', 'SCRUB', 'AROMATHERAPY', 'HYDROTHERAPY', 'OTHER'],
    defaultResourceKind: 'TREATMENT_ROOM',
    relevantResourceKinds: ['TREATMENT_ROOM', 'HYDRO', 'SAUNA', 'EQUIPMENT'],
    defaultTabs: ['VARIANTS', 'STATIONS', 'SAFETY'],
    showPractitionersField: true,
    showDeliveryModesByDefault: true,
    showPatchTestRule: false,
    variantHint: 'E.g. 60 min / 90 min / Couples',
    variantPlaceholder: 'e.g. 90-Min Deep Tissue',
    addonHint: 'E.g. Hot stones, Aromatherapy oil, Foot soak',
    addonPlaceholder: 'e.g. Hot stones',
    stepPlaceholder: 'e.g. Steam wrap / Body scrub',
    namePlaceholder: '60-Min Deep Tissue Massage',
    codePrefix: 'SPA',
  },
  {
    key: 'SALON',
    label: 'Hair Salon',
    shortDesc: 'Styling, washes, braids & care',
    icon: Scissors,
    department: 'SALON',
    defaultType: 'HAIR',
    isConsultation: false,
    defaultDuration: 60,
    defaultBuffer: 10,
    defaultRoomType: '',
    allowedTypes: ['HAIR', 'OTHER'],
    defaultResourceKind: 'HAIR_CHAIR',
    relevantResourceKinds: ['HAIR_CHAIR', 'EQUIPMENT'],
    defaultTabs: ['VARIANTS', 'STATIONS', 'STEPS', 'SAFETY'],
    showPractitionersField: false,
    showDeliveryModesByDefault: false,
    showPatchTestRule: true,
    variantHint: 'E.g. Short / Mid / Waist length, Knotless',
    variantPlaceholder: 'e.g. Long hair / Waist length',
    addonHint: 'E.g. Deep conditioning, Scalp treatment, Trim',
    addonPlaceholder: 'e.g. Scalp treatment',
    stepPlaceholder: 'e.g. Apply colour / Process / Wash',
    namePlaceholder: 'Silk Press & Blowout',
    codePrefix: 'HAIR',
  },
  {
    key: 'BARBER',
    label: 'Barber',
    shortDesc: 'Haircuts, fades & beard grooming',
    icon: Scissors,
    department: 'BARBER',
    defaultType: 'BARBER',
    isConsultation: false,
    defaultDuration: 45,
    defaultBuffer: 10,
    defaultRoomType: '',
    allowedTypes: ['BARBER', 'HAIR', 'OTHER'],
    defaultResourceKind: 'BARBER_CHAIR',
    relevantResourceKinds: ['BARBER_CHAIR', 'EQUIPMENT'],
    defaultTabs: ['VARIANTS', 'STATIONS'],
    showPractitionersField: false,
    showDeliveryModesByDefault: false,
    showPatchTestRule: false,
    variantHint: 'E.g. Adult / Kids, Cut only / Cut + Beard',
    variantPlaceholder: 'e.g. Cut + Beard trim',
    addonHint: 'E.g. Hair wash, Black mask, Hot towel shave',
    addonPlaceholder: 'e.g. Hot towel shave',
    stepPlaceholder: 'e.g. Apply dye / Process / Rinse',
    namePlaceholder: 'Executive Fade & Beard Sculpt',
    codePrefix: 'BARB',
  },
  {
    key: 'NAILS',
    label: 'Nails',
    shortDesc: 'Manicure, pedicure & nail fixing',
    icon: Brush,
    department: 'NAILS',
    defaultType: 'NAIL',
    isConsultation: false,
    defaultDuration: 60,
    defaultBuffer: 10,
    defaultRoomType: '',
    allowedTypes: ['NAIL', 'OTHER'],
    defaultResourceKind: 'NAIL_STATION',
    relevantResourceKinds: ['NAIL_STATION', 'EQUIPMENT'],
    defaultTabs: ['VARIANTS', 'STATIONS'],
    showPractitionersField: false,
    showDeliveryModesByDefault: false,
    showPatchTestRule: false,
    variantHint: 'E.g. Short / Long, Full set / Refill',
    variantPlaceholder: 'e.g. Full Set Acrylic (Long)',
    addonHint: 'E.g. Gel soak-off, Nail art, French tip',
    addonPlaceholder: 'e.g. Gel soak-off',
    stepPlaceholder: 'e.g. Soak-off / Prep / Sculpt',
    namePlaceholder: 'Deluxe Gel Manicure & Pedicure',
    codePrefix: 'NAIL',
  },
  {
    key: 'BEAUTY',
    label: 'Beauty & Aesthetics',
    shortDesc: 'Lashes, brows, waxing & skin',
    icon: Wand2,
    department: 'BEAUTY',
    defaultType: 'LASH_BROW',
    isConsultation: false,
    defaultDuration: 60,
    defaultBuffer: 10,
    defaultRoomType: 'SINGLE',
    allowedTypes: ['LASH_BROW', 'WAXING', 'AESTHETIC', 'FACIAL', 'OTHER'],
    defaultResourceKind: 'LASH_BED',
    relevantResourceKinds: ['LASH_BED', 'WAX_ROOM', 'TREATMENT_ROOM', 'EQUIPMENT'],
    defaultTabs: ['VARIANTS', 'STATIONS', 'SAFETY'],
    showPractitionersField: false,
    showDeliveryModesByDefault: false,
    showPatchTestRule: true,
    variantHint: 'E.g. Classic / Hybrid / Volume, Full set / Infill',
    variantPlaceholder: 'e.g. Full Set Hybrid Lashes',
    addonHint: 'E.g. Lash removal, Brow lamination, Jelly mask',
    addonPlaceholder: 'e.g. Lash removal',
    stepPlaceholder: 'e.g. Numbing / Treatment / Soothing',
    namePlaceholder: 'Hybrid Lash Extension & Brow Tint',
    codePrefix: 'BTY',
  },
  {
    key: 'MAKEUP',
    label: 'Makeup',
    shortDesc: 'Glam, bridal & editorial beauty',
    icon: Brush,
    department: 'MAKEUP',
    defaultType: 'MAKEUP',
    isConsultation: false,
    defaultDuration: 75,
    defaultBuffer: 15,
    defaultRoomType: '',
    allowedTypes: ['MAKEUP', 'OTHER'],
    defaultResourceKind: 'MAKEUP_STATION',
    relevantResourceKinds: ['MAKEUP_STATION', 'EQUIPMENT'],
    defaultTabs: ['VARIANTS', 'STATIONS'],
    showPractitionersField: true,
    showDeliveryModesByDefault: true,
    showPatchTestRule: false,
    variantHint: 'E.g. Soft glam / Full glam / Bridal',
    variantPlaceholder: 'e.g. Bridal Glam',
    addonHint: 'E.g. Strip lashes, Gele tying, Touch-up kit',
    addonPlaceholder: 'e.g. Gele tying',
    stepPlaceholder: 'e.g. Skin prep / Glam / Setting',
    namePlaceholder: 'Soft Glam Makeup Session',
    codePrefix: 'MKUP',
  },
  {
    key: 'WELLNESS',
    label: 'Wellness',
    shortDesc: 'Recovery, holistic & therapy',
    icon: HeartPulse,
    department: 'WELLNESS',
    defaultType: 'WELLNESS',
    isConsultation: false,
    defaultDuration: 60,
    defaultBuffer: 15,
    defaultRoomType: 'SINGLE',
    allowedTypes: ['WELLNESS', 'AROMATHERAPY', 'HYDROTHERAPY', 'MASSAGE', 'OTHER'],
    defaultResourceKind: 'TREATMENT_ROOM',
    relevantResourceKinds: ['TREATMENT_ROOM', 'HYDRO', 'SAUNA', 'EQUIPMENT'],
    defaultTabs: ['VARIANTS', 'STATIONS', 'SAFETY'],
    showPractitionersField: true,
    showDeliveryModesByDefault: true,
    showPatchTestRule: false,
    variantHint: 'E.g. 45 min / 60 min / 90 min session',
    variantPlaceholder: 'e.g. 90-Min Recovery Session',
    addonHint: 'E.g. Cupping, Breathwork, Herbal tea ritual',
    addonPlaceholder: 'e.g. Herbal tea ritual',
    stepPlaceholder: 'e.g. Warm-up / Therapy / Cool-down',
    namePlaceholder: 'Guided Wellness Recovery Session',
    codePrefix: 'WELL',
  },
  {
    key: 'CONSULTATION',
    label: 'Virtual Consultation',
    shortDesc: '1-on-1 chat, voice or video session',
    icon: Video,
    department: 'WELLNESS',
    defaultType: 'WELLNESS',
    isConsultation: true,
    defaultDuration: 30,
    defaultBuffer: 5,
    defaultRoomType: '',
    allowedTypes: ['WELLNESS', 'FACIAL', 'AESTHETIC', 'HAIR', 'LASH_BROW', 'MASSAGE', 'OTHER'],
    defaultResourceKind: 'OTHER',
    relevantResourceKinds: ['OTHER'],
    defaultTabs: ['VARIANTS', 'SAFETY'],
    showPractitionersField: false,
    showDeliveryModesByDefault: false,
    showPatchTestRule: false,
    variantHint: 'E.g. 15 min check-in / 45 min deep-dive',
    variantPlaceholder: 'e.g. 45-Min Skin Review',
    addonHint: 'E.g. Custom routine PDF, Follow-up chat',
    addonPlaceholder: 'e.g. Custom routine PDF',
    stepPlaceholder: 'e.g. Intake review / Call',
    namePlaceholder: '1-on-1 Skincare Consultation',
    codePrefix: 'CONS',
  },
];

const ARCHETYPE_BY_KEY = new Map(ARCHETYPES.map((a) => [a.key, a]));

function defaultFormForArchetype(key: ServiceArchetypeKey, defaultCategoryId = ''): ServiceFormState {
  const arch = ARCHETYPE_BY_KEY.get(key) ?? ARCHETYPES[0];
  return {
    archetype: arch.key,
    name: '',
    code: '',
    categoryId: defaultCategoryId,
    department: arch.department,
    treatmentType: arch.defaultType,
    durationMinutes: arch.defaultDuration,
    bufferMinutes: arch.defaultBuffer,
    price: arch.isConsultation ? 15000 : 35000,
    taxRate: 7.5,
    taxTreatment: 'STANDARD',
    requiresRoomType: arch.defaultRoomType,
    imageUrl: '',
    supportedDeliveryModes: ['IN_SPA'],
    deliverySurcharges: { HOTEL_ROOM: '', HOME_SERVICE: '', OFFICE_SERVICE: '' },
    requiredTherapists: 1,
    description: '',
    isConsultation: arch.isConsultation,
    consultationTier: 'STANDARD',
    consultationChannels: arch.isConsultation ? ['VIDEO', 'CHAT'] : ['CHAT'],
  };
}

function archetypeFromService(svc: SpaServiceItem): ServiceArchetypeKey {
  if (svc.isConsultation) return 'CONSULTATION';
  const dept = (svc.department || resolveSpaDepartment({ serviceType: svc.serviceType, treatmentType: svc.treatmentType })) as ServiceArchetypeKey;
  if (ARCHETYPE_BY_KEY.has(dept)) return dept;
  return 'SPA';
}

function SpaModal({
  open,
  onOpenChange,
  title,
  subtitle,
  eyebrow,
  maxWidth = 'max-w-2xl',
  footer,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  subtitle?: string;
  eyebrow?: string;
  maxWidth?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-[1000] bg-black/75 backdrop-blur-sm duration-150 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <DialogPrimitive.Popup
          className={cn(
            'fixed left-1/2 top-1/2 z-[1010] flex max-h-[92dvh] w-[calc(100%-1.25rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-white/[0.11] bg-[#08111e] text-slate-100 shadow-2xl shadow-black/70 outline-none sm:w-[calc(100%-2rem)]',
            'duration-150 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
            maxWidth,
          )}
        >
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-white/[0.08] bg-[#0c1624] px-4 py-3.5 sm:px-6 sm:py-4">
            <div className="min-w-0">
              {eyebrow && (
                <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#d894a3]">
                  {eyebrow}
                </p>
              )}
              <DialogPrimitive.Title className="mt-0.5 text-base font-semibold text-white sm:text-lg">
                {title}
              </DialogPrimitive.Title>
              {subtitle && (
                <p className="mt-0.5 text-xs text-slate-400">{subtitle}</p>
              )}
            </div>
            <DialogPrimitive.Close
              aria-label="Close modal"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/[0.09] bg-white/[0.03] text-slate-400 transition hover:bg-white/[0.09] hover:text-white"
            >
              <X className="h-4 w-4" />
            </DialogPrimitive.Close>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6">
            {children}
          </div>

          {footer && (
            <div className="shrink-0 border-t border-white/[0.08] bg-[#0c1624] px-4 py-3 sm:px-6 sm:py-3.5">
              {footer}
            </div>
          )}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export default function SpaServicesPage() {
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const [locationId, setLocationId] = useState<string>('');
  const [categories, setCategories] = useState<Category[]>([]);
  const [services, setServices] = useState<SpaServiceItem[]>([]);
  const [resources, setResources] = useState<ResourceOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Catalogue filters
  const [searchQuery, setSearchQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  // Modals
  const [serviceModalOpen, setServiceModalOpen] = useState(false);
  const [starterModalOpen, setStarterModalOpen] = useState(false);
  const [editingService, setEditingService] = useState<SpaServiceItem | null>(null);
  const [showAdvancedPricing, setShowAdvancedPricing] = useState(false);
  const [showAllServiceTypes, setShowAllServiceTypes] = useState(false);
  const [submitThenConfigure, setSubmitThenConfigure] = useState(false);

  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');

  const [optionsModalServiceId, setOptionsModalServiceId] = useState<string>('');
  const [optionsTab, setOptionsTab] = useState<OptionsTab>('VARIANTS');
  const [showAllConfigureOptions, setShowAllConfigureOptions] = useState(false);
  const [showAllStationKinds, setShowAllStationKinds] = useState(false);
  const [showExtraDeliveryOptions, setShowExtraDeliveryOptions] = useState(false);
  const [showExtraPractitioners, setShowExtraPractitioners] = useState(false);
  const [savingOption, setSavingOption] = useState(false);

  const [variantForm, setVariantForm] = useState({ name: '', code: '', price: 0, durationMinutes: 60 });
  const [editingVariantId, setEditingVariantId] = useState<string | null>(null);
  const [addonForm, setAddonForm] = useState({ name: '', code: '', price: 0, durationMinutes: 0 });
  const [requirementForm, setRequirementForm] = useState({
    resourceKind: 'HAIR_CHAIR' as SpaResourceKind,
    variantId: '',
    resourceId: '',
    quantity: 1,
    allowFallback: false,
  });
  const [stepForm, setStepForm] = useState({
    name: '',
    durationMinutes: 30,
    variantId: '',
    holdsTherapist: true,
    holdsResource: true,
    requiresTherapist: true,
  });
  const [fieldForm, setFieldForm] = useState({
    fieldKey: '',
    label: '',
    fieldType: 'TEXT',
    required: false,
    isSafety: false,
    options: '',
    variantId: '',
  });
  const [consentForm, setConsentForm] = useState({
    title: '',
    body: '',
    version: '1.0',
    requiresSignature: true,
    variantId: '',
  });
  const [patchTestDraft, setPatchTestDraft] = useState('');

  const [form, setForm] = useState<ServiceFormState>(() => defaultFormForArchetype('SPA'));

  const loadData = useCallback(async () => {
    const cached = getSpaViewCache<any>('spa_catalog_resources');
    if (cached) {
      setLocationId(cached.defaultLocationId || '');
      setCategories(cached.categories ?? []);
      setServices(cached.services ?? []);
      setResources((cached.resources ?? []) as ResourceOption[]);
      setLoading(false);
    } else {
      setLoading(true);
    }
    const res = await provider.spa.getCatalogAndResources();
    if (res.error) {
      if (!cached) toast.error(res.error);
    } else if (res.data) {
      setLocationId(res.data.defaultLocationId || '');
      setCategories(res.data.categories ?? []);
      setServices(res.data.services ?? []);
      setResources((res.data.resources ?? []) as ResourceOption[]);
      setSpaViewCache('spa_catalog_resources', res.data);
    }
    setLoading(false);
  }, [provider]);

  useSpaPageLoading(loading && services.length === 0);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const optionsService = useMemo(
    () => services.find((svc) => svc.id === optionsModalServiceId) ?? null,
    [services, optionsModalServiceId],
  );

  const optionsArchetype = useMemo(() => {
    if (!optionsService) return ARCHETYPES[0];
    return ARCHETYPE_BY_KEY.get(archetypeFromService(optionsService)) ?? ARCHETYPES[0];
  }, [optionsService]);

  const { visibleOptionsTabs, hasHiddenOptionsTabs, showPatchTestSection } = useMemo(() => {
    if (!optionsService) {
      return {
        visibleOptionsTabs: [] as Array<{ key: OptionsTab; label: string; icon: React.ComponentType<{ className?: string }> }>,
        hasHiddenOptionsTabs: false,
        showPatchTestSection: false,
      };
    }
    const allTabs: Array<{ key: OptionsTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
      { key: 'VARIANTS', label: 'Variants & Add-ons', icon: Layers },
      { key: 'STATIONS', label: 'Stations', icon: Settings2 },
      { key: 'STEPS', label: 'Steps', icon: ListChecks },
      { key: 'SAFETY', label: 'Safety & Consent', icon: ShieldCheck },
    ];
    const hasSavedStations = (optionsService.resourceRequirements?.length ?? 0) > 0;
    const hasSavedSteps = (optionsService.steps?.length ?? 0) > 0;
    const hasSavedPatchTest =
      optionsService.patchTestRequiredHours !== null &&
      optionsService.patchTestRequiredHours !== undefined &&
      Number(optionsService.patchTestRequiredHours) > 0;
    const hasSavedSafety =
      (optionsService.formFields?.length ?? 0) > 0 ||
      (optionsService.consentTemplates?.length ?? 0) > 0 ||
      hasSavedPatchTest;

    const applicable = allTabs.filter((tab) => {
      if (tab.key === 'VARIANTS') return true;
      if (showAllConfigureOptions) {
        if (optionsService.isConsultation && (tab.key === 'STATIONS' || tab.key === 'STEPS')) {
          return (tab.key === 'STATIONS' && hasSavedStations) || (tab.key === 'STEPS' && hasSavedSteps);
        }
        return true;
      }
      if (optionsArchetype.defaultTabs.includes(tab.key)) return true;
      if (tab.key === 'STATIONS' && hasSavedStations) return true;
      if (tab.key === 'STEPS' && hasSavedSteps) return true;
      if (tab.key === 'SAFETY' && hasSavedSafety) return true;
      return false;
    });

    const maxPossibleTabs = optionsService.isConsultation
      ? 2 + (hasSavedStations ? 1 : 0) + (hasSavedSteps ? 1 : 0)
      : allTabs.length;
    const patchTestVisible =
      showAllConfigureOptions || optionsArchetype.showPatchTestRule || hasSavedPatchTest;
    const hiddenTabExists = applicable.length < maxPossibleTabs;
    const hiddenPatchTestExists = !optionsService.isConsultation && !patchTestVisible;

    return {
      visibleOptionsTabs: applicable,
      hasHiddenOptionsTabs: !showAllConfigureOptions && (hiddenTabExists || hiddenPatchTestExists),
      showPatchTestSection: patchTestVisible,
    };
  }, [optionsService, optionsArchetype, showAllConfigureOptions]);

  const scopedResourceKindOptions: SpaSelectOption[] = useMemo(() => {
    const allowed = showAllStationKinds
      ? SPA_RESOURCE_KINDS
      : optionsArchetype.relevantResourceKinds;
    const unique = new Set<SpaResourceKind>(allowed);
    if (optionsService) {
      for (const req of optionsService.resourceRequirements ?? []) {
        unique.add(req.resourceKind as SpaResourceKind);
      }
    }
    return SPA_RESOURCE_KINDS.filter((kind) => unique.has(kind)).map((kind) => ({
      value: kind,
      label: SPA_RESOURCE_KIND_LABELS[kind],
    }));
  }, [optionsArchetype, optionsService, showAllStationKinds]);

  useEffect(() => {
    if (optionsService) {
      setPatchTestDraft(
        optionsService.patchTestRequiredHours !== null && optionsService.patchTestRequiredHours !== undefined
          ? String(optionsService.patchTestRequiredHours)
          : '',
      );
      const arch = ARCHETYPE_BY_KEY.get(archetypeFromService(optionsService));
      if (arch && arch.defaultResourceKind !== 'OTHER') {
        setRequirementForm((prev) => ({ ...prev, resourceKind: arch.defaultResourceKind, resourceId: '' }));
      }
    }
  }, [optionsService?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const serviceFilterDeptKey = useCallback((svc: SpaServiceItem): string => {
    if (svc.isConsultation) return 'CONSULTATION';
    return resolveSpaDepartment({
      department: svc.department,
      serviceType: svc.serviceType,
      treatmentType: svc.treatmentType,
    });
  }, []);

  const deptCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const svc of services) {
      const k = serviceFilterDeptKey(svc);
      map.set(k, (map.get(k) ?? 0) + 1);
    }
    return map;
  }, [services, serviceFilterDeptKey]);

  const filteredServices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return services.filter((svc) => {
      if (deptFilter !== 'ALL' && serviceFilterDeptKey(svc) !== deptFilter) return false;
      if (categoryFilter !== 'ALL') {
        if (categoryFilter === 'UNCATEGORIZED') {
          if (svc.category) return false;
        } else if (svc.category?.id !== categoryFilter) {
          return false;
        }
      }
      if (statusFilter === 'ACTIVE' && !svc.isActive) return false;
      if (statusFilter === 'PAUSED' && svc.isActive) return false;
      if (q) {
        const hay = [
          svc.name,
          svc.code,
          svc.category?.name,
          svc.posProduct?.itemCode,
          svc.department,
          svc.serviceType || svc.treatmentType,
          svc.isConsultation ? 'consultation virtual video chat voice' : '',
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [services, searchQuery, deptFilter, categoryFilter, statusFilter, serviceFilterDeptKey]);

  const activeCount = useMemo(() => services.filter((s) => s.isActive).length, [services]);
  const consultationCount = useMemo(() => services.filter((s) => s.isConsultation).length, [services]);

  const groupedFilteredServices = useMemo(() => {
    const orderMap = new Map(categories.map((c, idx) => [c.id, { sortOrder: c.sortOrder ?? idx * 10, name: c.name }]));
    const buckets = new Map<string, { key: string; name: string; sortOrder: number; items: SpaServiceItem[] }>();
    for (const svc of filteredServices) {
      const catId = svc.category?.id || 'UNCATEGORIZED';
      const meta = orderMap.get(catId);
      const name = meta?.name || svc.category?.name || 'Uncategorized';
      const sortOrder = catId === 'UNCATEGORIZED' ? 9999 : (meta?.sortOrder ?? 5000);
      const existing = buckets.get(catId);
      if (existing) {
        existing.items.push(svc);
      } else {
        buckets.set(catId, { key: catId, name, sortOrder, items: [svc] });
      }
    }
    return Array.from(buckets.values()).sort(
      (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name),
    );
  }, [filteredServices, categories]);

  const currentArchetype = ARCHETYPE_BY_KEY.get(form.archetype) ?? ARCHETYPES[0];

  const showBeautyMaintenanceTip =
    !form.isConsultation &&
    (form.department === 'NAILS' ||
      form.department === 'BEAUTY' ||
      form.treatmentType === 'NAIL' ||
      form.treatmentType === 'LASH_BROW' ||
      form.treatmentType === 'WAXING' ||
      form.treatmentType === 'AESTHETIC');

  const showLegacyRoomField =
    !form.isConsultation && ROOM_BASED_DEPARTMENTS.has(form.department);

  const hasNonInSpaDelivery = form.supportedDeliveryModes.some((mode) => mode !== 'IN_SPA');
  const showPractitionersSection =
    !form.isConsultation &&
    (currentArchetype.showPractitionersField || form.requiredTherapists > 1 || showExtraPractitioners);
  const showDeliveryModesSection =
    !form.isConsultation &&
    (currentArchetype.showDeliveryModesByDefault || hasNonInSpaDelivery || showExtraDeliveryOptions);

  useEffect(() => {
    if (!locationId || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('action') === 'new') {
      openCreateModal();
      params.delete('action');
      const next = params.toString();
      window.history.replaceState(null, '', `${window.location.pathname}${next ? `?${next}` : ''}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locationId]);

  function openCreateModal(archetype?: ServiceArchetypeKey) {
    const inferred: ServiceArchetypeKey =
      archetype ||
      (deptFilter !== 'ALL' && ARCHETYPE_BY_KEY.has(deptFilter as ServiceArchetypeKey)
        ? (deptFilter as ServiceArchetypeKey)
        : 'SPA');
    setEditingService(null);
    setForm(defaultFormForArchetype(inferred));
    setShowAdvancedPricing(false);
    setShowAllServiceTypes(false);
    setShowExtraDeliveryOptions(false);
    setShowExtraPractitioners(false);
    setSubmitThenConfigure(false);
    setServiceModalOpen(true);
  }

  function openEditModal(svc: SpaServiceItem) {
    const archKey = archetypeFromService(svc);
    const deliveryModes = (
      svc.supportedDeliveryModes?.length ? svc.supportedDeliveryModes : ['IN_SPA']
    ) as SpaDeliveryMode[];
    setEditingService(svc);
    setForm({
      archetype: archKey,
      name: svc.name,
      code: svc.code,
      categoryId: svc.category?.id ?? '',
      department: (svc.department || resolveSpaDepartment({ serviceType: svc.serviceType, treatmentType: svc.treatmentType })) as SpaDepartment,
      treatmentType: ((svc.serviceType || svc.treatmentType || 'OTHER') as SpaServiceType),
      durationMinutes: Number(svc.durationMinutes || 60),
      bufferMinutes: Number(svc.bufferMinutes ?? 15),
      price: Number(svc.price || 0),
      taxRate: Number(svc.taxRate ?? 7.5),
      taxTreatment: (svc.taxTreatment === 'ZERO_RATED' || svc.taxTreatment === 'EXEMPT' ? svc.taxTreatment : 'STANDARD'),
      requiresRoomType: svc.requiresRoomType || '',
      imageUrl: svc.imageUrl || '',
      supportedDeliveryModes: deliveryModes,
      deliverySurcharges: {
        HOTEL_ROOM: svc.deliverySurcharges?.HOTEL_ROOM != null ? String(svc.deliverySurcharges.HOTEL_ROOM) : '',
        HOME_SERVICE: svc.deliverySurcharges?.HOME_SERVICE != null ? String(svc.deliverySurcharges.HOME_SERVICE) : '',
        OFFICE_SERVICE: svc.deliverySurcharges?.OFFICE_SERVICE != null ? String(svc.deliverySurcharges.OFFICE_SERVICE) : '',
      },
      requiredTherapists: Number(svc.requiredTherapists || 1),
      description: svc.description || '',
      isConsultation: Boolean(svc.isConsultation),
      consultationTier: svc.consultationTier === 'PROFESSIONAL' ? 'PROFESSIONAL' : 'STANDARD',
      consultationChannels:
        svc.consultationChannels && svc.consultationChannels.length > 0
          ? svc.consultationChannels
          : ['CHAT'],
    });
    setShowAdvancedPricing(svc.taxTreatment !== 'STANDARD' || Number(svc.taxRate ?? 7.5) !== 7.5);
    setShowAllServiceTypes(false);
    setShowExtraDeliveryOptions(deliveryModes.some((mode) => mode !== 'IN_SPA'));
    setShowExtraPractitioners(Number(svc.requiredTherapists || 1) > 1);
    setSubmitThenConfigure(false);
    setServiceModalOpen(true);
  }

  function openOptionsModal(svc: SpaServiceItem, initialTab?: OptionsTab) {
    setOptionsModalServiceId(svc.id);
    setOptionsTab(initialTab || (svc.isConsultation ? 'SAFETY' : 'VARIANTS'));
    setShowAllConfigureOptions(false);
    setShowAllStationKinds(false);
    setEditingVariantId(null);
    setVariantForm({
      name: '',
      code: '',
      price: Number(svc.price) || 0,
      durationMinutes: Number(svc.durationMinutes) || 60,
    });
  }

  function selectArchetype(key: ServiceArchetypeKey) {
    const arch = ARCHETYPE_BY_KEY.get(key) ?? ARCHETYPES[0];
    setShowAllServiceTypes(false);
    setShowExtraDeliveryOptions(false);
    setShowExtraPractitioners(false);
    setForm((prev) => ({
      ...prev,
      archetype: arch.key,
      department: arch.department,
      treatmentType: arch.defaultType,
      isConsultation: arch.isConsultation,
      durationMinutes: editingService ? prev.durationMinutes : arch.defaultDuration,
      bufferMinutes: editingService ? prev.bufferMinutes : arch.defaultBuffer,
      requiresRoomType: arch.defaultRoomType,
      requiredTherapists: arch.isConsultation ? 1 : prev.requiredTherapists,
      supportedDeliveryModes: arch.isConsultation ? ['IN_SPA'] : prev.supportedDeliveryModes,
      consultationChannels: arch.isConsultation
        ? prev.consultationChannels.length > 0
          ? prev.consultationChannels
          : ['VIDEO', 'CHAT']
        : prev.consultationChannels,
    }));
  }

  function toggleDeliveryMode(mode: SpaDeliveryMode) {
    setForm((prev) => {
      const exists = prev.supportedDeliveryModes.includes(mode);
      const next = exists
        ? prev.supportedDeliveryModes.filter((m) => m !== mode)
        : [...prev.supportedDeliveryModes, mode];
      return { ...prev, supportedDeliveryModes: next.length > 0 ? next : ['IN_SPA'] };
    });
  }

  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!locationId || !newCategoryName.trim()) return;
    setSaving(true);
    const res = await provider.spa.mutateSetup('services', 'POST', {
      kind: 'CATEGORY',
      spaLocationId: locationId,
      name: newCategoryName.trim(),
    });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    setNewCategoryName('');
    toast.success('Category created');
    await loadData();
  }

  async function handleSaveService(e: React.FormEvent) {
    e.preventDefault();
    if (!locationId) {
      toast.error('Please configure a Spa location in Settings first.');
      return;
    }
    if (form.isConsultation && form.consultationChannels.length === 0) {
      toast.error('Select at least one consultation channel (Chat, Voice, or Video).');
      return;
    }

    const effectiveCode = generateSpaCode(
      currentArchetype.codePrefix,
      form.name,
      services.map((s) => s.code),
    );
    const surchargePayload: Record<string, number> = {};
    if (!form.isConsultation) {
      for (const mode of ['HOTEL_ROOM', 'HOME_SERVICE', 'OFFICE_SERVICE'] as const) {
        const raw = form.deliverySurcharges[mode];
        if (raw !== '' && Number.isFinite(Number(raw)) && Number(raw) >= 0) {
          surchargePayload[mode] = Number(raw);
        }
      }
    }

    const payload = {
      categoryId: form.categoryId || null,
      name: form.name.trim(),
      description: form.description.trim() || null,
      department: form.department,
      serviceType: form.treatmentType,
      treatmentType: form.treatmentType,
      durationMinutes: Number(form.durationMinutes),
      bufferMinutes: form.isConsultation ? 0 : Number(form.bufferMinutes),
      price: Number(form.price),
      taxRate: Number(form.taxRate),
      taxTreatment: form.taxTreatment,
      requiresRoomType: form.isConsultation ? null : form.requiresRoomType || null,
      imageUrl: form.imageUrl.trim() || null,
      supportedDeliveryModes: form.isConsultation ? ['IN_SPA'] : form.supportedDeliveryModes,
      deliverySurcharges: Object.keys(surchargePayload).length > 0 ? surchargePayload : null,
      requiredTherapists: form.isConsultation ? 1 : Number(form.requiredTherapists || 1),
      allowPause: true,
      isConsultation: form.isConsultation,
      consultationTier: form.isConsultation ? form.consultationTier : 'STANDARD',
      consultationChannels: form.isConsultation ? form.consultationChannels : [],
    };

    setSaving(true);
    const res = editingService
      ? await provider.spa.mutateSetup('services', 'PATCH', { id: editingService.id, ...payload })
      : await provider.spa.mutateSetup('services', 'POST', {
          kind: 'SERVICE',
          spaLocationId: locationId,
          code: effectiveCode,
          ...payload,
        });
    setSaving(false);

    if (res.error) {
      toast.error(res.error);
      return;
    }

    const savedId = (res.data?.service?.id as string | undefined) ?? editingService?.id;
    toast.success(
      editingService
        ? 'Service updated & synced with Spa POS'
        : 'Service created & synced with Spa POS',
    );
    setServiceModalOpen(false);
    await loadData();
    if (!editingService && submitThenConfigure && savedId) {
      setOptionsModalServiceId(savedId);
      setOptionsTab(form.isConsultation ? 'SAFETY' : 'VARIANTS');
    }
    setEditingService(null);
    setSubmitThenConfigure(false);
  }

  async function saveVariant(serviceId: string) {
    if (!variantForm.name.trim()) {
      toast.error('Enter a variant name.');
      return;
    }
    const parentService = services.find((s) => s.id === serviceId);
    const parentPrice = Number(parentService?.price ?? 0);
    const nextPrice = Number(variantForm.price);
    if (!Number.isFinite(nextPrice) || nextPrice < 0) {
      toast.error('Enter a valid variant price.');
      return;
    }
    if (parentPrice > 0 && nextPrice === 0) {
      toast.error(`Enter a price greater than ₦0 (service price is ₦${parentPrice.toLocaleString()}).`);
      return;
    }
    setSavingOption(true);
    const res = editingVariantId
      ? await provider.spa.mutateSetup(`services/${serviceId}/variants`, 'PATCH', {
          id: editingVariantId,
          name: variantForm.name.trim(),
          price: nextPrice,
          durationMinutes: Number(variantForm.durationMinutes),
        })
      : await provider.spa.mutateSetup(`services/${serviceId}/variants`, 'POST', {
          name: variantForm.name.trim(),
          code: generateSpaCode(
            'VAR',
            variantForm.name,
            (parentService?.variants ?? []).map((v) => v.code),
          ),
          price: nextPrice,
          durationMinutes: Number(variantForm.durationMinutes),
        });
    setSavingOption(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(editingVariantId ? 'Variant updated' : 'Variant added');
    setEditingVariantId(null);
    setVariantForm({
      name: '',
      code: '',
      price: parentPrice,
      durationMinutes: Number(parentService?.durationMinutes ?? 60),
    });
    await loadData();
  }

  async function createAddon(serviceId: string) {
    if (!addonForm.name.trim()) {
      toast.error('Enter an add-on name.');
      return;
    }
    const existingCodes = (services.find((s) => s.id === serviceId)?.addonLinks ?? []).map((l) => l.addon.code);
    const autoCode = generateSpaCode('ADD', addonForm.name, existingCodes);
    setSavingOption(true);
    const res = await provider.spa.mutateSetup(`services/${serviceId}/add-ons`, 'POST', {
      name: addonForm.name.trim(),
      code: autoCode,
      price: Number(addonForm.price),
      durationMinutes: Number(addonForm.durationMinutes),
    });
    setSavingOption(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Add-on added');
    setAddonForm({ name: '', code: '', price: 0, durationMinutes: 0 });
    await loadData();
  }

  async function saveResourceRequirements(
    svc: SpaServiceItem,
    nextRequirements: Array<{
      variantId?: string | null;
      addonId?: string | null;
      resourceKind: string;
      resourceId?: string | null;
      quantity: number;
      allowFallback: boolean;
    }>,
  ) {
    setSavingOption(true);
    const res = await provider.spa.mutateSetup('services', 'PATCH', {
      id: svc.id,
      resourceRequirements: nextRequirements.map((req) => ({
        variantId: req.variantId ?? null,
        addonId: req.addonId ?? null,
        resourceKind: req.resourceKind,
        resourceId: req.resourceId ?? null,
        quantity: Number(req.quantity || 1),
        allowFallback: Boolean(req.allowFallback),
      })),
    });
    setSavingOption(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Resource requirements saved');
    setRequirementForm((prev) => ({ ...prev, variantId: '', resourceId: '', quantity: 1, allowFallback: false }));
    await loadData();
  }

  async function createStep(serviceId: string) {
    if (!stepForm.name.trim()) {
      toast.error('Enter a step name.');
      return;
    }
    setSavingOption(true);
    const res = await provider.spa.mutateSetup(`services/${serviceId}/steps`, 'POST', {
      name: stepForm.name.trim(),
      durationMinutes: Number(stepForm.durationMinutes || 0),
      variantId: stepForm.variantId || null,
      requiresTherapist: stepForm.requiresTherapist,
      holdsTherapist: stepForm.holdsTherapist,
      holdsResource: stepForm.holdsResource,
    });
    setSavingOption(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Step added');
    setStepForm({ name: '', durationMinutes: 30, variantId: '', holdsTherapist: true, holdsResource: true, requiresTherapist: true });
    await loadData();
  }

  async function deleteStep(serviceId: string, stepId: string) {
    setSavingOption(true);
    const res = await provider.spa.mutateSetup(`services/${serviceId}/steps`, 'DELETE', { id: stepId });
    setSavingOption(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Step removed');
    await loadData();
  }

  async function createField(serviceId: string) {
    if (!fieldForm.label.trim()) {
      toast.error('Enter a question label.');
      return;
    }
    const existingKeys = (services.find((s) => s.id === serviceId)?.formFields ?? []).map((f) => f.fieldKey);
    const autoKey = generateSpaFieldKey(fieldForm.label, existingKeys);
    setSavingOption(true);
    const res = await provider.spa.mutateSetup(`services/${serviceId}/forms`, 'POST', {
      kind: 'FIELD',
      variantId: fieldForm.variantId || null,
      fieldKey: autoKey,
      label: fieldForm.label.trim(),
      fieldType: fieldForm.fieldType,
      options: fieldForm.options
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean),
      required: fieldForm.required,
      isSafety: fieldForm.isSafety,
    });
    setSavingOption(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Intake field added');
    setFieldForm({ fieldKey: '', label: '', fieldType: 'TEXT', required: false, isSafety: false, options: '', variantId: '' });
    await loadData();
  }

  async function deleteField(serviceId: string, fieldId: string) {
    setSavingOption(true);
    const res = await provider.spa.mutateSetup(`services/${serviceId}/forms`, 'DELETE', { kind: 'FIELD', id: fieldId });
    setSavingOption(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Intake field removed');
    await loadData();
  }

  async function createConsent(serviceId: string) {
    if (!consentForm.title.trim() || !consentForm.body.trim()) {
      toast.error('Enter consent title and body.');
      return;
    }
    setSavingOption(true);
    const res = await provider.spa.mutateSetup(`services/${serviceId}/forms`, 'POST', {
      kind: 'CONSENT',
      variantId: consentForm.variantId || null,
      title: consentForm.title.trim(),
      body: consentForm.body.trim(),
      version: consentForm.version.trim() || '1.0',
      requiresSignature: consentForm.requiresSignature,
    });
    setSavingOption(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Consent template added');
    setConsentForm({ title: '', body: '', version: '1.0', requiresSignature: true, variantId: '' });
    await loadData();
  }

  async function deleteConsent(serviceId: string, templateId: string) {
    setSavingOption(true);
    const res = await provider.spa.mutateSetup(`services/${serviceId}/forms`, 'DELETE', { kind: 'CONSENT', id: templateId });
    setSavingOption(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Consent template removed');
    await loadData();
  }

  async function savePatchTest(serviceId: string, value: string) {
    setSavingOption(true);
    const res = await provider.spa.mutateSetup('services', 'PATCH', {
      id: serviceId,
      patchTestRequiredHours: value === '' ? null : Number(value),
    });
    setSavingOption(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Patch test rule saved');
    await loadData();
  }

  const [deleteTarget, setDeleteTarget] = useState<SpaServiceItem | null>(null);
  const [deletingService, setDeletingService] = useState(false);

  async function toggleServiceActive(service: SpaServiceItem) {
    const res = await provider.spa.mutateSetup('services', 'PATCH', {
      id: service.id,
      isActive: !service.isActive,
    });
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(service.isActive ? 'Service deactivated' : 'Service reactivated');
    await loadData();
  }

  async function confirmDeleteService() {
    if (!deleteTarget) return;
    setDeletingService(true);
    const res = await provider.spa.mutateSetup('services', 'DELETE', {
      kind: 'SERVICE',
      id: deleteTarget.id,
    });
    setDeletingService(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    const payload = res.data as { message?: string; deactivated?: boolean } | null;
    if (payload?.deactivated) {
      toast.info(payload.message || `${deleteTarget.name} was deactivated to protect past booking history.`);
    } else {
      toast.success(payload?.message || `${deleteTarget.name} deleted.`);
    }
    setDeleteTarget(null);
    await loadData();
  }

  // Reusable custom dropdown options
  const categoryOptions: SpaSelectOption[] = useMemo(
    () => [
      { value: '', label: 'Uncategorized', description: 'Show directly under department menu' },
      ...categories.map((cat) => ({
        value: cat.id,
        label: cat.name,
        badge: `${services.filter((s) => s.category?.id === cat.id).length}`,
      })),
    ],
    [categories, services],
  );

  const filterCategoryOptions: SpaSelectOption[] = useMemo(
    () => [
      { value: 'ALL', label: 'All Categories' },
      { value: 'UNCATEGORIZED', label: 'Uncategorized' },
      ...categories.map((cat) => ({ value: cat.id, label: cat.name })),
    ],
    [categories],
  );

  const departmentSelectOptions: SpaSelectOption[] = useMemo(
    () =>
      SPA_DEPARTMENTS.map((dept) => ({
        value: dept,
        label: SPA_DEPARTMENT_LABELS[dept],
      })),
    [],
  );

  const serviceTypeSelectOptions: SpaSelectOption[] = useMemo(() => {
    const pool = showAllServiceTypes ? SPA_SERVICE_TYPES : currentArchetype.allowedTypes;
    const uniquePool = pool.includes(form.treatmentType) ? pool : [form.treatmentType, ...pool];
    return uniquePool.map((type) => ({
      value: type,
      label: SPA_SERVICE_TYPE_LABELS[type] || type,
    }));
  }, [showAllServiceTypes, currentArchetype, form.treatmentType]);

  const roomTypeSelectOptions: SpaSelectOption[] = useMemo(
    () => [
      { value: '', label: 'Any Room', description: 'No fixed legacy room type required' },
      ...SPA_ROOM_TYPES.map((rt) => ({
        value: rt,
        label: SPA_ROOM_TYPE_LABELS[rt],
      })),
    ],
    [],
  );

  const practitionersOptions: SpaSelectOption[] = [
    { value: '1', label: '1 Specialist (Standard)', description: 'Individual treatment or session' },
    { value: '2', label: '2 Specialists', description: 'Four-hands massage or couples ritual' },
    { value: '3', label: '3 Specialists', description: 'VIP trio ritual' },
    { value: '4', label: '4 Specialists', description: 'Group suite service' },
  ];

  const taxTreatmentOptions: SpaSelectOption[] = [
    { value: 'STANDARD', label: 'Standard VAT', description: 'Applies configured tax rate' },
    { value: 'ZERO_RATED', label: 'Zero-Rated (0%)', description: 'Taxable at zero percent' },
    { value: 'EXEMPT', label: 'Tax Exempt', description: 'Excluded from tax calculation' },
  ];

  const consultationTierOptions: SpaSelectOption[] = [
    { value: 'STANDARD', label: 'Standard (1-on-1)', description: 'General skin, hair or wellness advice' },
    { value: 'PROFESSIONAL', label: 'Professional (Premium)', description: 'Specialist assessment & written summary' },
  ];

  const statusFilterOptions: SpaSelectOption[] = [
    { value: 'ALL', label: 'All Statuses' },
    { value: 'ACTIVE', label: 'Active Only' },
    { value: 'PAUSED', label: 'Paused Only' },
  ];

  const fieldTypeOptions: SpaSelectOption[] = [
    { value: 'TEXT', label: 'Short Text' },
    { value: 'TEXTAREA', label: 'Paragraph' },
    { value: 'SELECT', label: 'Dropdown Options' },
    { value: 'CHECKBOX', label: 'Yes / No Checkbox' },
    { value: 'DATE', label: 'Date Picker' },
    { value: 'NUMBER', label: 'Number' },
  ];

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5">
      <SpaPageHeader
        eyebrow="Catalogue & Pricing"
        title="Treatments & Service Catalogue"
        description="Configure Spa treatments, Salon, Barber, Nails, Beauty & Maintenance, Makeup, Wellness, and Virtual Consultations. Every service auto-syncs with Spa POS."
        actions={
          <>
            {!isDesktopMode && (
              <button
                type="button"
                onClick={() => setStarterModalOpen(true)}
                disabled={!locationId}
                className="inline-flex items-center gap-1.5 rounded-xl border border-teal-500/30 bg-teal-500/10 px-3.5 py-2 text-xs font-semibold text-teal-200 transition hover:bg-teal-500/20 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Starter Catalog
              </button>
            )}
            <button
              type="button"
              onClick={() => setCategoryModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.11] bg-[#0c1624] px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.06]"
            >
              <FolderPlus className="h-3.5 w-3.5 text-[#d894a3]" />
              Categories ({categories.length})
            </button>
            <button
              type="button"
              onClick={() => openCreateModal()}
              disabled={!locationId}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-4 py-2 text-xs font-semibold text-[#15080d] transition hover:brightness-105 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              Add Service
            </button>
          </>
        }
      />

      {/* KPI Summary */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <SpaKpiCard
          label="Total Services"
          value={services.length}
          sublabel={`${activeCount} active · ${services.length - activeCount} paused`}
          icon={Sparkles}
          tone="rose"
        />
        <SpaKpiCard
          label="Departments Active"
          value={deptCounts.size}
          sublabel={deptCounts.size === 0 ? 'Add first service' : 'Enabled on portal & POS'}
          icon={Layers}
          tone="teal"
        />
        <SpaKpiCard
          label="Virtual Consultations"
          value={consultationCount}
          sublabel="Chat, Voice & Video"
          icon={Video}
          tone="sky"
        />
        <SpaKpiCard
          label="Menu Categories"
          value={categories.length}
          sublabel="Organize customer menu"
          icon={Tag}
          tone="gold"
        />
      </div>

      {/* Filters & Search */}
      <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#0c1624] p-3.5 sm:p-4">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_180px_160px]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search service name, code, category or POS SKU…"
              className="h-9 w-full rounded-xl border border-white/[0.09] bg-[#08111e] pl-9 pr-3 text-xs text-white placeholder:text-slate-500 outline-none focus:border-[#d894a3]/50"
            />
          </div>
          <SpaSelect
            size="sm"
            value={categoryFilter}
            onValueChange={setCategoryFilter}
            options={filterCategoryOptions}
            placeholder="All Categories"
            aria-label="Filter by category"
          />
          <SpaSelect
            size="sm"
            value={statusFilter}
            onValueChange={setStatusFilter}
            options={statusFilterOptions}
            searchable={false}
            placeholder="All Statuses"
            aria-label="Filter by status"
          />
        </div>

        {/* Department Pills */}
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setDeptFilter('ALL')}
            className={cn(
              'rounded-full border px-3 py-1 text-[11px] font-semibold transition',
              deptFilter === 'ALL'
                ? 'border-[#d894a3]/50 bg-[#d894a3]/20 text-[#f0c0ca]'
                : 'border-white/[0.08] bg-[#08111e] text-slate-400 hover:text-white',
            )}
          >
            All ({services.length})
          </button>
          {ARCHETYPES.map((arch) => {
            const count = deptCounts.get(arch.key) ?? 0;
            if (count === 0 && deptFilter !== arch.key && services.length > 0) return null;
            return (
              <button
                key={arch.key}
                type="button"
                onClick={() => setDeptFilter(arch.key)}
                className={cn(
                  'inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[11px] font-semibold transition',
                  deptFilter === arch.key
                    ? arch.key === 'CONSULTATION'
                      ? 'border-sky-400/45 bg-sky-500/20 text-sky-200'
                      : 'border-[#d894a3]/50 bg-[#d894a3]/20 text-[#f0c0ca]'
                    : 'border-white/[0.08] bg-[#08111e] text-slate-400 hover:text-white',
                )}
              >
                {arch.key === 'CONSULTATION' && <Video className="h-3 w-3" />}
                {arch.label} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Catalogue List */}
      <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4 sm:p-5">
        {loading ? (
          <div className="space-y-3 py-2 animate-pulse">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-20 rounded-xl border border-white/[0.06] bg-[#08111e]" />
            ))}
          </div>
        ) : services.length === 0 ? (
          <SpaEmptyState
            icon={Sparkles}
            title="Start building your service menu"
            description="Choose a service type below to launch the guided setup popup with only the fields needed for that department."
            action={
              <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                {ARCHETYPES.slice(0, 5).map((arch) => (
                  <button
                    key={arch.key}
                    type="button"
                    onClick={() => openCreateModal(arch.key)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.11] bg-[#0c1624] px-3 py-2 text-xs font-semibold text-slate-100 transition hover:border-[#d894a3]/50 hover:bg-[#d894a3]/10"
                  >
                    <arch.icon className="h-3.5 w-3.5 text-[#d894a3]" />
                    {arch.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => openCreateModal('CONSULTATION')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/35 bg-sky-500/10 px-3 py-2 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/20"
                >
                  <Video className="h-3.5 w-3.5" />
                  Virtual Consultation
                </button>
              </div>
            }
          />
        ) : filteredServices.length === 0 ? (
          <SpaEmptyState
            compact
            icon={Search}
            title="No services match your filters"
            description="Try clearing your search or switching to All Departments."
            action={
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setDeptFilter('ALL');
                  setCategoryFilter('ALL');
                  setStatusFilter('ALL');
                }}
                className="rounded-xl border border-white/[0.12] bg-white/[0.05] px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/[0.1]"
              >
                Reset Filters
              </button>
            }
          />
        ) : (
          <div className="space-y-6">
            {groupedFilteredServices.map((group) => {
              const activeInGroup = group.items.filter((s) => s.isActive).length;
              const inactiveInGroup = group.items.length - activeInGroup;
              return (
                <section key={group.key} className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] pb-2">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-[#d894a3]" />
                      <h3 className="text-xs font-bold uppercase tracking-[0.12em] text-slate-200">
                        {group.name}
                      </h3>
                    </div>
                    <span className="rounded-full border border-white/[0.09] bg-white/[0.04] px-2.5 py-0.5 text-[10px] font-semibold text-slate-300">
                      {activeInGroup} active{inactiveInGroup > 0 ? ` · ${inactiveInGroup} inactive` : ''}
                    </span>
                  </div>
                  <div className="space-y-2.5">
                    {group.items.map((svc) => {
              const deptKey = serviceFilterDeptKey(svc);
              const isConsult = Boolean(svc.isConsultation);
              const configSummary = [
                (svc.variants?.length ?? 0) > 0 ? `${svc.variants!.length} variants` : null,
                (svc.addonLinks?.length ?? 0) > 0 ? `${svc.addonLinks!.length} add-ons` : null,
                (svc.resourceRequirements?.length ?? 0) > 0 ? `${svc.resourceRequirements!.length} stations` : null,
                (svc.steps?.length ?? 0) > 0 ? `${svc.steps!.length} steps` : null,
                (svc.formFields?.length ?? 0) > 0 ? `${svc.formFields!.length} intake` : null,
                (svc.consentTemplates?.length ?? 0) > 0 ? `${svc.consentTemplates!.length} consent` : null,
              ].filter(Boolean);

              return (
                <div
                  key={svc.id}
                  className={cn(
                    'flex flex-col gap-3 rounded-xl border bg-[#08111e] p-3.5 transition sm:flex-row sm:items-center sm:justify-between sm:p-4',
                    svc.isActive ? 'border-white/[0.07] hover:border-white/[0.14]' : 'border-white/[0.04] opacity-75',
                  )}
                >
                  <div className="flex min-w-0 items-start gap-3">
                    {svc.imageUrl ? (
                      <img
                        src={svc.imageUrl}
                        alt={svc.name}
                        className="h-12 w-12 shrink-0 rounded-xl border border-white/[0.09] object-cover sm:h-14 sm:w-14"
                      />
                    ) : (
                      <div
                        className={cn(
                          'flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border sm:h-14 sm:w-14',
                          isConsult
                            ? 'border-sky-400/25 bg-sky-500/10 text-sky-300'
                            : 'border-[#d894a3]/20 bg-[#d894a3]/[0.08] text-[#d894a3]',
                        )}
                      >
                        {isConsult ? <Video className="h-5 w-5" /> : <Sparkles className="h-5 w-5" />}
                      </div>
                    )}

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-semibold text-white">{svc.name}</span>
                        <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                          {svc.code}
                        </span>
                        <span
                          className={cn(
                            'rounded-md px-1.5 py-0.5 text-[10px] font-semibold',
                            isConsult
                              ? 'border border-sky-400/30 bg-sky-500/15 text-sky-200'
                              : 'bg-indigo-500/15 text-indigo-200',
                          )}
                        >
                          {isConsult
                            ? 'Virtual Consultation'
                            : SPA_DEPARTMENT_LABELS[(deptKey as SpaDepartment)] || svc.department || 'Spa'}
                        </span>
                        {!isConsult && (
                          <span className="rounded-md bg-cyan-500/15 px-1.5 py-0.5 text-[10px] text-cyan-200">
                            {SPA_SERVICE_TYPE_LABELS[(svc.serviceType || svc.treatmentType) as keyof typeof SPA_SERVICE_TYPE_LABELS] || svc.serviceType || svc.treatmentType}
                          </span>
                        )}
                        {svc.category && (
                          <span className="rounded-md bg-rose-500/15 px-1.5 py-0.5 text-[10px] text-rose-200">
                            {svc.category.name}
                          </span>
                        )}
                        {(svc.requiredTherapists ?? 1) > 1 && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                            <Users className="h-3 w-3" /> {svc.requiredTherapists} Staff
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3 text-slate-500" />
                          {svc.durationMinutes} min{!isConsult && svc.bufferMinutes > 0 ? ` (+${svc.bufferMinutes}m buffer)` : ''}
                        </span>
                        {isConsult ? (
                          <span className="text-sky-300/90">
                            {svc.consultationTier === 'PROFESSIONAL' ? 'Professional' : 'Standard'} ·{' '}
                            {(svc.consultationChannels?.length ? svc.consultationChannels : ['CHAT']).join(', ')}
                          </span>
                        ) : (
                          <span>
                            {(svc.supportedDeliveryModes?.length ? svc.supportedDeliveryModes : ['IN_SPA'])
                              .map((m) => SPA_DELIVERY_MODE_LABELS[m as SpaDeliveryMode]?.split(' /')[0] || m)
                              .join(', ')}
                          </span>
                        )}
                        {svc.posProduct?.itemCode && (
                          <span className="font-mono text-slate-500">SKU: {svc.posProduct.itemCode}</span>
                        )}
                      </div>

                      {configSummary.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {configSummary.map((label) => (
                            <span
                              key={label}
                              className="rounded-md border border-white/[0.06] bg-white/[0.03] px-1.5 py-0.5 text-[10px] text-slate-300"
                            >
                              {label}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.05] pt-2.5 sm:justify-end sm:border-t-0 sm:pt-0">
                    <span className="text-sm font-bold text-emerald-300 tabular-nums">
                      {(svc.variants?.length ?? 0) > 0 ? 'from ' : ''}₦{Number(svc.price).toLocaleString()}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditModal(svc)}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/[0.11] bg-white/[0.04] px-2.5 py-1.5 text-[11px] font-medium text-slate-100 transition hover:bg-white/[0.1]"
                      >
                        <Pencil className="h-3 w-3" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => openOptionsModal(svc)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#d894a3]/30 bg-[#d894a3]/10 px-2.5 py-1.5 text-[11px] font-semibold text-[#f0c0ca] transition hover:bg-[#d894a3]/20"
                      >
                        <Settings2 className="h-3 w-3" />
                        Configure
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleServiceActive(svc)}
                        className={cn(
                          'rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition',
                          svc.isActive
                            ? 'border-amber-400/30 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
                            : 'border-emerald-400/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20',
                        )}
                        title={svc.isActive ? 'Hide from booking & POS while keeping history' : 'Make active again'}
                      >
                        {svc.isActive ? 'Deactivate' : 'Reactivate'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(svc)}
                        aria-label={`Delete ${svc.name}`}
                        title={`Delete ${svc.name}`}
                        className="inline-flex items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 transition hover:bg-rose-500/20"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>

      {/* Delete / Deactivate Confirmation Modal */}
      <SpaModal
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !deletingService) setDeleteTarget(null);
        }}
        eyebrow="Catalogue Action"
        title={deleteTarget ? `Delete "${deleteTarget.name}"?` : 'Delete Service'}
        subtitle="If this treatment has never been booked, it will be permanently removed. If it has past booking history, it will be safely deactivated to protect your records and accounting."
        maxWidth="max-w-md"
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={deletingService}
              onClick={() => setDeleteTarget(null)}
              className="rounded-xl border border-white/[0.11] px-4 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.06] disabled:opacity-50"
            >
              Cancel
            </button>
            {deleteTarget?.isActive && (
              <button
                type="button"
                disabled={deletingService}
                onClick={async () => {
                  const target = deleteTarget;
                  setDeleteTarget(null);
                  await toggleServiceActive(target);
                }}
                className="rounded-xl border border-amber-400/35 bg-amber-500/15 px-4 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
              >
                Deactivate Instead
              </button>
            )}
            <button
              type="button"
              disabled={deletingService}
              onClick={() => void confirmDeleteService()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500 px-4 py-2 text-xs font-bold text-white hover:bg-rose-400 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {deletingService ? 'Removing…' : 'Confirm Delete'}
            </button>
          </div>
        }
      >
        <div className="rounded-xl border border-rose-500/25 bg-rose-500/[0.07] p-3.5 text-xs text-rose-100/90 leading-relaxed">
          Deactivating hides the treatment from the online booking portal and Spa POS immediately without deleting historical reports, receipts, or past appointments.
        </div>
      </SpaModal>

      {/* Add / Edit Service Popup Modal */}
      <SpaModal
        open={serviceModalOpen}
        onOpenChange={(open) => {
          setServiceModalOpen(open);
          if (!open) {
            setEditingService(null);
            setSubmitThenConfigure(false);
          }
        }}
        eyebrow={editingService ? 'Edit Service' : 'New Catalogue Item'}
        title={editingService ? `Edit ${editingService.name}` : 'Add Treatment or Service'}
        subtitle={
          form.isConsultation
            ? 'Virtual consultation setup — only 1-on-1 channels, tier, duration, and pricing are shown.'
            : 'Fields adapt automatically to the service type you pick. Linked to Spa POS automatically.'
        }
        maxWidth="max-w-3xl"
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setServiceModalOpen(false)}
              className="rounded-xl border border-white/[0.11] px-4 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.06]"
            >
              Cancel
            </button>
            {!editingService && (
              <button
                type="submit"
                form="spa-service-form"
                disabled={saving || !locationId}
                onClick={() => setSubmitThenConfigure(true)}
                className="rounded-xl border border-teal-400/35 bg-teal-500/15 px-4 py-2 text-xs font-semibold text-teal-200 transition hover:bg-teal-500/25 disabled:opacity-50"
              >
                {saving && submitThenConfigure ? 'Saving…' : 'Create & Configure Options'}
              </button>
            )}
            <button
              type="submit"
              form="spa-service-form"
              disabled={saving || !locationId}
              onClick={() => setSubmitThenConfigure(false)}
              className="rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-5 py-2 text-xs font-semibold text-[#15080d] transition hover:brightness-105 disabled:opacity-50"
            >
              {saving && !submitThenConfigure
                ? 'Saving…'
                : editingService
                  ? 'Save Changes'
                  : 'Create Service'}
            </button>
          </div>
        }
      >
        <form id="spa-service-form" onSubmit={handleSaveService} className="space-y-5">
          {/* Step 1: Service Type / Archetype Picker */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                1. Service Type
              </span>
              <span className="text-[10px] text-slate-500">
                Tailors fields automatically
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {ARCHETYPES.map((arch) => {
                const selected = form.archetype === arch.key;
                const Icon = arch.icon;
                return (
                  <button
                    key={arch.key}
                    type="button"
                    onClick={() => selectArchetype(arch.key)}
                    className={cn(
                      'group flex flex-col items-start rounded-xl border p-2.5 text-left transition',
                      selected
                        ? arch.key === 'CONSULTATION'
                          ? 'border-sky-400/60 bg-sky-500/15 ring-1 ring-sky-400/30'
                          : 'border-[#d894a3]/60 bg-[#d894a3]/[0.14] ring-1 ring-[#d894a3]/25'
                        : 'border-white/[0.08] bg-[#0c1624] hover:border-white/[0.16]',
                    )}
                  >
                    <div className="flex w-full items-center justify-between gap-1">
                      <span
                        className={cn(
                          'flex h-7 w-7 items-center justify-center rounded-lg border',
                          selected
                            ? arch.key === 'CONSULTATION'
                              ? 'border-sky-400/40 bg-sky-500/20 text-sky-200'
                              : 'border-[#d894a3]/40 bg-[#d894a3]/20 text-[#f0c0ca]'
                            : 'border-white/[0.08] bg-[#08111e] text-slate-400 group-hover:text-slate-200',
                        )}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      {selected && (
                        <Check
                          className={cn(
                            'h-3.5 w-3.5',
                            arch.key === 'CONSULTATION' ? 'text-sky-300' : 'text-[#d894a3]',
                          )}
                        />
                      )}
                    </div>
                    <div className="mt-2 text-xs font-semibold text-white">{arch.label}</div>
                    <div className="mt-0.5 line-clamp-1 text-[10px] text-slate-400">{arch.shortDesc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {showBeautyMaintenanceTip && (
            <div className="rounded-xl border border-rose-400/20 bg-rose-500/[0.07] px-3 py-2 text-[11px] leading-relaxed text-rose-200/90">
              <span className="font-semibold text-rose-100">Beauty &amp; Maintenance routing:</span>{' '}
              Use <span className="font-medium">Nails</span> for <em>pedicure, manicure &amp; nail fixing</em>, and{' '}
              <span className="font-medium">Lash &amp; Brow</span> / <span className="font-medium">Beauty</span> for{' '}
              <em>lash extensions &amp; brow tinting</em>. They automatically appear on the Beauty &amp; Maintenance portal page and POS tab.
            </div>
          )}

          {/* Step 2: Core Details */}
          <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#0c1624]/80 p-3.5 sm:p-4">
            <span className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              2. Core Details
            </span>

            <div>
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-medium text-slate-300">
                  {form.isConsultation ? 'Consultation Name *' : 'Service / Treatment Name *'}
                </label>
                <span className="rounded-md border border-white/[0.08] bg-[#08111e] px-2 py-0.5 font-mono text-[10px] text-slate-400">
                  {editingService ? `Code: ${editingService.code}` : 'Code auto-generated on save'}
                </span>
              </div>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder={currentArchetype.namePlaceholder}
                className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-sm text-white placeholder:text-slate-500 outline-none focus:border-[#d894a3]/60"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Department</label>
                <SpaSelect
                  value={form.department}
                  onValueChange={(val) =>
                    setForm((prev) => ({ ...prev, department: val as SpaDepartment }))
                  }
                  options={departmentSelectOptions}
                  searchable={false}
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-1">
                  <label className="text-xs font-medium text-slate-300">Sub-Type</label>
                  <button
                    type="button"
                    onClick={() => setShowAllServiceTypes((v) => !v)}
                    className="text-[10px] text-slate-400 hover:text-white"
                  >
                    {showAllServiceTypes ? 'Suggested' : 'Show all'}
                  </button>
                </div>
                <SpaSelect
                  value={form.treatmentType}
                  onValueChange={(val) => {
                    const nextType = val as SpaServiceType;
                    setForm((prev) => ({
                      ...prev,
                      treatmentType: nextType,
                      department: prev.isConsultation ? prev.department : resolveSpaDepartment({ serviceType: nextType }),
                    }));
                  }}
                  options={serviceTypeSelectOptions}
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-1">
                  <label className="text-xs font-medium text-slate-300">Menu Category</label>
                  <button
                    type="button"
                    onClick={() => setCategoryModalOpen(true)}
                    className="text-[10px] font-semibold text-teal-300 hover:text-teal-200"
                  >
                    + New
                  </button>
                </div>
                <SpaSelect
                  value={form.categoryId}
                  onValueChange={(val) => setForm((prev) => ({ ...prev, categoryId: val }))}
                  options={categoryOptions}
                  placeholder="Uncategorized"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">Description (optional)</label>
              <textarea
                rows={2}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder={
                  form.isConsultation
                    ? 'Explain what guests receive during this consultation (assessment, product plan, follow-up)…'
                    : 'Short highlights shown to customers on the booking portal and POS…'
                }
                className="w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 py-2 text-xs text-white placeholder:text-slate-500 outline-none focus:border-[#d894a3]/60"
              />
            </div>
          </div>

          {/* Step 3: Pricing & Duration */}
          <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#0c1624]/80 p-3.5 sm:p-4">
            <span className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
              3. Pricing &amp; Duration
            </span>
            <div className={cn('grid grid-cols-1 gap-3', form.isConsultation ? 'sm:grid-cols-2' : 'sm:grid-cols-3')}>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Price (NGN) *</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={form.price}
                  onChange={(e) => setForm({ ...form, price: Number(e.target.value) })}
                  className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-sm text-white tabular-nums outline-none focus:border-[#d894a3]/60"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Duration (min) *</label>
                <input
                  type="number"
                  min={5}
                  max={480}
                  required
                  value={form.durationMinutes}
                  onChange={(e) => setForm({ ...form, durationMinutes: Number(e.target.value) })}
                  className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-sm text-white tabular-nums outline-none focus:border-[#d894a3]/60"
                />
              </div>
              {!form.isConsultation && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Turnaround Buffer (min)</label>
                  <input
                    type="number"
                    min={0}
                    max={120}
                    value={form.bufferMinutes}
                    onChange={(e) => setForm({ ...form, bufferMinutes: Number(e.target.value) })}
                    className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-sm text-white tabular-nums outline-none focus:border-[#d894a3]/60"
                  />
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowAdvancedPricing((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-white"
            >
              {showAdvancedPricing ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              Tax Settings ({form.taxTreatment === 'STANDARD' ? `${form.taxRate}% VAT` : form.taxTreatment.replace('_', ' ')})
            </button>

            {showAdvancedPricing && (
              <div className="grid grid-cols-1 gap-3 border-t border-white/[0.06] pt-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Tax Treatment</label>
                  <SpaSelect
                    value={form.taxTreatment}
                    onValueChange={(val) =>
                      setForm((prev) => ({
                        ...prev,
                        taxTreatment: val as 'STANDARD' | 'ZERO_RATED' | 'EXEMPT',
                        taxRate: val === 'STANDARD' ? (prev.taxRate || 7.5) : 0,
                      }))
                    }
                    options={taxTreatmentOptions}
                    searchable={false}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Tax Rate (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    max={100}
                    disabled={form.taxTreatment !== 'STANDARD'}
                    value={form.taxRate}
                    onChange={(e) => setForm({ ...form, taxRate: Number(e.target.value) })}
                    className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-sm text-white outline-none focus:border-[#d894a3]/60 disabled:opacity-50"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Step 4: Context-Specific Settings */}
          {form.isConsultation ? (
            <div className="space-y-3 rounded-2xl border border-sky-400/25 bg-sky-500/[0.06] p-3.5 sm:p-4">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-sky-300">
                <Video className="h-3.5 w-3.5" />
                4. Consultation Settings
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Consultation Tier</label>
                  <SpaSelect
                    value={form.consultationTier}
                    onValueChange={(val) =>
                      setForm((prev) => ({ ...prev, consultationTier: val as 'STANDARD' | 'PROFESSIONAL' }))
                    }
                    options={consultationTierOptions}
                    searchable={false}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Allowed Channels *</label>
                  <div className="flex flex-wrap gap-2">
                    {(['CHAT', 'VOICE', 'VIDEO'] as const).map((ch) => {
                      const active = form.consultationChannels.includes(ch);
                      return (
                        <button
                          key={ch}
                          type="button"
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              consultationChannels: active
                                ? prev.consultationChannels.filter((c) => c !== ch)
                                : [...prev.consultationChannels, ch],
                            }))
                          }
                          className={cn(
                            'rounded-xl border px-3 py-2 text-xs font-semibold transition',
                            active
                              ? 'border-sky-400/50 bg-sky-500/20 text-sky-100'
                              : 'border-white/[0.1] bg-[#08111e] text-slate-400 hover:text-white',
                          )}
                        >
                          {ch === 'CHAT' ? 'Chat' : ch === 'VOICE' ? 'Voice' : 'Video'}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
              <p className="text-[11px] text-sky-200/80">
                Virtual consultations run 1-on-1 online. Physical room types, turnaround buffers, and off-site callout fees are automatically hidden.
              </p>
            </div>
          ) : (
            <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#0c1624]/80 p-3.5 sm:p-4">
              <span className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                4. Room, Staff &amp; Delivery
              </span>

              {(showPractitionersSection || showLegacyRoomField) && (
                <div className={cn('grid grid-cols-1 gap-3', showPractitionersSection && showLegacyRoomField ? 'sm:grid-cols-2' : 'sm:grid-cols-1')}>
                  {showPractitionersSection && (
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-300">Practitioners Required</label>
                      <SpaSelect
                        value={String(form.requiredTherapists)}
                        onValueChange={(val) =>
                          setForm((prev) => ({ ...prev, requiredTherapists: Number(val || 1) }))
                        }
                        options={practitionersOptions}
                        searchable={false}
                      />
                    </div>
                  )}
                  {showLegacyRoomField && (
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-300">
                        Room Type (for legacy rooms)
                      </label>
                      <SpaSelect
                        value={form.requiresRoomType}
                        onValueChange={(val) => setForm((prev) => ({ ...prev, requiresRoomType: val }))}
                        options={roomTypeSelectOptions}
                        searchable={false}
                      />
                    </div>
                  )}
                </div>
              )}

              {!showLegacyRoomField && (
                <p className="rounded-xl border border-white/[0.06] bg-[#08111e] px-3 py-2 text-[11px] text-slate-400">
                  Assign specific <span className="text-slate-200">{SPA_RESOURCE_KIND_LABELS[currentArchetype.defaultResourceKind]}</span> stations after saving via <span className="text-[#f0c0ca]">Configure → Stations</span>.
                </p>
              )}

              {showDeliveryModesSection && (
                <div className="space-y-2 pt-1">
                  <label className="block text-xs font-medium text-slate-300">
                    Delivery Modes &amp; Callout Fees (Optional Override)
                  </label>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {DELIVERY_MODE_KEYS.map((mode) => {
                      const enabled = form.supportedDeliveryModes.includes(mode);
                      return (
                        <div
                          key={mode}
                          className={cn(
                            'flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition',
                            enabled
                              ? 'border-[#d894a3]/40 bg-[#d894a3]/[0.08]'
                              : 'border-white/[0.08] bg-[#08111e]',
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => toggleDeliveryMode(mode)}
                            className="flex min-w-0 items-center gap-2 text-left text-slate-200"
                          >
                            <span
                              className={cn(
                                'flex h-4 w-4 shrink-0 items-center justify-center rounded border',
                                enabled
                                  ? 'border-[#d894a3] bg-[#d894a3] text-[#15080d]'
                                  : 'border-white/25 bg-transparent',
                              )}
                            >
                              {enabled && <Check className="h-3 w-3" />}
                            </span>
                            <span className="truncate">{SPA_DELIVERY_MODE_LABELS[mode]}</span>
                          </button>
                          {enabled && mode !== 'IN_SPA' && (
                            <input
                              type="number"
                              min={0}
                              placeholder="Fee ₦"
                              value={form.deliverySurcharges[mode] ?? ''}
                              onChange={(e) =>
                                setForm((prev) => ({
                                  ...prev,
                                  deliverySurcharges: { ...prev.deliverySurcharges, [mode]: e.target.value },
                                }))
                              }
                              className="h-7 w-24 shrink-0 rounded-lg border border-white/[0.1] bg-[#08111e] px-2 text-[11px] text-white outline-none focus:border-[#d894a3]/50"
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {(!showPractitionersSection || !showDeliveryModesSection) && (
                <div className="flex flex-wrap gap-2 pt-0.5">
                  {!showPractitionersSection && (
                    <button
                      type="button"
                      onClick={() => setShowExtraPractitioners(true)}
                      className="rounded-lg border border-white/[0.09] bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-medium text-slate-300 transition hover:bg-white/[0.08] hover:text-white"
                    >
                      + Multi-specialist
                    </button>
                  )}
                  {!showDeliveryModesSection && (
                    <button
                      type="button"
                      onClick={() => setShowExtraDeliveryOptions(true)}
                      className="rounded-lg border border-white/[0.09] bg-white/[0.03] px-2.5 py-1.5 text-[11px] font-medium text-slate-300 transition hover:bg-white/[0.08] hover:text-white"
                    >
                      + Delivery &amp; Callout Fees
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Step 5: Photo */}
          <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624]/80 p-3.5 sm:p-4">
            <SpaImageInput
              label="Service Photo (shown on Booking Portal & Spa POS)"
              value={form.imageUrl}
              onChange={(url) => setForm((prev) => ({ ...prev, imageUrl: url }))}
            />
          </div>
        </form>
      </SpaModal>

      {/* Categories Popup Modal */}
      <SpaModal
        open={categoryModalOpen}
        onOpenChange={setCategoryModalOpen}
        eyebrow="Menu Organization"
        title="Manage Categories"
        subtitle="Group services neatly on the online booking portal and Spa POS."
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <form onSubmit={handleAddCategory} className="flex gap-2">
            <input
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              placeholder="e.g. Couples Rituals, Bridal Prep"
              className="h-10 min-w-0 flex-1 rounded-xl border border-white/[0.1] bg-[#0c1624] px-3 text-sm text-white placeholder:text-slate-500 outline-none focus:border-[#d894a3]/60"
            />
            <button
              type="submit"
              disabled={saving || !newCategoryName.trim() || !locationId}
              className="shrink-0 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-4 text-xs font-semibold text-[#15080d] hover:brightness-105 disabled:opacity-50"
            >
              Add
            </button>
          </form>

          {categories.length === 0 ? (
            <p className="rounded-xl border border-dashed border-white/[0.09] py-6 text-center text-xs text-slate-500">
              No categories yet. Add your first category above.
            </p>
          ) : (
            <div className="space-y-1.5">
              {categories.map((cat) => {
                const count = services.filter((s) => s.category?.id === cat.id).length;
                return (
                  <div
                    key={cat.id}
                    className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-[#0c1624] px-3.5 py-2.5 text-xs"
                  >
                    <span className="font-medium text-white">{cat.name}</span>
                    <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] text-slate-300">
                      {count} service{count === 1 ? '' : 's'}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </SpaModal>

      {/* Advanced Service Configuration Popup Modal */}
      <SpaModal
        open={Boolean(optionsService)}
        onOpenChange={(open) => {
          if (!open) {
            setOptionsModalServiceId('');
            setShowAllConfigureOptions(false);
            setShowAllStationKinds(false);
          }
        }}
        eyebrow="Advanced Setup"
        title={optionsService ? optionsService.name : 'Configure Service'}
        subtitle={
          optionsService
            ? `${optionsService.code} · ${optionsService.durationMinutes} min · ₦${Number(optionsService.price).toLocaleString()}`
            : undefined
        }
        maxWidth="max-w-3xl"
      >
        {optionsService && (
          <div className="space-y-4">
            {/* Modal Tabs (tailored per service type; saved data always stays visible) */}
            <div className="flex items-center gap-2">
              <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto rounded-xl border border-white/[0.07] bg-[#0c1624] p-1 sm:flex-wrap">
                {visibleOptionsTabs.map((tab) => {
                  const Icon = tab.icon;
                  const active = optionsTab === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setOptionsTab(tab.key)}
                      className={cn(
                        'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition whitespace-nowrap sm:flex-1',
                        active
                          ? 'bg-[#d894a3]/20 text-[#f0c0ca]'
                          : 'text-slate-400 hover:bg-white/[0.04] hover:text-white',
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {tab.label}
                    </button>
                  );
                })}
              </div>
              {(hasHiddenOptionsTabs || showAllConfigureOptions) && (
                <button
                  type="button"
                  onClick={() => {
                    const next = !showAllConfigureOptions;
                    setShowAllConfigureOptions(next);
                    if (!next && !optionsArchetype.defaultTabs.includes(optionsTab)) {
                      setOptionsTab(optionsArchetype.defaultTabs[0] ?? 'VARIANTS');
                    }
                  }}
                  className="shrink-0 rounded-xl border border-white/[0.1] bg-white/[0.03] px-2.5 py-2 text-[11px] font-medium text-slate-300 transition hover:bg-white/[0.08] hover:text-white whitespace-nowrap"
                >
                  {showAllConfigureOptions ? 'Less options' : '+ More options'}
                </button>
              )}
            </div>

            {optionsTab === 'VARIANTS' && (
              <div className="grid gap-4 sm:grid-cols-2">
                {/* Variants */}
                <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4">
                  <div>
                    <p className="text-xs font-semibold text-white">Variants / Options</p>
                    <p className="text-[11px] text-slate-400">{optionsArchetype.variantHint}</p>
                  </div>
                  {(optionsService.variants ?? []).length > 0 && (
                    <div className="space-y-1.5">
                      {(optionsService.variants ?? []).map((v) => {
                        const rawVariantPrice = Number(v.price);
                        const parentPrice = Number(optionsService.price ?? 0);
                        const isFallbackPrice = rawVariantPrice === 0 && parentPrice > 0;
                        return (
                          <div key={v.id} className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#08111e] px-2.5 py-1.5 text-[11px]">
                            <span className="min-w-0 truncate font-medium text-white">
                              {v.name} <span className="font-mono text-slate-400">({v.code})</span>
                            </span>
                            <div className="flex shrink-0 items-center gap-2">
                              <span className={cn('tabular-nums', isFallbackPrice ? 'text-amber-300' : 'text-emerald-300')}>
                                {v.durationMinutes}m · ₦{(isFallbackPrice ? parentPrice : rawVariantPrice).toLocaleString()}
                                {isFallbackPrice ? ' (base)' : ''}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingVariantId(v.id);
                                  setVariantForm({
                                    name: v.name,
                                    code: v.code,
                                    price: isFallbackPrice ? parentPrice : rawVariantPrice,
                                    durationMinutes: Number(v.durationMinutes) || 60,
                                  });
                                }}
                                title="Edit variant"
                                className="rounded p-1 text-slate-400 hover:bg-white/[0.06] hover:text-white"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="col-span-2">
                      <label className="mb-1 block text-[10px] font-medium text-slate-400">Variant name</label>
                      <input
                        value={variantForm.name}
                        onChange={(e) => setVariantForm({ ...variantForm, name: e.target.value })}
                        placeholder={optionsArchetype.variantPlaceholder}
                        className="h-9 w-full rounded-lg border border-white/[0.09] bg-[#08111e] px-2.5 text-xs text-white outline-none focus:border-[#d894a3]/50"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[10px] font-medium text-slate-400">Price (₦)</label>
                      <input
                        type="number"
                        min={0}
                        value={variantForm.price}
                        onChange={(e) => setVariantForm({ ...variantForm, price: Number(e.target.value) })}
                        placeholder={`e.g. ${Number(optionsService.price ?? 0)}`}
                        className="h-9 w-full rounded-lg border border-white/[0.09] bg-[#08111e] px-2.5 text-xs text-white outline-none focus:border-[#d894a3]/50"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[10px] font-medium text-slate-400">Duration (min)</label>
                      <input
                        type="number"
                        min={5}
                        value={variantForm.durationMinutes}
                        onChange={(e) => setVariantForm({ ...variantForm, durationMinutes: Number(e.target.value) })}
                        placeholder="Minutes"
                        className="h-9 w-full rounded-lg border border-white/[0.09] bg-[#08111e] px-2.5 text-xs text-white outline-none focus:border-[#d894a3]/50"
                      />
                    </div>
                  </div>
                  <div className="flex gap-2">
                    {editingVariantId && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingVariantId(null);
                          setVariantForm({
                            name: '',
                            code: '',
                            price: Number(optionsService.price) || 0,
                            durationMinutes: Number(optionsService.durationMinutes) || 60,
                          });
                        }}
                        className="rounded-xl border border-white/[0.12] px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-white/[0.05]"
                      >
                        Cancel
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={savingOption}
                      onClick={() => void saveVariant(optionsService.id)}
                      className="flex-1 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] py-2 text-xs font-semibold text-[#15080d] hover:brightness-105 disabled:opacity-50"
                    >
                      {editingVariantId ? 'Update Variant' : 'Save Variant'}
                    </button>
                  </div>
                </div>

                {/* Add-ons */}
                <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4">
                  <div>
                    <p className="text-xs font-semibold text-white">Optional Add-ons</p>
                    <p className="text-[11px] text-slate-400">{optionsArchetype.addonHint}</p>
                  </div>
                  {(optionsService.addonLinks ?? []).length > 0 && (
                    <div className="space-y-1.5">
                      {(optionsService.addonLinks ?? []).map((link) => (
                        <div key={link.id} className="flex items-center justify-between rounded-lg border border-white/[0.07] bg-[#08111e] px-2.5 py-1.5 text-[11px]">
                          <span className="font-medium text-white">{link.addon.name}</span>
                          <span className="text-teal-300 tabular-nums">
                            +{link.addon.durationMinutes}m · +₦{Number(link.addon.price).toLocaleString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      value={addonForm.name}
                      onChange={(e) => setAddonForm({ ...addonForm, name: e.target.value })}
                      placeholder={`Add-on name (${optionsArchetype.addonPlaceholder})`}
                      className="col-span-2 h-9 rounded-lg border border-white/[0.09] bg-[#08111e] px-2.5 text-xs text-white outline-none focus:border-[#d894a3]/50"
                    />
                    <input
                      type="number"
                      min={0}
                      value={addonForm.price}
                      onChange={(e) => setAddonForm({ ...addonForm, price: Number(e.target.value) })}
                      placeholder="Extra ₦"
                      className="h-9 rounded-lg border border-white/[0.09] bg-[#08111e] px-2.5 text-xs text-white outline-none focus:border-[#d894a3]/50"
                    />
                    <input
                      type="number"
                      min={0}
                      value={addonForm.durationMinutes}
                      onChange={(e) => setAddonForm({ ...addonForm, durationMinutes: Number(e.target.value) })}
                      placeholder="Extra min"
                      className="h-9 rounded-lg border border-white/[0.09] bg-[#08111e] px-2.5 text-xs text-white outline-none focus:border-[#d894a3]/50"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={savingOption}
                    onClick={() => void createAddon(optionsService.id)}
                    className="w-full rounded-xl border border-white/[0.12] bg-white/[0.06] py-2 text-xs font-semibold text-white hover:bg-white/[0.12] disabled:opacity-50"
                  >
                    Save Add-on
                  </button>
                </div>
              </div>
            )}

            {optionsTab === 'STATIONS' && (
              <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4">
                <div>
                  <p className="text-xs font-semibold text-white">Required Station / Resource (strict by default)</p>
                  <p className="text-[11px] text-slate-400">
                    Link Hair Chairs, Barber Chairs, Nail Stations, Lash Beds, or Treatment Rooms so the calendar prevents double-booking.
                  </p>
                </div>

                {(optionsService.resourceRequirements ?? []).length === 0 ? (
                  <p className="rounded-xl border border-dashed border-white/[0.09] px-3 py-4 text-center text-[11px] text-slate-400">
                    No station requirement set yet. Legacy room selection stays active.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {(optionsService.resourceRequirements ?? []).map((req) => (
                      <span
                        key={req.id}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-teal-500/30 bg-teal-500/10 px-2.5 py-1 text-[11px] text-teal-200"
                      >
                        {SPA_RESOURCE_KIND_LABELS[req.resourceKind as SpaResourceKind] || req.resourceKind}
                        {req.variantId ? ' • variant' : ''}
                        {req.addonId ? ' • add-on' : ''}
                        {req.quantity > 1 ? ` ×${req.quantity}` : ''}
                        {req.allowFallback ? ' • fallback ok' : ''}
                        <button
                          type="button"
                          onClick={() =>
                            void saveResourceRequirements(
                              optionsService,
                              (optionsService.resourceRequirements ?? []).filter((item) => item.id !== req.id),
                            )
                          }
                          className="text-rose-300 hover:text-rose-200"
                          aria-label="Remove requirement"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <label className="block text-[10px] uppercase text-slate-400">Station Type</label>
                      {optionsArchetype.relevantResourceKinds.length < SPA_RESOURCE_KINDS.length && (
                        <button
                          type="button"
                          onClick={() => setShowAllStationKinds((prev) => !prev)}
                          className="text-[10px] font-medium text-[#f0c0ca] hover:underline"
                        >
                          {showAllStationKinds ? 'Show relevant only' : 'Show all types'}
                        </button>
                      )}
                    </div>
                    <SpaSelect
                      size="sm"
                      value={requirementForm.resourceKind}
                      onValueChange={(val) =>
                        setRequirementForm({ ...requirementForm, resourceKind: val as SpaResourceKind, resourceId: '' })
                      }
                      options={scopedResourceKindOptions}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] uppercase text-slate-400">Specific Station</label>
                    <SpaSelect
                      size="sm"
                      value={requirementForm.resourceId}
                      onValueChange={(val) => setRequirementForm({ ...requirementForm, resourceId: val })}
                      options={[
                        { value: '', label: 'Any free station of this type' },
                        ...resources
                          .filter((res) => res.kind === requirementForm.resourceKind && res.isActive !== false)
                          .map((res) => ({ value: res.id, label: res.name, badge: res.status })),
                      ]}
                      searchable={false}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] uppercase text-slate-400">Variant Scope</label>
                    <SpaSelect
                      size="sm"
                      value={requirementForm.variantId}
                      onValueChange={(val) => setRequirementForm({ ...requirementForm, variantId: val })}
                      options={[
                        { value: '', label: 'All variants' },
                        ...(optionsService.variants ?? []).map((v) => ({ value: v.id, label: v.name })),
                      ]}
                      searchable={false}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] uppercase text-slate-400">Quantity Needed</label>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={requirementForm.quantity}
                      onChange={(e) => setRequirementForm({ ...requirementForm, quantity: Number(e.target.value) })}
                      className="h-9 w-full rounded-xl border border-white/[0.11] bg-[#08111e] px-2.5 text-xs text-white"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  disabled={savingOption}
                  onClick={() =>
                    void saveResourceRequirements(optionsService, [
                      ...(optionsService.resourceRequirements ?? []).map((req) => ({
                        variantId: req.variantId ?? null,
                        addonId: req.addonId ?? null,
                        resourceKind: req.resourceKind,
                        resourceId: req.resourceId ?? null,
                        quantity: req.quantity,
                        allowFallback: req.allowFallback,
                      })),
                      {
                        variantId: requirementForm.variantId || null,
                        addonId: null,
                        resourceKind: requirementForm.resourceKind,
                        resourceId: requirementForm.resourceId || null,
                        quantity: requirementForm.quantity,
                        allowFallback: requirementForm.allowFallback,
                      },
                    ])
                  }
                  className="w-full rounded-xl bg-teal-500 py-2 text-xs font-semibold text-slate-950 hover:bg-teal-400 disabled:opacity-50"
                >
                  Add Requirement
                </button>
              </div>
            )}

            {optionsTab === 'STEPS' && (
              <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4">
                <div>
                  <p className="text-xs font-semibold text-white">Processing Steps</p>
                  <p className="text-[11px] text-slate-400">
                    Split multi-stage treatments (e.g. Apply colour → Process → Wash &amp; finish) so staff are freed during waiting phases.
                  </p>
                </div>

                {(optionsService.steps ?? []).length === 0 ? (
                  <p className="rounded-xl border border-dashed border-white/[0.09] px-3 py-4 text-center text-[11px] text-slate-400">
                    No steps configured. Booking reserves one continuous block.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {(optionsService.steps ?? []).map((step) => (
                      <div key={step.id} className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#08111e] px-3 py-2 text-xs text-slate-200">
                        <span>
                          <span className="font-semibold text-white">{step.sequence}. {step.name}</span> · {step.durationMinutes} min ·{' '}
                          <span className="text-slate-400">
                            {step.holdsTherapist ? 'holds specialist' : 'specialist free'} ·{' '}
                            {step.holdsResource ? 'holds station' : 'station free'}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => void deleteStep(optionsService.id, step.id)}
                          className="text-rose-300 hover:text-rose-200"
                          aria-label="Delete step"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <input
                    value={stepForm.name}
                    onChange={(e) => setStepForm({ ...stepForm, name: e.target.value })}
                    placeholder={optionsArchetype.stepPlaceholder}
                    className="h-9 rounded-xl border border-white/[0.11] bg-[#08111e] px-2.5 text-xs text-white"
                  />
                  <input
                    type="number"
                    min={1}
                    value={stepForm.durationMinutes}
                    onChange={(e) => setStepForm({ ...stepForm, durationMinutes: Number(e.target.value) })}
                    placeholder="Minutes"
                    className="h-9 rounded-xl border border-white/[0.11] bg-[#08111e] px-2.5 text-xs text-white"
                  />
                  <SpaSelect
                    size="sm"
                    value={stepForm.variantId}
                    onValueChange={(val) => setStepForm({ ...stepForm, variantId: val })}
                    options={[
                      { value: '', label: 'All variants' },
                      ...(optionsService.variants ?? []).map((v) => ({ value: v.id, label: v.name })),
                    ]}
                    searchable={false}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={stepForm.holdsTherapist}
                      onChange={(e) => setStepForm({ ...stepForm, holdsTherapist: e.target.checked })}
                      className="accent-indigo-400"
                    />
                    Holds Specialist
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={stepForm.holdsResource}
                      onChange={(e) => setStepForm({ ...stepForm, holdsResource: e.target.checked })}
                      className="accent-indigo-400"
                    />
                    Holds Station
                  </label>
                </div>
                <button
                  type="button"
                  disabled={savingOption}
                  onClick={() => void createStep(optionsService.id)}
                  className="w-full rounded-xl bg-indigo-500 py-2 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-50"
                >
                  Add Step
                </button>
              </div>
            )}

            {optionsTab === 'SAFETY' && (
              <div className="space-y-4">
                {/* Safety Intake Fields */}
                <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4">
                  <p className="text-xs font-semibold text-white">Safety Intake Fields</p>
                  {(optionsService.formFields ?? []).length === 0 ? (
                    <p className="text-[11px] text-slate-400">No intake fields configured yet.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {(optionsService.formFields ?? []).map((field) => (
                        <div key={field.id} className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#08111e] px-2.5 py-1.5 text-[11px] text-slate-200">
                          <span>
                            {field.label} ({field.fieldKey}) • {field.fieldType}
                            {field.required ? ' • required' : ''}
                            {field.isSafety ? ' • safety' : ''}
                          </span>
                          <button type="button" onClick={() => void deleteField(optionsService.id, field.id)} className="text-rose-300 hover:text-rose-200">
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input value={fieldForm.label} onChange={(e) => setFieldForm({ ...fieldForm, label: e.target.value })} placeholder="Question label (e.g. Known allergies)" className="h-9 rounded-xl border border-white/[0.11] bg-[#08111e] px-2.5 text-xs text-white sm:col-span-2" />
                    <SpaSelect
                      size="sm"
                      value={fieldForm.fieldType}
                      onValueChange={(val) => setFieldForm({ ...fieldForm, fieldType: val })}
                      options={fieldTypeOptions}
                      searchable={false}
                    />
                    <SpaSelect
                      size="sm"
                      value={fieldForm.variantId}
                      onValueChange={(val) => setFieldForm({ ...fieldForm, variantId: val })}
                      options={[
                        { value: '', label: 'All variants' },
                        ...(optionsService.variants ?? []).map((v) => ({ value: v.id, label: v.name })),
                      ]}
                      searchable={false}
                    />
                  </div>
                  {fieldForm.fieldType === 'SELECT' && (
                    <input value={fieldForm.options} onChange={(e) => setFieldForm({ ...fieldForm, options: e.target.value })} placeholder="Options (comma separated)" className="h-9 w-full rounded-xl border border-white/[0.11] bg-[#08111e] px-2.5 text-xs text-white" />
                  )}
                  <div className="flex flex-wrap gap-4 text-xs text-slate-300">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input type="checkbox" checked={fieldForm.required} onChange={(e) => setFieldForm({ ...fieldForm, required: e.target.checked })} className="accent-sky-400" />
                      Required
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input type="checkbox" checked={fieldForm.isSafety} onChange={(e) => setFieldForm({ ...fieldForm, isSafety: e.target.checked })} className="accent-sky-400" />
                      Safety check
                    </label>
                  </div>
                  <button type="button" disabled={savingOption} onClick={() => void createField(optionsService.id)} className="w-full rounded-xl bg-sky-500 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50">
                    Add Field
                  </button>
                </div>

                {/* Consent Templates */}
                <div className="space-y-3 rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4">
                  <p className="text-xs font-semibold text-white">Consent Templates</p>
                  {(optionsService.consentTemplates ?? []).length === 0 ? (
                    <p className="text-[11px] text-slate-400">No consent templates configured yet.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {(optionsService.consentTemplates ?? []).map((template) => (
                        <div key={template.id} className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#08111e] px-2.5 py-1.5 text-[11px] text-slate-200">
                          <span>
                            {template.title} v{template.version} • {template.requiresSignature ? 'signature required' : 'no signature'}
                          </span>
                          <button type="button" onClick={() => void deleteConsent(optionsService.id, template.id)} className="text-rose-300 hover:text-rose-200">
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input value={consentForm.title} onChange={(e) => setConsentForm({ ...consentForm, title: e.target.value })} placeholder="Consent title" className="h-9 rounded-xl border border-white/[0.11] bg-[#08111e] px-2.5 text-xs text-white sm:col-span-2" />
                    <textarea value={consentForm.body} onChange={(e) => setConsentForm({ ...consentForm, body: e.target.value })} placeholder="Terms / consent statement" rows={3} className="rounded-xl border border-white/[0.11] bg-[#08111e] px-2.5 py-2 text-xs text-white sm:col-span-2" />
                    <input value={consentForm.version} onChange={(e) => setConsentForm({ ...consentForm, version: e.target.value })} placeholder="Version" className="h-9 rounded-xl border border-white/[0.11] bg-[#08111e] px-2.5 text-xs text-white" />
                    <SpaSelect
                      size="sm"
                      value={consentForm.variantId}
                      onValueChange={(val) => setConsentForm({ ...consentForm, variantId: val })}
                      options={[
                        { value: '', label: 'All variants' },
                        ...(optionsService.variants ?? []).map((v) => ({ value: v.id, label: v.name })),
                      ]}
                      searchable={false}
                    />
                  </div>
                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input type="checkbox" checked={consentForm.requiresSignature} onChange={(e) => setConsentForm({ ...consentForm, requiresSignature: e.target.checked })} className="accent-sky-400" />
                    Requires guest signature
                  </label>
                  <button type="button" disabled={savingOption} onClick={() => void createConsent(optionsService.id)} className="w-full rounded-xl bg-sky-500 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50">
                    Add Consent
                  </button>
                </div>

                {/* Patch Test Rule */}
                {showPatchTestSection && (
                <div className="space-y-2 rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4">
                  <p className="text-xs font-semibold text-white">Patch Test Rule</p>
                  <p className="text-[11px] text-slate-400">
                    Current: {optionsService.patchTestRequiredHours ? `${optionsService.patchTestRequiredHours} hours before treatment` : 'Not required'}
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min={0}
                      max={720}
                      value={patchTestDraft}
                      onChange={(e) => setPatchTestDraft(e.target.value)}
                      placeholder="Hours before treatment (e.g. 48)"
                      className="h-9 min-w-0 flex-1 rounded-xl border border-white/[0.11] bg-[#08111e] px-2.5 text-xs text-white"
                    />
                    <button
                      type="button"
                      disabled={savingOption}
                      onClick={() => void savePatchTest(optionsService.id, patchTestDraft)}
                      className="shrink-0 rounded-xl bg-amber-500 px-4 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                    >
                      Save
                    </button>
                  </div>
                </div>
                )}
              </div>
            )}
          </div>
        )}
      </SpaModal>

      <SpaStarterCatalogModal
        open={starterModalOpen}
        onOpenChange={setStarterModalOpen}
        spaLocationId={locationId}
        existingServiceCodes={services.map((s) => s.code)}
        isDesktopMode={isDesktopMode}
        mutateSetup={provider.spa.mutateSetup}
        onImported={loadData}
      />
    </div>
  );
}
