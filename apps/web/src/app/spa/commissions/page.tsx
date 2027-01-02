'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { SpaGatewayBalancesCard } from '@/components/spa/admin/SpaGatewayBalancesCard';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';
import {
  BadgeCheck,
  Ban,
  Banknote,
  CheckCircle2,
  Coins,
  Layers,
  Percent,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import type { SpaPayrollConfig } from '@hotel-pms/types';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { formatNaira } from '@/lib/spa/phase2-types';
import {
  SpaEmptyState,
  SpaKpiCard,
  SpaPageHeader,
  spaCardClass,
  spaInputClass,
  spaPrimaryBtnClass,
  spaSecondaryBtnClass,
  spaTableHeadClass,
} from '@/components/spa/admin/SpaAdminPrimitives';
import { SpaModal } from '@/components/spa/admin/SpaModal';
import { SpaSelect } from '@/components/spa/admin/SpaSelect';
import { SpaPayrollWorkbench } from '@/components/spa/admin/SpaPayrollWorkbench';
import {
  APPROVAL_MODE_LABELS,
  DEFAULT_SPA_PAYROLL_CONFIG,
  PAYOUT_MODE_LABELS,
  SpaPayrollPolicyModal,
} from '@/components/spa/admin/SpaPayrollPolicyModal';

type CommissionRow = {
  id: string;
  therapistId: string;
  sessionId: string;
  eligibleRevenue: string | number;
  commissionAmount: string | number;
  status: 'ACCRUED' | 'APPROVED' | 'PAID' | 'VOIDED' | string;
  earnedAt: string;
  approvedAt?: string | null;
  paidAt?: string | null;
  notes?: string | null;
  therapist?: { id: string; displayName: string; staffId?: string | null; isActive?: boolean } | null;
  service?: { id: string; name: string } | null;
  rule?: { id: string; name: string; ruleType: string; rate: string | number } | null;
  serviceNameSnapshot?: string | null;
  departmentSnapshot?: string | null;
  variantNameSnapshot?: string | null;
  ruleNameSnapshot?: string | null;
  ruleRateSnapshot?: string | number | null;
  ruleTypeSnapshot?: string | null;
};

type CommissionRuleRow = {
  id: string;
  name: string;
  therapistId?: string | null;
  spaServiceId?: string | null;
  ruleType: 'PERCENTAGE' | 'FIXED_AMOUNT' | string;
  rate: string | number;
  eligibleBasis: 'NET_SERVICE_ONLY' | 'GROSS_SERVICE' | string;
  isActive: boolean;
  therapist?: { id: string; displayName: string; isActive?: boolean } | null;
  service?: { id: string; name: string } | null;
  variant?: { id: string; name: string } | null;
  variantId?: string | null;
  department?: string | null;
  serviceType?: string | null;
};

type SimpleOption = {
  id: string;
  name?: string;
  displayName?: string;
  price?: string | number;
  staffId?: string | null;
  variants?: Array<{ id: string; name: string }>;
};

const STATUS_BADGE: Record<string, string> = {
  ACCRUED: 'border-amber-400/30 bg-amber-500/15 text-amber-200',
  APPROVED: 'border-sky-400/30 bg-sky-500/15 text-sky-200',
  PAID: 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200',
  VOIDED: 'border-rose-400/30 bg-rose-500/10 text-rose-200',
};

const VOID_REASON_PRESETS = [
  'Test booking',
  'Duplicate entry',
  'Customer refunded',
  'Forfeited on exit',
];

function initialsOf(name?: string | null) {
  const parts = (name || 'T').trim().split(/\s+/);
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');
}

export default function SpaCommissionsPage() {
  const { provider } = useLodgeCoreProvider();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [offlineError, setOfflineError] = useState<string | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [locationName, setLocationName] = useState('Main Spa');

  const [commissions, setCommissions] = useState<CommissionRow[]>([]);
  const [rules, setRules] = useState<CommissionRuleRow[]>([]);
  const [therapists, setTherapists] = useState<SimpleOption[]>([]);
  const [services, setServices] = useState<SimpleOption[]>([]);
  const [payrollCount, setPayrollCount] = useState(0);

  const [tab, setTab] = useState<'LEDGER' | 'RULES' | 'PAYROLL'>('PAYROLL');
  const [payrollConfig, setPayrollConfig] = useState<SpaPayrollConfig | null>(null);
  const [payrollFlwConfigured, setPayrollFlwConfigured] = useState(false);
  const [policyModalOpen, setPolicyModalOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'ACTIVE' | 'ALL' | 'ACCRUED' | 'APPROVED' | 'PAID' | 'VOIDED'>('ACTIVE');
  const [staffFilter, setStaffFilter] = useState<'ALL' | 'ACTIVE' | 'FORMER'>('ALL');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Modals
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [voidModalOpen, setVoidModalOpen] = useState(false);
  const [voidReason, setVoidReason] = useState('');

  const [ruleForm, setRuleForm] = useState({
    name: '',
    therapistId: '',
    spaServiceId: '',
    variantId: '',
    department: '',
    serviceType: '',
    ruleType: 'PERCENTAGE' as 'PERCENTAGE' | 'FIXED_AMOUNT',
    rate: '20',
    eligibleBasis: 'NET_SERVICE_ONLY' as 'NET_SERVICE_ONLY' | 'GROSS_SERVICE',
  });

  const handleConfigLoaded = useCallback((cfg: SpaPayrollConfig, flwConfigured: boolean) => {
    setPayrollConfig(cfg);
    setPayrollFlwConfigured(flwConfigured);
  }, []);

  const loadData = useCallback(async () => {
    const cached = getSpaViewCache<any>('spa_commissions');
    if (cached) {
      setLocationName(cached.location?.name || 'Main Spa');
      setCanManage(Boolean(cached.canManage));
      setCommissions(cached.commissions ?? []);
      setRules(cached.rules ?? []);
      setTherapists(cached.therapists ?? []);
      setServices(cached.services ?? []);
      setPayrollCount((cached.payrollSummary ?? []).length);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setOfflineError(null);
    const res = await provider.spa.getCommissions();
    if (res.error) {
      if (!cached) setOfflineError(res.error);
      setLoading(false);
      return;
    }
    const payload = res.data || {};
    setLocationName(payload.location?.name || 'Main Spa');
    setCanManage(Boolean(payload.canManage));
    setCommissions(payload.commissions ?? []);
    setRules(payload.rules ?? []);
    setTherapists(payload.therapists ?? []);
    setServices(payload.services ?? []);
    setPayrollCount((payload.payrollSummary ?? []).length);
    setSpaViewCache('spa_commissions', payload);
    setSelectedIds([]);
    setLoading(false);
  }, [provider]);

  useSpaPageLoading(loading && commissions.length === 0 && rules.length === 0);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const metrics = useMemo(() => {
    let accrued = 0;
    let approved = 0;
    let paid = 0;
    for (const c of commissions) {
      const amt = Number(c.commissionAmount ?? 0);
      if (c.status === 'ACCRUED') accrued += amt;
      else if (c.status === 'APPROVED') approved += amt;
      else if (c.status === 'PAID') paid += amt;
    }
    return {
      accrued,
      approved,
      paid,
      total: accrued + approved + paid,
      accruedCount: commissions.filter((c) => c.status === 'ACCRUED').length,
      approvedCount: commissions.filter((c) => c.status === 'APPROVED').length,
      paidCount: commissions.filter((c) => c.status === 'PAID').length,
    };
  }, [commissions]);

  const filteredCommissions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return commissions.filter((c) => {
      if (statusFilter === 'ACTIVE' && c.status === 'VOIDED') return false;
      if (statusFilter !== 'ALL' && statusFilter !== 'ACTIVE' && c.status !== statusFilter) return false;
      const isFormer = c.therapist?.isActive === false;
      if (staffFilter === 'ACTIVE' && isFormer) return false;
      if (staffFilter === 'FORMER' && !isFormer) return false;
      if (!q) return true;
      return (
        (c.therapist?.displayName || '').toLowerCase().includes(q) ||
        (c.service?.name || '').toLowerCase().includes(q) ||
        (c.serviceNameSnapshot || '').toLowerCase().includes(q) ||
        (c.rule?.name || '').toLowerCase().includes(q)
      );
    });
  }, [commissions, statusFilter, staffFilter, search]);

  const selectableAccruedIds = useMemo(
    () => filteredCommissions.filter((c) => c.status === 'ACCRUED').map((c) => c.id),
    [filteredCommissions],
  );

  const selectedTotalAmount = useMemo(
    () =>
      commissions
        .filter((c) => selectedIds.includes(c.id))
        .reduce((s, c) => s + Number(c.commissionAmount ?? 0), 0),
    [commissions, selectedIds],
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAllAccrued = () => {
    if (selectedIds.length === selectableAccruedIds.length && selectableAccruedIds.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(selectableAccruedIds);
    }
  };

  const handleApproveSelected = async () => {
    if (selectedIds.length === 0) return;
    setSaving(true);
    const res = await provider.spa.approveCommissions({ ids: selectedIds, action: 'APPROVE' });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(`Approved ${res.data?.approvedCount ?? selectedIds.length} commission(s) for payroll`);
    await loadData();
  };

  const handleConfirmVoid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.length === 0) return;
    setSaving(true);
    const res = await provider.spa.approveCommissions({
      ids: selectedIds,
      action: 'VOID',
      reason: voidReason.trim() || null,
    });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(`Voided ${res.data?.voidedCount ?? selectedIds.length} commission(s) (audit record preserved)`);
    setVoidModalOpen(false);
    setVoidReason('');
    await loadData();
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const rateNum = Number(ruleForm.rate);
    if (!ruleForm.name.trim() || !Number.isFinite(rateNum) || rateNum <= 0) {
      toast.error('Provide a valid rule name and positive rate');
      return;
    }
    setSaving(true);
    const res = await provider.spa.createCommissionRule({
      name: ruleForm.name.trim(),
      therapistId: ruleForm.therapistId || null,
      spaServiceId: ruleForm.spaServiceId || null,
      variantId: ruleForm.variantId || null,
      department: ruleForm.department || null,
      serviceType: ruleForm.serviceType || null,
      ruleType: ruleForm.ruleType,
      rate: rateNum,
      eligibleBasis: ruleForm.eligibleBasis,
    });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Commission rule saved');
    setRuleModalOpen(false);
    setRuleForm({
      name: '',
      therapistId: '',
      spaServiceId: '',
      variantId: '',
      department: '',
      serviceType: '',
      ruleType: 'PERCENTAGE',
      rate: '20',
      eligibleBasis: 'NET_SERVICE_ONLY',
    });
    await loadData();
  };

  const getRuleScopeLabel = (r: CommissionRuleRow) => {
    const parts: string[] = [];
    if (r.therapist) parts.push(`Therapist: ${r.therapist.displayName}`);
    if (r.service) parts.push(`Service: ${r.service.name}`);
    if (r.variant) parts.push(`Variant: ${r.variant.name}`);
    if (r.department) parts.push(`Dept: ${r.department}`);
    if (r.serviceType) parts.push(`Type: ${r.serviceType}`);
    return parts.length ? parts.join(' • ') : 'All Therapists & Services (Default)';
  };

  const variantOptions = useMemo(
    () =>
      services.flatMap((s) =>
        (s.variants ?? []).map((v) => ({
          value: v.id,
          label: `${s.name} • ${v.name}`,
        })),
      ),
    [services],
  );

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5 sm:space-y-6">
      <SpaPageHeader
        eyebrow={`${locationName} • Staff Payouts & Earnings`}
        title={canManage ? 'Payroll & Commissions' : 'My Commissions'}
        description="Run monthly payroll, review and approve session commissions, and manage active earning rules."
        actions={
          canManage ? (
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
              <SpaGatewayBalancesCard variant="pill" />
              <div className="flex w-full items-center justify-between gap-2 rounded-full border border-white/[0.1] bg-[#08111e] py-1 pl-3 pr-1 sm:w-auto">
                <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-slate-300">
                  <Banknote className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
                  <span className="truncate">
                    {payrollConfig
                      ? `${PAYOUT_MODE_LABELS[payrollConfig.payoutMode]} · ${APPROVAL_MODE_LABELS[payrollConfig.commissionApprovalMode]}${
                          payrollConfig.commissionApprovalMode === 'AUTO_AFTER_HOLD'
                            ? ` (${payrollConfig.approvalHoldHours}h)`
                            : ''
                        }`
                      : 'Payroll Policy'}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setPolicyModalOpen(true)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/[0.06] px-2.5 py-1 text-[11px] font-semibold text-[#f3d99b] transition hover:bg-white/[0.12]"
                >
                  <Settings className="h-3 w-3" />
                  <span>Settings</span>
                </button>
              </div>
              {tab === 'RULES' && (
                <button
                  type="button"
                  onClick={() => setRuleModalOpen(true)}
                  className={`${spaPrimaryBtnClass} w-full sm:w-auto`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  New Commission Rule
                </button>
              )}
            </div>
          ) : undefined
        }
      />

      {offlineError && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-400/25 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 sm:text-sm">
          <span>{offlineError}</span>
          <button onClick={() => void loadData()} className="font-semibold underline hover:text-amber-100">
            Retry
          </button>
        </div>
      )}

      {/* Contextual Ledger KPI Strip (only on Ledger tab to avoid stacked KPIs) */}
      {tab === 'LEDGER' && (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <SpaKpiCard
            label="Pending Review"
            value={formatNaira(metrics.accrued)}
            sublabel={`${metrics.accruedCount} accrued session(s)`}
            icon={Coins}
            tone="amber"
          />
          <SpaKpiCard
            label="Ready for Payroll"
            value={formatNaira(metrics.approved)}
            sublabel={`${metrics.approvedCount} approved`}
            icon={BadgeCheck}
            tone="sky"
          />
          <SpaKpiCard
            label="Paid Out"
            value={formatNaira(metrics.paid)}
            sublabel={`${metrics.paidCount} settled`}
            icon={CheckCircle2}
            tone="teal"
          />
          <SpaKpiCard
            label="Total Tracked"
            value={formatNaira(metrics.total)}
            sublabel={`${rules.filter((r) => r.isActive).length} active rule(s)`}
            icon={Sparkles}
            tone="rose"
          />
        </div>
      )}

      {/* Main Tabbed Card */}
      <div className={`${spaCardClass} overflow-hidden`}>
        {/* Segmented Navigation Header */}
        <div className="flex flex-col gap-3 border-b border-white/[0.07] bg-[#08111e]/40 p-3.5 sm:px-5 sm:py-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="grid w-full grid-cols-3 gap-1 rounded-xl border border-white/[0.07] bg-[#08111e] p-1 sm:inline-flex sm:w-auto">
            <button
              type="button"
              onClick={() => setTab('PAYROLL')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-[11px] font-semibold transition sm:px-3.5 sm:text-xs ${
                tab === 'PAYROLL'
                  ? 'bg-gradient-to-r from-[#d894a3]/20 to-[#c47a8b]/15 text-[#f6d5dc] ring-1 ring-[#d894a3]/35 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Wallet className="h-3.5 w-3.5 shrink-0" />
              <span>Payroll</span>
              {payrollCount > 0 && (
                <span className="hidden rounded-full bg-white/[0.08] px-1.5 py-0.5 text-[10px] tabular-nums sm:inline">
                  {payrollCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setTab('LEDGER')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-[11px] font-semibold transition sm:px-3.5 sm:text-xs ${
                tab === 'LEDGER'
                  ? 'bg-gradient-to-r from-[#d894a3]/20 to-[#c47a8b]/15 text-[#f6d5dc] ring-1 ring-[#d894a3]/35 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Coins className="h-3.5 w-3.5 shrink-0" />
              <span>Ledger</span>
              <span className="hidden rounded-full bg-white/[0.08] px-1.5 py-0.5 text-[10px] tabular-nums sm:inline">
                {metrics.accruedCount + metrics.approvedCount + metrics.paidCount}
              </span>
            </button>
            {canManage ? (
              <button
                type="button"
                onClick={() => setTab('RULES')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-[11px] font-semibold transition sm:px-3.5 sm:text-xs ${
                  tab === 'RULES'
                    ? 'bg-gradient-to-r from-[#d894a3]/20 to-[#c47a8b]/15 text-[#f6d5dc] ring-1 ring-[#d894a3]/35 shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Layers className="h-3.5 w-3.5 shrink-0" />
                <span>Rules</span>
                <span className="hidden rounded-full bg-white/[0.08] px-1.5 py-0.5 text-[10px] tabular-nums sm:inline">
                  {rules.length}
                </span>
              </button>
            ) : (
              <span />
            )}
          </div>

          {tab === 'LEDGER' && (
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
              <div className="relative w-full sm:w-56">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search therapist, service..."
                  className={`${spaInputClass} w-full pl-9`}
                />
              </div>
              <div className="grid grid-cols-2 gap-2 sm:flex">
                <div className="sm:w-44">
                  <SpaSelect
                    size="sm"
                    value={statusFilter}
                    searchable={false}
                    onValueChange={(v) => setStatusFilter(v as typeof statusFilter)}
                    aria-label="Filter by status"
                    options={[
                      { value: 'ACTIVE', label: 'Active (Excl. Voided)' },
                      { value: 'ALL', label: 'All (Incl. Voided)' },
                      { value: 'ACCRUED', label: 'Accrued' },
                      { value: 'APPROVED', label: 'Approved' },
                      { value: 'PAID', label: 'Paid' },
                      { value: 'VOIDED', label: 'Voided' },
                    ]}
                  />
                </div>
                <div className="sm:w-36">
                  <SpaSelect
                    size="sm"
                    value={staffFilter}
                    searchable={false}
                    onValueChange={(v) => setStaffFilter(v as typeof staffFilter)}
                    aria-label="Filter by staff status"
                    options={[
                      { value: 'ALL', label: 'All Staff' },
                      { value: 'ACTIVE', label: 'Active Staff' },
                      { value: 'FORMER', label: 'Former Staff' },
                    ]}
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Selection Action Bar for Ledger */}
        {tab === 'LEDGER' && canManage && selectedIds.length > 0 && (
          <div className="flex flex-col gap-2.5 border-b border-sky-400/20 bg-sky-500/[0.07] px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div className="flex items-center gap-2.5 text-xs">
              <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-sky-500/20 px-2 font-bold text-sky-200 tabular-nums">
                {selectedIds.length}
              </span>
              <span className="text-slate-200">
                selected · <strong className="text-white tabular-nums">{formatNaira(selectedTotalAmount)}</strong>
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:flex">
              <button
                type="button"
                onClick={() => void handleApproveSelected()}
                disabled={saving}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-bold text-[#06111c] transition hover:bg-sky-400 disabled:opacity-50"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Approve
              </button>
              <button
                type="button"
                onClick={() => {
                  setVoidReason('');
                  setVoidModalOpen(true);
                }}
                disabled={saving}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-400/35 bg-rose-500/15 px-3.5 py-2 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/25 disabled:opacity-50"
              >
                <Ban className="h-3.5 w-3.5" />
                Void
              </button>
            </div>
          </div>
        )}

        {loading ? (
          <div className="space-y-3 p-5">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-16 animate-pulse rounded-xl border border-white/[0.06] bg-[#08111e]" />
            ))}
          </div>
        ) : tab === 'PAYROLL' ? (
          <SpaPayrollWorkbench
            canManage={canManage}
            pendingCommissionCount={metrics.accruedCount}
            onOpenLedger={() => setTab('LEDGER')}
            onConfigLoaded={handleConfigLoaded}
            onDataChanged={() => void loadData()}
          />
        ) : tab === 'LEDGER' ? (
          filteredCommissions.length === 0 ? (
            <div className="p-8">
              <SpaEmptyState
                icon={Coins}
                title="No commissions match this view"
                description="Complete treatment sessions with an active commission rule, or adjust your status and staff filters."
              />
            </div>
          ) : (
            <>
              {/* Mobile-First Cards (< md) */}
              <div className="divide-y divide-white/[0.06] md:hidden">
                {canManage && selectableAccruedIds.length > 0 && (
                  <label className="flex cursor-pointer items-center justify-between bg-[#08111e]/70 px-4 py-2.5 text-[11px] font-medium text-slate-300">
                    <span>Select all accrued ({selectableAccruedIds.length})</span>
                    <input
                      type="checkbox"
                      checked={selectedIds.length === selectableAccruedIds.length}
                      onChange={toggleSelectAllAccrued}
                      className="h-4 w-4 rounded border-white/20 bg-[#08111e] accent-[#d894a3]"
                    />
                  </label>
                )}
                {filteredCommissions.map((c) => {
                  const isFormer = c.therapist?.isActive === false;
                  return (
                    <div key={c.id} className="space-y-2.5 p-4 transition active:bg-white/[0.02]">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-start gap-2.5">
                          {canManage && (
                            <input
                              type="checkbox"
                              disabled={c.status !== 'ACCRUED'}
                              checked={selectedIds.includes(c.id)}
                              onChange={() => toggleSelect(c.id)}
                              className="mt-1 h-4 w-4 shrink-0 rounded border-white/20 bg-[#08111e] accent-[#d894a3] disabled:opacity-30"
                            />
                          )}
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/[0.09] bg-[#08111e] text-[11px] font-bold text-[#e5c177]">
                            {initialsOf(c.therapist?.displayName)}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-sm font-semibold text-white">
                                {c.therapist?.displayName || 'Therapist'}
                              </span>
                              {isFormer && (
                                <span className="rounded-full border border-rose-400/30 bg-rose-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-rose-200">
                                  Former Staff
                                </span>
                              )}
                            </div>
                            <p className="truncate text-xs text-slate-400">
                              {c.service?.name || c.serviceNameSnapshot || 'Spa Service'}
                            </p>
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="text-sm font-bold text-white tabular-nums">
                            {formatNaira(c.commissionAmount)}
                          </div>
                          <span
                            className={`mt-1 inline-flex rounded-full border px-2 py-0.5 text-[9px] font-semibold ${
                              STATUS_BADGE[c.status] || 'border-white/[0.1] bg-white/[0.04] text-slate-300'
                            }`}
                          >
                            {c.status}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#08111e]/80 px-3 py-2 text-[11px] text-slate-400">
                        <span>{new Date(c.earnedAt).toLocaleDateString()}</span>
                        <span>Rev: <strong className="text-slate-200 tabular-nums">{formatNaira(c.eligibleRevenue)}</strong></span>
                        <span className="truncate">
                          {c.rule
                            ? `${c.rule.ruleType === 'PERCENTAGE' ? `${Number(c.rule.rate)}%` : formatNaira(c.rule.rate)}`
                            : 'Custom'}
                        </span>
                      </div>
                      {c.status === 'VOIDED' && c.notes && (
                        <p className="text-[11px] text-rose-200/80 italic">{c.notes}</p>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table (>= md) */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[780px] text-xs sm:text-sm">
                  <thead className={spaTableHeadClass}>
                    <tr>
                      {canManage && (
                        <th className="w-10 px-4 py-3 text-left">
                          <input
                            type="checkbox"
                            checked={selectableAccruedIds.length > 0 && selectedIds.length === selectableAccruedIds.length}
                            onChange={toggleSelectAllAccrued}
                            aria-label="Select all accrued commissions"
                            className="h-4 w-4 rounded border-white/20 bg-[#08111e] accent-[#d894a3]"
                          />
                        </th>
                      )}
                      <th className="px-4 py-3 text-left">Earned</th>
                      <th className="px-4 py-3 text-left">Therapist</th>
                      <th className="px-4 py-3 text-left">Treatment</th>
                      <th className="px-4 py-3 text-left">Rule Applied</th>
                      <th className="px-4 py-3 text-right">Eligible Rev</th>
                      <th className="px-4 py-3 text-right">Commission</th>
                      <th className="px-4 py-3 text-left">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {filteredCommissions.map((c) => {
                      const isFormer = c.therapist?.isActive === false;
                      return (
                        <tr key={c.id} className="transition hover:bg-white/[0.025]">
                          {canManage && (
                            <td className="px-4 py-3">
                              <input
                                type="checkbox"
                                disabled={c.status !== 'ACCRUED'}
                                checked={selectedIds.includes(c.id)}
                                onChange={() => toggleSelect(c.id)}
                                className="h-4 w-4 rounded border-white/20 bg-[#08111e] accent-[#d894a3] disabled:opacity-30"
                              />
                            </td>
                          )}
                          <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-400 tabular-nums">
                            {new Date(c.earnedAt).toLocaleDateString()}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2.5">
                              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-[#08111e] text-[10px] font-bold text-[#e5c177]">
                                {initialsOf(c.therapist?.displayName)}
                              </div>
                              <div>
                                <div className="flex flex-wrap items-center gap-1.5 font-medium text-white">
                                  <span>{c.therapist?.displayName || 'Therapist'}</span>
                                  {isFormer && (
                                    <span className="inline-flex items-center rounded-full border border-rose-400/30 bg-rose-500/10 px-2 py-0.5 text-[10px] font-semibold text-rose-200">
                                      Former Staff
                                    </span>
                                  )}
                                </div>
                                {!c.therapist?.staffId && !isFormer && (
                                  <span className="text-[11px] text-amber-300">Unlinked from HR Staff</span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-300">
                            {c.service?.name || c.serviceNameSnapshot || 'Spa Service'}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-400">
                            {c.rule
                              ? `${c.rule.name} (${c.rule.ruleType === 'PERCENTAGE' ? `${Number(c.rule.rate)}%` : formatNaira(c.rule.rate)})`
                              : 'Custom'}
                          </td>
                          <td className="px-4 py-3 text-right text-xs text-slate-300 tabular-nums">
                            {formatNaira(c.eligibleRevenue)}
                          </td>
                          <td className="px-4 py-3 text-right font-bold text-white tabular-nums">
                            {formatNaira(c.commissionAmount)}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                                STATUS_BADGE[c.status] || 'border-white/[0.1] bg-white/[0.04] text-slate-300'
                              }`}
                            >
                              {c.status}
                            </span>
                            {c.status === 'VOIDED' && c.notes && (
                              <p className="mt-1 max-w-[190px] truncate text-[10px] text-slate-400" title={c.notes}>
                                {c.notes}
                              </p>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )
        ) : rules.length === 0 ? (
          <div className="p-8">
            <SpaEmptyState
              icon={Layers}
              title="No commission rules configured"
              description="Create a default or therapist/service rule to begin accruing commissions automatically."
              action={
                canManage ? (
                  <button onClick={() => setRuleModalOpen(true)} className={spaPrimaryBtnClass}>
                    <Plus className="h-3.5 w-3.5" />
                    New Commission Rule
                  </button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 p-4 md:grid-cols-2 sm:p-5">
            {rules.map((r) => (
              <div
                key={r.id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-white/[0.07] bg-[#08111e] p-4 transition hover:border-white/[0.14]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#d894a3]/25 bg-[#d894a3]/10 text-[#f0c0ca]">
                        {r.ruleType === 'PERCENTAGE' ? (
                          <Percent className="h-4 w-4" />
                        ) : (
                          <Coins className="h-4 w-4" />
                        )}
                      </span>
                      <span className="font-semibold text-white">{r.name}</span>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-400">{getRuleScopeLabel(r)}</p>
                  </div>
                  <span className="shrink-0 rounded-xl border border-[#d4a853]/30 bg-[#d4a853]/10 px-3 py-1.5 text-sm font-bold text-[#f3d99b] tabular-nums">
                    {r.ruleType === 'PERCENTAGE' ? `${Number(r.rate)}%` : formatNaira(r.rate)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3 text-[11px]">
                  <span className="rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-0.5 text-slate-300">
                    {r.eligibleBasis === 'NET_SERVICE_ONLY' ? 'Net Service (Excl. VAT)' : 'Gross Service'}
                  </span>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                      r.isActive
                        ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200'
                        : 'border-white/[0.08] bg-white/[0.04] text-slate-400'
                    }`}
                  >
                    {r.isActive ? 'Active' : 'Inactive'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Modal: Void Accrued Commissions */}
      <SpaModal
        open={voidModalOpen}
        onOpenChange={setVoidModalOpen}
        eyebrow="Audit-Preserved Reversal"
        title={`Void ${selectedIds.length} Commission(s)`}
        subtitle={`Total ${formatNaira(selectedTotalAmount)} will be excluded from payroll and marked VOIDED.`}
        maxWidth="max-w-md"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => setVoidModalOpen(false)}
              className={`${spaSecondaryBtnClass} w-full sm:w-auto`}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="void-commissions-form"
              disabled={saving}
              className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-rose-500 px-5 text-xs font-bold text-white transition hover:bg-rose-400 disabled:opacity-50 sm:w-auto"
            >
              <Ban className="h-3.5 w-3.5" />
              {saving ? 'Voiding…' : 'Confirm Void'}
            </button>
          </div>
        }
      >
        <form id="void-commissions-form" onSubmit={handleConfirmVoid} className="space-y-4">
          <div className="rounded-xl border border-rose-400/25 bg-rose-500/10 p-3 text-xs leading-relaxed text-rose-100">
            Voided records stay in the ledger for accounting audits, but will never be paid on payroll.
          </div>
          <div>
            <label className="mb-2 block text-xs font-medium text-slate-300">Quick Reason</label>
            <div className="flex flex-wrap gap-1.5">
              {VOID_REASON_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setVoidReason(preset)}
                  className={`rounded-full border px-3 py-1 text-[11px] font-medium transition ${
                    voidReason === preset
                      ? 'border-rose-400/45 bg-rose-500/20 text-rose-100'
                      : 'border-white/[0.1] bg-white/[0.04] text-slate-300 hover:bg-white/[0.08]'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">Reason / Audit Note (optional)</label>
            <input
              type="text"
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="Explain why this commission is being voided…"
              className={`${spaInputClass} w-full`}
            />
          </div>
        </form>
      </SpaModal>

      {/* Modal: Create Commission Rule */}
      <SpaModal
        open={ruleModalOpen}
        onOpenChange={setRuleModalOpen}
        eyebrow="Commission Automation"
        title="New Commission Rule"
        subtitle="Priority: Therapist + Treatment → Therapist → Treatment → Branch Default."
        maxWidth="max-w-lg"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => setRuleModalOpen(false)}
              className={`${spaSecondaryBtnClass} w-full sm:w-auto`}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="create-commission-rule-form"
              disabled={saving}
              className={`${spaPrimaryBtnClass} w-full sm:w-auto`}
            >
              {saving ? 'Saving…' : 'Save Rule'}
            </button>
          </div>
        }
      >
        <form id="create-commission-rule-form" onSubmit={handleCreateRule} className="space-y-4">
          {/* Live Preview Banner */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-[#d4a853]/30 bg-[#d4a853]/[0.08] px-3.5 py-2.5 text-xs">
            <span className="text-slate-300">Payout preview</span>
            <span className="font-bold text-[#f3d99b] tabular-nums">
              {ruleForm.ruleType === 'PERCENTAGE'
                ? `${Number(ruleForm.rate) || 0}% of ${ruleForm.eligibleBasis === 'NET_SERVICE_ONLY' ? 'Net' : 'Gross'} Service`
                : `${formatNaira(Number(ruleForm.rate) || 0)} flat per session`}
            </span>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">Rule Name</label>
            <input
              required
              value={ruleForm.name}
              onChange={(e) => setRuleForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="e.g. Standard Therapist 20% or Hot Stone Bonus"
              className={`${spaInputClass} w-full`}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Rule Type</label>
              <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/[0.08] bg-[#08111e] p-1">
                <button
                  type="button"
                  onClick={() => setRuleForm((f) => ({ ...f, ruleType: 'PERCENTAGE' }))}
                  className={`rounded-lg py-2 text-xs font-semibold transition ${
                    ruleForm.ruleType === 'PERCENTAGE'
                      ? 'bg-[#d894a3]/20 text-[#f6d5dc] ring-1 ring-[#d894a3]/35'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Percent (%)
                </button>
                <button
                  type="button"
                  onClick={() => setRuleForm((f) => ({ ...f, ruleType: 'FIXED_AMOUNT' }))}
                  className={`rounded-lg py-2 text-xs font-semibold transition ${
                    ruleForm.ruleType === 'FIXED_AMOUNT'
                      ? 'bg-[#d894a3]/20 text-[#f6d5dc] ring-1 ring-[#d894a3]/35'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Fixed (₦)
                </button>
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                {ruleForm.ruleType === 'PERCENTAGE' ? 'Rate (%)' : 'Flat Payout (₦)'}
              </label>
              <input
                required
                type="number"
                min="0.01"
                step="0.01"
                value={ruleForm.rate}
                onChange={(e) => setRuleForm((f) => ({ ...f, rate: e.target.value }))}
                className={`${spaInputClass} w-full`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Therapist (Optional)</label>
              <SpaSelect
                value={ruleForm.therapistId}
                onValueChange={(v) => setRuleForm((f) => ({ ...f, therapistId: v }))}
                placeholder="All Therapists"
                searchPlaceholder="Search therapist…"
                options={[
                  { value: '', label: 'All Therapists', icon: Users },
                  ...therapists.map((t) => ({
                    value: t.id,
                    label: t.displayName || 'Therapist',
                    icon: UserCheck,
                  })),
                ]}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Treatment (Optional)</label>
              <SpaSelect
                value={ruleForm.spaServiceId}
                onValueChange={(v) => setRuleForm((f) => ({ ...f, spaServiceId: v }))}
                placeholder="All Treatments"
                searchPlaceholder="Search treatment…"
                options={[
                  { value: '', label: 'All Treatments' },
                  ...services.map((s) => ({
                    value: s.id,
                    label: s.name || 'Service',
                  })),
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Variant (Optional)</label>
              <SpaSelect
                value={ruleForm.variantId}
                onValueChange={(v) => setRuleForm((f) => ({ ...f, variantId: v }))}
                placeholder="All Variants"
                searchPlaceholder="Search variant…"
                options={[{ value: '', label: 'All Variants' }, ...variantOptions]}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Department (Optional)</label>
              <input
                value={ruleForm.department}
                onChange={(e) => setRuleForm((f) => ({ ...f, department: e.target.value }))}
                placeholder="e.g. SPA, HAIR, NAILS"
                className={`${spaInputClass} w-full`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Service Type (Optional)</label>
              <input
                value={ruleForm.serviceType}
                onChange={(e) => setRuleForm((f) => ({ ...f, serviceType: e.target.value }))}
                placeholder="e.g. MASSAGE, FACIAL"
                className={`${spaInputClass} w-full`}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Eligible Revenue Basis</label>
              <SpaSelect
                value={ruleForm.eligibleBasis}
                searchable={false}
                onValueChange={(v) => setRuleForm((f) => ({ ...f, eligibleBasis: v as typeof ruleForm.eligibleBasis }))}
                options={[
                  { value: 'NET_SERVICE_ONLY', label: 'Net of VAT (Recommended)' },
                  { value: 'GROSS_SERVICE', label: 'Gross Service Charge' },
                ]}
              />
            </div>
          </div>
        </form>
      </SpaModal>

      <SpaPayrollPolicyModal
        open={policyModalOpen}
        onOpenChange={setPolicyModalOpen}
        initialConfig={payrollConfig ?? DEFAULT_SPA_PAYROLL_CONFIG}
        flwConfigured={payrollFlwConfigured}
        onSaved={(nextConfig) => setPayrollConfig(nextConfig)}
      />
    </div>
  );
}
