'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Coins,
  Gift,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { formatNaira } from '@/lib/spa/phase2-types';
import {
  previewSpaPointsRedemption,
  SPA_LOYALTY_TIERS,
  type SpaLoyaltyProgramSummary,
} from '@/lib/spa/pos-utils';
import { LoyaltyRulesCard } from '@/components/spa/admin/LoyaltyRulesCard';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

type LoyaltyCache = {
  program: SpaLoyaltyProgramSummary;
  accounts: LoyaltyAccountRow[];
  transactions: LoyaltyTxRow[];
};

type LoyaltyAccountRow = {
  id: string;
  guestId: string;
  pointsBalance: number;
  lifetimePointsEarned: number;
  lifetimePointsRedeemed: number;
  tierName: string;
  updatedAt: string;
  guest?: {
    id: string;
    firstName: string;
    lastName: string;
    phone?: string | null;
    email?: string | null;
    isVip?: boolean;
    vipLevel?: string | null;
  };
};

type LoyaltyTxRow = {
  id: string;
  guestId: string;
  type: 'EARN' | 'REDEEM' | 'ADJUSTMENT' | 'REFUND_REVERSAL' | 'EXPIRE' | string;
  points: number;
  nairaValue: number;
  balanceAfter: number;
  referenceType: string;
  description?: string | null;
  createdAt: string;
  guest?: { id: string; firstName: string; lastName: string; phone?: string | null };
};

type GuestLookupRow = {
  id: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
  email?: string | null;
};

const DEFAULT_PROGRAM: SpaLoyaltyProgramSummary = {
  isEnabled: false,
  programName: 'Wellness Rewards',
  earnCurrencyUnit: 1000,
  earnPointsPerUnit: 10,
  earnOnServices: true,
  earnOnRetail: true,
  earnOnPackages: true,
  earnOnMemberships: true,
  welcomeBonusPoints: 0,
  nairaPerPoint: 10,
  minRedeemPoints: 50,
  maxRedeemPercentOfBill: 100,
  allowPartialRedemption: true,
};

export default function SpaLoyaltyPage() {
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [program, setProgram] = useState<SpaLoyaltyProgramSummary>(DEFAULT_PROGRAM);
  const [accounts, setAccounts] = useState<LoyaltyAccountRow[]>([]);
  const [transactions, setTransactions] = useState<LoyaltyTxRow[]>([]);
  const [search, setSearch] = useState('');

  // Preview simulator state
  const [simBill, setSimBill] = useState(35000);
  const [simWallet, setSimWallet] = useState(1200);

  // Manual Adjustment modal
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustSaving, setAdjustSaving] = useState(false);
  const [guestSearch, setGuestSearch] = useState('');
  const [guestOptions, setGuestOptions] = useState<GuestLookupRow[]>([]);
  const [adjustForm, setAdjustForm] = useState({
    guestId: '',
    guestLabel: '',
    pointsDelta: 200,
    reason: 'VIP appreciation bonus',
  });

  const hasData = accounts.length > 0 || transactions.length > 0;
  useSpaPageLoading(loading && !hasData);

  const loadData = useCallback(
    async (silent = false) => {
      const cacheKey = 'spa_loyalty';
      const cached = getSpaViewCache<LoyaltyCache>(cacheKey);
      if (cached && !silent) {
        setProgram(cached.program);
        setAccounts(cached.accounts);
        setTransactions(cached.transactions);
        setLoading(false);
      } else if (!silent) {
        setLoading(true);
      }
      try {
        const res = await provider.spa.getLoyalty();
        if (res.error) {
          if (!silent && !cached) toast.error(res.error);
        } else if (res.data) {
          const nextProgram: SpaLoyaltyProgramSummary = res.data.program ?? DEFAULT_PROGRAM;
          const nextAccounts: LoyaltyAccountRow[] = res.data.accounts ?? [];
          const nextTransactions: LoyaltyTxRow[] = res.data.transactions ?? [];
          if (res.data.program) setProgram(nextProgram);
          setAccounts(nextAccounts);
          setTransactions(nextTransactions);
          setSpaViewCache<LoyaltyCache>(cacheKey, {
            program: nextProgram,
            accounts: nextAccounts,
            transactions: nextTransactions,
          });
        }
      } finally {
        setLoading(false);
      }
    },
    [provider],
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!adjustOpen) return;
    const h = setTimeout(async () => {
      const res = await provider.spa.searchCustomers(guestSearch.trim());
      if (res.data?.customers) {
        setGuestOptions(res.data.customers);
      }
    }, 200);
    return () => clearTimeout(h);
  }, [adjustOpen, guestSearch, provider]);

  async function handleSaveProgram(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const res = await provider.spa.updateLoyaltyProgram(program);
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    if (res.data?.program) {
      setProgram({
        ...res.data.program,
        earnCurrencyUnit: Number(res.data.program.earnCurrencyUnit),
        earnPointsPerUnit: Number(res.data.program.earnPointsPerUnit),
        nairaPerPoint: Number(res.data.program.nairaPerPoint),
      });
    }
    toast.success(
      isDesktopMode ? 'Spa loyalty rules saved locally & queued for sync' : 'Spa loyalty & reward rules saved',
    );
  }

  async function handleSubmitAdjustment(e: React.FormEvent) {
    e.preventDefault();
    if (!adjustForm.guestId) {
      toast.error('Select a customer first');
      return;
    }
    setAdjustSaving(true);
    const res = await provider.spa.adjustLoyaltyPoints({
      guestId: adjustForm.guestId,
      pointsDelta: Number(adjustForm.pointsDelta),
      reason: adjustForm.reason.trim(),
    });
    setAdjustSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(
      `Points updated (New balance: ${Number(res.data?.account?.pointsBalance ?? 0).toLocaleString()} pts)`,
    );
    setAdjustOpen(false);
    await loadData(true);
  }

  const stats = useMemo(() => {
    const activeMembers = accounts.length;
    const totalPointsOutstanding = accounts.reduce((sum, a) => sum + Number(a.pointsBalance || 0), 0);
    const totalPointsRedeemed = accounts.reduce((sum, a) => sum + Number(a.lifetimePointsRedeemed || 0), 0);
    const outstandingLiabilityNaira = totalPointsOutstanding * Number(program.nairaPerPoint || 0);
    return { activeMembers, totalPointsOutstanding, totalPointsRedeemed, outstandingLiabilityNaira };
  }, [accounts, program.nairaPerPoint]);

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return accounts;
    return accounts.filter((a) => {
      const name = `${a.guest?.firstName ?? ''} ${a.guest?.lastName ?? ''}`.toLowerCase();
      return (
        name.includes(q) ||
        (a.guest?.phone ?? '').toLowerCase().includes(q) ||
        (a.guest?.email ?? '').toLowerCase().includes(q) ||
        a.tierName.toLowerCase().includes(q)
      );
    });
  }, [accounts, search]);

  const simPreview = useMemo(
    () =>
      previewSpaPointsRedemption({
        billTotal: simBill,
        pointsBalance: simWallet,
        requestedPoints: null,
        program: { ...program, isEnabled: true },
      }),
    [simBill, simWallet, program],
  );

  const simEarnOnRemainder = useMemo(() => {
    if (program.earnCurrencyUnit <= 0 || program.earnPointsPerUnit <= 0 || simPreview.remainingPayable <= 0) return 0;
    return Math.floor((simPreview.remainingPayable / program.earnCurrencyUnit) * program.earnPointsPerUnit);
  }, [simPreview.remainingPayable, program.earnCurrencyUnit, program.earnPointsPerUnit]);

  const effectiveCashbackPct = useMemo(() => {
    if (program.earnCurrencyUnit <= 0) return 0;
    return ((program.earnPointsPerUnit * program.nairaPerPoint) / program.earnCurrencyUnit) * 100;
  }, [program.earnCurrencyUnit, program.earnPointsPerUnit, program.nairaPerPoint]);

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#d894a3]">
            Retention &amp; Rewards
          </p>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight text-white sm:text-2xl">
              Spa Loyalty &amp; Points Rewards
            </h1>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                program.isEnabled
                  ? 'border border-teal-400/30 bg-teal-500/15 text-teal-200'
                  : 'border border-white/[0.11] bg-white/[0.06] text-slate-400'
              }`}
            >
              {program.isEnabled ? 'Program Active' : 'Program Paused'}
            </span>
          </div>
          <p className="max-w-2xl text-xs leading-relaxed text-slate-400 sm:text-[13px]">
            Configure points earning &amp; Naira conversion rates. Guests can use points to pay partially or cover 100% of a bill at POS or online self-checkout.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setAdjustOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
          >
            <Plus className="h-3.5 w-3.5" /> Adjust / Gift Points
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624]/80 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Enrolled Members</span>
            <Users className="h-4 w-4 text-teal-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-white">{stats.activeMembers.toLocaleString()}</div>
          <div className="mt-1 text-[11px] text-slate-500">Guests with a points wallet</div>
        </div>
        <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624]/80 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Outstanding Points</span>
            <Coins className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-amber-300">{stats.totalPointsOutstanding.toLocaleString()} pts</div>
          <div className="mt-1 text-[11px] text-slate-500">Worth {formatNaira(stats.outstandingLiabilityNaira)}</div>
        </div>
        <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624]/80 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Redeemed Lifetime</span>
            <TrendingUp className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-emerald-300">{stats.totalPointsRedeemed.toLocaleString()} pts</div>
          <div className="mt-1 text-[11px] text-slate-500">
            Value redeemed: {formatNaira(stats.totalPointsRedeemed * Number(program.nairaPerPoint || 0))}
          </div>
        </div>
        <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624]/80 p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Effective Reward Yield</span>
            <Award className="h-4 w-4 text-indigo-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-white">{effectiveCashbackPct.toFixed(1)}%</div>
          <div className="mt-1 text-[11px] text-slate-500">
            {program.earnPointsPerUnit} pts / {formatNaira(program.earnCurrencyUnit)} • 1 pt = {formatNaira(program.nairaPerPoint)}
          </div>
        </div>
      </div>

      {/* Rules Config + Simulator Grid */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <form
          onSubmit={handleSaveProgram}
          className="xl:col-span-7 space-y-5 rounded-2xl border border-white/[0.07] bg-[#0c1624]/80 p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-4">
            <div>
              <h2 className="text-sm font-bold text-white">Manager Rules &amp; Naira Conversion</h2>
              <p className="text-[11px] text-slate-400">
                Applies immediately across Spa POS checkout and Online Customer Portal.
              </p>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-white/[0.11] bg-[#08111e] px-3 py-2 text-xs font-semibold text-white">
              <input
                type="checkbox"
                checked={program.isEnabled}
                onChange={(e) => setProgram((p) => ({ ...p, isEnabled: e.target.checked }))}
                className="h-4 w-4 rounded accent-teal-500"
              />
              Enable Points Program
            </label>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-300">Customer-Facing Program Name</label>
              <input
                type="text"
                required
                value={program.programName}
                onChange={(e) => setProgram((p) => ({ ...p, programName: e.target.value }))}
                placeholder="e.g. Aura Serenity Rewards"
                className="mt-1 w-full rounded-xl border border-white/[0.07] bg-[#08111e] px-3 py-2 text-xs text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-300">Spend Unit (₦)</label>
              <input
                type="number"
                min={1}
                step="1"
                required
                value={program.earnCurrencyUnit}
                onChange={(e) => setProgram((p) => ({ ...p, earnCurrencyUnit: Math.max(1, Number(e.target.value)) }))}
                className="mt-1 w-full rounded-xl border border-white/[0.07] bg-[#08111e] px-3 py-2 text-xs text-white"
              />
              <span className="mt-1 block text-[10px] text-slate-500">Customer earns points per this Naira spent</span>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-300">Points Earned per Unit</label>
              <input
                type="number"
                min={0.1}
                step="0.1"
                required
                value={program.earnPointsPerUnit}
                onChange={(e) => setProgram((p) => ({ ...p, earnPointsPerUnit: Math.max(0.1, Number(e.target.value)) }))}
                className="mt-1 w-full rounded-xl border border-white/[0.07] bg-[#08111e] px-3 py-2 text-xs text-white"
              />
              <span className="mt-1 block text-[10px] text-slate-500">Multiplied by Bronze/Silver/Gold/Platinum tier</span>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-amber-300">Point Conversion Rate (1 pt = ₦)</label>
              <input
                type="number"
                min={0.5}
                step="0.5"
                required
                value={program.nairaPerPoint}
                onChange={(e) => setProgram((p) => ({ ...p, nairaPerPoint: Math.max(0.5, Number(e.target.value)) }))}
                className="mt-1 w-full rounded-xl border border-amber-500/35 bg-[#08111e] px-3 py-2 text-xs font-bold text-amber-200"
              />
              <span className="mt-1 block text-[10px] text-slate-500">Used when redeeming points against bills</span>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-300">Minimum Points to Redeem</label>
              <input
                type="number"
                min={0}
                step={1}
                value={program.minRedeemPoints}
                onChange={(e) => setProgram((p) => ({ ...p, minRedeemPoints: Math.max(0, Number(e.target.value)) }))}
                className="mt-1 w-full rounded-xl border border-white/[0.07] bg-[#08111e] px-3 py-2 text-xs text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-300">Max Bill Coverage by Points (%)</label>
              <input
                type="number"
                min={1}
                max={100}
                value={program.maxRedeemPercentOfBill}
                onChange={(e) =>
                  setProgram((p) => ({ ...p, maxRedeemPercentOfBill: Math.min(100, Math.max(1, Number(e.target.value))) }))
                }
                className="mt-1 w-full rounded-xl border border-white/[0.07] bg-[#08111e] px-3 py-2 text-xs text-white"
              />
              <span className="mt-1 block text-[10px] text-slate-500">100% lets points pay bills down to ₦0</span>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-300">First-Visit Welcome Bonus (pts)</label>
              <input
                type="number"
                min={0}
                step={1}
                value={program.welcomeBonusPoints}
                onChange={(e) => setProgram((p) => ({ ...p, welcomeBonusPoints: Math.max(0, Number(e.target.value)) }))}
                className="mt-1 w-full rounded-xl border border-white/[0.07] bg-[#08111e] px-3 py-2 text-xs text-white"
              />
            </div>
          </div>

          {/* Eligible Revenue Sources */}
          <div className="space-y-2 rounded-xl border border-white/[0.07] bg-[#08111e]/80 p-3.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Categories That Earn Points
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
              {(
                [
                  { key: 'earnOnServices', label: 'Treatments' },
                  { key: 'earnOnRetail', label: 'Retail Products' },
                  { key: 'earnOnPackages', label: 'Packages' },
                  { key: 'earnOnMemberships', label: 'Memberships' },
                ] as const
              ).map((opt) => (
                <label key={opt.key} className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-white/[0.07] bg-[#0c1624] px-2.5 py-2 text-slate-200">
                  <input
                    type="checkbox"
                    checked={program[opt.key]}
                    onChange={(e) => setProgram((p) => ({ ...p, [opt.key]: e.target.checked }))}
                    className="h-3.5 w-3.5 accent-teal-500"
                  />
                  {opt.label}
                </label>
              ))}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-teal-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-teal-400 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Saving Rules…' : 'Save Loyalty Rules'}
            </button>
          </div>
        </form>

        {/* Right: Simulator + VIP Tiers */}
        <div className="xl:col-span-5 space-y-5">
          <div className="rounded-2xl border border-amber-500/25 bg-[#0c1624]/80 p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-amber-400" />
              <h2 className="text-sm font-bold text-white">Live Conversion &amp; Split Simulator</h2>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="text-[11px] text-slate-400">Sample Bill Amount (₦)</label>
                <input
                  type="number"
                  min={0}
                  step={500}
                  value={simBill}
                  onChange={(e) => setSimBill(Math.max(0, Number(e.target.value)))}
                  className="mt-1 w-full rounded-xl border border-white/[0.07] bg-[#08111e] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-400">Customer Wallet (pts)</label>
                <input
                  type="number"
                  min={0}
                  step={50}
                  value={simWallet}
                  onChange={(e) => setSimWallet(Math.max(0, Number(e.target.value)))}
                  className="mt-1 w-full rounded-xl border border-white/[0.07] bg-[#08111e] px-3 py-2 text-white"
                />
              </div>
            </div>
            <div className="space-y-2 rounded-xl border border-white/[0.07] bg-[#08111e] p-3.5 text-xs">
              <div className="flex justify-between text-slate-400">
                <span>Wallet Cash Value</span>
                <span className="font-semibold text-white">{formatNaira(simWallet * program.nairaPerPoint)}</span>
              </div>
              <div className="flex justify-between text-amber-300">
                <span>Points Used for This Bill</span>
                <span className="font-bold">
                  {simPreview.pointsUsed.toLocaleString()} pts (-{formatNaira(simPreview.discountAmount)})
                </span>
              </div>
              <div className="flex justify-between border-t border-white/[0.07] pt-2 text-sm font-bold text-white">
                <span>Customer Pays Cash/Card</span>
                <span className="text-teal-300">{formatNaira(simPreview.remainingPayable)}</span>
              </div>
              <div className="flex justify-between text-[11px] text-slate-400">
                <span>Surplus Left in Wallet</span>
                <span>{(simWallet - simPreview.pointsUsed).toLocaleString()} pts</span>
              </div>
              <div className="flex justify-between text-[11px] text-emerald-300">
                <span>New Points Earned on Remainder</span>
                <span>+{simEarnOnRemainder.toLocaleString()} pts</span>
              </div>
              {simPreview.reason && <div className="text-[11px] text-rose-300">{simPreview.reason}</div>}
            </div>
          </div>

          {/* Automatic VIP Tiers */}
          <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624]/80 p-5 space-y-3">
            <h2 className="text-sm font-bold text-white">Automatic VIP Tiers</h2>
            <p className="text-[11px] text-slate-400">
              Tier upgrades happen automatically as lifetime points grow and stay earned forever.
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              {SPA_LOYALTY_TIERS.map((t) => (
                <div key={t.name} className="rounded-xl border border-white/[0.07] bg-[#08111e] p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold" style={{ color: t.badgeColor }}>
                      {t.name}
                    </span>
                    <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold text-slate-200">
                      {t.multiplier}x earn
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-slate-400">
                    {t.minLifetimePoints === 0 ? 'Starter tier' : `${t.minLifetimePoints.toLocaleString()}+ lifetime pts`}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <LoyaltyRulesCard />

      {/* Customer Leaderboard + Ledger */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="xl:col-span-7 rounded-2xl border border-white/[0.07] bg-[#0c1624]/80 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-white">Customer Points Wallets ({filteredAccounts.length})</h2>
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search customer, phone, tier…"
                className="rounded-xl border border-white/[0.07] bg-[#08111e] py-1.5 pl-9 pr-3 text-xs text-slate-100 placeholder:text-slate-500"
              />
            </div>
          </div>

          {loading && !hasData ? (
            <SpaContentSkeleton variant="table" rows={5} />
          ) : filteredAccounts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/[0.07] py-10 text-center text-xs text-slate-500">
              No customer loyalty balances recorded yet. Points wallets are created automatically on first earn or manual gift.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/[0.07] text-[11px] uppercase tracking-wider text-slate-400">
                    <th className="py-2 pr-3">Customer</th>
                    <th className="py-2 pr-3">Tier</th>
                    <th className="py-2 pr-3 text-right">Balance</th>
                    <th className="py-2 pr-3 text-right">Naira Value</th>
                    <th className="py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {filteredAccounts.map((acc) => {
                    const name = acc.guest ? `${acc.guest.firstName} ${acc.guest.lastName}`.trim() : acc.guestId;
                    return (
                      <tr key={acc.id} className="hover:bg-slate-800/30">
                        <td className="py-2.5 pr-3">
                          <div className="font-semibold text-white">{name}</div>
                          <div className="text-[11px] text-slate-400">{acc.guest?.phone || acc.guest?.email || 'No contact'}</div>
                        </td>
                        <td className="py-2.5 pr-3">
                          <span className="rounded-full border border-white/[0.11] bg-white/[0.06] px-2 py-0.5 text-[10px] font-bold text-amber-300">
                            {acc.tierName}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 text-right font-bold text-white">{acc.pointsBalance.toLocaleString()} pts</td>
                        <td className="py-2.5 pr-3 text-right text-teal-300">
                          {formatNaira(acc.pointsBalance * Number(program.nairaPerPoint || 0))}
                        </td>
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setAdjustForm({
                                guestId: acc.guestId,
                                guestLabel: name,
                                pointsDelta: 100,
                                reason: 'Manual goodwill adjustment',
                              });
                              setAdjustOpen(true);
                            }}
                            className="rounded-lg border border-white/[0.11] px-2.5 py-1 text-[11px] text-slate-200 hover:bg-white/[0.07]"
                          >
                            Adjust
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Ledger */}
        <div className="xl:col-span-5 rounded-2xl border border-white/[0.07] bg-[#0c1624]/80 p-5 space-y-3">
          <h2 className="text-sm font-bold text-white">Recent Points Ledger</h2>
          {transactions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/[0.07] py-10 text-center text-xs text-slate-500">
              No earn or redemption movements yet.
            </div>
          ) : (
            <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
              {transactions.map((t) => {
                const isPlus = t.points >= 0;
                const guestName = t.guest ? `${t.guest.firstName} ${t.guest.lastName}`.trim() : 'Customer';
                return (
                  <div
                    key={t.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-[#08111e] px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-semibold text-white">{guestName}</span>
                        <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-slate-300">{t.type}</span>
                      </div>
                      <div className="truncate text-[11px] text-slate-400">{t.description || t.referenceType}</div>
                    </div>
                    <div className="text-right">
                      <div className={`font-bold ${isPlus ? 'text-emerald-300' : 'text-amber-300'}`}>
                        {isPlus ? '+' : ''}
                        {t.points.toLocaleString()} pts
                      </div>
                      <div className="text-[10px] text-slate-500">Bal: {t.balanceAfter.toLocaleString()}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Adjust / Gift Points Modal */}
      {adjustOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSubmitAdjustment}
            className="w-full max-w-md space-y-4 rounded-2xl border border-white/[0.07] bg-[#08111e] p-5 text-xs"
          >
            <div className="flex items-center justify-between border-b border-white/[0.07] pb-3">
              <div className="flex items-center gap-2 font-bold text-white">
                <CheckCircle2 className="h-4 w-4 text-amber-400" /> Adjust / Gift Loyalty Points
              </div>
              <button type="button" onClick={() => setAdjustOpen(false)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-300">Search Registered Spa Customer</label>
              <input
                type="text"
                value={guestSearch}
                onChange={(e) => setGuestSearch(e.target.value)}
                placeholder="Type customer name, phone or email…"
                className="mt-1 w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-white"
              />
              {adjustForm.guestLabel && (
                <div className="mt-1.5 text-[11px] text-teal-300">
                  Selected: <strong>{adjustForm.guestLabel}</strong>
                </div>
              )}
              {guestOptions.length > 0 && (
                <div className="mt-2 max-h-32 space-y-1 overflow-y-auto rounded-xl border border-white/[0.07] bg-[#0c1624] p-1.5">
                  {guestOptions.slice(0, 8).map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() =>
                        setAdjustForm((f) => ({
                          ...f,
                          guestId: g.id,
                          guestLabel: `${g.firstName} ${g.lastName}${g.phone ? ` (${g.phone})` : ''}`,
                        }))
                      }
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-slate-200 hover:bg-white/[0.07]"
                    >
                      <span>{g.firstName} {g.lastName}</span>
                      <span className="text-[11px] text-slate-400">{g.phone || g.email || ''}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-300">
                Points Delta (positive to gift, negative to deduct)
              </label>
              <input
                type="number"
                required
                value={adjustForm.pointsDelta}
                onChange={(e) => setAdjustForm((f) => ({ ...f, pointsDelta: Number(e.target.value) }))}
                className="mt-1 w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-300">Reason (logged in audit ledger)</label>
              <input
                type="text"
                required
                minLength={2}
                value={adjustForm.reason}
                onChange={(e) => setAdjustForm((f) => ({ ...f, reason: e.target.value }))}
                className="mt-1 w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-white"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAdjustOpen(false)}
                className="rounded-xl border border-white/[0.07] px-3.5 py-2 text-slate-300 hover:bg-[#0c1624]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={adjustSaving || !adjustForm.guestId}
                className="rounded-xl bg-amber-400 px-4 py-2 font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50"
              >
                {adjustSaving ? 'Applying…' : 'Apply Adjustment'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
