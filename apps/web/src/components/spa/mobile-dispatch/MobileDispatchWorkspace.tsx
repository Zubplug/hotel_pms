'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { SpaSelect } from '@/components/spa/admin/SpaSelect';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  XCircle,
  Send,
  RefreshCw,
  Users,
  Wallet,
  Coins,
  Banknote,
  AlertCircle,
  Settings2,
  Camera,
  History,
  X,
} from 'lucide-react';

type PhotoApprovalRow = {
  therapistId: string;
  displayName: string;
  email: string | null;
  approvedPhotos: string[];
  pendingPhotos: string[];
  pendingSubmittedAt: string | null;
};

type ZoneOption = {
  id: string;
  name: string;
  country?: string | null;
  city?: string | null;
};

type ApplicationKyc = {
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
  phoneCountryCode?: string | null;
  idDocumentType?: string | null;
  idDocumentUrl?: string | null;
  idNumber?: string | null;
  photos?: string[];
  portfolioUrl?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  residentialAddress?: string | null;
  countryVerificationField?: string | null;
  countryVerificationValue?: string | null;
  backgroundConsent?: boolean;
};

type ApplicationRow = {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  specialties: string[];
  country: string;
  state: string | null;
  requestedZoneIds: string[];
  payoutSchedule: string;
  status: string;
  bio?: string | null;
  certificationUrl?: string | null;
  rejectionReason?: string | null;
  kyc?: ApplicationKyc | null;
  createdAt: string;
};

type PayoutRow = {
  id: string;
  schedule: string;
  periodKey: string;
  currency: string;
  grossAmount: string | number;
  netAmount: string | number;
  bankName: string | null;
  bankAccountNumber: string;
  bankAccountName: string;
  status: string;
  flwReference: string;
  failureReason: string | null;
  createdAt: string;
  therapist: { id: string; displayName: string; payoutSchedule: string };
  _count?: { commissions: number };
};

type CommissionRow = {
  id: string;
  therapistId: string;
  therapistName: string;
  therapistPayoutMethod?: string;
  therapistPayoutCurrency?: string;
  convertedEstimate?: number | null;
  therapistHasVerifiedBank: boolean;
  therapistBankSummary: string | null;
  serviceName: string;
  commissionAmount: number;
  eligibleRevenue: number;
  status: string;
  earnedAt: string;
  paidAt: string | null;
  payoutId: string | null;
  disputeReason: string | null;
  notes: string | null;
};

type RiskControls = {
  minPayoutAmount: number;
  maxAutoPayoutAmount: number;
  dailyAutoPayoutCap: number;
  bankChangeCooldownHours: number;
};

type CurrencySettings = {
  enableMultiCurrency: boolean;
  baseCurrency: string;
  fxSource?: string;
};

const ALL_FLW_CURRENCIES = [
  'NGN', 'GHS', 'KES', 'ZAR', 'UGX', 'TZS', 'RWF', 'XOF', 'XAF',
  'EGP', 'MAD', 'ZMW', 'MWK', 'SLL', 'ETB',
  'USD', 'GBP', 'EUR', 'CAD', 'AUD', 'AED', 'JPY', 'INR', 'CNY', 'CHF', 'BRL', 'MXN',
];

type CommissionSummary = {
  pendingAmount: number;
  pendingCount: number;
  awaitingConfirmationAmount: number;
  awaitingConfirmationCount: number;
  releasedAmount: number;
  releasedCount: number;
  onHoldAmount: number;
  onHoldCount: number;
  paidAmount: number;
  paidCount: number;
  processingPayoutsCount?: number;
};

type ManualMethod = 'CASH' | 'BANK_TRANSFER' | 'MOBILE_MONEY' | 'CRYPTO' | 'CHEQUE' | 'OTHER';

const EMPTY_SUMMARY: CommissionSummary = {
  pendingAmount: 0,
  pendingCount: 0,
  awaitingConfirmationAmount: 0,
  awaitingConfirmationCount: 0,
  releasedAmount: 0,
  releasedCount: 0,
  onHoldAmount: 0,
  onHoldCount: 0,
  paidAmount: 0,
  paidCount: 0,
  processingPayoutsCount: 0,
};

const COMMISSION_STATUS_STYLE: Record<string, string> = {
  ACCRUED: 'bg-amber-500/15 text-amber-200',
  AWAITING_CLIENT_CONFIRMATION: 'bg-sky-500/15 text-sky-200',
  RELEASED: 'bg-cyan-500/15 text-cyan-200',
  APPROVED: 'bg-cyan-500/15 text-cyan-200',
  ON_HOLD: 'bg-rose-500/15 text-rose-200',
  PAID: 'bg-emerald-500/15 text-emerald-200',
  VOIDED: 'bg-slate-500/15 text-slate-300',
};

const MANUAL_METHODS: { value: ManualMethod; label: string }[] = [
  { value: 'CASH', label: 'Cash' },
  { value: 'BANK_TRANSFER', label: 'Bank Transfer (Manual)' },
  { value: 'MOBILE_MONEY', label: 'Mobile Money / Wallet' },
  { value: 'CRYPTO', label: 'Crypto Wallet (Manual)' },
  { value: 'CHEQUE', label: 'Cheque' },
  { value: 'OTHER', label: 'Other' },
];

export type MobileDispatchMode =
  | 'overview'
  | 'applications'
  | 'photos'
  | 'commissions'
  | 'payouts'
  | 'alerts';

const PAGE_META: Record<MobileDispatchMode, { title: string; subtitle: string }> = {
  overview: {
    title: 'Mobile Spa Ops Hub',
    subtitle: 'Executive hub for specialist onboarding, gallery moderation, commissions, payout limits, safety alerts, and inquiries.',
  },
  applications: {
    title: 'Specialist Applications',
    subtitle: 'Review KYC documents, verify government IDs, assign zones & commission rates, and approve or reject applicants.',
  },
  photos: {
    title: 'Photo Approvals',
    subtitle: 'Moderate specialist profile gallery updates before they go live on the public booking portal.',
  },
  commissions: {
    title: 'Commissions & Payouts',
    subtitle: 'Track accrued, client-confirmed, released, and paid commissions; manage limits, currency FX, and payout history.',
  },
  payouts: {
    title: 'Payouts, Limits & Currency',
    subtitle: 'Configure minimum payout thresholds, auto-payout caps, bank-change holds, multi-currency FX, and review payout history.',
  },
  alerts: {
    title: 'Safety Alerts & Inquiries',
    subtitle: 'Monitor urgent 1-tap therapist SOS alerts, 7–500 guest event/corporate quotes, and e-gift card requests.',
  },
};

const MOBILE_DISPATCH_CACHE_KEY = 'spa_mobile_dispatch_workspace';

type MobileDispatchCache = {
  isMobileOnly: boolean;
  payoutMode: 'MANUAL' | 'AUTO';
  riskControls: RiskControls;
  currencySettings: CurrencySettings;
  payouts: PayoutRow[];
  commissions: CommissionRow[];
  summary: CommissionSummary;
  applications: ApplicationRow[];
  availableZones: ZoneOption[];
  photoApprovals: PhotoApprovalRow[];
  recentSosCount: number;
  sosAlerts: Array<Record<string, any>>;
  eventInquiries: Array<Record<string, any>>;
  giftCardRequests: Array<Record<string, any>>;
};

export function MobileDispatchWorkspace({ mode = 'overview' }: { mode?: MobileDispatchMode }) {
  const [tab, setTab] = useState<'applications' | 'commissions' | 'payouts' | 'photos' | 'alerts'>(
    mode === 'overview' ? 'commissions' : mode,
  );
  const [recentSosCount, setRecentSosCount] = useState(0);
  const [sosAlerts, setSosAlerts] = useState<Array<Record<string, any>>>([]);
  const [eventInquiries, setEventInquiries] = useState<Array<Record<string, any>>>([]);
  const [giftCardRequests, setGiftCardRequests] = useState<Array<Record<string, any>>>([]);
  const [photoApprovals, setPhotoApprovals] = useState<PhotoApprovalRow[]>([]);
  const [reviewingPhotoId, setReviewingPhotoId] = useState<string | null>(null);
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [isMobileOnly, setIsMobileOnly] = useState<boolean>(true);
  const [payoutMode, setPayoutMode] = useState<'MANUAL' | 'AUTO'>('MANUAL');
  const [riskControls, setRiskControls] = useState<RiskControls>({
    minPayoutAmount: 5000,
    maxAutoPayoutAmount: 250000,
    dailyAutoPayoutCap: 1000000,
    bankChangeCooldownHours: 24,
  });
  const [currencySettings, setCurrencySettings] = useState<CurrencySettings>({
    enableMultiCurrency: false,
    baseCurrency: 'NGN',
  });
  const [savingCurrency, setSavingCurrency] = useState(false);
  const [applications, setApplications] = useState<ApplicationRow[]>([]);
  const [availableZones, setAvailableZones] = useState<ZoneOption[]>([]);
  const [expandedAppId, setExpandedAppId] = useState<string | null>(null);
  const [reviewingAppId, setReviewingAppId] = useState<string | null>(null);
  const [appCommissionMap, setAppCommissionMap] = useState<Record<string, string>>({});
  const [appZonesMap, setAppZonesMap] = useState<Record<string, string[]>>({});
  const [appRejectReasonMap, setAppRejectReasonMap] = useState<Record<string, string>>({});
  const [payouts, setPayouts] = useState<PayoutRow[]>([]);
  const [commissions, setCommissions] = useState<CommissionRow[]>([]);
  const [summary, setSummary] = useState<CommissionSummary>(EMPTY_SUMMARY);
  const [commissionFilter, setCommissionFilter] = useState<
    'ALL' | 'UNPAID' | 'ACCRUED' | 'AWAITING_CLIENT_CONFIRMATION' | 'RELEASED' | 'ON_HOLD' | 'PAID'
  >('UNPAID');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [limitsModalOpen, setLimitsModalOpen] = useState(false);
  const [photoDrawerOpen, setPhotoDrawerOpen] = useState(false);
  const [historyDrawerOpen, setHistoryDrawerOpen] = useState(false);
  const [manualMethod, setManualMethod] = useState<ManualMethod>('CASH');
  const [manualRef, setManualRef] = useState('');
  const [manualNotes, setManualNotes] = useState('');
  const [submittingManual, setSubmittingManual] = useState(false);
  const [updatingMode, setUpdatingMode] = useState(false);
  const [savingRisk, setSavingRisk] = useState(false);
  const [reconciling, setReconciling] = useState(false);
  const [loading, setLoading] = useState(true);
  const [runningBatch, setRunningBatch] = useState(false);

  useEffect(() => {
    const anyOpen = manualModalOpen || limitsModalOpen || photoDrawerOpen || historyDrawerOpen;
    if (!anyOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setManualModalOpen(false);
        setLimitsModalOpen(false);
        setPhotoDrawerOpen(false);
        setHistoryDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [manualModalOpen, limitsModalOpen, photoDrawerOpen, historyDrawerOpen]);

  const hasData =
    applications.length > 0 ||
    commissions.length > 0 ||
    payouts.length > 0 ||
    photoApprovals.length > 0 ||
    sosAlerts.length > 0 ||
    eventInquiries.length > 0 ||
    giftCardRequests.length > 0;
  useSpaPageLoading(loading && !hasData);

  const loadAll = useCallback(async (silent = false) => {
    const cached = getSpaViewCache<MobileDispatchCache>(MOBILE_DISPATCH_CACHE_KEY);
    if (cached && !silent) {
      setIsMobileOnly(cached.isMobileOnly);
      setPayoutMode(cached.payoutMode);
      setRiskControls(cached.riskControls);
      setCurrencySettings(cached.currencySettings);
      setPayouts(cached.payouts);
      setCommissions(cached.commissions);
      setSummary(cached.summary);
      setApplications(cached.applications);
      setAvailableZones(cached.availableZones);
      setPhotoApprovals(cached.photoApprovals);
      setRecentSosCount(cached.recentSosCount);
      setSosAlerts(cached.sosAlerts);
      setEventInquiries(cached.eventInquiries);
      setGiftCardRequests(cached.giftCardRequests);
      setLoading(false);
    } else if (!silent) {
      setLoading(true);
    }

    try {
      const [appRes, payRes, photoRes, alertsRes] = await Promise.all([
        fetch('/api/v1/spa/applications', { cache: 'no-store' }),
        fetch('/api/v1/spa/payouts', { cache: 'no-store' }),
        fetch('/api/v1/spa/mobile-dispatch/photo-approvals', { cache: 'no-store' }),
        fetch('/api/v1/spa/mobile-dispatch/alerts', { cache: 'no-store' }),
      ]);

      let nextIsMobileOnly = cached?.isMobileOnly ?? true;
      let nextPayoutMode: 'MANUAL' | 'AUTO' = cached?.payoutMode ?? 'MANUAL';
      let nextRiskControls: RiskControls = cached?.riskControls ?? {
        minPayoutAmount: 5000,
        maxAutoPayoutAmount: 250000,
        dailyAutoPayoutCap: 1000000,
        bankChangeCooldownHours: 24,
      };
      let nextCurrencySettings: CurrencySettings = cached?.currencySettings ?? {
        enableMultiCurrency: false,
        baseCurrency: 'NGN',
      };
      let nextPayouts: PayoutRow[] = cached?.payouts ?? [];
      let nextCommissions: CommissionRow[] = cached?.commissions ?? [];
      let nextSummary: CommissionSummary = cached?.summary ?? EMPTY_SUMMARY;
      let nextApplications: ApplicationRow[] = cached?.applications ?? [];
      let nextAvailableZones: ZoneOption[] = cached?.availableZones ?? [];
      let nextPhotoApprovals: PhotoApprovalRow[] = cached?.photoApprovals ?? [];
      let nextRecentSosCount = cached?.recentSosCount ?? 0;
      let nextSosAlerts: Array<Record<string, any>> = cached?.sosAlerts ?? [];
      let nextEventInquiries: Array<Record<string, any>> = cached?.eventInquiries ?? [];
      let nextGiftCardRequests: Array<Record<string, any>> = cached?.giftCardRequests ?? [];

      let anyOk = false;

      if (payRes.ok) {
        anyOk = true;
        const json = await payRes.json();
        nextIsMobileOnly = Boolean(json.isMobileOnly);
        nextPayoutMode = json.payoutMode === 'AUTO' ? 'AUTO' : 'MANUAL';
        if (json.riskControls) nextRiskControls = json.riskControls;
        if (json.currencySettings) nextCurrencySettings = json.currencySettings;
        nextPayouts = json.payouts ?? [];
        nextCommissions = json.commissions ?? [];
        nextSummary = json.summary ?? EMPTY_SUMMARY;
        setIsMobileOnly(nextIsMobileOnly);
        setPayoutMode(nextPayoutMode);
        if (json.riskControls) setRiskControls(nextRiskControls);
        if (json.currencySettings) setCurrencySettings(nextCurrencySettings);
        setPayouts(nextPayouts);
        setCommissions(nextCommissions);
        setSummary(nextSummary);
      }
      if (appRes.ok) {
        anyOk = true;
        const json = await appRes.json();
        nextApplications = json.applications ?? [];
        nextAvailableZones = json.availableZones ?? [];
        setApplications(nextApplications);
        setAvailableZones(nextAvailableZones);
        if (typeof json.isMobileOnly === 'boolean' && !payRes.ok) {
          nextIsMobileOnly = json.isMobileOnly;
          setIsMobileOnly(json.isMobileOnly);
        }
      }
      if (photoRes.ok) {
        anyOk = true;
        const json = await photoRes.json();
        nextPhotoApprovals = json.requests ?? [];
        setPhotoApprovals(nextPhotoApprovals);
      }
      if (alertsRes.ok) {
        anyOk = true;
        const json = await alertsRes.json();
        nextRecentSosCount = Number(json.recentSosCount || 0);
        nextSosAlerts = json.sosAlerts ?? [];
        nextEventInquiries = json.eventInquiries ?? [];
        nextGiftCardRequests = json.giftCardRequests ?? [];
        setRecentSosCount(nextRecentSosCount);
        setSosAlerts(nextSosAlerts);
        setEventInquiries(nextEventInquiries);
        setGiftCardRequests(nextGiftCardRequests);
      }

      if (anyOk) {
        setSpaViewCache<MobileDispatchCache>(MOBILE_DISPATCH_CACHE_KEY, {
          isMobileOnly: nextIsMobileOnly,
          payoutMode: nextPayoutMode,
          riskControls: nextRiskControls,
          currencySettings: nextCurrencySettings,
          payouts: nextPayouts,
          commissions: nextCommissions,
          summary: nextSummary,
          applications: nextApplications,
          availableZones: nextAvailableZones,
          photoApprovals: nextPhotoApprovals,
          recentSosCount: nextRecentSosCount,
          sosAlerts: nextSosAlerts,
          eventInquiries: nextEventInquiries,
          giftCardRequests: nextGiftCardRequests,
        });
      }
      setSelectedIds([]);
    } catch (err) {
      if (!silent && !cached) {
        toast.error(err instanceof Error ? err.message : 'Unable to load Mobile Spa operations');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const filteredCommissions = useMemo(() => {
    if (commissionFilter === 'ALL') return commissions;
    if (commissionFilter === 'UNPAID') {
      return commissions.filter((c) => !['PAID', 'VOIDED'].includes(c.status));
    }
    if (commissionFilter === 'RELEASED') {
      return commissions.filter((c) => c.status === 'RELEASED' || c.status === 'APPROVED');
    }
    return commissions.filter((c) => c.status === commissionFilter);
  }, [commissions, commissionFilter]);

  const fmt = (n: number | string) => `₦${Number(n || 0).toLocaleString('en-NG')}`;

  async function togglePayoutMode(nextMode: 'MANUAL' | 'AUTO') {
    if (nextMode === payoutMode) return;
    setUpdatingMode(true);
    try {
      const res = await fetch('/api/v1/spa/payouts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ payoutMode: nextMode }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error || 'Could not update payout mode');
        return;
      }
      setPayoutMode(json.payoutMode === 'AUTO' ? 'AUTO' : 'MANUAL');
      toast.success(
        nextMode === 'AUTO'
          ? 'Automatic Flutterwave payouts enabled'
          : 'Switched to manual payout processing',
      );
    } finally {
      setUpdatingMode(false);
    }
  }

  async function reviewApplication(app: ApplicationRow, decision: 'APPROVE' | 'REJECT') {
    setReviewingAppId(app.id);
    try {
      const commissionRaw = appCommissionMap[app.id];
      const commissionPct =
        commissionRaw !== undefined && commissionRaw.trim() !== ''
          ? Math.min(100, Math.max(0, Number(commissionRaw)))
          : undefined;
      const assignedZoneIds = appZonesMap[app.id] ?? app.requestedZoneIds;
      const rejectionReason = appRejectReasonMap[app.id]?.trim() || undefined;
      const res = await fetch('/api/v1/spa/applications', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: app.id,
          decision,
          ...(decision === 'APPROVE'
            ? {
                assignedZoneIds,
                ...(commissionPct !== undefined && Number.isFinite(commissionPct)
                  ? { defaultCommissionPercent: commissionPct }
                  : {}),
              }
            : { ...(rejectionReason ? { rejectionReason } : {}) }),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error || 'Could not update application');
        return;
      }
      if (decision === 'APPROVE') {
        if (json.inviteSent) {
          toast.success('Specialist approved! Login & password setup email sent.');
        } else if (json.inviteWarning) {
          toast.success(`Specialist approved & account created. (${json.inviteWarning})`);
        } else {
          toast.success('Specialist approved & added with login account');
        }
      } else {
        toast.success(
          json.emailSent ? 'Application rejected & applicant notified' : 'Application rejected',
        );
      }
      setExpandedAppId(null);
      await loadAll(true);
    } finally {
      setReviewingAppId(null);
    }
  }

  async function reviewPhotos(therapistId: string, decision: 'APPROVE' | 'REJECT') {
    setReviewingPhotoId(therapistId);
    try {
      const reason = rejectReasons[therapistId]?.trim() || undefined;
      const res = await fetch('/api/v1/spa/mobile-dispatch/photo-approvals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          therapistId,
          decision,
          ...(decision === 'REJECT' && reason ? { reason } : {}),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error || 'Could not review photos');
        return;
      }
      toast.success(
        decision === 'APPROVE'
          ? 'Photos approved and published to the online portal'
          : 'Photo update rejected',
      );
      setRejectReasons((prev) => {
        const next = { ...prev };
        delete next[therapistId];
        return next;
      });
      await loadAll(true);
    } finally {
      setReviewingPhotoId(null);
    }
  }

  async function runPayouts(dryRun: boolean) {
    setRunningBatch(true);
    try {
      const res = await fetch('/api/v1/spa/payouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'RUN_BATCH', dryRun, minThreshold: 5000 }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error || 'Could not run payout batch');
        return;
      }
      toast.success(
        dryRun
          ? `Dry run: ${json.payouts?.length ?? 0} eligible · ${json.skippedRiskControl ?? 0} held by risk controls`
          : `Initiated ${json.initiatedCount ?? 0} · Failed ${json.failedCount ?? 0} · Held ${json.skippedRiskControl ?? 0}`,
      );
      await loadAll(true);
    } finally {
      setRunningBatch(false);
    }
  }

  async function saveRiskControls(e: React.FormEvent) {
    e.preventDefault();
    setSavingRisk(true);
    try {
      const res = await fetch('/api/v1/spa/payouts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(riskControls),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error || 'Could not save risk controls');
        return;
      }
      if (json.riskControls) setRiskControls(json.riskControls);
      toast.success('Payout limits & cooldown saved');
    } finally {
      setSavingRisk(false);
    }
  }

  async function saveCurrencySettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingCurrency(true);
    try {
      const res = await fetch('/api/v1/spa/payouts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enableMultiCurrency: currencySettings.enableMultiCurrency,
          baseCurrency: currencySettings.baseCurrency,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error || 'Could not save currency settings');
        return;
      }
      if (json.currencySettings) setCurrencySettings(json.currencySettings);
      toast.success('Multi-currency settings saved');
    } finally {
      setSavingCurrency(false);
    }
  }

  async function reconcilePayouts() {
    setReconciling(true);
    try {
      const res = await fetch('/api/v1/spa/payouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'RECONCILE' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error || 'Could not reconcile transfers');
        return;
      }
      toast.success(
        `Checked ${json.checked ?? 0}: ${json.settledPaid ?? 0} paid, ${json.settledFailed ?? 0} failed, ${json.stillProcessing ?? 0} pending`,
      );
      await loadAll(true);
    } finally {
      setReconciling(false);
    }
  }

  async function submitManualPayout(e: React.FormEvent) {
    e.preventDefault();
    if (selectedIds.length === 0) return;
    setSubmittingManual(true);
    try {
      const res = await fetch('/api/v1/spa/payouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'MANUAL_PAYOUT',
          commissionIds: selectedIds,
          paymentMethod: manualMethod,
          reference: manualRef.trim() || null,
          notes: manualNotes.trim() || null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error || 'Could not process manual payout');
        return;
      }
      toast.success(`Marked ${json.paidCount ?? selectedIds.length} commission(s) as paid`);
      setManualModalOpen(false);
      setManualRef('');
      setManualNotes('');
      await loadAll(true);
    } finally {
      setSubmittingManual(false);
    }
  }

  function openManualForRow(row: CommissionRow) {
    setSelectedIds([row.id]);
    setManualMethod(row.therapistHasVerifiedBank ? 'BANK_TRANSFER' : 'CASH');
    setManualModalOpen(true);
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  if (!loading && !isMobileOnly) {
    return (
      <div className="mx-auto max-w-3xl p-6 text-slate-100">
        <div className="rounded-2xl border border-amber-400/30 bg-amber-500/10 p-6">
          <h1 className="flex items-center gap-2 text-lg font-bold text-white">
            <AlertCircle className="h-5 w-5 text-amber-300" />
            Mobile Spa Only
          </h1>
          <p className="mt-2 text-sm text-amber-100/90">
            Specialist applications, zone dispatch, and mobile commission payout batches are only available for Mobile Spa properties (<code>MOBILE_ONLY</code> mode).
          </p>
          <p className="mt-2 text-xs text-slate-300">
            For standard or hotel spa commissions, visit <strong>Commissions</strong> in the sidebar.
          </p>
        </div>
      </div>
    );
  }

  const meta = PAGE_META[mode];
  const pendingAppsCount = applications.filter((a) => a.status === 'PENDING').length;
  const totalAlertsCount = sosAlerts.length + eventInquiries.length + giftCardRequests.length;

  const renderPhotoApprovalsContent = () =>
    photoApprovals.length === 0 ? (
      <p className="rounded-2xl border border-dashed border-white/10 p-6 text-center text-sm text-slate-400">
        No pending therapist photo updates right now. Any photo uploads or changes submitted by therapists will appear here for review.
      </p>
    ) : (
      <div className="space-y-4">
        {photoApprovals.map((req) => {
          const busy = reviewingPhotoId === req.therapistId;
          return (
            <div
              key={req.therapistId}
              className="space-y-4 rounded-2xl border border-white/10 bg-[#0b1727] p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-bold text-white">{req.displayName}</div>
                  <div className="text-xs text-slate-400">
                    {req.email || 'No email'} · Submitted{' '}
                    {req.pendingSubmittedAt
                      ? new Date(req.pendingSubmittedAt).toLocaleString()
                      : 'recently'}
                  </div>
                </div>
                <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase text-amber-200">
                  {req.pendingPhotos.length} new photo(s) pending
                </span>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2 rounded-xl border border-white/5 bg-[#07101c] p-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    Current Live Photos ({req.approvedPhotos.length})
                  </div>
                  {req.approvedPhotos.length === 0 ? (
                    <p className="text-xs text-slate-500">No live photos yet.</p>
                  ) : (
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                      {req.approvedPhotos.map((url, idx) => (
                        <a
                          key={`live-${req.therapistId}-${idx}`}
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          className="block overflow-hidden rounded-lg border border-white/10"
                        >
                          <img
                            src={url}
                            alt={`${req.displayName} live ${idx + 1}`}
                            className="aspect-[4/5] w-full object-cover object-top"
                          />
                        </a>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-2 rounded-xl border border-cyan-500/20 bg-[#07101c] p-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-cyan-300">
                    Submitted Photos ({req.pendingPhotos.length})
                  </div>
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                    {req.pendingPhotos.map((url, idx) => (
                      <a
                        key={`pending-${req.therapistId}-${idx}`}
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="relative block overflow-hidden rounded-lg border border-cyan-400/30"
                      >
                        <img
                          src={url}
                          alt={`${req.displayName} pending ${idx + 1}`}
                          className="aspect-[4/5] w-full object-cover object-top"
                        />
                        {idx === 0 && (
                          <span className="absolute left-1 top-1 rounded bg-cyan-500 px-1 text-[8px] font-bold uppercase text-slate-950">
                            Cover
                          </span>
                        )}
                      </a>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <input
                  type="text"
                  value={rejectReasons[req.therapistId] ?? ''}
                  onChange={(e) =>
                    setRejectReasons((prev) => ({ ...prev, [req.therapistId]: e.target.value }))
                  }
                  placeholder="Optional rejection reason (shown to therapist)"
                  className="min-h-[42px] flex-1 rounded-xl border border-white/10 bg-[#07101c] px-3 text-xs text-white placeholder:text-slate-500 outline-none focus:border-cyan-400 sm:h-9 sm:min-h-0"
                />
                <div className="flex w-full gap-2 sm:w-auto">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => reviewPhotos(req.therapistId, 'APPROVE')}
                    className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 sm:h-9 sm:min-h-0 sm:flex-none"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Approve &amp; Publish
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => reviewPhotos(req.therapistId, 'REJECT')}
                    className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50 sm:h-9 sm:min-h-0"
                  >
                    <XCircle className="h-3.5 w-3.5" /> Reject
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );

  const renderLimitsAndCurrencyContent = () => (
    <div className="space-y-4">
      <form
        onSubmit={saveRiskControls}
        className="space-y-3 rounded-2xl border border-white/10 bg-[#0b1727] p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-bold text-white">Payout Risk Limits &amp; Cooldown</div>
          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
            Applies to Auto &amp; Batch Payouts
          </span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block text-[11px]">
            <span className="text-slate-400">Min Payout (₦)</span>
            <input
              type="number"
              min={0}
              value={riskControls.minPayoutAmount}
              onChange={(e) =>
                setRiskControls((prev) => ({ ...prev, minPayoutAmount: Number(e.target.value) || 0 }))
              }
              className="mt-1 h-9 w-full rounded-xl border border-white/10 bg-[#07101c] px-2.5 text-xs text-white outline-none focus:border-cyan-400"
            />
          </label>
          <label className="block text-[11px]">
            <span className="text-slate-400">Max Single Auto (₦)</span>
            <input
              type="number"
              min={0}
              value={riskControls.maxAutoPayoutAmount}
              onChange={(e) =>
                setRiskControls((prev) => ({ ...prev, maxAutoPayoutAmount: Number(e.target.value) || 0 }))
              }
              className="mt-1 h-9 w-full rounded-xl border border-white/10 bg-[#07101c] px-2.5 text-xs text-white outline-none focus:border-cyan-400"
            />
          </label>
          <label className="block text-[11px]">
            <span className="text-slate-400">Daily Auto Cap (₦)</span>
            <input
              type="number"
              min={0}
              value={riskControls.dailyAutoPayoutCap}
              onChange={(e) =>
                setRiskControls((prev) => ({ ...prev, dailyAutoPayoutCap: Number(e.target.value) || 0 }))
              }
              className="mt-1 h-9 w-full rounded-xl border border-white/10 bg-[#07101c] px-2.5 text-xs text-white outline-none focus:border-cyan-400"
            />
          </label>
          <label className="block text-[11px]">
            <span className="text-slate-400">Bank Change Hold (hrs)</span>
            <input
              type="number"
              min={0}
              max={168}
              value={riskControls.bankChangeCooldownHours}
              onChange={(e) =>
                setRiskControls((prev) => ({ ...prev, bankChangeCooldownHours: Number(e.target.value) || 0 }))
              }
              className="mt-1 h-9 w-full rounded-xl border border-white/10 bg-[#07101c] px-2.5 text-xs text-white outline-none focus:border-cyan-400"
            />
          </label>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingRisk}
            className="min-h-[42px] w-full rounded-xl bg-cyan-500 px-4 text-xs font-bold text-slate-950 hover:bg-cyan-400 disabled:opacity-50 sm:h-9 sm:min-h-0 sm:w-auto"
          >
            {savingRisk ? 'Saving…' : 'Save Risk Limits'}
          </button>
        </div>
      </form>

      <form
        onSubmit={saveCurrencySettings}
        className="flex flex-col justify-between gap-3 rounded-2xl border border-white/10 bg-[#0b1727] p-4 sm:flex-row sm:items-center"
      >
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-white">Multi-Currency (Auto Live FX)</span>
            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-200">
              ExchangeRate-API · Auto-cached
            </span>
          </div>
          <p className="text-[11px] text-slate-400">
            Automatically detects visitor country currency and passes it to Flutterwave at checkout and on therapist payouts (all Flutterwave currencies supported — no manual FX setup needed).
          </p>
        </div>
        <div className="flex w-full shrink-0 flex-col gap-2.5 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
          <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-2 text-xs text-slate-200 sm:min-h-0">
            <input
              type="checkbox"
              checked={currencySettings.enableMultiCurrency}
              onChange={(e) =>
                setCurrencySettings((prev) => ({
                  ...prev,
                  enableMultiCurrency: e.target.checked,
                }))
              }
              className="h-4 w-4 accent-cyan-500"
            />
            Enabled
          </label>
          <div className="w-full sm:w-40">
            <SpaSelect
              size="sm"
              value={currencySettings.baseCurrency}
              onValueChange={(v) =>
                setCurrencySettings((prev) => ({ ...prev, baseCurrency: v }))
              }
              searchPlaceholder="Search currency…"
              aria-label="Base currency"
              options={ALL_FLW_CURRENCIES.map((code) => ({
                value: code,
                label: `Base: ${code}`,
              }))}
            />
          </div>
          <button
            type="submit"
            disabled={savingCurrency}
            className="min-h-[42px] w-full rounded-xl bg-indigo-500 px-4 text-xs font-bold text-white hover:bg-indigo-400 disabled:opacity-50 sm:h-9 sm:min-h-0 sm:w-auto"
          >
            {savingCurrency ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </div>
  );

  const renderPayoutHistoryContent = () => (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center">
        <button
          type="button"
          disabled={runningBatch}
          onClick={() => runPayouts(true)}
          className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-cyan-400/30 bg-cyan-500/10 px-3.5 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-50 sm:min-h-0"
        >
          Preview Eligible (Dry Run)
        </button>
        <button
          type="button"
          disabled={runningBatch || payoutMode !== 'AUTO'}
          onClick={() => runPayouts(false)}
          title={
            payoutMode !== 'AUTO'
              ? 'Enable Auto (Flutterwave) payout mode above to send automated transfers.'
              : undefined
          }
          className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-40 sm:min-h-0"
        >
          <Send className="h-3.5 w-3.5" /> {runningBatch ? 'Processing…' : 'Send Auto Batch'}
        </button>
        <button
          type="button"
          disabled={reconciling}
          onClick={reconcilePayouts}
          className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-50 sm:min-h-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${reconciling ? 'animate-spin' : ''}`} />
          Reconcile ({summary.processingPayoutsCount ?? 0})
        </button>
      </div>

      {payouts.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-white/10 p-6 text-center text-sm text-slate-400">
          No commission payout records yet.
        </p>
      ) : (
        <div className="space-y-2">
          {payouts.map((p) => {
            const isManual = p.flwReference.startsWith('manual:');
            return (
              <div
                key={p.id}
                className="flex flex-col justify-between gap-2 rounded-2xl border border-white/10 bg-[#0b1727] p-4 sm:flex-row sm:items-center"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-white">{p.therapist.displayName}</span>
                    <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold uppercase text-cyan-200">
                      {p.status}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        isManual ? 'bg-amber-500/15 text-amber-200' : 'bg-emerald-500/15 text-emerald-200'
                      }`}
                    >
                      {isManual ? 'Manual' : 'Flutterwave Auto'}
                    </span>
                    <span className="text-[11px] text-slate-400">{p.periodKey}</span>
                  </div>
                  <div className="text-xs text-slate-400">
                    {p.bankAccountName} · {p.bankName || 'Payment'}
                    {p.bankAccountNumber !== 'MANUAL' ? ` (${p.bankAccountNumber.slice(-4)})` : ''} ·{' '}
                    {p._count?.commissions ?? 0} session(s)
                  </div>
                  {p.failureReason && <div className="text-[11px] text-rose-300">{p.failureReason}</div>}
                </div>
                <div className="text-right">
                  <div className="text-sm font-bold text-emerald-300">{fmt(p.netAmount)}</div>
                  <div className="text-[10px] text-slate-500">{p.flwReference}</div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 text-slate-100 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          {mode !== 'overview' && (
            <Link
              href="/spa/mobile-dispatch"
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-cyan-300 hover:text-cyan-200"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Mobile Spa Overview
            </Link>
          )}
          <h1 className="text-2xl font-bold text-white">{meta.title}</h1>
          <p className="text-xs text-slate-400">{meta.subtitle}</p>
        </div>
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
          {(mode === 'overview' || mode === 'applications') && (
            <button
              type="button"
              onClick={() => setPhotoDrawerOpen(true)}
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-indigo-400/30 bg-indigo-500/10 px-3 py-2 text-xs font-semibold text-indigo-200 transition hover:bg-indigo-500/20 sm:min-h-[36px]"
            >
              <Camera className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Photos</span>
              {photoApprovals.length > 0 && (
                <span className="ml-0.5 rounded-full bg-indigo-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                  {photoApprovals.length}
                </span>
              )}
            </button>
          )}
          {(mode === 'overview' || mode === 'commissions') && (
            <>
              <button
                type="button"
                onClick={() => setLimitsModalOpen(true)}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/20 sm:min-h-[36px]"
              >
                <Settings2 className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Limits &amp; FX</span>
              </button>
              <button
                type="button"
                onClick={() => setHistoryDrawerOpen(true)}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-cyan-400/30 bg-cyan-500/10 px-3 py-2 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/20 sm:min-h-[36px]"
              >
                <History className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">History</span>
                {payouts.length > 0 && (
                  <span className="ml-0.5 rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-cyan-100">
                    {payouts.length}
                  </span>
                )}
              </button>
            </>
          )}
        </div>
      </div>

      {recentSosCount > 0 && mode !== 'alerts' && (
        <div className="flex flex-col gap-3 rounded-2xl border border-rose-500/50 bg-rose-500/15 px-4 py-3 text-xs text-rose-100 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 font-semibold">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            <span>
              {recentSosCount} urgent SOS safety alert{recentSosCount === 1 ? '' : 's'} triggered in the last 24 hours.
            </span>
          </div>
          <Link
            href="/spa/mobile-dispatch/alerts"
            className="inline-flex min-h-[40px] items-center justify-center rounded-xl bg-rose-600 px-3.5 py-2 text-[11px] font-bold text-white hover:bg-rose-500 sm:min-h-0 sm:rounded-lg sm:py-1.5"
          >
            View SOS Alerts →
          </Link>
        </div>
      )}

      {(mode === 'overview' || mode === 'payouts' || mode === 'commissions') && (
        <div className="flex flex-col justify-between gap-3 rounded-2xl border border-white/10 bg-[#0b1727] p-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <Settings2 className="mt-0.5 h-5 w-5 shrink-0 text-cyan-400" />
            <div>
              <div className="text-sm font-bold text-white">Commission Payout Mode</div>
              <p className="text-xs text-slate-400">
                {payoutMode === 'AUTO'
                  ? 'Auto mode sends released commissions via this property’s Flutterwave account. Therapists without verified bank accounts can still be paid manually.'
                  : 'Manual mode holds all payouts for admin review. Process cash, mobile money, or manual bank transfers from Commissions & Payouts.'}
              </p>
            </div>
          </div>
          <div className="grid w-full shrink-0 grid-cols-2 rounded-xl border border-white/10 bg-[#07101c] p-1 sm:inline-flex sm:w-auto">
            <button
              type="button"
              disabled={updatingMode}
              onClick={() => togglePayoutMode('MANUAL')}
              className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-semibold transition sm:min-h-0 ${
                payoutMode === 'MANUAL' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              Manual
            </button>
            <button
              type="button"
              disabled={updatingMode}
              onClick={() => togglePayoutMode('AUTO')}
              className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-semibold transition sm:min-h-0 ${
                payoutMode === 'AUTO' ? 'bg-emerald-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              Auto (Flutterwave)
            </button>
          </div>
        </div>
      )}

      {mode === 'overview' ? (
        loading ? (
          <SpaContentSkeleton variant="cards" rows={6} />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Link
              href="/spa/mobile-dispatch/applications"
              className="group flex flex-col justify-between rounded-2xl border border-white/10 bg-[#0b1727] p-5 transition hover:border-cyan-400/50 hover:bg-[#0f1f34]"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-300">
                    <Users className="h-5 w-5" />
                  </span>
                  <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-300">
                    {pendingAppsCount} Pending
                  </span>
                </div>
                <h2 className="text-base font-bold text-white">Specialist Applications</h2>
                <p className="text-xs text-slate-400">
                  Review KYC docs, Gov IDs, zones, and commission rates to onboard new specialists.
                </p>
              </div>
              <div className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-cyan-300 transition group-hover:translate-x-0.5">
                Review Applications <ArrowRight className="h-3.5 w-3.5" />
              </div>
            </Link>

            <button
              type="button"
              onClick={() => setPhotoDrawerOpen(true)}
              className="group flex flex-col justify-between rounded-2xl border border-white/10 bg-[#0b1727] p-5 text-left transition hover:border-indigo-400/50 hover:bg-[#0f1f34]"
            >
              <div className="w-full space-y-2">
                <div className="flex items-center justify-between">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-300">
                    <Camera className="h-5 w-5" />
                  </span>
                  <span className="rounded-full bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-bold text-indigo-200">
                    {photoApprovals.length} Waiting
                  </span>
                </div>
                <h2 className="text-base font-bold text-white">Photo Approvals</h2>
                <p className="text-xs text-slate-400">
                  Moderate specialist profile gallery updates in a quick slide-over drawer before publishing.
                </p>
              </div>
              <div className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-indigo-300 transition group-hover:translate-x-0.5">
                Open Review Drawer <ArrowRight className="h-3.5 w-3.5" />
              </div>
            </button>

            <Link
              href="/spa/mobile-dispatch/commissions"
              className="group flex flex-col justify-between rounded-2xl border border-white/10 bg-[#0b1727] p-5 transition hover:border-emerald-400/50 hover:bg-[#0f1f34]"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300">
                    <Coins className="h-5 w-5" />
                  </span>
                  <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                    {fmt(summary.releasedAmount)} Ready
                  </span>
                </div>
                <h2 className="text-base font-bold text-white">Commissions &amp; Payouts</h2>
                <p className="text-xs text-slate-400">
                  Pending: {fmt(summary.pendingAmount)} · Paid: {fmt(summary.paidAmount)}. Run manual or Flutterwave payouts.
                </p>
              </div>
              <div className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-emerald-300 transition group-hover:translate-x-0.5">
                Open Queue <ArrowRight className="h-3.5 w-3.5" />
              </div>
            </Link>

            <div className="group flex flex-col justify-between rounded-2xl border border-white/10 bg-[#0b1727] p-5 transition hover:border-amber-400/40 hover:bg-[#0f1f34]">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 text-amber-300">
                    <Wallet className="h-5 w-5" />
                  </span>
                  <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-bold text-slate-200">
                    Min {fmt(riskControls.minPayoutAmount)}
                  </span>
                </div>
                <h2 className="text-base font-bold text-white">Limits, FX &amp; History</h2>
                <p className="text-xs text-slate-400">
                  Max Auto {fmt(riskControls.maxAutoPayoutAmount)} · Daily Cap {fmt(riskControls.dailyAutoPayoutCap)} · {riskControls.bankChangeCooldownHours}h hold · {payouts.length} payout(s).
                </p>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setLimitsModalOpen(true)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-amber-300 transition hover:text-amber-200"
                >
                  Configure Limits <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <span className="text-white/20">·</span>
                <button
                  type="button"
                  onClick={() => setHistoryDrawerOpen(true)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-300 transition hover:text-cyan-200"
                >
                  <History className="h-3.5 w-3.5" /> History ({payouts.length})
                </button>
              </div>
            </div>

            <Link
              href="/spa/mobile-dispatch/alerts"
              className={`group flex flex-col justify-between rounded-2xl border p-5 transition sm:col-span-2 lg:col-span-2 ${
                recentSosCount > 0
                  ? 'border-rose-500/50 bg-rose-500/10 hover:bg-rose-500/15'
                  : 'border-white/10 bg-[#0b1727] hover:border-cyan-400/50 hover:bg-[#0f1f34]'
              }`}
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${recentSosCount > 0 ? 'bg-rose-500/20 text-rose-300' : 'bg-rose-500/10 text-rose-300'}`}>
                    <AlertCircle className="h-5 w-5" />
                  </span>
                  <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${recentSosCount > 0 ? 'bg-rose-600 text-white' : 'bg-white/10 text-slate-200'}`}>
                    {totalAlertsCount} Total
                  </span>
                </div>
                <h2 className="text-base font-bold text-white">Safety Alerts &amp; Inquiries</h2>
                <p className="text-xs text-slate-400">
                  {sosAlerts.length} SOS safety alert(s) · {eventInquiries.length} event &amp; corporate quote(s) · {giftCardRequests.length} e-gift card order(s).
                </p>
              </div>
              <div className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-cyan-300 transition group-hover:translate-x-0.5">
                Open Inbox <ArrowRight className="h-3.5 w-3.5" />
              </div>
            </Link>
          </div>
        )
      ) : loading ? (
        <SpaContentSkeleton
          variant={tab === 'commissions' || tab === 'payouts' ? 'table' : 'cards'}
          rows={6}
        />
      ) : tab === 'commissions' ? (
        <div className="space-y-4">
          {/* Summary KPI cards */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div className="rounded-2xl border border-white/10 bg-[#0b1727] p-3.5">
              <div className="text-[11px] text-slate-400">Pending / Accrued</div>
              <div className="mt-1 text-lg font-bold text-amber-300">{fmt(summary.pendingAmount)}</div>
              <div className="text-[10px] text-slate-500">{summary.pendingCount} session(s)</div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-[#0b1727] p-3.5">
              <div className="text-[11px] text-slate-400">Awaiting Client</div>
              <div className="mt-1 text-lg font-bold text-sky-300">{fmt(summary.awaitingConfirmationAmount)}</div>
              <div className="text-[10px] text-slate-500">{summary.awaitingConfirmationCount} session(s)</div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-[#0b1727] p-3.5">
              <div className="text-[11px] text-slate-400">Released / Ready</div>
              <div className="mt-1 text-lg font-bold text-cyan-300">{fmt(summary.releasedAmount)}</div>
              <div className="text-[10px] text-slate-500">{summary.releasedCount} session(s)</div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-[#0b1727] p-3.5">
              <div className="text-[11px] text-slate-400">On Hold</div>
              <div className="mt-1 text-lg font-bold text-rose-300">{fmt(summary.onHoldAmount)}</div>
              <div className="text-[10px] text-slate-500">{summary.onHoldCount} session(s)</div>
            </div>
            <div className="col-span-2 rounded-2xl border border-white/10 bg-[#0b1727] p-3.5 sm:col-span-1">
              <div className="text-[11px] text-slate-400">Paid</div>
              <div className="mt-1 text-lg font-bold text-emerald-300">{fmt(summary.paidAmount)}</div>
              <div className="text-[10px] text-slate-500">{summary.paidCount} session(s)</div>
            </div>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-nowrap gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
              {(
                [
                  ['UNPAID', 'All Unpaid'],
                  ['ACCRUED', 'Pending'],
                  ['AWAITING_CLIENT_CONFIRMATION', 'Awaiting Client'],
                  ['RELEASED', 'Released'],
                  ['ON_HOLD', 'On Hold'],
                  ['PAID', 'Paid'],
                  ['ALL', 'All'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setCommissionFilter(value)}
                  className={`min-h-[36px] shrink-0 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-[11px] font-semibold transition sm:min-h-0 sm:px-3 sm:py-1 ${
                    commissionFilter === value
                      ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:border-white/25'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => setManualModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
              >
                <Banknote className="h-3.5 w-3.5" /> Mark {selectedIds.length} Paid Manually
              </button>
            )}
          </div>

          {filteredCommissions.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-white/10 p-6 text-center text-sm text-slate-400">
              No commissions match this filter.
            </p>
          ) : (
            <div className="space-y-2">
              {filteredCommissions.map((c) => {
                const canManualPay =
                  !c.payoutId &&
                  ['ACCRUED', 'AWAITING_CLIENT_CONFIRMATION', 'RELEASED', 'APPROVED'].includes(c.status);
                const selected = selectedIds.includes(c.id);
                return (
                  <div
                    key={c.id}
                    className="flex flex-col justify-between gap-3 rounded-2xl border border-white/10 bg-[#0b1727] p-4 sm:flex-row sm:items-center"
                  >
                    <div className="flex items-start gap-3">
                      {canManualPay && (
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => toggleSelect(c.id)}
                          className="mt-1 h-4 w-4 accent-cyan-500"
                        />
                      )}
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-white">{c.therapistName}</span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                              COMMISSION_STATUS_STYLE[c.status] || 'bg-white/10 text-slate-200'
                            }`}
                          >
                            {c.status.replace(/_/g, ' ')}
                          </span>
                          {!c.therapistHasVerifiedBank && (
                            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                              Manual only ({(c.therapistPayoutMethod || 'UNVERIFIED').replace(/_/g, ' ')})
                            </span>
                          )}
                          {c.therapistPayoutCurrency &&
                            c.therapistPayoutCurrency !== currencySettings.baseCurrency && (
                              <span className="rounded-full bg-indigo-500/20 px-2 py-0.5 text-[10px] font-semibold text-indigo-200">
                                Pays in {c.therapistPayoutCurrency}
                                {typeof c.convertedEstimate === 'number'
                                  ? ` (≈ ${c.convertedEstimate.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`
                                  : ''}
                              </span>
                            )}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-400">
                          {c.serviceName} · Earned {new Date(c.earnedAt).toLocaleDateString()}
                          {c.therapistBankSummary ? ` · ${c.therapistBankSummary}` : ''}
                        </div>
                        {c.notes && <div className="mt-0.5 text-[11px] text-slate-400">{c.notes}</div>}
                        {c.disputeReason && (
                          <div className="mt-0.5 text-[11px] text-rose-300">Dispute: {c.disputeReason}</div>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 sm:flex-col sm:items-end sm:gap-1.5">
                      <div className="text-sm font-bold text-emerald-300">{fmt(c.commissionAmount)}</div>
                      {canManualPay && (payoutMode === 'MANUAL' || !c.therapistHasVerifiedBank) && (
                        <button
                          type="button"
                          onClick={() => openManualForRow(c)}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/20"
                        >
                          <Banknote className="h-3 w-3" /> Process Manually
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : tab === 'applications' ? (
        <div className="space-y-3">
          {applications.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-white/10 p-6 text-center text-sm text-slate-400">
              No specialist applications yet. Share <code>/spa-book/&lt;your-slug&gt;/apply</code> so therapists, barbers, and nail technicians can apply.
            </p>
          ) : (
            applications.map((app) => {
              const isExpanded = expandedAppId === app.id;
              const isBusy = reviewingAppId === app.id;
              const photos = app.kyc?.photos ?? [];
              const selectedZones = appZonesMap[app.id] ?? app.requestedZoneIds;
              const commissionVal = appCommissionMap[app.id] ?? '50';
              const toggleAppZone = (zoneId: string) => {
                setAppZonesMap((prev) => {
                  const cur = prev[app.id] ?? app.requestedZoneIds;
                  const next = cur.includes(zoneId)
                    ? cur.filter((z) => z !== zoneId)
                    : [...cur, zoneId];
                  return { ...prev, [app.id]: next };
                });
              };

              return (
                <div
                  key={app.id}
                  className="space-y-3 rounded-2xl border border-white/10 bg-[#0b1727] p-4"
                >
                  <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-white">{app.fullName}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            app.status === 'APPROVED'
                              ? 'bg-emerald-500/15 text-emerald-200'
                              : app.status === 'REJECTED'
                                ? 'bg-rose-500/15 text-rose-200'
                                : 'bg-white/10 text-cyan-200'
                          }`}
                        >
                          {app.status}
                        </span>
                        <span className="rounded-full bg-teal-500/15 px-2 py-0.5 text-[10px] font-semibold text-teal-200">
                          {app.payoutSchedule}
                        </span>
                        {photos.length > 0 && (
                          <span className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] text-slate-300">
                            {photos.length} photo(s)
                          </span>
                        )}
                        {app.kyc?.idDocumentUrl && (
                          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-200">
                            ID Uploaded
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-400">
                        {app.email} · {app.phone}
                      </div>
                      <div className="text-xs text-slate-300">
                        {app.specialties.join(', ')} · {app.country}
                        {app.state ? ` / ${app.state}` : ''}
                        {app.requestedZoneIds.length > 0 ? ` · ${app.requestedZoneIds.length} zone(s)` : ''}
                      </div>
                      {app.status === 'REJECTED' && app.rejectionReason && (
                        <div className="text-[11px] text-rose-300">Reason: {app.rejectionReason}</div>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setExpandedAppId(isExpanded ? null : app.id)}
                        className="rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10"
                      >
                        {isExpanded ? 'Hide KYC Details' : 'Review KYC & Docs'}
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="space-y-4 border-t border-white/10 pt-4 text-xs">
                      {/* Uploaded Photos */}
                      {photos.length > 0 && (
                        <div className="space-y-2">
                          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                            Profile Photos ({photos.length})
                          </div>
                          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                            {photos.map((url, idx) => (
                              <a
                                key={`${app.id}-photo-${idx}`}
                                href={url}
                                target="_blank"
                                rel="noreferrer"
                                className="relative block overflow-hidden rounded-xl border border-white/10 bg-[#07101c]"
                              >
                                <img
                                  src={url}
                                  alt={`${app.fullName} photo ${idx + 1}`}
                                  className="aspect-[4/5] w-full object-cover object-top"
                                />
                                {idx === 0 && (
                                  <span className="absolute left-1 top-1 rounded bg-emerald-500 px-1.5 py-0.5 text-[8px] font-bold uppercase text-slate-950">
                                    Cover
                                  </span>
                                )}
                              </a>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* KYC & Verification Info */}
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1.5 rounded-xl border border-white/10 bg-[#07101c] p-3">
                          <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                            Identity &amp; Documents
                          </div>
                          <div>
                            <span className="text-slate-400">ID Type:</span>{' '}
                            <span className="text-white">{app.kyc?.idDocumentType || 'Not provided'}</span>
                          </div>
                          {app.kyc?.idNumber && (
                            <div>
                              <span className="text-slate-400">ID Number:</span>{' '}
                              <span className="font-mono text-white">{app.kyc.idNumber}</span>
                            </div>
                          )}
                          {app.kyc?.countryVerificationField && (
                            <div>
                              <span className="text-slate-400">{app.kyc.countryVerificationField}:</span>{' '}
                              <span className="font-mono text-white">
                                {app.kyc.countryVerificationValue || '—'}
                              </span>
                            </div>
                          )}
                          <div className="flex flex-wrap gap-2 pt-1.5">
                            {app.kyc?.idDocumentUrl && (
                              <a
                                href={app.kyc.idDocumentUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 rounded-lg bg-cyan-500/20 px-2.5 py-1 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/30"
                              >
                                View Gov ID (5m signed link)
                              </a>
                            )}
                            {app.certificationUrl && (
                              <a
                                href={app.certificationUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 rounded-lg bg-teal-500/20 px-2.5 py-1 text-[11px] font-semibold text-teal-200 hover:bg-teal-500/30"
                              >
                                View Certification / Portfolio
                              </a>
                            )}
                          </div>
                        </div>

                        <div className="space-y-1.5 rounded-xl border border-white/10 bg-[#07101c] p-3">
                          <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                            Safety &amp; Background
                          </div>
                          <div>
                            <span className="text-slate-400">Emergency Contact:</span>{' '}
                            <span className="text-white">
                              {app.kyc?.emergencyContactName || '—'}
                              {app.kyc?.emergencyContactPhone ? ` (${app.kyc.emergencyContactPhone})` : ''}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-400">Residential Address:</span>{' '}
                            <span className="text-white">{app.kyc?.residentialAddress || '—'}</span>
                          </div>
                          <div>
                            <span className="text-slate-400">Background Consent:</span>{' '}
                            <span className={app.kyc?.backgroundConsent ? 'text-emerald-300 font-semibold' : 'text-amber-300'}>
                              {app.kyc?.backgroundConsent ? 'Confirmed' : 'Not confirmed'}
                            </span>
                          </div>
                          {app.bio && (
                            <div className="pt-1 text-slate-300">
                              <span className="text-slate-400">Bio:</span> {app.bio}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Pre-Approval Controls (PENDING only) */}
                      {app.status === 'PENDING' && (
                        <div className="space-y-3 rounded-xl border border-cyan-500/20 bg-[#07101c] p-3.5">
                          <div className="grid gap-3 sm:grid-cols-2">
                            <label className="block">
                              <span className="text-[11px] font-semibold text-slate-300">
                                Default Service Commission (%)
                              </span>
                              <input
                                type="number"
                                min={0}
                                max={100}
                                step={1}
                                value={commissionVal}
                                onChange={(e) =>
                                  setAppCommissionMap((prev) => ({
                                    ...prev,
                                    [app.id]: e.target.value,
                                  }))
                                }
                                className="mt-1 h-9 w-full rounded-xl border border-white/10 bg-[#0b1727] px-3 text-xs text-white outline-none focus:border-cyan-400"
                              />
                              <span className="mt-0.5 block text-[10px] text-slate-500">
                                Travel zone fees are passed through separately per property setting.
                              </span>
                            </label>
                            <label className="block">
                              <span className="text-[11px] font-semibold text-slate-300">
                                Rejection Reason (optional, emailed on reject)
                              </span>
                              <input
                                type="text"
                                value={appRejectReasonMap[app.id] ?? ''}
                                onChange={(e) =>
                                  setAppRejectReasonMap((prev) => ({
                                    ...prev,
                                    [app.id]: e.target.value,
                                  }))
                                }
                                placeholder="e.g. Blurry ID photo — please reapply with a clearer scan"
                                className="mt-1 h-9 w-full rounded-xl border border-white/10 bg-[#0b1727] px-3 text-xs text-white placeholder:text-slate-500 outline-none focus:border-cyan-400"
                              />
                            </label>
                          </div>

                          {availableZones.length > 0 && (
                            <div className="space-y-1.5">
                              <span className="text-[11px] font-semibold text-slate-300">
                                Assigned Service Zones ({selectedZones.length} selected)
                              </span>
                              <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto">
                                {availableZones.map((zone) => {
                                  const active = selectedZones.includes(zone.id);
                                  return (
                                    <button
                                      key={`${app.id}-z-${zone.id}`}
                                      type="button"
                                      onClick={() => toggleAppZone(zone.id)}
                                      className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold transition ${
                                        active
                                          ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                                          : 'border-white/10 bg-white/5 text-slate-400 hover:text-white'
                                      }`}
                                    >
                                      {zone.name}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          <div className="flex flex-col gap-3 border-t border-white/10 pt-3 sm:flex-row sm:items-center sm:justify-between">
                            <span className="text-[11px] text-slate-400">
                              Approving automatically creates a therapist login &amp; sends a secure set-password invite link.
                            </span>
                            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => reviewApplication(app, 'APPROVE')}
                                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-4 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 sm:h-9 sm:min-h-0"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                {isBusy ? 'Processing…' : 'Approve & Send Login Invite'}
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => reviewApplication(app, 'REJECT')}
                                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50 sm:h-9 sm:min-h-0"
                              >
                                <XCircle className="h-3.5 w-3.5" /> Reject
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      ) : tab === 'photos' ? (
        renderPhotoApprovalsContent()
      ) : tab === 'payouts' ? (
        <div className="space-y-4">
          {renderLimitsAndCurrencyContent()}
          {renderPayoutHistoryContent()}
        </div>
      ) : null}

      {!loading && tab === 'alerts' && (
        <div className="space-y-6">
          {/* SOS Safety Alerts */}
          <section className="space-y-2.5">
            <h2 className="flex items-center gap-2 text-sm font-bold text-rose-300">
              <AlertCircle className="h-4 w-4" /> SOS Safety Alerts ({sosAlerts.length})
            </h2>
            {sosAlerts.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-white/10 p-4 text-xs text-slate-400">
                No SOS safety alerts recorded.
              </p>
            ) : (
              <div className="space-y-2">
                {sosAlerts.map((a) => (
                  <div
                    key={a.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="font-bold text-white">
                        {a.appointmentNumber ? `Appointment ${a.appointmentNumber}` : `Appointment ${a.appointmentId}`}
                      </div>
                      <div className="text-rose-100/90">{a.address || 'No address recorded'}</div>
                      <div className="text-[11px] text-rose-200/75">
                        {a.note || '1-tap SOS safety alert'} · {new Date(a.createdAt).toLocaleString()}
                      </div>
                    </div>
                    {a.mapsUrl && (
                      <a
                        href={String(a.mapsUrl)}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-xl bg-rose-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-rose-500"
                      >
                        Open GPS Map →
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Event / Corporate Quotes */}
          <section className="space-y-2.5">
            <h2 className="flex items-center gap-2 text-sm font-bold text-cyan-300">
              <Users className="h-4 w-4" /> Event &amp; Corporate Quotes ({eventInquiries.length})
            </h2>
            {eventInquiries.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-white/10 p-4 text-xs text-slate-400">
                No event or corporate quote requests yet.
              </p>
            ) : (
              <div className="space-y-2">
                {eventInquiries.map((ev) => (
                  <div
                    key={ev.id}
                    className="rounded-2xl border border-white/10 bg-[#0b1727] p-4 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-bold text-white">
                        {ev.reference || 'EVENT'} · {ev.eventType} ({ev.guestCount} guests)
                      </div>
                      <span className="text-[11px] text-slate-400">
                        {new Date(ev.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <div className="mt-1 text-slate-300">
                      {ev.customerName} · {ev.customerPhone} · {ev.customerEmail}
                    </div>
                    <div className="mt-1 text-[11px] text-slate-400">
                      Date: {ev.preferredDate} · Venue: {ev.location}
                    </div>
                    {ev.notes && <p className="mt-1.5 text-[11px] text-slate-300">{ev.notes}</p>}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* E-Gift Card Requests */}
          <section className="space-y-2.5">
            <h2 className="flex items-center gap-2 text-sm font-bold text-amber-300">
              <Wallet className="h-4 w-4" /> E-Gift Card Requests ({giftCardRequests.length})
            </h2>
            {giftCardRequests.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-white/10 p-4 text-xs text-slate-400">
                No e-gift card requests yet.
              </p>
            ) : (
              <div className="space-y-2">
                {giftCardRequests.map((gc) => (
                  <div
                    key={gc.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#0b1727] p-4 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="font-bold text-white">
                        <code>{gc.code}</code> · {gc.status || 'PENDING_PAYMENT'}
                      </div>
                      <div className="text-slate-300">
                        To: {gc.recipientName} ({gc.recipientEmail}) · From: {gc.senderName} ({gc.senderEmail})
                      </div>
                      {gc.message && <p className="text-[11px] text-slate-400">“{gc.message}”</p>}
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-bold text-amber-300">{fmt(Number(gc.amount || 0))}</div>
                      <div className="text-[10px] text-slate-500">{new Date(gc.createdAt).toLocaleString()}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Manual Payout Modal (bottom sheet on mobile, centered dialog on desktop) */}
      {manualModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={() => setManualModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Process Manual Payout"
        >
          <form
            onSubmit={submitManualPayout}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[92vh] w-full max-w-md space-y-4 overflow-y-auto overscroll-contain rounded-t-3xl border border-white/10 bg-[#0d192c] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl sm:pb-5"
          >
            <div className="mx-auto mb-1 h-1 w-10 rounded-full bg-white/20 sm:hidden" />
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-white">Process Manual Payout</h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Mark {selectedIds.length} selected commission(s) as paid outside automated Flutterwave transfers.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setManualModalOpen(false)}
                aria-label="Close modal"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-400 transition hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="block text-xs">
              <span className="mb-1 block text-slate-300">Payment Method</span>
              <SpaSelect
                value={manualMethod}
                searchable={false}
                onValueChange={(v) => setManualMethod(v as ManualMethod)}
                aria-label="Payment method"
                options={MANUAL_METHODS.map((m) => ({ value: m.value, label: m.label }))}
              />
            </div>
            <label className="block text-xs">
              <span className="text-slate-300">Reference / Receipt # (optional)</span>
              <input
                value={manualRef}
                onChange={(e) => setManualRef(e.target.value)}
                placeholder="e.g. TRF-92831 or Cash Voucher #4"
                className="mt-1 h-11 w-full rounded-xl border border-white/10 bg-[#07101c] px-3 text-xs text-white outline-none focus:border-cyan-400 sm:h-10"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-300">Notes (optional)</span>
              <textarea
                rows={2}
                value={manualNotes}
                onChange={(e) => setManualNotes(e.target.value)}
                placeholder="Optional note for audit trail"
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#07101c] p-3 text-xs text-white outline-none focus:border-cyan-400"
              />
            </label>
            <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setManualModalOpen(false)}
                className="min-h-[42px] w-full rounded-xl border border-white/10 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-white/5 sm:min-h-0 sm:w-auto"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingManual}
                className="min-h-[42px] w-full rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 sm:min-h-0 sm:w-auto"
              >
                {submittingManual ? 'Saving…' : 'Confirm Paid'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Limits & Currency Modal (bottom sheet on mobile, centered dialog on desktop) */}
      {limitsModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={() => setLimitsModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Payout Limits & Currency"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[92vh] w-full max-w-3xl space-y-4 overflow-y-auto overscroll-contain rounded-t-3xl border border-white/10 bg-[#0d192c] p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl sm:p-6"
          >
            <div className="mx-auto mb-1 h-1 w-10 rounded-full bg-white/20 sm:hidden" />
            <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3">
              <div>
                <h2 className="flex items-center gap-2 text-base font-bold text-white">
                  <Settings2 className="h-4 w-4 text-amber-300" />
                  Payout Limits &amp; Currency
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Configure minimum payout thresholds, auto-payout caps, bank-change holds, and live multi-currency FX.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLimitsModalOpen(false)}
                aria-label="Close modal"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-400 transition hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {renderLimitsAndCurrencyContent()}
            <div className="flex justify-end border-t border-white/10 pt-3">
              <button
                type="button"
                onClick={() => setLimitsModalOpen(false)}
                className="min-h-[42px] w-full rounded-xl border border-white/10 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-white/5 sm:min-h-0 sm:w-auto"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Photo Approvals Slide-Over Drawer (full-screen safe-area sheet on mobile) */}
      {photoDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm"
          onClick={() => setPhotoDrawerOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Photo Approvals"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-3xl flex-col border-l border-white/10 bg-[#0d192c] shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-white/10 px-4 py-3.5 sm:px-5 sm:py-4">
              <div>
                <h2 className="flex flex-wrap items-center gap-2 text-base font-bold text-white">
                  <Camera className="h-4 w-4 text-indigo-300" />
                  Photo Approvals
                  <span className="rounded-full bg-indigo-500/20 px-2 py-0.5 text-[11px] font-bold text-indigo-200">
                    {photoApprovals.length} Waiting
                  </span>
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Compare current live photos against new submissions before publishing to your booking portal.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPhotoDrawerOpen(false)}
                aria-label="Close drawer"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-400 transition hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-5">
              {renderPhotoApprovalsContent()}
            </div>
          </div>
        </div>
      )}

      {/* Payout History Slide-Over Drawer (full-screen safe-area sheet on mobile) */}
      {historyDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm"
          onClick={() => setHistoryDrawerOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Payout History"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-2xl flex-col border-l border-white/10 bg-[#0d192c] shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-white/10 px-4 py-3.5 sm:px-5 sm:py-4">
              <div>
                <h2 className="flex flex-wrap items-center gap-2 text-base font-bold text-white">
                  <History className="h-4 w-4 text-cyan-300" />
                  Payout History &amp; Batches
                  <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-bold text-slate-200">
                    {payouts.length}
                  </span>
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Preview eligible auto payouts, trigger Flutterwave batches, reconcile processing transfers, and audit paid records.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryDrawerOpen(false)}
                aria-label="Close drawer"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-400 transition hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-5">
              {renderPayoutHistoryContent()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
