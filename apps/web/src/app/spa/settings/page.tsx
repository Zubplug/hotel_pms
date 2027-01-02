'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  CalendarCheck2,
  Check,
  Copy,
  CreditCard,
  ExternalLink,
  Globe,
  LayoutGrid,
  MapPin,
  Monitor,
  Plus,
  QrCode,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Store,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { generateSpaCode } from '@/lib/spa/code-gen';
import {
  SPA_SERVICE_HUB_KEYS,
  SPA_SERVICE_HUB_META,
  type SpaServiceHubKey,
} from '@hotel-pms/types';
import {
  SpaEmptyState,
  SpaKpiCard,
  SpaPageHeader,
  SpaSectionCard,
} from '@/components/spa/admin/SpaAdminPrimitives';
import { SpaModal } from '@/components/spa/admin/SpaModal';
import { SpaSelect } from '@/components/spa/admin/SpaSelect';
import { SpaImageInput } from '@/components/spa/SpaImageInput';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';
import { SpaSubscriptionModal } from '@/components/spa/admin/SpaSubscriptionModal';

type SpaLocationItem = {
  id: string;
  name: string;
  code: string;
  timezone: string;
  defaultTurnaroundMinutes: number;
  allowOnlineBooking: boolean;
  deliveryFeeConfig?: {
    IN_SPA?: number;
    HOTEL_ROOM?: number;
    HOME_SERVICE?: number;
    OFFICE_SERVICE?: number;
    PRODUCT_DELIVERY?: number;
  } | null;
  enabledHubCategories?: SpaServiceHubKey[] | null;
  hubImages?: Partial<Record<SpaServiceHubKey, string>>;
  heroImageUrl?: string | null;
  logoUrl?: string | null;
  appIconUrl?: string | null;
  openingImageUrl?: string | null;
  deliveryZones?: Array<{
    id: string;
    name: string;
    deliveryFee: number;
    estimatedMinutes?: number | null;
    travelBufferMinutes?: number | null;
    matchKeywords: string[];
    postalCodes?: string[];
    isActive?: boolean;
  }>;
  onlinePaymentMode?: 'PAY_ONLINE' | 'PAY_AT_SPA' | 'BOTH';
  operatingMode?: 'IN_SPA_ONLY' | 'HYBRID' | 'MOBILE_ONLY';
  mobileDispatch?: {
    defaultTravelBufferMinutes: number;
    requireArrivalPin: boolean;
    emergencyDispatchContact?: string | null;
    coverageMode?: 'ZONES' | 'NATIONWIDE' | 'INTERNATIONAL';
    travelFeeMode?: 'ALL_INCLUSIVE' | 'FLAT' | 'ZONE_BASED';
    flatCalloutFee?: number;
    travelFeePassThroughPercent?: number;
    autoAssignEnabled?: boolean;
    autoAssignStrategy?: 'LEAST_BUSY' | 'HIGHEST_RATED';
    payoutMode?: 'MANUAL' | 'AUTO';
    minPayoutAmount?: number;
    maxAutoPayoutAmount?: number;
    dailyAutoPayoutCap?: number;
    bankChangeCooldownHours?: number;
  };
  consultationTranscriptRetentionMonths?: number;
  isActive: boolean;
  posOutlet: {
    id: string;
    name: string;
    type: string;
    posType: string;
    desktopTerminalEnabled: boolean;
  } | null;
  warehouse: { id: string; name: string; isActive: boolean } | null;
};

type DomainInfo = {
  websiteOrigin: string;
  publicSlug: string | null;
  bookingSite: {
    publicSlug: string;
    customDomain: string | null;
    domainStatus: string | null;
    verificationToken: string | null;
    verifiedAt: string | null;
  } | null;
  hasCustomDomainAddon: boolean;
  domainRequests: Array<{
    id: string;
    domain: string;
    status: string;
    createdAt: string;
    amount?: number;
    currency?: string;
  }>;
  addonPrice?: {
    amount: number;
    currency: string;
    interval: string;
  } | null;
};

type PaymentInfo = {
  account: {
    provider: string;
    mode: string;
    currency: string;
    publicKey?: string | null;
    hasSecret: boolean;
    hasWebhookSecret: boolean;
  } | null;
  webhookUrl: string;
  customDomainWebhookUrl: string | null;
  defaultCurrency: string;
};

type BranchEditDraft = {
  defaultTurnaroundMinutes: number;
  deliveryZones: Array<{
    id: string;
    name: string;
    deliveryFee: number;
    estimatedMinutes: string;
    travelBufferMinutes: string;
    matchKeywords: string;
  }>;
  onlinePaymentMode: 'PAY_ONLINE' | 'PAY_AT_SPA' | 'BOTH';
  operatingMode: 'IN_SPA_ONLY' | 'HYBRID' | 'MOBILE_ONLY';
  mobileDispatch: {
    defaultTravelBufferMinutes: number;
    requireArrivalPin: boolean;
    emergencyDispatchContact: string;
    coverageMode: 'ZONES' | 'NATIONWIDE' | 'INTERNATIONAL';
    travelFeeMode: 'ALL_INCLUSIVE' | 'FLAT' | 'ZONE_BASED';
    flatCalloutFee: number;
    travelFeePassThroughPercent: number;
    autoAssignEnabled: boolean;
    autoAssignStrategy: 'LEAST_BUSY' | 'HIGHEST_RATED';
    payoutMode: 'MANUAL' | 'AUTO';
    minPayoutAmount: number;
    maxAutoPayoutAmount: number;
    dailyAutoPayoutCap: number;
    bankChangeCooldownHours: number;
  };
  consultationTranscriptRetentionMonths: number;
};

const GATEWAY_OPTIONS = [
  {
    value: 'PAYSTACK',
    label: 'Paystack',
    description: 'Cards, transfers, USSD & Apple Pay (NGN/GHS/ZAR/USD)',
    badge: 'Popular',
  },
  {
    value: 'FLUTTERWAVE',
    label: 'Flutterwave',
    description: 'Pan-African cards, mobile money & bank transfers',
  },
];

function formatNaira(amount: number): string {
  const num = Number(amount || 0);
  return `₦${num.toLocaleString('en-NG', { maximumFractionDigits: 0 })}`;
}

export default function SpaSettingsPage() {
  const { provider } = useLodgeCoreProvider();

  const [locations, setLocations] = useState<SpaLocationItem[]>([]);
  const [publicSlug, setPublicSlug] = useState<string | null>(null);
  const [customDomain, setCustomDomain] = useState<string | null>(null);
  const [websiteOrigin, setWebsiteOrigin] = useState('https://lodgecore.zubplug.com.ng');
  const [propertyType, setPropertyType] = useState<string | null>(null);
  const [isMobileOnlyPlan, setIsMobileOnlyPlan] = useState(false);
  const [hasMobileDispatch, setHasMobileDispatch] = useState(false);
  const [canMultiBranch, setCanMultiBranch] = useState(false);
  const [maxSpaLocations, setMaxSpaLocations] = useState<number | null>(null);
  const [activeLocationsCount, setActiveLocationsCount] = useState(0);
  const [canAddLocation, setCanAddLocation] = useState(false);

  const [domainInfo, setDomainInfo] = useState<DomainInfo | null>(null);
  const [payInfo, setPayInfo] = useState<PaymentInfo | null>(null);
  const [subscriptionInfo, setSubscriptionInfo] = useState<{
    planName: string;
    planCode: string | null;
    status: string;
    expiresAt: string;
    daysRemaining: number;
    billingPortalUrl?: string | null;
  } | null>(null);
  const [renewModalOpen, setRenewModalOpen] = useState(false);
  const [subscriptionReturnSuccess, setSubscriptionReturnSuccess] = useState(false);
  const [loading, setLoading] = useState(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('subscription') === 'success') {
      setSubscriptionReturnSuccess(true);
      params.delete('subscription');
      const next = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}${window.location.hash || ''}`;
      window.history.replaceState({}, '', next);
    }
  }, []);

  // Add Location modal
  const [addLocOpen, setAddLocOpen] = useState(false);
  const [creatingLoc, setCreatingLoc] = useState(false);
  const [newLoc, setNewLoc] = useState({
    name: '',
    defaultTurnaroundMinutes: 15,
    allowOnlineBooking: false,
  });

  // Branch Settings modal
  const [editingLoc, setEditingLoc] = useState<SpaLocationItem | null>(null);
  const [branchDraft, setBranchDraft] = useState<BranchEditDraft>({
    defaultTurnaroundMinutes: 15,
    deliveryZones: [],
    onlinePaymentMode: 'PAY_ONLINE',
    operatingMode: 'HYBRID',
    mobileDispatch: {
      defaultTravelBufferMinutes: 45,
      requireArrivalPin: false,
      emergencyDispatchContact: '',
      coverageMode: 'ZONES',
      travelFeeMode: 'ALL_INCLUSIVE',
      flatCalloutFee: 0,
      travelFeePassThroughPercent: 100,
      autoAssignEnabled: true,
      autoAssignStrategy: 'LEAST_BUSY',
      payoutMode: 'MANUAL',
      minPayoutAmount: 5000,
      maxAutoPayoutAmount: 250000,
      dailyAutoPayoutCap: 1000000,
      bankChangeCooldownHours: 24,
    },
    consultationTranscriptRetentionMonths: 12,
  });
  const [savingBranch, setSavingBranch] = useState(false);

  // Customer Portal Service Hub modal
  const [hubLoc, setHubLoc] = useState<SpaLocationItem | null>(null);
  const [hubDraft, setHubDraft] = useState<SpaServiceHubKey[] | null>(null);
  const [hubImagesDraft, setHubImagesDraft] = useState<Partial<Record<SpaServiceHubKey, string | null>>>({});
  const [heroImageDraft, setHeroImageDraft] = useState<string>('');
  const [logoDraft, setLogoDraft] = useState<string>('');
  const [appIconDraft, setAppIconDraft] = useState<string>('');
  const [openingImageDraft, setOpeningImageDraft] = useState<string>('');
  const [savingHub, setSavingHub] = useState(false);

  // Online booking toggle busy state
  const [togglingBookingId, setTogglingBookingId] = useState<string | null>(null);

  // Payment Gateway modal
  const [payModalOpen, setPayModalOpen] = useState(false);
  const [payBusy, setPayBusy] = useState(false);
  const [payForm, setPayForm] = useState({
    provider: 'PAYSTACK' as 'PAYSTACK' | 'FLUTTERWAVE',
    publicKey: '',
    secretKey: '',
    webhookSecret: '',
    currency: 'NGN',
  });

  // Custom Domain modal
  const [domainModalOpen, setDomainModalOpen] = useState(false);
  const [domainInput, setDomainInput] = useState('');
  const [domainBusy, setDomainBusy] = useState(false);
  const [domainEditMode, setDomainEditMode] = useState(false);
  const [domainCheck, setDomainCheck] = useState<{
    domain: string;
    isSubdomain: boolean;
    available: boolean;
    status: 'AVAILABLE' | 'REGISTERED' | 'SUBDOMAIN' | 'UNKNOWN';
    message: string;
    suggestions: string[];
  } | null>(null);

  const isHotelIntegrated = Boolean(propertyType && propertyType !== 'STANDALONE_SPA');

  useSpaPageLoading(loading && locations.length === 0);

  const applySettingsPayload = useCallback((json: any) => {
    const locs: SpaLocationItem[] = json.locations ?? [];
    setLocations(locs);
    setPublicSlug(json.publicSlug ?? null);
    setCustomDomain(json.customDomain ?? null);
    if (json.websiteOrigin) setWebsiteOrigin(json.websiteOrigin);
    setPropertyType(json.propertyType ?? null);
    setIsMobileOnlyPlan(Boolean(json.isMobileOnlyPlan));
    setHasMobileDispatch(Boolean(json.hasMobileDispatch ?? json.isMobileOnlyPlan));
    setCanMultiBranch(Boolean(json.canMultiBranch));
    setMaxSpaLocations(json.maxSpaLocations === undefined ? null : json.maxSpaLocations);
    setActiveLocationsCount(
      typeof json.activeLocationsCount === 'number' ? json.activeLocationsCount : locs.length,
    );
    setCanAddLocation(Boolean(json.canAddLocation));
    setSubscriptionInfo(json.subscription ?? null);

    if (json.domainInfo) {
      const dJson: DomainInfo = json.domainInfo;
      setDomainInfo(dJson);
      setDomainInput(
        dJson.bookingSite?.customDomain || dJson.domainRequests?.[0]?.domain || '',
      );
    } else {
      setDomainInfo(null);
    }

    if (json.payInfo) {
      const pJson: PaymentInfo = json.payInfo;
      setPayInfo(pJson);
      setPayForm({
        provider: pJson.account?.provider === 'FLUTTERWAVE' ? 'FLUTTERWAVE' : 'PAYSTACK',
        publicKey: pJson.account?.publicKey || '',
        currency: pJson.account?.currency || pJson.defaultCurrency || 'NGN',
        secretKey: '',
        webhookSecret: '',
      });
    } else {
      setPayInfo(null);
    }
  }, []);

  const loadSettings = useCallback(async (silent = false) => {
    const cacheKey = 'spa_settings_overview';
    const cached = getSpaViewCache<any>(cacheKey);
    if (cached && !silent) {
      applySettingsPayload(cached);
      setLoading(false);
    } else if (!silent) {
      setLoading(true);
    }
    const res = await provider.spa.getSettingsOverview();
    if (res.error) {
      if (!silent && !cached) toast.error(res.error);
    } else if (res.data) {
      applySettingsPayload(res.data);
      setSpaViewCache(cacheKey, res.data);
    }
    setLoading(false);
  }, [applySettingsPayload, provider]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const copyText = useCallback((value: string, key: string, message: string) => {
    void navigator.clipboard?.writeText(value);
    setCopiedKey(key);
    toast.success(message);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1800);
  }, []);

  const previewBranchCode = useMemo(
    () =>
      generateSpaCode(
        'SPA',
        newLoc.name || 'Branch',
        locations.map((l) => l.code),
      ),
    [newLoc.name, locations],
  );

  const onlineBookingCount = useMemo(
    () => locations.filter((l) => l.allowOnlineBooking).length,
    [locations],
  );

  const locationPlanLabel = useMemo(() => {
    if (maxSpaLocations === null) {
      return canMultiBranch ? 'Unlimited locations' : 'Plan check pending';
    }
    if (maxSpaLocations <= 1 && !canMultiBranch) {
      return 'Single-location plan';
    }
    return `${activeLocationsCount} / ${maxSpaLocations} locations`;
  }, [activeLocationsCount, canMultiBranch, maxSpaLocations]);

  const webhookUrl = payInfo?.webhookUrl || `${websiteOrigin}/api/v1/public/payment/webhook`;
  const primaryPublicUrl = publicSlug ? `${websiteOrigin}/spa-book/${publicSlug}` : null;

  function openBranchSettings(loc: SpaLocationItem) {
    setEditingLoc(loc);
    setBranchDraft({
      defaultTurnaroundMinutes: Number(loc.defaultTurnaroundMinutes ?? 15),
      deliveryZones: (loc.deliveryZones ?? []).map((z) => ({
        id: z.id,
        name: z.name,
        deliveryFee: Number(z.deliveryFee ?? 0),
        estimatedMinutes: z.estimatedMinutes != null ? String(z.estimatedMinutes) : '',
        travelBufferMinutes: z.travelBufferMinutes != null ? String(z.travelBufferMinutes) : '',
        matchKeywords: (z.matchKeywords ?? []).join(', '),
      })),
      onlinePaymentMode: loc.onlinePaymentMode || 'PAY_ONLINE',
      operatingMode: loc.operatingMode || 'HYBRID',
      mobileDispatch: {
        defaultTravelBufferMinutes: Number(loc.mobileDispatch?.defaultTravelBufferMinutes ?? 45),
        requireArrivalPin: Boolean(loc.mobileDispatch?.requireArrivalPin ?? false),
        emergencyDispatchContact: loc.mobileDispatch?.emergencyDispatchContact || '',
        coverageMode: loc.mobileDispatch?.coverageMode || 'ZONES',
        travelFeeMode: loc.mobileDispatch?.travelFeeMode || 'ALL_INCLUSIVE',
        flatCalloutFee: Number(loc.mobileDispatch?.flatCalloutFee ?? 0),
        travelFeePassThroughPercent: Number(loc.mobileDispatch?.travelFeePassThroughPercent ?? 100),
        autoAssignEnabled: loc.mobileDispatch?.autoAssignEnabled !== false,
        autoAssignStrategy: loc.mobileDispatch?.autoAssignStrategy || 'LEAST_BUSY',
        payoutMode: loc.mobileDispatch?.payoutMode || 'MANUAL',
        minPayoutAmount: Number(loc.mobileDispatch?.minPayoutAmount ?? 5000),
        maxAutoPayoutAmount: Number(loc.mobileDispatch?.maxAutoPayoutAmount ?? 250000),
        dailyAutoPayoutCap: Number(loc.mobileDispatch?.dailyAutoPayoutCap ?? 1000000),
        bankChangeCooldownHours: Number(loc.mobileDispatch?.bankChangeCooldownHours ?? 24),
      },
      consultationTranscriptRetentionMonths: Number(
        loc.consultationTranscriptRetentionMonths ?? 12,
      ),
    });
  }

  function openHubModal(loc: SpaLocationItem) {
    setHubLoc(loc);
    setHubDraft(Array.isArray(loc.enabledHubCategories) ? [...loc.enabledHubCategories] : null);
    setHubImagesDraft(loc.hubImages ? { ...loc.hubImages } : {});
    setHeroImageDraft(loc.heroImageUrl ?? '');
    setLogoDraft(loc.logoUrl ?? '');
    setAppIconDraft(loc.appIconUrl ?? '');
    setOpeningImageDraft(loc.openingImageUrl ?? '');
  }

  function toggleHubCategory(key: SpaServiceHubKey) {
    setHubDraft((prev) => {
      const current = prev ?? [...SPA_SERVICE_HUB_KEYS];
      return current.includes(key) ? current.filter((k) => k !== key) : [...current, key];
    });
  }

  async function handleCreateLocation(e: React.FormEvent) {
    e.preventDefault();
    if (!newLoc.name.trim()) {
      toast.error('Enter a branch name');
      return;
    }
    const autoCode = generateSpaCode(
      'SPA',
      newLoc.name,
      locations.map((l) => l.code),
    );
    setCreatingLoc(true);
    const res = await provider.spa.mutateSetup('locations', 'POST', {
      name: newLoc.name.trim(),
      code: autoCode,
      defaultTurnaroundMinutes: Number(newLoc.defaultTurnaroundMinutes || 0),
      allowOnlineBooking: newLoc.allowOnlineBooking,
    });
    setCreatingLoc(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Spa location created with linked POS outlet & store warehouse');
    setNewLoc({ name: '', defaultTurnaroundMinutes: 15, allowOnlineBooking: false });
    setAddLocOpen(false);
    await loadSettings();
  }

  async function handleToggleOnlineBooking(loc: SpaLocationItem) {
    setTogglingBookingId(loc.id);
    const res = await provider.spa.mutateSetup('locations', 'PATCH', {
      id: loc.id,
      allowOnlineBooking: !loc.allowOnlineBooking,
    });
    setTogglingBookingId(null);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(
      !loc.allowOnlineBooking
        ? `Online booking enabled for ${loc.name}`
        : `Online booking paused for ${loc.name}`,
    );
    await loadSettings();
  }

  async function handleSaveBranchSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!editingLoc) return;
    const months = Number(branchDraft.consultationTranscriptRetentionMonths);
    if (!Number.isFinite(months) || months < 0 || months > 120) {
      toast.error('Enter transcript retention between 0 and 120 months');
      return;
    }
    const turnaround = Number(branchDraft.defaultTurnaroundMinutes);
    if (!Number.isFinite(turnaround) || turnaround < 0 || turnaround > 120) {
      toast.error('Enter turnaround time between 0 and 120 minutes');
      return;
    }
    setSavingBranch(true);
    const res = await provider.spa.mutateSetup('locations', 'PATCH', {
      id: editingLoc.id,
      defaultTurnaroundMinutes: Math.round(turnaround),
      deliveryZones: branchDraft.deliveryZones
        .filter((z) => z.name.trim().length >= 2)
        .map((z) => ({
          id: z.id,
          name: z.name.trim(),
          deliveryFee: Math.max(0, Number(z.deliveryFee) || 0),
          estimatedMinutes: z.estimatedMinutes.trim()
            ? Math.max(5, Math.round(Number(z.estimatedMinutes)))
            : null,
          travelBufferMinutes: z.travelBufferMinutes.trim()
            ? Math.max(0, Math.min(240, Math.round(Number(z.travelBufferMinutes))))
            : null,
          matchKeywords: z.matchKeywords
            .split(',')
            .map((k) => k.trim())
            .filter((k) => k.length >= 2),
          postalCodes: [],
          isActive: true,
        })),
      onlinePaymentMode: isMobileOnlyPlan ? 'PAY_ONLINE' : branchDraft.onlinePaymentMode,
      ...(isMobileOnlyPlan ? { operatingMode: 'MOBILE_ONLY' as const } : {}),
      ...(hasMobileDispatch
        ? {
            mobileDispatch: {
              defaultTravelBufferMinutes: Math.max(0, Math.min(240, Math.round(Number(branchDraft.mobileDispatch.defaultTravelBufferMinutes) || 0))),
              requireArrivalPin: Boolean(branchDraft.mobileDispatch.requireArrivalPin),
              emergencyDispatchContact: branchDraft.mobileDispatch.emergencyDispatchContact.trim() || null,
              coverageMode: branchDraft.mobileDispatch.coverageMode,
              travelFeeMode: branchDraft.mobileDispatch.travelFeeMode,
              flatCalloutFee: Math.max(0, Number(branchDraft.mobileDispatch.flatCalloutFee) || 0),
              travelFeePassThroughPercent: Math.max(0, Math.min(100, Math.round(Number(branchDraft.mobileDispatch.travelFeePassThroughPercent) || 0))),
              autoAssignEnabled: Boolean(branchDraft.mobileDispatch.autoAssignEnabled),
              autoAssignStrategy: branchDraft.mobileDispatch.autoAssignStrategy,
              payoutMode: branchDraft.mobileDispatch.payoutMode,
              minPayoutAmount: Math.max(0, Number(branchDraft.mobileDispatch.minPayoutAmount) || 0),
              maxAutoPayoutAmount: Math.max(0, Number(branchDraft.mobileDispatch.maxAutoPayoutAmount) || 0),
              dailyAutoPayoutCap: Math.max(0, Number(branchDraft.mobileDispatch.dailyAutoPayoutCap) || 0),
              bankChangeCooldownHours: Math.max(0, Math.min(168, Math.round(Number(branchDraft.mobileDispatch.bankChangeCooldownHours) || 0))),
            },
          }
        : {}),
      consultationTranscriptRetentionMonths: Math.round(months),
    });
    setSavingBranch(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Branch settings saved');
    setEditingLoc(null);
    await loadSettings();
  }

  async function handleSaveHubCategories(override?: SpaServiceHubKey[] | null) {
    if (!hubLoc) return;
    const payload = override !== undefined ? override : hubDraft;
    setSavingHub(true);
    const res = await provider.spa.mutateSetup('locations', 'PATCH', {
      id: hubLoc.id,
      enabledHubCategories: payload,
      hubImages: hubImagesDraft,
      heroImageUrl: heroImageDraft.trim() || null,
      logoUrl: logoDraft.trim() || null,
      appIconUrl: appIconDraft.trim() || null,
      openingImageUrl: openingImageDraft.trim() || null,
    });
    setSavingHub(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(
      payload === null
        ? 'Portal menu set to Auto visibility'
        : 'Customer portal Service Hub categories saved',
    );
    setHubLoc(null);
    await loadSettings();
  }

  async function handleSavePaymentGateway(e: React.FormEvent) {
    e.preventDefault();
    setPayBusy(true);
    const res = await provider.spa.mutateSetup('payment-account', 'POST', payForm);
    setPayBusy(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(`${payForm.provider} credentials encrypted & saved`);
    setPayForm((prev) => ({ ...prev, secretKey: '', webhookSecret: '' }));
    setPayModalOpen(false);
    await loadSettings();
  }

  async function handleDomainAction(
    action: 'CHECK_DOMAIN' | 'REQUEST_DOMAIN' | 'CHECKOUT_DOMAIN' | 'SAVE_DOMAIN' | 'VERIFY_DNS',
    domainOrRequestId?: string,
  ) {
    const targetDomain = (domainOrRequestId ?? domainInput).trim().toLowerCase();
    setDomainBusy(true);
    const payload =
      action === 'CHECK_DOMAIN' || action === 'REQUEST_DOMAIN'
        ? { action, domain: targetDomain }
        : action === 'CHECKOUT_DOMAIN'
          ? { action, requestId: domainOrRequestId || null }
          : action === 'SAVE_DOMAIN'
            ? { action, customDomain: targetDomain }
            : { action };
    const res = await provider.spa.mutateSetup('domain', 'POST', payload);
    setDomainBusy(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    if (action === 'CHECK_DOMAIN') {
      setDomainCheck(res.data?.availability ?? null);
      return;
    }
    if (action === 'CHECKOUT_DOMAIN') {
      if (res.data?.url) {
        window.location.assign(res.data.url as string);
        return;
      }
      toast.error('Unable to open Flutterwave checkout.');
      return;
    }
    if (action === 'REQUEST_DOMAIN') {
      setDomainEditMode(false);
      toast.success('Domain requested. Complete payment below to activate.');
    } else if (action === 'SAVE_DOMAIN') {
      setDomainEditMode(false);
      toast.success('Domain saved. LodgeCore HQ will finish DNS & SSL setup.');
    } else {
      toast.success(
        `Verified ${res.data?.bookingSite?.customDomain || targetDomain} (${res.data?.bookingSite?.domainStatus || 'OK'})`,
      );
    }
    await loadSettings();
  }

  const domainBadgeText = customDomain
    ? 'Domain Verified'
    : domainInfo?.bookingSite?.customDomain
      ? domainInfo.bookingSite.domainStatus || 'Pending DNS'
      : 'Default URL';

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5 overflow-x-hidden sm:space-y-6">
      <SpaPageHeader
        eyebrow="Spa Configuration"
        title="Settings"
        description="Manage your branch rules, online booking links, customer portal menu, payment gateway, and custom domain."
        actions={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <Link
              href="/spa/qr"
              className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl border border-[#d4a853]/30 bg-[#d4a853]/10 px-3.5 text-xs font-semibold text-[#e5c177] transition hover:bg-[#d4a853]/20 sm:flex-none"
            >
              <QrCode className="h-3.5 w-3.5 shrink-0" />
              <span>QR Menus</span>
            </Link>
            {canAddLocation && (
              <button
                type="button"
                onClick={() => setAddLocOpen(true)}
                className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-4 text-xs font-semibold text-[#15080d] shadow-lg shadow-[#d894a3]/15 transition hover:brightness-105 sm:flex-none"
              >
                <Plus className="h-4 w-4 shrink-0" />
                <span>Add Location</span>
              </button>
            )}
          </div>
        }
      />

      {/* Status Summary Strip */}
      <div className="grid w-full min-w-0 grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <SpaKpiCard
          label="Locations"
          value={loading ? '—' : locations.length}
          sublabel={locationPlanLabel}
          icon={MapPin}
          tone="rose"
        />
        <SpaKpiCard
          label="Online Booking"
          value={loading ? '—' : `${onlineBookingCount}/${locations.length}`}
          sublabel={onlineBookingCount > 0 ? 'Accepting web bookings' : 'Currently paused'}
          icon={CalendarCheck2}
          tone="teal"
        />
        <SpaKpiCard
          label="Payment Gateway"
          value={loading ? '—' : payInfo?.account?.hasSecret ? payInfo.account.provider : 'Not Set'}
          sublabel={
            payInfo?.account?.hasSecret
              ? `Currency: ${payInfo.account.currency}`
              : 'Paystack or Flutterwave'
          }
          icon={CreditCard}
          tone="gold"
        />
        <SpaKpiCard
          label="Portal Domain"
          value={loading ? '—' : customDomain ? 'Verified' : domainInfo?.bookingSite?.customDomain ? 'Pending' : 'Default'}
          sublabel={customDomain || (publicSlug ? `/spa-book/${publicSlug}` : 'No slug assigned')}
          icon={Globe}
          tone="sky"
        />
      </div>

      {/* Plan & Subscription Section */}
      {subscriptionInfo && (
        <div id="subscription" className="scroll-mt-20">
          <SpaSectionCard
            title="Plan & Subscription"
            subtitle="Renew your plan or upgrade directly from your Spa dashboard."
            icon={CreditCard}
            action={
              <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                <a
                  href="mailto:support@lodgecore.com?subject=LodgeCore%20Subscription%20Renewal"
                  className="inline-flex h-9 flex-1 items-center justify-center whitespace-nowrap rounded-xl border border-white/[0.1] bg-white/[0.04] px-3.5 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.08] sm:flex-none"
                >
                  Contact Support
                </a>
                <button
                  type="button"
                  onClick={() => setRenewModalOpen(true)}
                  className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-gradient-to-r from-[#2dd4bf] to-[#14b8a6] px-3.5 text-xs font-semibold text-[#041d1a] transition hover:brightness-105 sm:flex-none"
                >
                  <CreditCard className="h-3.5 w-3.5 shrink-0" />
                  {subscriptionInfo.status === 'PAST_DUE' ||
                  subscriptionInfo.status === 'TRIALING' ||
                  subscriptionInfo.daysRemaining <= 14
                    ? 'Renew Plan'
                    : 'Renew / Change Plan'}
                </button>
              </div>
            }
          >
            {subscriptionReturnSuccess && (
              <div className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
                <span>
                  Payment received! Your subscription status and expiry date will update momentarily.
                </span>
                <button
                  type="button"
                  onClick={() => setSubscriptionReturnSuccess(false)}
                  className="shrink-0 font-semibold text-emerald-100 hover:underline"
                >
                  Dismiss
                </button>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
              <div className="rounded-xl border border-white/[0.06] bg-[#08111e] p-3.5">
                <div className="text-[11px] text-slate-400">Current Plan</div>
                <div className="mt-1 text-sm font-semibold text-white sm:text-base">{subscriptionInfo.planName}</div>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-[#08111e] p-3.5">
                <div className="text-[11px] text-slate-400">Status</div>
                <div className="mt-1.5">
                  <span
                    className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                      subscriptionInfo.status === 'PAST_DUE'
                        ? 'border-rose-400/35 bg-rose-500/15 text-rose-200'
                        : subscriptionInfo.status === 'TRIALING'
                          ? 'border-amber-400/35 bg-amber-500/15 text-amber-200'
                          : 'border-teal-400/35 bg-teal-500/15 text-teal-200'
                    }`}
                  >
                    {subscriptionInfo.status === 'TRIALING'
                      ? 'Trial Active'
                      : subscriptionInfo.status === 'PAST_DUE'
                        ? 'Past Due'
                        : 'Active'}
                  </span>
                </div>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-[#08111e] p-3.5">
                <div className="text-[11px] text-slate-400">
                  {subscriptionInfo.status === 'TRIALING' ? 'Trial Ends' : 'Renewal / Expiry Date'}
                </div>
                <div className="mt-1 text-base font-semibold text-white tabular-nums">
                  {new Date(subscriptionInfo.expiresAt).toLocaleDateString('en-GB', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })}
                </div>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-[#08111e] p-3.5">
                <div className="text-[11px] text-slate-400">Days Remaining</div>
                <div
                  className={`mt-1 text-base font-semibold tabular-nums ${
                    subscriptionInfo.status === 'PAST_DUE' || subscriptionInfo.daysRemaining <= 7
                      ? 'text-amber-300'
                      : 'text-teal-300'
                  }`}
                >
                  {subscriptionInfo.daysRemaining} day{subscriptionInfo.daysRemaining === 1 ? '' : 's'}
                </div>
              </div>
            </div>
          </SpaSectionCard>
        </div>
      )}

      {/* Locations Section */}
      <SpaSectionCard
        title={`Locations (${locations.length})`}
        subtitle="Each branch operates its own POS outlet, stock warehouse, off-site callout fees, and customer portal menu."
        icon={MapPin}
        action={
          canAddLocation ? (
            <button
              type="button"
              onClick={() => setAddLocOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#d894a3]/35 bg-[#d894a3]/10 px-3 py-1.5 text-[11px] font-semibold text-[#e5aeb9] transition hover:bg-[#d894a3]/20"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Branch</span>
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.09] bg-white/[0.04] px-2.5 py-1 text-[10px] font-medium text-slate-300">
              <Sparkles className="h-3 w-3 shrink-0 text-[#d4a853]" />
              <span>{locationPlanLabel}</span>
            </span>
          )
        }
      >
        {loading && locations.length === 0 ? (
          <SpaContentSkeleton variant="cards" rows={2} />
        ) : locations.length === 0 ? (
          <SpaEmptyState
            icon={MapPin}
            title="No Spa locations configured"
            description={
              canAddLocation
                ? 'Add your first Spa branch to provision its POS outlet, store warehouse, and booking link.'
                : 'No active Spa location is linked to this account yet. Contact support if this looks unexpected.'
            }
            action={
              canAddLocation ? (
                <button
                  type="button"
                  onClick={() => setAddLocOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-4 py-2 text-xs font-semibold text-[#15080d]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Create First Location
                </button>
              ) : undefined
            }
          />
        ) : (
          <div
            className={`grid min-w-0 grid-cols-1 gap-3.5 ${
              locations.length > 1 ? 'xl:grid-cols-2' : ''
            }`}
          >
            {locations.map((loc) => {
              const homeFee = Number(loc.deliveryFeeConfig?.HOME_SERVICE ?? 0);
              const officeFee = Number(loc.deliveryFeeConfig?.OFFICE_SERVICE ?? 0);
              const hotelFee = Number(loc.deliveryFeeConfig?.HOTEL_ROOM ?? 0);
              const retentionMonths = Number(loc.consultationTranscriptRetentionMonths ?? 12);
              const hubCount = Array.isArray(loc.enabledHubCategories)
                ? loc.enabledHubCategories.length
                : null;
              const publicLocUrl = publicSlug
                ? `${websiteOrigin}/spa-book/${publicSlug}?location=${encodeURIComponent(loc.code)}`
                : null;
              const customLocUrl = customDomain
                ? `https://${customDomain}${isHotelIntegrated ? '/spa' : ''}?location=${encodeURIComponent(loc.code)}`
                : null;

              return (
                <article
                  key={loc.id}
                  className="flex min-w-0 flex-col gap-3.5 overflow-hidden rounded-xl border border-white/[0.07] bg-[#08111e] p-4 transition hover:border-white/[0.13]"
                >
                  {/* Header row */}
                  <div className="flex min-w-0 flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <h3 className="min-w-0 break-words text-[15px] font-semibold leading-snug text-white">
                          {loc.name}
                        </h3>
                        <span className="shrink-0 rounded-md border border-white/[0.08] bg-white/[0.05] px-2 py-0.5 font-mono text-[10px] text-slate-300">
                          {loc.code}
                        </span>
                      </div>
                      <p className="break-words text-xs text-slate-400">
                        {loc.timezone} · Turnaround {loc.defaultTurnaroundMinutes} min
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={togglingBookingId === loc.id}
                      onClick={() => void handleToggleOnlineBooking(loc)}
                      className={`inline-flex shrink-0 items-center self-start gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition disabled:opacity-50 ${
                        loc.allowOnlineBooking
                          ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                          : 'border-white/[0.1] bg-white/[0.04] text-slate-300 hover:bg-white/[0.08]'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          loc.allowOnlineBooking ? 'bg-emerald-400' : 'bg-slate-500'
                        }`}
                      />
                      <span>
                        {togglingBookingId === loc.id
                          ? 'Updating…'
                          : loc.allowOnlineBooking
                            ? 'Online Booking On'
                            : 'Online Booking Off'}
                      </span>
                    </button>
                  </div>

                  {/* Linked Infrastructure */}
                  <div className="grid min-w-0 grid-cols-1 gap-2 rounded-xl border border-white/[0.06] bg-[#0c1624] p-3 text-xs sm:grid-cols-2">
                    <div className="flex min-w-0 items-start gap-2 text-slate-300">
                      <Monitor className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-300" />
                      <div className="min-w-0">
                        <p className="text-[10px] uppercase tracking-wider text-slate-500">
                          POS Outlet
                        </p>
                        <p className="mt-0.5 break-words font-medium text-slate-100">
                          {loc.posOutlet?.name || 'Unlinked'}
                        </p>
                      </div>
                    </div>
                    <div className="flex min-w-0 items-start gap-2 text-slate-300">
                      <Store className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
                      <div className="min-w-0">
                        <p className="text-[10px] uppercase tracking-wider text-slate-500">
                          Store Warehouse
                        </p>
                        <p className="mt-0.5 break-words font-medium text-slate-100">
                          {loc.warehouse?.name || 'Unlinked'}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Active Policy Pills */}
                  <div className="flex min-w-0 flex-wrap gap-1.5 text-[11px]">
                    <span className="rounded-lg border border-white/[0.07] bg-white/[0.03] px-2.5 py-1 text-slate-300">
                      Home: <strong className="text-white">{formatNaira(homeFee)}</strong>
                    </span>
                    <span className="rounded-lg border border-white/[0.07] bg-white/[0.03] px-2.5 py-1 text-slate-300">
                      Office: <strong className="text-white">{formatNaira(officeFee)}</strong>
                    </span>
                    {isHotelIntegrated && (
                      <span className="rounded-lg border border-white/[0.07] bg-white/[0.03] px-2.5 py-1 text-slate-300">
                        Room: <strong className="text-white">{formatNaira(hotelFee)}</strong>
                      </span>
                    )}
                    <span className="rounded-lg border border-white/[0.07] bg-white/[0.03] px-2.5 py-1 text-slate-300">
                      Chat retention:{' '}
                      <strong className="text-white">
                        {retentionMonths === 0 ? 'Keep forever' : `${retentionMonths} mo`}
                      </strong>
                    </span>
                    <span className="rounded-lg border border-[#d894a3]/25 bg-[#d894a3]/[0.08] px-2.5 py-1 text-[#e5aeb9]">
                      Portal menu:{' '}
                      <strong>{hubCount === null ? 'Auto' : `${hubCount} visible`}</strong>
                    </span>
                  </div>

                  {/* Booking URLs */}
                  {loc.allowOnlineBooking && (publicLocUrl || customLocUrl) && (
                    <div className="min-w-0 space-y-2">
                      {publicLocUrl && (
                        <div className="flex min-w-0 items-center gap-2 overflow-hidden rounded-lg border border-emerald-500/25 bg-emerald-500/[0.08] px-3 py-2">
                          <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-emerald-200">
                            {publicLocUrl}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              copyText(publicLocUrl, `pub-${loc.id}`, 'Booking URL copied')
                            }
                            className="inline-flex shrink-0 items-center gap-1 rounded-md bg-emerald-500/20 px-2 py-1 text-[10px] font-semibold text-emerald-100 transition hover:bg-emerald-500/30"
                          >
                            {copiedKey === `pub-${loc.id}` ? (
                              <Check className="h-3 w-3" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            <span>{copiedKey === `pub-${loc.id}` ? 'Copied' : 'Copy'}</span>
                          </button>
                        </div>
                      )}
                      {customLocUrl && (
                        <div className="flex min-w-0 items-center gap-2 overflow-hidden rounded-lg border border-cyan-500/25 bg-cyan-500/[0.08] px-3 py-2">
                          <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-cyan-200">
                            {customLocUrl}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              copyText(
                                customLocUrl,
                                `cust-${loc.id}`,
                                'Custom domain URL copied',
                              )
                            }
                            className="inline-flex shrink-0 items-center gap-1 rounded-md bg-cyan-500/20 px-2 py-1 text-[10px] font-semibold text-cyan-100 transition hover:bg-cyan-500/30"
                          >
                            {copiedKey === `cust-${loc.id}` ? (
                              <Check className="h-3 w-3" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            <span>{copiedKey === `cust-${loc.id}` ? 'Copied' : 'Copy'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Footer Actions */}
                  <div className="flex min-w-0 flex-wrap items-center gap-2 border-t border-white/[0.06] pt-3">
                    <button
                      type="button"
                      onClick={() => openBranchSettings(loc)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-xs font-semibold text-slate-100 transition hover:bg-white/[0.09] sm:flex-none"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-teal-300" />
                      <span>Branch Settings</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openHubModal(loc)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#d894a3]/30 bg-[#d894a3]/[0.09] px-3 py-2 text-xs font-semibold text-[#f1c7d0] transition hover:bg-[#d894a3]/[0.16] sm:flex-none"
                    >
                      <LayoutGrid className="h-3.5 w-3.5 shrink-0" />
                      <span>Portal Menu</span>
                    </button>
                    <Link
                      href="/spa/qr"
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#d4a853]/25 bg-[#d4a853]/[0.08] px-3 py-2 text-xs font-semibold text-[#e5c177] transition hover:bg-[#d4a853]/[0.15]"
                    >
                      <QrCode className="h-3.5 w-3.5 shrink-0" />
                      <span>QR</span>
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </SpaSectionCard>

      {/* Bottom 2-column Key Integrations */}
      <div className="grid w-full min-w-0 grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
        {/* Online Payments Card */}
        <SpaSectionCard
          title="Online Payments"
          subtitle="Direct merchant settlement for online bookings, packages, memberships, and product orders."
          icon={CreditCard}
          action={
            <span
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                payInfo?.account?.hasSecret
                  ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-white/[0.1] bg-white/[0.04] text-slate-300'
              }`}
            >
              {payInfo?.account?.hasSecret
                ? `${payInfo.account.provider} · ${payInfo.account.currency}`
                : 'Not Configured'}
            </span>
          }
        >
          <div className="min-w-0 space-y-4">
            <div className="min-w-0 rounded-xl border border-white/[0.07] bg-[#08111e] p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-300">Webhook URL</span>
                <span className="text-[10px] text-slate-500">Encrypted keys</span>
              </div>
              <div className="flex min-w-0 items-center gap-2 overflow-hidden rounded-lg border border-white/[0.08] bg-[#0c1624] px-3 py-2">
                <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-emerald-300">
                  {webhookUrl}
                </code>
                <button
                  type="button"
                  onClick={() => copyText(webhookUrl, 'webhook', 'Webhook URL copied')}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md bg-teal-500/20 px-2 py-1 text-[10px] font-semibold text-teal-200 hover:bg-teal-500/30"
                >
                  {copiedKey === 'webhook' ? (
                    <Check className="h-3 w-3" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  <span>{copiedKey === 'webhook' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              {payInfo?.customDomainWebhookUrl && (
                <p className="break-all text-[11px] text-slate-400">
                  Custom domain:{' '}
                  <code className="text-cyan-300">{payInfo.customDomainWebhookUrl}</code>
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2 text-xs text-slate-400">
                <ShieldCheck className="h-4 w-4 shrink-0 text-teal-300" />
                <span className="break-words">
                  {payInfo?.account?.hasSecret
                    ? 'Merchant keys stored encrypted on server.'
                    : 'Connect Paystack or Flutterwave to accept online payments.'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPayModalOpen(true)}
                className="inline-flex w-full shrink-0 items-center justify-center gap-1.5 rounded-xl bg-teal-500 px-4 py-2 text-xs font-bold text-slate-950 transition hover:bg-teal-400 sm:w-auto"
              >
                <CreditCard className="h-3.5 w-3.5" />
                <span>{payInfo?.account?.hasSecret ? 'Update Keys' : 'Configure Gateway'}</span>
              </button>
            </div>
          </div>
        </SpaSectionCard>

        {/* Branded Domain & Public Portal Card */}
        <SpaSectionCard
          title="Branded Domain & Portal"
          subtitle={
            isHotelIntegrated
              ? 'Serve your Spa booking portal directly on your property domain.'
              : 'Connect your own domain (e.g. book.yourspa.com) to your standalone Spa portal.'
          }
          icon={Globe}
          action={
            <span
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                customDomain
                  ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                  : domainInfo?.bookingSite?.customDomain
                    ? 'border-cyan-400/30 bg-cyan-500/10 text-cyan-200'
                    : 'border-white/[0.1] bg-white/[0.04] text-slate-300'
              }`}
            >
              {domainBadgeText}
            </span>
          }
        >
          <div className="min-w-0 space-y-4">
            <div className="min-w-0 rounded-xl border border-white/[0.07] bg-[#08111e] p-3.5 space-y-2.5">
              <div className="space-y-1">
                <span className="text-[11px] font-medium text-slate-300">Default Portal URL</span>
                {primaryPublicUrl ? (
                  <div className="flex min-w-0 items-center gap-2 overflow-hidden rounded-lg border border-white/[0.08] bg-[#0c1624] px-3 py-2">
                    <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-slate-200">
                      {primaryPublicUrl}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        copyText(primaryPublicUrl, 'portal-root', 'Portal URL copied')
                      }
                      className="inline-flex shrink-0 items-center gap-1 rounded-md bg-white/[0.08] px-2 py-1 text-[10px] font-semibold text-slate-200 hover:bg-white/[0.14]"
                    >
                      {copiedKey === 'portal-root' ? (
                        <Check className="h-3 w-3" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      <span>{copiedKey === 'portal-root' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">
                    No public booking slug assigned yet.
                  </p>
                )}
              </div>

              {domainInfo?.bookingSite?.customDomain && (
                <div className="flex min-w-0 items-center justify-between gap-2 border-t border-white/[0.06] pt-2 text-xs">
                  <span className="min-w-0 truncate font-mono text-cyan-300">
                    https://{domainInfo.bookingSite.customDomain}
                  </span>
                  <span className="shrink-0 rounded bg-cyan-500/15 px-2 py-0.5 text-[10px] font-semibold text-cyan-200">
                    {domainInfo.bookingSite.domainStatus || 'PENDING'}
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2 text-xs text-slate-400">
                <Globe className="h-4 w-4 shrink-0 text-cyan-300" />
                <span className="break-words">
                  {domainInfo?.hasCustomDomainAddon
                    ? 'Custom domain add-on is active.'
                    : 'Custom domains require the ADDON_CUSTOM_DOMAIN add-on.'}
                </span>
              </div>
              <div className="flex w-full items-center gap-2 sm:w-auto">
                {primaryPublicUrl && (
                  <a
                    href={primaryPublicUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 text-xs font-medium text-slate-200 transition hover:bg-white/[0.09]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Open</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setDomainModalOpen(true)}
                  className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl border border-cyan-400/35 bg-cyan-500/15 px-4 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25 sm:flex-none"
                >
                  <Globe className="h-3.5 w-3.5" />
                  <span>Manage Domain</span>
                </button>
              </div>
            </div>
          </div>
        </SpaSectionCard>
      </div>

      {/* Modal 1: Add Location (only reachable when canAddLocation is true) */}
      <SpaModal
        open={addLocOpen}
        onOpenChange={setAddLocOpen}
        eyebrow="Multi-Branch Setup"
        title="Add Spa Location"
        subtitle="Automatically provisions one dedicated POS outlet and one Store Warehouse for this branch."
        maxWidth="max-w-lg"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => setAddLocOpen(false)}
              className="h-10 rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-200 hover:bg-white/[0.08]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="add-location-form"
              disabled={creatingLoc || !newLoc.name.trim()}
              className="h-10 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-5 text-xs font-semibold text-[#15080d] transition hover:brightness-105 disabled:opacity-50"
            >
              {creatingLoc ? 'Provisioning…' : 'Create Spa Location'}
            </button>
          </div>
        }
      >
        <form id="add-location-form" onSubmit={handleCreateLocation} className="space-y-4">
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-slate-300">Branch Name</label>
              <span className="rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] text-slate-400">
                Auto: {previewBranchCode}
              </span>
            </div>
            <input
              required
              value={newLoc.name}
              onChange={(e) => setNewLoc({ ...newLoc, name: e.target.value })}
              placeholder="e.g. Victoria Island Flagship"
              className="h-10 w-full rounded-xl border border-white/[0.11] bg-[#0c1624] px-3 text-sm text-white placeholder:text-slate-500 outline-none focus:border-[#d894a3]/60"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Default Turnaround Between Bookings (minutes)
            </label>
            <input
              type="number"
              min={0}
              max={120}
              value={newLoc.defaultTurnaroundMinutes}
              onChange={(e) =>
                setNewLoc({ ...newLoc, defaultTurnaroundMinutes: Number(e.target.value) })
              }
              className="h-10 w-full rounded-xl border border-white/[0.11] bg-[#0c1624] px-3 text-sm text-white outline-none focus:border-[#d894a3]/60"
            />
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-white/[0.08] bg-[#0c1624] p-3">
            <input
              type="checkbox"
              checked={newLoc.allowOnlineBooking}
              onChange={(e) =>
                setNewLoc({ ...newLoc, allowOnlineBooking: e.target.checked })
              }
              className="mt-0.5 h-4 w-4 accent-[#d894a3]"
            />
            <span className="min-w-0">
              <span className="block text-xs font-semibold text-white">
                Enable Online Booking immediately
              </span>
              <span className="mt-0.5 block text-[11px] text-slate-400">
                Allows customers to view and book available services at this location online.
              </span>
            </span>
          </label>
        </form>
      </SpaModal>

      {/* Modal 2: Branch Settings */}
      <SpaModal
        open={Boolean(editingLoc)}
        onOpenChange={(open) => {
          if (!open) setEditingLoc(null);
        }}
        eyebrow={editingLoc?.code || 'Branch Rules'}
        title={editingLoc ? `${editingLoc.name}` : 'Branch Settings'}
        subtitle="Configure turnaround buffer, off-site callout surcharges, and consultation transcript retention."
        maxWidth="max-w-lg"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => setEditingLoc(null)}
              className="h-10 rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-200 hover:bg-white/[0.08]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="branch-settings-form"
              disabled={savingBranch}
              className="h-10 rounded-xl bg-teal-500 px-5 text-xs font-bold text-slate-950 transition hover:bg-teal-400 disabled:opacity-50"
            >
              {savingBranch ? 'Saving…' : 'Save Branch Settings'}
            </button>
          </div>
        }
      >
        <form id="branch-settings-form" onSubmit={handleSaveBranchSettings} className="space-y-5">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Default Turnaround Buffer (minutes)
            </label>
            <input
              type="number"
              min={0}
              max={120}
              value={branchDraft.defaultTurnaroundMinutes}
              onChange={(e) =>
                setBranchDraft((prev) => ({
                  ...prev,
                  defaultTurnaroundMinutes: Number(e.target.value),
                }))
              }
              className="h-10 w-full rounded-xl border border-white/[0.11] bg-[#0c1624] px-3 text-sm text-white outline-none focus:border-teal-400/60"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Room reset and sanitization time added after each treatment.
            </p>
          </div>

          <div className="space-y-2.5 rounded-xl border border-white/[0.08] bg-[#0c1624] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-semibold text-white">
                  Online Checkout Payment Option
                </h4>
                <p className="text-[11px] text-slate-400">
                  {isMobileOnlyPlan
                    ? 'Mobile-only spas require prepaid online checkout via your payment gateway.'
                    : 'Choose how customers can pay when booking treatments or buying products online.'}
                </p>
              </div>
              {isMobileOnlyPlan && (
                <span className="rounded-full border border-teal-400/40 bg-teal-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-teal-200">
                  Pay online only · Locked
                </span>
              )}
            </div>
            {!isMobileOnlyPlan && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {[
                  { value: 'PAY_ONLINE' as const, label: 'Pay online only', desc: 'Prepaid via gateway' },
                  { value: 'PAY_AT_SPA' as const, label: 'Pay at spa only', desc: 'Pay on arrival' },
                  { value: 'BOTH' as const, label: 'Both options', desc: 'Customer chooses' },
                ].map((opt) => {
                  const active = branchDraft.onlinePaymentMode === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        setBranchDraft((prev) => ({
                          ...prev,
                          onlinePaymentMode: opt.value,
                        }))
                      }
                      className={`rounded-xl border px-3 py-2.5 text-left transition ${
                        active
                          ? 'border-teal-400/60 bg-teal-500/15 text-teal-100'
                          : 'border-white/[0.1] bg-[#08111e] text-slate-300 hover:border-white/[0.2]'
                      }`}
                    >
                      <div className="text-xs font-semibold">{opt.label}</div>
                      <div className="text-[10px] opacity-75">{opt.desc}</div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {hasMobileDispatch && (
          <div className="space-y-3 rounded-xl border border-white/[0.08] bg-[#0c1624] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-semibold text-white">
                  Mobile Spa Dispatch Settings
                </h4>
                <p className="text-[11px] text-slate-400">
                  Configure travel buffer, arrival PIN verification, coverage reach, and travel fee model for mobile dispatch.
                </p>
              </div>
              <span className="rounded-full border border-cyan-400/40 bg-cyan-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-cyan-200">
                {isMobileOnlyPlan ? 'Mobile-Only Plan · Locked' : 'Mobile Dispatch Add-on · Hybrid'}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
              <label className="block">
                <span className="text-[11px] text-slate-400">Default Travel Buffer (minutes)</span>
                <input
                  type="number"
                  min={0}
                  max={240}
                  value={branchDraft.mobileDispatch.defaultTravelBufferMinutes}
                  onChange={(e) =>
                    setBranchDraft((prev) => ({
                      ...prev,
                      mobileDispatch: {
                        ...prev.mobileDispatch,
                        defaultTravelBufferMinutes: Number(e.target.value),
                      },
                    }))
                  }
                  className="mt-1 h-9 w-full rounded-lg border border-white/[0.1] bg-[#08111e] px-2.5 text-xs text-white outline-none focus:border-cyan-400/60"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-400">Emergency Dispatch Contact</span>
                <input
                  type="text"
                  placeholder="Phone or WhatsApp for therapists"
                  value={branchDraft.mobileDispatch.emergencyDispatchContact}
                  onChange={(e) =>
                    setBranchDraft((prev) => ({
                      ...prev,
                      mobileDispatch: {
                        ...prev.mobileDispatch,
                        emergencyDispatchContact: e.target.value,
                      },
                    }))
                  }
                  className="mt-1 h-9 w-full rounded-lg border border-white/[0.1] bg-[#08111e] px-2.5 text-xs text-white outline-none focus:border-cyan-400/60"
                />
              </label>
            </div>
            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-white/[0.08] bg-[#08111e] px-3 py-2.5">
              <div>
                <div className="text-xs font-medium text-white">Require Customer Arrival PIN</div>
                <div className="text-[10px] text-slate-400">
                  Therapist must verify a 6-digit PIN from the customer before marking Arrived and starting treatment.
                </div>
              </div>
              <input
                type="checkbox"
                checked={branchDraft.mobileDispatch.requireArrivalPin}
                onChange={(e) =>
                  setBranchDraft((prev) => ({
                    ...prev,
                    mobileDispatch: {
                      ...prev.mobileDispatch,
                      requireArrivalPin: e.target.checked,
                    },
                  }))
                }
                className="h-4 w-4 accent-cyan-500"
              />
            </label>

            <div className="space-y-2 border-t border-white/[0.08] pt-3">
              <div>
                <div className="text-xs font-medium text-white">Service Coverage Reach</div>
                <div className="text-[10px] text-slate-400">
                  Choose whether bookings are restricted to configured zones or accepted nationwide / worldwide.
                </div>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {[
                  { value: 'ZONES' as const, label: 'Specific Zones', desc: 'Block out-of-area addresses' },
                  { value: 'NATIONWIDE' as const, label: 'Nationwide', desc: 'Any address in country' },
                  { value: 'INTERNATIONAL' as const, label: 'All Countries', desc: 'Accept worldwide bookings' },
                ].map((opt) => {
                  const active = branchDraft.mobileDispatch.coverageMode === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        setBranchDraft((prev) => ({
                          ...prev,
                          mobileDispatch: { ...prev.mobileDispatch, coverageMode: opt.value },
                        }))
                      }
                      className={`rounded-xl border px-3 py-2 text-left transition ${
                        active
                          ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100'
                          : 'border-white/[0.1] bg-[#08111e] text-slate-300 hover:border-white/[0.2]'
                      }`}
                    >
                      <div className="text-xs font-semibold">{opt.label}</div>
                      <div className="text-[10px] opacity-75">{opt.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2 border-t border-white/[0.08] pt-3">
              <div>
                <div className="text-xs font-medium text-white">Treatment Travel Fee Model</div>
                <div className="text-[10px] text-slate-400">
                  Keep transport baked into your treatment prices (All-Inclusive) or charge a flat / zone-based callout fee.
                </div>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {[
                  { value: 'ALL_INCLUSIVE' as const, label: 'All-Inclusive', desc: 'Travel: Included (₦0 extra)' },
                  { value: 'FLAT' as const, label: 'Flat Callout Fee', desc: 'One fixed fee per visit' },
                  { value: 'ZONE_BASED' as const, label: 'Zone-Based Fee', desc: 'Uses area/zone fees below' },
                ].map((opt) => {
                  const active = branchDraft.mobileDispatch.travelFeeMode === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        setBranchDraft((prev) => ({
                          ...prev,
                          mobileDispatch: { ...prev.mobileDispatch, travelFeeMode: opt.value },
                        }))
                      }
                      className={`rounded-xl border px-3 py-2 text-left transition ${
                        active
                          ? 'border-teal-400/60 bg-teal-500/15 text-teal-100'
                          : 'border-white/[0.1] bg-[#08111e] text-slate-300 hover:border-white/[0.2]'
                      }`}
                    >
                      <div className="text-xs font-semibold">{opt.label}</div>
                      <div className="text-[10px] opacity-75">{opt.desc}</div>
                    </button>
                  );
                })}
              </div>
              {branchDraft.mobileDispatch.travelFeeMode === 'FLAT' && (
                <label className="block pt-1">
                  <span className="text-[11px] text-slate-400">Flat Callout Fee (₦)</span>
                  <input
                    type="number"
                    min={0}
                    value={branchDraft.mobileDispatch.flatCalloutFee}
                    onChange={(e) =>
                      setBranchDraft((prev) => ({
                        ...prev,
                        mobileDispatch: {
                          ...prev.mobileDispatch,
                          flatCalloutFee: Number(e.target.value),
                        },
                      }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-white/[0.1] bg-[#08111e] px-2.5 text-xs text-white outline-none focus:border-teal-400/60 sm:max-w-xs"
                  />
                </label>
              )}
            </div>

            <div className="space-y-3 border-t border-white/[0.08] pt-3">
              <div>
                <div className="text-xs font-medium text-white">Auto-Assign &amp; Travel Pass-Through</div>
                <div className="text-[10px] text-slate-400">
                  Automatically assign eligible zone specialists on paid bookings and control what share of the travel fee goes to the specialist.
                </div>
              </div>
              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-white/[0.08] bg-[#08111e] px-3 py-2.5">
                <div>
                  <div className="text-xs font-medium text-white">Enable Auto-Assign Specialists</div>
                  <div className="text-[10px] text-slate-400">
                    Automatically match paid mobile bookings to an approved specialist in the client&apos;s zone.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={branchDraft.mobileDispatch.autoAssignEnabled}
                  onChange={(e) =>
                    setBranchDraft((prev) => ({
                      ...prev,
                      mobileDispatch: {
                        ...prev.mobileDispatch,
                        autoAssignEnabled: e.target.checked,
                      },
                    }))
                  }
                  className="h-4 w-4 accent-cyan-500"
                />
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="block">
                  <span className="mb-1 block text-[11px] text-slate-400">Auto-Assign Strategy</span>
                  <SpaSelect
                    size="sm"
                    value={branchDraft.mobileDispatch.autoAssignStrategy}
                    searchable={false}
                    onValueChange={(v) =>
                      setBranchDraft((prev) => ({
                        ...prev,
                        mobileDispatch: {
                          ...prev.mobileDispatch,
                          autoAssignStrategy: v as 'LEAST_BUSY' | 'HIGHEST_RATED',
                        },
                      }))
                    }
                    aria-label="Auto-assign strategy"
                    options={[
                      { value: 'LEAST_BUSY', label: 'Least Busy (Balance workload)' },
                      { value: 'HIGHEST_RATED', label: 'Highest Rated' },
                    ]}
                  />
                </div>
                <label className="block">
                  <span className="text-[11px] text-slate-400">Travel Fee Pass-Through (%)</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={branchDraft.mobileDispatch.travelFeePassThroughPercent}
                    onChange={(e) =>
                      setBranchDraft((prev) => ({
                        ...prev,
                        mobileDispatch: {
                          ...prev.mobileDispatch,
                          travelFeePassThroughPercent: Number(e.target.value),
                        },
                      }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-white/[0.1] bg-[#08111e] px-2.5 text-xs text-white outline-none focus:border-cyan-400/60"
                  />
                </label>
              </div>
            </div>

            <div className="space-y-3 border-t border-white/[0.08] pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-medium text-white">Specialist Payout &amp; Risk Limits</div>
                  <div className="text-[10px] text-slate-400">
                    Controls minimum payout threshold, automated Flutterwave payout caps, and bank-change security hold.
                  </div>
                </div>
                <a
                  href="/spa/mobile-dispatch"
                  className="text-[11px] font-semibold text-cyan-300 hover:text-cyan-200 underline underline-offset-2"
                >
                  Open Dispatch &amp; Payouts →
                </a>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div className="block">
                  <span className="mb-1 block text-[11px] text-slate-400">Payout Mode</span>
                  <SpaSelect
                    size="sm"
                    value={branchDraft.mobileDispatch.payoutMode}
                    searchable={false}
                    onValueChange={(v) =>
                      setBranchDraft((prev) => ({
                        ...prev,
                        mobileDispatch: {
                          ...prev.mobileDispatch,
                          payoutMode: v as 'MANUAL' | 'AUTO',
                        },
                      }))
                    }
                    aria-label="Mobile dispatch payout mode"
                    options={[
                      { value: 'MANUAL', label: 'Manual (Admin Review)' },
                      { value: 'AUTO', label: 'Auto (Flutterwave)' },
                    ]}
                  />
                </div>
                <label className="block">
                  <span className="text-[11px] text-slate-400">Minimum Payout (₦)</span>
                  <input
                    type="number"
                    min={0}
                    value={branchDraft.mobileDispatch.minPayoutAmount}
                    onChange={(e) =>
                      setBranchDraft((prev) => ({
                        ...prev,
                        mobileDispatch: {
                          ...prev.mobileDispatch,
                          minPayoutAmount: Number(e.target.value),
                        },
                      }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-white/[0.1] bg-[#08111e] px-2.5 text-xs text-white outline-none focus:border-cyan-400/60"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-slate-400">Max Single Auto (₦)</span>
                  <input
                    type="number"
                    min={0}
                    value={branchDraft.mobileDispatch.maxAutoPayoutAmount}
                    onChange={(e) =>
                      setBranchDraft((prev) => ({
                        ...prev,
                        mobileDispatch: {
                          ...prev.mobileDispatch,
                          maxAutoPayoutAmount: Number(e.target.value),
                        },
                      }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-white/[0.1] bg-[#08111e] px-2.5 text-xs text-white outline-none focus:border-cyan-400/60"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-slate-400">Daily Auto Cap (₦)</span>
                  <input
                    type="number"
                    min={0}
                    value={branchDraft.mobileDispatch.dailyAutoPayoutCap}
                    onChange={(e) =>
                      setBranchDraft((prev) => ({
                        ...prev,
                        mobileDispatch: {
                          ...prev.mobileDispatch,
                          dailyAutoPayoutCap: Number(e.target.value),
                        },
                      }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-white/[0.1] bg-[#08111e] px-2.5 text-xs text-white outline-none focus:border-cyan-400/60"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-slate-400">Bank Change Hold (hrs)</span>
                  <input
                    type="number"
                    min={0}
                    max={168}
                    value={branchDraft.mobileDispatch.bankChangeCooldownHours}
                    onChange={(e) =>
                      setBranchDraft((prev) => ({
                        ...prev,
                        mobileDispatch: {
                          ...prev.mobileDispatch,
                          bankChangeCooldownHours: Number(e.target.value),
                        },
                      }))
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-white/[0.1] bg-[#08111e] px-2.5 text-xs text-white outline-none focus:border-cyan-400/60"
                  />
                </label>
              </div>
            </div>
          </div>
          )}

          <div className="rounded-xl border border-white/[0.08] bg-[#0c1624] p-3.5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-white">
                  Product Delivery Zones (Location-Based)
                </div>
                <p className="text-[11px] text-slate-400">
                  Customers are automatically matched to a delivery fee from their address keywords (just like online food ordering). At least one zone is required for delivery checkout; there is no flat fallback fee.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setBranchDraft((prev) => ({
                    ...prev,
                    deliveryZones: [
                      ...prev.deliveryZones,
                      {
                        id: `zone-${Date.now().toString(36)}`,
                        name: '',
                        deliveryFee: 0,
                        estimatedMinutes: '',
                        travelBufferMinutes: '',
                        matchKeywords: '',
                      },
                    ],
                  }))
                }
                className="shrink-0 rounded-lg border border-teal-400/40 bg-teal-500/10 px-2.5 py-1 text-[11px] font-semibold text-teal-200 hover:bg-teal-500/20"
              >
                + Add Zone
              </button>
            </div>

            {branchDraft.deliveryZones.length === 0 ? (
              <p className="rounded-lg border border-dashed border-white/[0.08] px-3 py-2 text-[11px] text-slate-400">
                No location zones configured yet. Add zones (e.g. Kubwa, Gwarinpa, Wuse 2) for automatic fee matching.
              </p>
            ) : (
              <div className="space-y-2">
                {branchDraft.deliveryZones.map((zone, idx) => (
                  <div
                    key={zone.id}
                    className="grid gap-2 rounded-lg border border-white/[0.08] bg-[#08111e] p-2.5 sm:grid-cols-12"
                  >
                    <input
                      type="text"
                      placeholder="Zone name (e.g. Kubwa)"
                      value={zone.name}
                      onChange={(e) =>
                        setBranchDraft((prev) => ({
                          ...prev,
                          deliveryZones: prev.deliveryZones.map((item, i) =>
                            i === idx ? { ...item, name: e.target.value } : item,
                          ),
                        }))
                      }
                      className="h-9 rounded-lg border border-white/[0.1] bg-[#0c1624] px-2.5 text-xs text-white outline-none focus:border-teal-400/60 sm:col-span-3"
                    />
                    <input
                      type="number"
                      min={0}
                      placeholder="Fee (₦)"
                      value={zone.deliveryFee}
                      onChange={(e) =>
                        setBranchDraft((prev) => ({
                          ...prev,
                          deliveryZones: prev.deliveryZones.map((item, i) =>
                            i === idx ? { ...item, deliveryFee: Number(e.target.value) } : item,
                          ),
                        }))
                      }
                      className="h-9 rounded-lg border border-white/[0.1] bg-[#0c1624] px-2.5 text-xs text-white outline-none focus:border-teal-400/60 sm:col-span-3"
                    />
                    <input
                      type="number"
                      min={5}
                      placeholder="ETA (min)"
                      value={zone.estimatedMinutes}
                      onChange={(e) =>
                        setBranchDraft((prev) => ({
                          ...prev,
                          deliveryZones: prev.deliveryZones.map((item, i) =>
                            i === idx ? { ...item, estimatedMinutes: e.target.value } : item,
                          ),
                        }))
                      }
                      className="h-9 rounded-lg border border-white/[0.1] bg-[#0c1624] px-2.5 text-xs text-white outline-none focus:border-teal-400/60 sm:col-span-2"
                    />
                    <input
                      type="number"
                      min={0}
                      max={240}
                      placeholder="Buffer (m)"
                      title="Optional per-zone travel buffer override in minutes"
                      value={zone.travelBufferMinutes}
                      onChange={(e) =>
                        setBranchDraft((prev) => ({
                          ...prev,
                          deliveryZones: prev.deliveryZones.map((item, i) =>
                            i === idx ? { ...item, travelBufferMinutes: e.target.value } : item,
                          ),
                        }))
                      }
                      className="h-9 rounded-lg border border-white/[0.1] bg-[#0c1624] px-2.5 text-xs text-white outline-none focus:border-cyan-400/60 sm:col-span-2"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setBranchDraft((prev) => ({
                          ...prev,
                          deliveryZones: prev.deliveryZones.filter((_, i) => i !== idx),
                        }))
                      }
                      className="h-9 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/20 sm:col-span-2"
                    >
                      Remove
                    </button>
                    <input
                      type="text"
                      placeholder="Auto-match keywords, comma-separated (e.g. kubwa, bwari, dutse, dawaki)"
                      value={zone.matchKeywords}
                      onChange={(e) =>
                        setBranchDraft((prev) => ({
                          ...prev,
                          deliveryZones: prev.deliveryZones.map((item, i) =>
                            i === idx ? { ...item, matchKeywords: e.target.value } : item,
                          ),
                        }))
                      }
                      className="h-9 rounded-lg border border-white/[0.1] bg-[#0c1624] px-2.5 text-xs text-white outline-none focus:border-teal-400/60 sm:col-span-12"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-white/[0.08] bg-[#0c1624] p-3.5 space-y-2">
            <label className="block text-xs font-semibold text-white">
              Consultation Transcript Retention (months)
            </label>
            <input
              type="number"
              min={0}
              max={120}
              value={branchDraft.consultationTranscriptRetentionMonths}
              onChange={(e) =>
                setBranchDraft((prev) => ({
                  ...prev,
                  consultationTranscriptRetentionMonths: Number(e.target.value),
                }))
              }
              className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-sm text-white outline-none focus:border-amber-400/60"
            />
            <p className="text-[11px] text-slate-400">
              Months before ended consultation messages are automatically purged. Set to 0 to disable auto-purge.
            </p>
          </div>
        </form>
      </SpaModal>

      {/* Modal 3: Customer Portal Service Hub Categories */}
      <SpaModal
        open={Boolean(hubLoc)}
        onOpenChange={(open) => {
          if (!open) setHubLoc(null);
        }}
        eyebrow="Customer Portal Menu"
        title={hubLoc ? `${hubLoc.name}` : 'Service Hub Visibility'}
        subtitle={
          hubDraft === null
            ? 'Auto mode is active: guests only see categories with active services, products, or packages.'
            : 'Custom mode is active: guests only see the categories checked below.'
        }
        maxWidth="max-w-xl"
        footer={
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              {hubDraft !== null && (
                <button
                  type="button"
                  disabled={savingHub}
                  onClick={() => void handleSaveHubCategories(null)}
                  className="h-10 w-full rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 text-xs font-medium text-slate-200 hover:bg-white/[0.09] disabled:opacity-50 sm:w-auto"
                >
                  Reset to Auto
                </button>
              )}
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <button
                type="button"
                onClick={() => setHubLoc(null)}
                className="h-10 rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-200 hover:bg-white/[0.08]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingHub}
                onClick={() =>
                  void handleSaveHubCategories(
                    hubDraft === null ? [...SPA_SERVICE_HUB_KEYS] : hubDraft,
                  )
                }
                className="h-10 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-5 text-xs font-semibold text-[#15080d] transition hover:brightness-105 disabled:opacity-50"
              >
                {savingHub ? 'Saving…' : hubDraft === null ? 'Switch to Custom' : 'Save Portal Menu'}
              </button>
            </div>
          </div>
        }
      >
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-[#d894a3]/25 bg-[#0c1624] p-3.5">
              <SpaImageInput
                label="Header Logo (optional)"
                value={logoDraft}
                onChange={(nextUrl) => setLogoDraft(nextUrl)}
              />
              <p className="mt-2 text-[11px] text-slate-400">
                Shown in the portal header bar and used as the fallback app icon.
              </p>
            </div>
            <div className="rounded-xl border border-[#d894a3]/25 bg-[#0c1624] p-3.5">
              <SpaImageInput
                label="PWA App Icon (optional)"
                value={appIconDraft}
                onChange={(nextUrl) => setAppIconDraft(nextUrl)}
              />
              <p className="mt-2 text-[11px] text-slate-400">
                Square image (512×512 PNG recommended) for app install prompt, home screen icon &amp; favicon.
              </p>
            </div>
            <div className="rounded-xl border border-[#d894a3]/25 bg-[#0c1624] p-3.5">
              <SpaImageInput
                label="Portal Hero Banner Image (optional)"
                value={heroImageDraft}
                onChange={(nextUrl) => setHeroImageDraft(nextUrl)}
              />
              <p className="mt-2 text-[11px] text-slate-400">
                Wide landscape photo for the main landing banner. Hero copy updates automatically from enabled services.
              </p>
            </div>
            <div className="rounded-xl border border-[#d894a3]/25 bg-[#0c1624] p-3.5">
              <SpaImageInput
                label="Opening / Share Image (optional)"
                value={openingImageDraft}
                onChange={(nextUrl) => setOpeningImageDraft(nextUrl)}
              />
              <p className="mt-2 text-[11px] text-slate-400">
                Shown when opening or sharing your link (WhatsApp, social previews). Falls back to Hero Banner.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {SPA_SERVICE_HUB_KEYS.map((key) => {
              const meta = SPA_SERVICE_HUB_META[key];
              const checked = hubDraft === null ? true : hubDraft.includes(key);
              const imgValue = hubImagesDraft[key] ?? '';
              return (
                <div
                  key={key}
                  className={`flex flex-col gap-2.5 rounded-xl border p-3 text-xs transition ${
                    checked
                      ? 'border-[#d894a3]/40 bg-[#d894a3]/[0.08] text-white'
                      : 'border-white/[0.07] bg-[#0c1624] text-slate-400'
                  }`}
                >
                  <label className="flex cursor-pointer items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleHubCategory(key)}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-[#d894a3]"
                    />
                    <span className="min-w-0">
                      <span className="block font-semibold leading-tight">{meta.label}</span>
                      <span className="mt-0.5 block text-[11px] leading-snug text-slate-400">
                        {meta.description}
                      </span>
                    </span>
                  </label>
                  <div className="border-t border-white/[0.07] pt-2">
                    <SpaImageInput
                      label="Custom cover image (optional)"
                      value={imgValue}
                      onChange={(nextUrl) =>
                        setHubImagesDraft((prev) => ({
                          ...prev,
                          [key]: nextUrl || null,
                        }))
                      }
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <p className="rounded-lg border border-white/[0.06] bg-[#0c1624] px-3 py-2 text-[11px] text-slate-400">
            My Bookings and Support always remain visible so customers can manage visits and contact reception.
          </p>
        </div>
      </SpaModal>

      {/* Modal 4: Online Payment Gateway */}
      <SpaModal
        open={payModalOpen}
        onOpenChange={setPayModalOpen}
        eyebrow="Direct Settlement"
        title="Online Payment Gateway"
        subtitle="Connect your Paystack or Flutterwave merchant keys. Secret keys are encrypted at rest."
        maxWidth="max-w-xl"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => setPayModalOpen(false)}
              className="h-10 rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-200 hover:bg-white/[0.08]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="payment-gateway-form"
              disabled={payBusy}
              className="h-10 rounded-xl bg-teal-500 px-5 text-xs font-bold text-slate-950 transition hover:bg-teal-400 disabled:opacity-50"
            >
              {payBusy
                ? 'Encrypting & Saving…'
                : `Save ${payForm.provider === 'PAYSTACK' ? 'Paystack' : 'Flutterwave'} Keys`}
            </button>
          </div>
        }
      >
        <form id="payment-gateway-form" onSubmit={handleSavePaymentGateway} className="space-y-4">
          <div className="rounded-xl border border-teal-500/25 bg-[#0c1624] p-3 space-y-1.5">
            <p className="text-[11px] font-semibold text-teal-200">
              Webhook URL (paste into Dashboard → Settings → Webhooks)
            </p>
            <div className="flex min-w-0 items-center gap-2 overflow-hidden rounded-lg border border-white/[0.08] bg-[#08111e] px-2.5 py-2">
              <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-emerald-300">
                {webhookUrl}
              </code>
              <button
                type="button"
                onClick={() => copyText(webhookUrl, 'modal-webhook', 'Webhook URL copied')}
                className="shrink-0 rounded bg-teal-500/20 px-2 py-1 text-[10px] font-semibold text-teal-200 hover:bg-teal-500/30"
              >
                {copiedKey === 'modal-webhook' ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Gateway Provider
              </label>
              <SpaSelect
                value={payForm.provider}
                onValueChange={(val) =>
                  setPayForm((prev) => ({
                    ...prev,
                    provider: val === 'FLUTTERWAVE' ? 'FLUTTERWAVE' : 'PAYSTACK',
                  }))
                }
                options={GATEWAY_OPTIONS}
                searchable={false}
                aria-label="Gateway Provider"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Settlement Currency
              </label>
              <input
                value={payForm.currency}
                onChange={(e) =>
                  setPayForm((prev) => ({ ...prev, currency: e.target.value.toUpperCase() }))
                }
                placeholder="NGN"
                className="h-10 w-full rounded-xl border border-white/[0.11] bg-[#0c1624] px-3 font-mono text-sm uppercase text-white outline-none focus:border-teal-400/60"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              {payForm.provider === 'PAYSTACK'
                ? 'Paystack Secret Key (sk_live_… / sk_test_…)'
                : 'Flutterwave Secret Key (FLWSECK-…)'}
            </label>
            <input
              type="password"
              autoComplete="new-password"
              value={payForm.secretKey}
              onChange={(e) => setPayForm((prev) => ({ ...prev, secretKey: e.target.value }))}
              placeholder={
                payInfo?.account?.hasSecret
                  ? 'Leave blank to keep saved secret key'
                  : payForm.provider === 'PAYSTACK'
                    ? 'sk_live_…'
                    : 'FLWSECK-…'
              }
              className="h-10 w-full rounded-xl border border-white/[0.11] bg-[#0c1624] px-3 font-mono text-sm text-white placeholder:text-slate-500 outline-none focus:border-teal-400/60"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              {payForm.provider === 'PAYSTACK'
                ? 'Paystack Public Key (Optional: pk_live_…)'
                : 'Flutterwave Webhook Secret Hash (verif-hash)'}
            </label>
            {payForm.provider === 'PAYSTACK' ? (
              <input
                type="text"
                value={payForm.publicKey}
                onChange={(e) => setPayForm((prev) => ({ ...prev, publicKey: e.target.value }))}
                placeholder="pk_live_…"
                className="h-10 w-full rounded-xl border border-white/[0.11] bg-[#0c1624] px-3 font-mono text-sm text-white placeholder:text-slate-500 outline-none focus:border-teal-400/60"
              />
            ) : (
              <input
                type="password"
                autoComplete="new-password"
                value={payForm.webhookSecret}
                onChange={(e) =>
                  setPayForm((prev) => ({ ...prev, webhookSecret: e.target.value }))
                }
                placeholder={
                  payInfo?.account?.hasWebhookSecret
                    ? 'Leave blank to keep saved secret hash'
                    : 'Your Flutterwave webhook secret hash'
                }
                className="h-10 w-full rounded-xl border border-white/[0.11] bg-[#0c1624] px-3 font-mono text-sm text-white placeholder:text-slate-500 outline-none focus:border-teal-400/60"
              />
            )}
          </div>
        </form>
      </SpaModal>

      {/* Modal 5: Branded Custom Domain */}
      <SpaModal
        open={domainModalOpen}
        onOpenChange={setDomainModalOpen}
        eyebrow="Branded Portal"
        title="Custom Domain Setup"
        subtitle={
          isHotelIntegrated
            ? 'Point your domain (e.g. book.yourhotel.com) so /spa serves your booking portal.'
            : 'Point your domain (e.g. book.yourspa.com) directly to your Spa booking & storefront.'
        }
        maxWidth="max-w-xl"
        footer={
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setDomainModalOpen(false)}
              className="h-10 rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-200 hover:bg-white/[0.08]"
            >
              Done
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          {(() => {
            const site = domainInfo?.bookingSite ?? null;
            const latestReq = (domainInfo?.domainRequests ?? []).find(
              (r) => !['REJECTED', 'CANCELLED'].includes(r.status),
            ) ?? null;
            const siteStatus = String(site?.domainStatus || '').toUpperCase();
            const isVerified = Boolean(site?.customDomain && ['ACTIVE', 'VERIFIED'].includes(siteStatus));
            const isPendingDns = Boolean(site?.customDomain && site?.verificationToken && !isVerified);
            const hasAddon = Boolean(domainInfo?.hasCustomDomainAddon);
            const billingUrl = `${websiteOrigin}/portal/subscription`;
            const formatDomainMoney = (amountMinor: number, currency = 'NGN') =>
              new Intl.NumberFormat('en-NG', {
                style: 'currency',
                currency: String(currency || 'NGN').toUpperCase(),
                maximumFractionDigits: 0,
              }).format(Number(amountMinor || 0) / 100);
            const priceLabel = domainInfo?.addonPrice
              ? `${formatDomainMoney(domainInfo.addonPrice.amount, domainInfo.addonPrice.currency)}/${domainInfo.addonPrice.interval}`
              : null;

            const stage: 'LIVE' | 'DNS' | 'SAVE' | 'AWAITING_HQ' | 'PAY' | 'REQUEST' =
              domainEditMode
                ? 'REQUEST'
                : isVerified
                  ? 'LIVE'
                  : isPendingDns
                    ? 'DNS'
                    : hasAddon && latestReq?.status === 'ACTIVE'
                      ? 'SAVE'
                      : latestReq?.status === 'PAID'
                        ? 'AWAITING_HQ'
                        : ['REQUESTED', 'PAYMENT_PENDING'].includes(latestReq?.status || '')
                          ? 'PAY'
                          : 'REQUEST';

            const stepNum =
              stage === 'REQUEST' ? 1 : stage === 'PAY' || stage === 'AWAITING_HQ' ? 2 : 3;

            const steps = [
              { n: 1, label: 'Domain' },
              { n: 2, label: 'Payment' },
              { n: 3, label: 'DNS & Live' },
            ];

            return (
              <>
                {/* Step Progress Indicator */}
                <div className="grid grid-cols-3 gap-2 rounded-xl border border-white/[0.08] bg-[#0c1624] p-2.5">
                  {steps.map((s) => {
                    const done = stepNum > s.n || stage === 'LIVE';
                    const active = stepNum === s.n && stage !== 'LIVE';
                    return (
                      <div key={s.n} className="flex items-center gap-2">
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                            done
                              ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/40'
                              : active
                                ? 'bg-cyan-500 text-slate-950'
                                : 'bg-white/[0.06] text-slate-400'
                          }`}
                        >
                          {done ? '✓' : s.n}
                        </span>
                        <span
                          className={`truncate text-[11px] font-medium ${
                            done || active ? 'text-white' : 'text-slate-500'
                          }`}
                        >
                          {s.label}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* Add-on status */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#0c1624] px-3 py-2.5 text-xs">
                  <span className="text-slate-300">
                    Custom Domain Add-on{priceLabel ? ` · ${priceLabel}` : ''}
                  </span>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                      hasAddon
                        ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                        : 'border-amber-400/30 bg-amber-500/10 text-amber-200'
                    }`}
                  >
                    {hasAddon ? 'Active' : 'Not Active'}
                  </span>
                </div>

                {/* STAGE 1: Enter, Check Availability, & Request */}
                {stage === 'REQUEST' && (
                  <div className="space-y-3">
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-200">
                        Custom Domain or Subdomain
                      </label>
                      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-stretch">
                        <div className="flex h-11 w-full min-w-0 items-center overflow-hidden rounded-xl border border-white/[0.12] bg-[#08111e] transition focus-within:border-teal-400/60 focus-within:ring-2 focus-within:ring-teal-400/15 sm:flex-1">
                          <span className="flex h-full shrink-0 items-center gap-1.5 border-r border-white/[0.08] bg-white/[0.03] px-3 font-mono text-xs text-slate-400 select-none">
                            <Globe className="h-3.5 w-3.5 text-teal-400" />
                            https://
                          </span>
                          <input
                            type="text"
                            inputMode="url"
                            autoCapitalize="none"
                            autoCorrect="off"
                            spellCheck={false}
                            value={domainInput}
                            onChange={(e) => {
                              const val = e.target.value.replace(/^https?:\/\//i, '').trim().toLowerCase();
                              setDomainInput(val);
                              if (domainCheck && domainCheck.domain !== val) setDomainCheck(null);
                            }}
                            placeholder="book.yourspa.com"
                            className="h-full w-full min-w-0 bg-transparent px-3 font-mono text-sm text-white placeholder:text-slate-500 outline-none"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={domainBusy || !domainInput}
                          onClick={() => void handleDomainAction('CHECK_DOMAIN')}
                          className="inline-flex h-11 w-full shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-gradient-to-r from-[#2dd4bf] to-[#14b8a6] px-4 text-xs font-semibold text-[#041d1a] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45 sm:w-auto"
                        >
                          {domainBusy ? 'Checking…' : 'Check Availability'}
                        </button>
                      </div>
                      <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
                        Already own a domain? Enter a subdomain like{' '}
                        <code className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10.5px] text-slate-200">
                          book.yourspa.com
                        </code>
                        .
                      </p>
                    </div>

                    {domainCheck && (
                      <div
                        className={`space-y-2 rounded-xl border p-3 text-xs ${
                          domainCheck.status === 'AVAILABLE' || domainCheck.status === 'SUBDOMAIN'
                            ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
                            : domainCheck.status === 'REGISTERED'
                              ? 'border-amber-400/30 bg-amber-500/10 text-amber-200'
                              : 'border-white/[0.1] bg-[#0c1624] text-slate-300'
                        }`}
                      >
                        <div className="font-semibold">
                          {domainCheck.status === 'AVAILABLE'
                            ? 'Available'
                            : domainCheck.status === 'SUBDOMAIN'
                              ? 'Subdomain ready to connect'
                              : domainCheck.status === 'REGISTERED'
                                ? 'Already registered'
                                : 'Could not verify availability'}
                        </div>
                        <p className="text-[11px] opacity-90">{domainCheck.message}</p>
                        {domainCheck.suggestions.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {domainCheck.suggestions.map((alt) => (
                              <button
                                key={alt}
                                type="button"
                                onClick={() => {
                                  setDomainInput(alt);
                                  setDomainCheck({
                                    domain: alt,
                                    isSubdomain: false,
                                    available: true,
                                    status: 'AVAILABLE',
                                    message: 'This suggested domain appears available.',
                                    suggestions: [],
                                  });
                                }}
                                className="rounded-lg border border-white/[0.15] bg-black/20 px-2.5 py-1 font-mono text-[10px] text-white hover:bg-black/35"
                              >
                                {alt}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      {domainEditMode && (
                        <button
                          type="button"
                          onClick={() => setDomainEditMode(false)}
                          className="h-10 rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-200 hover:bg-white/[0.08]"
                        >
                          Cancel
                        </button>
                      )}
                      {domainCheck && (
                        <button
                          type="button"
                          disabled={domainBusy || !domainInput}
                          onClick={() => void handleDomainAction('REQUEST_DOMAIN')}
                          className="h-10 rounded-xl bg-cyan-500 px-5 text-xs font-bold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-50"
                        >
                          {domainBusy ? 'Submitting…' : 'Request Domain'}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* STAGE 2A: Requested — In-App Flutterwave Payment */}
                {stage === 'PAY' && latestReq && (
                  <div className="space-y-3 rounded-xl border border-amber-400/25 bg-[#0c1624] p-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-white">Payment required</span>
                      <span className="rounded-full border border-amber-400/30 bg-amber-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-amber-200">
                        {latestReq.status === 'PAYMENT_PENDING' ? 'PAYMENT PENDING' : 'REQUESTED'}
                      </span>
                    </div>
                    <p className="leading-relaxed text-slate-300">
                      Your request for <code className="rounded bg-white/[0.06] px-1.5 py-0.5 text-white">{latestReq.domain}</code> is saved. Complete payment below via Flutterwave ({priceLabel || formatDomainMoney(Number(latestReq.amount || 0), latestReq.currency || 'NGN')}) — after payment, <strong>LodgeCore HQ handles DNS, hosting setup, and SSL activation for you</strong>.
                    </p>
                    <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center">
                      <button
                        type="button"
                        disabled={domainBusy}
                        onClick={() => void handleDomainAction('CHECKOUT_DOMAIN', latestReq.id)}
                        className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#2dd4bf] to-[#14b8a6] px-4 text-xs font-semibold text-[#041d1a] transition hover:brightness-105 disabled:opacity-50"
                      >
                        <CreditCard className="h-3.5 w-3.5 shrink-0" />
                        {domainBusy
                          ? 'Opening Flutterwave…'
                          : `Pay ${priceLabel || formatDomainMoney(Number(latestReq.amount || 0), latestReq.currency || 'NGN')} via Flutterwave`}
                      </button>
                      <button
                        type="button"
                        disabled={domainBusy}
                        onClick={() => {
                          setDomainInput(latestReq.domain);
                          setDomainCheck(null);
                          setDomainEditMode(true);
                        }}
                        className="h-11 rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 text-xs font-semibold text-slate-200 hover:bg-white/[0.08] disabled:opacity-50"
                      >
                        Change
                      </button>
                    </div>
                  </div>
                )}

                {/* STAGE 2B: Paid — LodgeCore HQ handles registration, DNS & SSL */}
                {stage === 'AWAITING_HQ' && latestReq && (
                  <div className="space-y-3 rounded-xl border border-teal-400/25 bg-[#0c1624] p-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-white">Payment received</span>
                      <span className="rounded-full border border-teal-400/30 bg-teal-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-teal-200">
                        HQ SETTING UP DNS &amp; SSL
                      </span>
                    </div>
                    <p className="leading-relaxed text-slate-300">
                      Payment for <code className="rounded bg-white/[0.06] px-1.5 py-0.5 text-white">{latestReq.domain}</code> is confirmed. <strong>LodgeCore HQ is handling domain setup, DNS records, and SSL certificate activation for you.</strong> You don&apos;t need to configure DNS manually — your live domain will appear here once ready.
                    </p>
                    <button
                      type="button"
                      disabled={domainBusy}
                      onClick={() => void loadSettings()}
                      className="h-9 rounded-xl border border-white/[0.12] bg-white/[0.05] px-4 text-xs font-semibold text-slate-200 hover:bg-white/[0.1] disabled:opacity-50"
                    >
                      Check Status
                    </button>
                  </div>
                )}

                {/* STAGE 3A: Approved — HQ Ready to Go Live (Optional self-service token) */}
                {stage === 'SAVE' && latestReq && (
                  <div className="space-y-3 rounded-xl border border-emerald-400/25 bg-[#0c1624] p-4 text-xs">
                    <div className="font-semibold text-emerald-300">Approved &amp; ready to connect</div>
                    <p className="leading-relaxed text-slate-300">
                      <code className="rounded bg-white/[0.06] px-1.5 py-0.5 text-white">{latestReq.domain}</code> is approved. Click below to hand off final activation to LodgeCore HQ (or generate DNS records if you manage your own domain provider).
                    </p>
                    <button
                      type="button"
                      disabled={domainBusy}
                      onClick={() => void handleDomainAction('SAVE_DOMAIN', latestReq.domain)}
                      className="h-11 w-full rounded-xl bg-gradient-to-r from-[#2dd4bf] to-[#14b8a6] px-4 text-xs font-semibold text-[#041d1a] transition hover:brightness-105 disabled:opacity-50"
                    >
                      {domainBusy ? 'Activating…' : 'Confirm & Activate Domain'}
                    </button>
                  </div>
                )}

                {/* STAGE 3B: Pending DNS Verification */}
                {stage === 'DNS' && site?.customDomain && site.verificationToken && (
                  <div className="space-y-3 rounded-xl border border-white/[0.08] bg-[#0c1624] p-4 text-xs text-slate-300">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-white">Configure DNS records</span>
                      <span className="rounded-full border border-cyan-400/30 bg-cyan-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-cyan-200">
                        {site.domainStatus || 'PENDING'}
                      </span>
                    </div>

                    <div className="space-y-1">
                      <p className="text-[11px] text-slate-400">
                        1. Add a <strong className="text-slate-200">TXT</strong> record on{' '}
                        <code className="break-all text-white">{site.customDomain}</code>:
                      </p>
                      <div className="flex min-w-0 items-center gap-2 overflow-hidden rounded-lg border border-white/[0.08] bg-[#08111e] px-2.5 py-2">
                        <code className="min-w-0 flex-1 break-all font-mono text-[11px] text-emerald-300">
                          {site.verificationToken}
                        </code>
                        <button
                          type="button"
                          onClick={() =>
                            copyText(site.verificationToken!, 'dns-txt', 'TXT token copied')
                          }
                          className="shrink-0 rounded bg-emerald-500/20 px-2 py-1 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-500/30"
                        >
                          {copiedKey === 'dns-txt' ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                    </div>

                    <p className="text-[11px] text-slate-400">
                      2. Add a <strong className="text-slate-200">CNAME</strong> record pointing{' '}
                      <code className="break-all text-white">{site.customDomain}</code> to{' '}
                      <code className="break-all text-slate-200">cname.vercel-dns.com</code>.
                    </p>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={domainBusy}
                        onClick={() => void handleDomainAction('VERIFY_DNS')}
                        className="h-10 flex-1 rounded-xl bg-cyan-500 px-4 text-xs font-bold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-50"
                      >
                        {domainBusy ? 'Verifying DNS…' : 'Verify DNS'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDomainInput(site.customDomain || '');
                          setDomainCheck(null);
                          setDomainEditMode(true);
                        }}
                        className="h-10 rounded-xl border border-white/[0.12] bg-white/[0.04] px-3 text-xs font-semibold text-slate-200 hover:bg-white/[0.08]"
                      >
                        Change
                      </button>
                    </div>
                  </div>
                )}

                {/* STAGE 3C: Live & Verified */}
                {stage === 'LIVE' && site?.customDomain && (
                  <div className="space-y-3 rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-4 text-xs text-emerald-100">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-emerald-200">Domain live &amp; verified</span>
                      <span className="rounded-full border border-emerald-400/40 bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-200">
                        {site.domainStatus}
                      </span>
                    </div>
                    <a
                      href={`https://${site.customDomain}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block break-all font-mono text-sm font-semibold text-white underline decoration-emerald-300/60 underline-offset-2"
                    >
                      https://{site.customDomain}
                    </a>
                    {site.verifiedAt && (
                      <p className="text-[11px] text-emerald-200/80">
                        Verified on {new Date(site.verifiedAt).toLocaleDateString()}
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setDomainInput(site.customDomain || '');
                        setDomainCheck(null);
                        setDomainEditMode(true);
                      }}
                      className="h-9 rounded-xl border border-white/[0.15] bg-black/20 px-3 text-xs font-semibold text-white hover:bg-black/35"
                    >
                      Change Domain
                    </button>
                  </div>
                )}
              </>
            );
          })()}
        </div>
      </SpaModal>

      <SpaSubscriptionModal
        open={renewModalOpen}
        onClose={() => setRenewModalOpen(false)}
      />
    </div>
  );
}
