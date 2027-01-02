'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BadgePercent,
  CheckCircle2,
  ClipboardList,
  Crown,
  Gift,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { generateSpaCode } from '@/lib/spa/code-gen';
import { formatNaira } from '@/lib/spa/phase2-types';
import { SpaSelect } from '@/components/spa/admin/SpaSelect';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';

type MembershipsCache = {
  operatingMode: 'STANDALONE' | 'HOTEL_INTEGRATED';
  plans: PlanRow[];
  memberships: MembershipRow[];
  packages: PackageRow[];
  purchases: PackagePurchaseRow[];
  ledger: LedgerRow[];
  services: Array<{ id: string; name: string }>;
  liabilityBalance: number;
};

type TabKey = 'HOLDERS' | 'PACKAGES' | 'PLANS' | 'LEDGER';

type PlanRow = {
  id: string;
  name: string;
  code: string;
  billingCycle: 'MONTHLY' | 'QUARTERLY' | 'ANNUAL' | string;
  price: string | number;
  includedCreditsPerCycle: number;
  discountPercent: string | number;
};

type PackageRow = {
  id: string;
  name: string;
  code: string;
  packageType: 'SESSION_BUNDLE' | 'COUPLES' | 'FAMILY' | 'CORPORATE' | string;
  totalCredits: number;
  validityDays: number;
  price: string | number;
  isShareable?: boolean;
  eligibleService?: { id: string; name: string } | null;
};

type MembershipRow = {
  id: string;
  membershipNumber: string;
  customerName: string;
  customerPhone?: string | null;
  status: string;
  remainingCycleCredits: number;
  totalCycleCredits: number;
  purchasePrice: string | number;
  endDate: string;
  plan?: { id: string; name: string; billingCycle: string; discountPercent?: string | number };
};

type PackagePurchaseRow = {
  id: string;
  packageCode: string;
  customerName: string;
  customerPhone?: string | null;
  status: string;
  totalCredits: number;
  remainingCredits: number;
  purchasePrice: string | number;
  expiresAt?: string | null;
  spaPackage?: { id: string; name: string; packageType: string; isShareable?: boolean };
};

type LedgerRow = {
  id: string;
  entryType: string;
  creditsDelta: number;
  amountDelta: string | number;
  notes?: string | null;
  createdAt: string;
};

export default function SpaMembershipsPage() {
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const [tab, setTab] = useState<TabKey>('HOLDERS');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [operatingMode, setOperatingMode] = useState<'STANDALONE' | 'HOTEL_INTEGRATED'>('STANDALONE');
  const [search, setSearch] = useState('');

  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [memberships, setMemberships] = useState<MembershipRow[]>([]);
  const [packages, setPackages] = useState<PackageRow[]>([]);
  const [purchases, setPurchases] = useState<PackagePurchaseRow[]>([]);
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [services, setServices] = useState<Array<{ id: string; name: string }>>([]);
  const [liabilityBalance, setLiabilityBalance] = useState(0);

  // Modals
  const [createPlanOpen, setCreatePlanOpen] = useState(false);
  const [createPkgOpen, setCreatePkgOpen] = useState(false);
  const [sellTarget, setSellTarget] = useState<{ kind: 'MEMBERSHIP'; item: PlanRow } | { kind: 'PACKAGE'; item: PackageRow } | null>(null);

  const [planForm, setPlanForm] = useState({
    name: '',
    code: '',
    billingCycle: 'MONTHLY',
    price: 45000,
    includedCreditsPerCycle: 2,
    discountPercent: 15,
  });

  const [pkgForm, setPkgForm] = useState({
    name: '',
    code: '',
    packageType: 'SESSION_BUNDLE',
    totalCredits: 5,
    validityDays: 180,
    price: 150000,
    eligibleServiceId: '',
  });

  const [sellForm, setSellForm] = useState({
    customerName: '',
    customerPhone: '',
    paymentMethod: 'CASH',
    folioId: '',
    roomQuery: '',
  });
  const [inHouseGuests, setInHouseGuests] = useState<
    Array<{ reservationId: string; customerName: string; roomNumber: string; folioId?: string | null }>
  >([]);

  const hasData =
    plans.length > 0 ||
    memberships.length > 0 ||
    packages.length > 0 ||
    purchases.length > 0 ||
    ledger.length > 0;
  useSpaPageLoading(loading && !hasData);

  const loadData = useCallback(
    async (silent = false) => {
      const cacheKey = 'spa_memberships';
      const cached = getSpaViewCache<MembershipsCache>(cacheKey);
      if (cached && !silent) {
        setOperatingMode(cached.operatingMode);
        setPlans(cached.plans);
        setMemberships(cached.memberships);
        setPackages(cached.packages);
        setPurchases(cached.purchases);
        setLedger(cached.ledger);
        setServices(cached.services);
        setLiabilityBalance(cached.liabilityBalance);
        setLoading(false);
      } else if (!silent) {
        setLoading(true);
      }
      try {
        const res = await provider.spa.getMemberships();
        if (res.error) {
          if (!silent && !cached) toast.error(res.error);
        } else if (res.data) {
          const nextMode: 'STANDALONE' | 'HOTEL_INTEGRATED' =
            res.data.operatingMode || 'STANDALONE';
          const nextPlans: PlanRow[] = res.data.plans ?? [];
          const nextMemberships: MembershipRow[] = res.data.memberships ?? [];
          const nextPackages: PackageRow[] = res.data.packages ?? [];
          const nextPurchases: PackagePurchaseRow[] = res.data.packagePurchases ?? [];
          const nextLedger: LedgerRow[] = res.data.ledgerEntries ?? [];
          const nextServices: Array<{ id: string; name: string }> = res.data.services ?? [];
          const nextLiability = Number(res.data.deferredLiabilityBalance ?? 0);
          setOperatingMode(nextMode);
          setPlans(nextPlans);
          setMemberships(nextMemberships);
          setPackages(nextPackages);
          setPurchases(nextPurchases);
          setLedger(nextLedger);
          setServices(nextServices);
          setLiabilityBalance(nextLiability);
          setSpaViewCache<MembershipsCache>(cacheKey, {
            operatingMode: nextMode,
            plans: nextPlans,
            memberships: nextMemberships,
            packages: nextPackages,
            purchases: nextPurchases,
            ledger: nextLedger,
            services: nextServices,
            liabilityBalance: nextLiability,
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
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!sellTarget || operatingMode !== 'HOTEL_INTEGRATED') return;
    const h = setTimeout(async () => {
      const res = await provider.spa.searchCustomers(sellForm.roomQuery);
      if (res.data?.inHouseGuests) setInHouseGuests(res.data.inHouseGuests);
    }, 180);
    return () => clearTimeout(h);
  }, [sellTarget, sellForm.roomQuery, operatingMode, provider]);

  async function handleCreatePlan(e: React.FormEvent) {
    e.preventDefault();
    const autoCode = generateSpaCode('VIP', planForm.name, plans.map((p) => p.code));
    setSaving(true);
    const res = await provider.spa.createMembershipAction({
      action: 'CREATE_PLAN',
      name: planForm.name.trim(),
      code: autoCode,
      billingCycle: planForm.billingCycle,
      price: Number(planForm.price),
      includedCreditsPerCycle: Number(planForm.includedCreditsPerCycle),
      discountPercent: Number(planForm.discountPercent),
    });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Membership plan created');
    setCreatePlanOpen(false);
    setPlanForm({ name: '', code: '', billingCycle: 'MONTHLY', price: 45000, includedCreditsPerCycle: 2, discountPercent: 15 });
    await loadData(true);
  }

  async function handleCreatePackage(e: React.FormEvent) {
    e.preventDefault();
    const autoCode = generateSpaCode('PKG', pkgForm.name, packages.map((p) => p.code));
    setSaving(true);
    const res = await provider.spa.createMembershipAction({
      action: 'CREATE_PACKAGE',
      name: pkgForm.name.trim(),
      code: autoCode,
      packageType: pkgForm.packageType,
      totalCredits: Number(pkgForm.totalCredits),
      validityDays: Number(pkgForm.validityDays),
      price: Number(pkgForm.price),
      eligibleServiceId: pkgForm.eligibleServiceId || null,
    });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Spa package template created');
    setCreatePkgOpen(false);
    setPkgForm({ name: '', code: '', packageType: 'SESSION_BUNDLE', totalCredits: 5, validityDays: 180, price: 150000, eligibleServiceId: '' });
    await loadData(true);
  }

  async function handleSellSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!sellTarget) return;
    setSaving(true);
    const payload =
      sellTarget.kind === 'MEMBERSHIP'
        ? {
            action: 'SELL_MEMBERSHIP',
            membershipPlanId: sellTarget.item.id,
            customerName: sellForm.customerName.trim(),
            customerPhone: sellForm.customerPhone.trim() || null,
            paymentMethod: sellForm.paymentMethod,
            folioId: sellForm.paymentMethod === 'ROOM_CHARGE' ? sellForm.folioId || null : null,
          }
        : {
            action: 'SELL_PACKAGE',
            spaPackageId: sellTarget.item.id,
            customerName: sellForm.customerName.trim(),
            customerPhone: sellForm.customerPhone.trim() || null,
            paymentMethod: sellForm.paymentMethod,
            folioId: sellForm.paymentMethod === 'ROOM_CHARGE' ? sellForm.folioId || null : null,
          };

    const res = await provider.spa.createMembershipAction(payload);
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Prepaid sale recorded (deferred liability GL 2350)');
    setSellTarget(null);
    setSellForm({ customerName: '', customerPhone: '', paymentMethod: 'CASH', folioId: '', roomQuery: '' });
    await loadData(true);
  }

  async function handleRedeemOne(sourceType: 'PACKAGE' | 'MEMBERSHIP', sourceId: string, label: string) {
    const res = await provider.spa.redeemCredit({
      sourceType,
      sourceId,
      creditsCount: 1,
      notes: `Session credit redeemed (${label})`,
    });
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('1 credit redeemed — revenue recognized (2350 -> 4150)');
    await loadData(true);
  }

  const filteredPurchases = useMemo(() => {
    const q = search.trim().toLowerCase();
    return purchases.filter(
      (p) =>
        !q ||
        p.customerName.toLowerCase().includes(q) ||
        p.packageCode.toLowerCase().includes(q) ||
        (p.spaPackage?.name || '').toLowerCase().includes(q),
    );
  }, [purchases, search]);

  const filteredMemberships = useMemo(() => {
    const q = search.trim().toLowerCase();
    return memberships.filter(
      (m) =>
        !q ||
        m.customerName.toLowerCase().includes(q) ||
        m.membershipNumber.toLowerCase().includes(q) ||
        (m.plan?.name || '').toLowerCase().includes(q),
    );
  }, [memberships, search]);

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#d894a3]">
            Packages &amp; VIP Credits
          </p>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight text-white sm:text-2xl">
              Memberships, Packages &amp; Prepaid Credits
            </h1>
            {isDesktopMode && (
              <span className="rounded-full border border-teal-400/30 bg-teal-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-teal-300">
                Offline-Ready
              </span>
            )}
          </div>
          <p className="max-w-2xl text-xs leading-relaxed text-slate-400 sm:text-[13px]">
            Sell monthly/annual memberships and 5/10-session, couples, family &amp; corporate bundles with deferred liability accounting (GL 2350 → 4150 on redemption).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCreatePkgOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-teal-500/40 bg-teal-500/15 px-3.5 py-2 text-xs font-semibold text-teal-300 hover:bg-teal-500/25"
          >
            <Plus className="h-4 w-4" /> New Package
          </button>
          <button
            type="button"
            onClick={() => setCreatePlanOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-4 py-2 text-xs font-semibold text-[#15080d] hover:brightness-105"
          >
            <Plus className="h-4 w-4" /> New Membership Plan
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Active Memberships</div>
          <div className="mt-1 text-2xl font-bold text-white">{memberships.filter((m) => m.status === 'ACTIVE').length}</div>
        </div>
        <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Active Package Bundles</div>
          <div className="mt-1 text-2xl font-bold text-teal-300">{purchases.filter((p) => p.status === 'ACTIVE').length}</div>
        </div>
        <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-400">Outstanding Prepaid Credits</div>
          <div className="mt-1 text-2xl font-bold text-amber-300">
            {purchases.reduce((s, p) => s + Number(p.remainingCredits || 0), 0) +
              memberships.reduce((s, m) => s + Number(m.remainingCycleCredits || 0), 0)}
          </div>
        </div>
        <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-indigo-400">Deferred Liability (GL 2350)</div>
          <div className="mt-1 text-2xl font-bold text-indigo-300">{formatNaira(liabilityBalance)}</div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-white/[0.07] pb-3">
        {(
          [
            { key: 'HOLDERS', label: 'Active Subscriptions & Packages', icon: Users },
            { key: 'PACKAGES', label: 'Package Templates', icon: Gift },
            { key: 'PLANS', label: 'Membership Plans', icon: Crown },
            { key: 'LEDGER', label: 'Credit & Liability Ledger', icon: ClipboardList },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                tab === t.key ? 'border border-teal-500/30 bg-teal-500/20 text-teal-300' : 'text-slate-400 hover:bg-[#0c1624] hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4" /> {t.label}
            </button>
          );
        })}
      </div>

      {loading && !hasData ? (
        <SpaContentSkeleton variant="cards" rows={6} />
      ) : tab === 'HOLDERS' ? (
        <div className="space-y-5">
          <div className="relative max-w-md">
            <Search className="absolute left-3.5 top-2.5 h-4 w-4 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search customer, voucher code, or membership #…"
              className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] py-2 pl-10 pr-4 text-xs text-slate-100"
            />
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Active Package Purchases */}
            <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4 space-y-3">
              <h2 className="text-sm font-bold text-white">Prepaid Package Holders ({filteredPurchases.length})</h2>
              {filteredPurchases.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/[0.07] py-8 text-center text-xs text-slate-500">
                  No packages sold yet. Create a package template and click Sell.
                </div>
              ) : (
                filteredPurchases.map((p) => (
                  <div key={p.id} className="rounded-xl border border-white/[0.07] bg-[#08111e] p-3.5 space-y-2">
                    <div className="flex items-start justify-between">
                      <div>
                        <div className="font-semibold text-white">{p.customerName}</div>
                        <div className="text-[11px] text-teal-300">
                          {p.spaPackage?.name || 'Spa Package'} • <span className="font-mono">{p.packageCode}</span>
                        </div>
                      </div>
                      <span className="rounded-full border border-teal-500/30 bg-teal-500/15 px-2.5 py-0.5 text-[11px] font-bold text-teal-300">
                        {p.remainingCredits} / {p.totalCredits} credits
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>
                        Paid {formatNaira(p.purchasePrice)}
                        {p.expiresAt ? ` • Expires ${p.expiresAt.slice(0, 10)}` : ''}
                      </span>
                      {p.status === 'ACTIVE' && p.remainingCredits > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleRedeemOne('PACKAGE', p.id, p.packageCode)}
                          className="inline-flex items-center gap-1 rounded-lg bg-teal-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-teal-400"
                        >
                          <CheckCircle2 className="h-3 w-3" /> Redeem 1 Credit
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Active Memberships */}
            <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4 space-y-3">
              <h2 className="text-sm font-bold text-white">Membership Subscribers ({filteredMemberships.length})</h2>
              {filteredMemberships.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/[0.07] py-8 text-center text-xs text-slate-500">
                  No active members yet. Create a plan and enroll a client.
                </div>
              ) : (
                filteredMemberships.map((m) => (
                  <div key={m.id} className="rounded-xl border border-white/[0.07] bg-[#08111e] p-3.5 space-y-2">
                    <div className="flex items-start justify-between">
                      <div>
                        <div className="font-semibold text-white">{m.customerName}</div>
                        <div className="text-[11px] text-indigo-300">
                          {m.plan?.name || 'Membership'} • <span className="font-mono">{m.membershipNumber}</span>
                        </div>
                      </div>
                      <span className="rounded-full border border-indigo-500/30 bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-bold text-indigo-300">
                        {m.remainingCycleCredits} / {m.totalCycleCredits} credits
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>Valid until {m.endDate.slice(0, 10)}</span>
                      {m.status === 'ACTIVE' && m.remainingCycleCredits > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleRedeemOne('MEMBERSHIP', m.id, m.membershipNumber)}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-500 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-indigo-400"
                        >
                          <CheckCircle2 className="h-3 w-3" /> Redeem 1 Credit
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      ) : tab === 'PACKAGES' ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {packages.length === 0 ? (
            <div className="col-span-full rounded-2xl border border-dashed border-white/[0.07] p-12 text-center text-xs text-slate-400">
              No package templates yet. Click &ldquo;New Package&rdquo; to create 5-session, 10-session, couples, or corporate bundles.
            </div>
          ) : (
            packages.map((pkg) => (
              <div key={pkg.id} className="flex flex-col justify-between rounded-2xl border border-white/[0.07] bg-[#0c1624]/80 p-5">
                <div>
                  <div className="flex items-center justify-between text-[11px] font-semibold uppercase text-teal-400">
                    <span>{pkg.packageType.replace('_', ' ')}</span>
                    <span className="font-mono text-slate-400">{pkg.code}</span>
                  </div>
                  <h3 className="mt-1 text-base font-bold text-white">{pkg.name}</h3>
                  <div className="mt-2 space-y-1 text-xs text-slate-300">
                    <div>{pkg.totalCredits} prepaid treatment credits</div>
                    <div>Valid for {pkg.validityDays} days • {pkg.isShareable ? 'Shareable' : 'Individual'}</div>
                    {pkg.eligibleService && <div className="text-teal-300">Service: {pkg.eligibleService.name}</div>}
                  </div>
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-white/[0.07] pt-3">
                  <span className="text-base font-bold text-white">{formatNaira(pkg.price)}</span>
                  <button
                    type="button"
                    onClick={() => setSellTarget({ kind: 'PACKAGE', item: pkg })}
                    className="rounded-xl bg-teal-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-teal-400"
                  >
                    Sell Package
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      ) : tab === 'PLANS' ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {plans.length === 0 ? (
            <div className="col-span-full rounded-2xl border border-dashed border-white/[0.07] p-12 text-center text-xs text-slate-400">
              No membership plans yet. Click &ldquo;New Membership Plan&rdquo; to configure monthly or annual tiers.
            </div>
          ) : (
            plans.map((pl) => (
              <div key={pl.id} className="flex flex-col justify-between rounded-2xl border border-white/[0.07] bg-[#0c1624]/80 p-5">
                <div>
                  <div className="flex items-center justify-between text-[11px] font-semibold uppercase text-indigo-400">
                    <span>{pl.billingCycle}</span>
                    <span className="font-mono text-slate-400">{pl.code}</span>
                  </div>
                  <h3 className="mt-1 text-base font-bold text-white">{pl.name}</h3>
                  <div className="mt-2 space-y-1 text-xs text-slate-300">
                    <div>{pl.includedCreditsPerCycle} complimentary sessions per cycle</div>
                    <div className="inline-flex items-center gap-1 text-emerald-300">
                      <BadgePercent className="h-3.5 w-3.5" /> {Number(pl.discountPercent)}% retail &amp; extra treatment discount
                    </div>
                  </div>
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-white/[0.07] pt-3">
                  <span className="text-base font-bold text-white">{formatNaira(pl.price)}</span>
                  <button
                    type="button"
                    onClick={() => setSellTarget({ kind: 'MEMBERSHIP', item: pl })}
                    className="rounded-xl bg-indigo-500 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-indigo-400"
                  >
                    Enroll Member
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="w-full min-w-0 overflow-x-auto rounded-2xl border border-white/[0.07] bg-[#0c1624]">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="border-b border-white/[0.07] bg-[#08111e]/75 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Event</th>
                <th className="px-4 py-3">Credits</th>
                <th className="px-4 py-3">Liability Impact (GL 2350)</th>
                <th className="px-4 py-3">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {ledger.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center text-slate-500">
                    No prepaid credit movements yet.
                  </td>
                </tr>
              ) : (
                ledger.map((l) => {
                  const amt = Number(l.amountDelta);
                  return (
                    <tr key={l.id} className="hover:bg-white/[0.03]">
                      <td className="px-4 py-3 text-slate-300">{new Date(l.createdAt).toLocaleString()}</td>
                      <td className="px-4 py-3 font-semibold text-teal-300">{l.entryType}</td>
                      <td className={`px-4 py-3 font-bold ${l.creditsDelta >= 0 ? 'text-emerald-300' : 'text-amber-300'}`}>
                        {l.creditsDelta > 0 ? `+${l.creditsDelta}` : l.creditsDelta}
                      </td>
                      <td className={`px-4 py-3 font-semibold ${amt >= 0 ? 'text-indigo-300' : 'text-teal-300'}`}>
                        {amt >= 0 ? `+${formatNaira(amt)}` : `-${formatNaira(Math.abs(amt))} → Rev 4150`}
                      </td>
                      <td className="px-4 py-3 text-slate-400">{l.notes || '—'}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Create Plan Modal */}
      {createPlanOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-white/[0.07] bg-[#08111e] p-5">
            <div className="flex items-center justify-between border-b border-white/[0.07] pb-3">
              <h2 className="text-sm font-bold text-white">Create Spa Membership Plan</h2>
              <button type="button" onClick={() => setCreatePlanOpen(false)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreatePlan} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label className="text-slate-400">Plan Name *</label>
                    <span className="font-mono text-[10px] text-slate-500">Code auto-generated</span>
                  </div>
                  <input
                    type="text"
                    required
                    value={planForm.name}
                    onChange={(e) => setPlanForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="e.g. Serenity Monthly VIP"
                    className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
                  />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label className="mb-1 block text-slate-400">Billing Cycle</label>
                  <SpaSelect
                    size="sm"
                    value={planForm.billingCycle}
                    searchable={false}
                    onValueChange={(v) => setPlanForm((f) => ({ ...f, billingCycle: v }))}
                    aria-label="Billing cycle"
                    options={[
                      { value: 'MONTHLY', label: 'Monthly' },
                      { value: 'QUARTERLY', label: 'Quarterly' },
                      { value: 'ANNUAL', label: 'Annual' },
                    ]}
                  />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label className="mb-1 block text-slate-400">Price (₦)</label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={planForm.price}
                    onChange={(e) => setPlanForm((f) => ({ ...f, price: Number(e.target.value) }))}
                    className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
                  />
                </div>
                <div className="col-span-2">
                  <label className="mb-1 block text-slate-400">Included Credits</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={planForm.includedCreditsPerCycle}
                    onChange={(e) => setPlanForm((f) => ({ ...f, includedCreditsPerCycle: Number(e.target.value) }))}
                    className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setCreatePlanOpen(false)} className="rounded-xl border border-white/[0.11] px-4 py-2 text-slate-300">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="rounded-xl bg-teal-500 px-4 py-2 font-bold text-slate-950">
                  {saving ? 'Saving…' : 'Create Plan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Package Modal */}
      {createPkgOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-white/[0.07] bg-[#08111e] p-5">
            <div className="flex items-center justify-between border-b border-white/[0.07] pb-3">
              <h2 className="text-sm font-bold text-white">Create Prepaid Spa Package</h2>
              <button type="button" onClick={() => setCreatePkgOpen(false)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreatePackage} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label className="text-slate-400">Package Name *</label>
                    <span className="font-mono text-[10px] text-slate-500">Code auto-generated</span>
                  </div>
                  <input
                    type="text"
                    required
                    value={pkgForm.name}
                    onChange={(e) => setPkgForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="e.g. 5-Session Deep Tissue Bundle"
                    className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
                  />
                </div>
                <div className="col-span-2">
                  <label className="mb-1 block text-slate-400">Bundle Type</label>
                  <SpaSelect
                    size="sm"
                    value={pkgForm.packageType}
                    searchable={false}
                    onValueChange={(v) => setPkgForm((f) => ({ ...f, packageType: v }))}
                    aria-label="Bundle type"
                    options={[
                      { value: 'SESSION_BUNDLE', label: '5/10 Session Bundle' },
                      { value: 'COUPLES', label: 'Couples Package' },
                      { value: 'FAMILY', label: 'Family Package' },
                      { value: 'CORPORATE', label: 'Corporate Wellness' },
                    ]}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Session Credits</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={pkgForm.totalCredits}
                    onChange={(e) => setPkgForm((f) => ({ ...f, totalCredits: Number(e.target.value) }))}
                    className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Validity (Days)</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={pkgForm.validityDays}
                    onChange={(e) => setPkgForm((f) => ({ ...f, validityDays: Number(e.target.value) }))}
                    className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Bundle Price (₦)</label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={pkgForm.price}
                    onChange={(e) => setPkgForm((f) => ({ ...f, price: Number(e.target.value) }))}
                    className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Restricted Treatment</label>
                  <SpaSelect
                    size="sm"
                    value={pkgForm.eligibleServiceId}
                    onValueChange={(v) => setPkgForm((f) => ({ ...f, eligibleServiceId: v }))}
                    placeholder="Any Treatment"
                    searchPlaceholder="Search treatments…"
                    aria-label="Restricted treatment"
                    options={[
                      { value: '', label: 'Any Treatment' },
                      ...services.map((s) => ({ value: s.id, label: s.name })),
                    ]}
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setCreatePkgOpen(false)} className="rounded-xl border border-white/[0.11] px-4 py-2 text-slate-300">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="rounded-xl bg-teal-500 px-4 py-2 font-bold text-slate-950">
                  {saving ? 'Saving…' : 'Create Package'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Sell Membership / Package Modal */}
      {sellTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-white/[0.07] bg-[#08111e] p-5">
            <div className="flex items-center justify-between border-b border-white/[0.07] pb-3">
              <h2 className="text-sm font-bold text-white">
                Sell {sellTarget.kind === 'MEMBERSHIP' ? 'Membership' : 'Package'}: {sellTarget.item.name}
              </h2>
              <button type="button" onClick={() => setSellTarget(null)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSellSubmit} className="mt-4 space-y-3 text-xs">
              <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3 text-indigo-200">
                Amount: <span className="font-bold">{formatNaira(sellTarget.item.price)}</span> • Credited to Deferred Liability (GL 2350) until redeemed.
              </div>
              <input
                type="text"
                required
                placeholder="Customer Full Name *"
                value={sellForm.customerName}
                onChange={(e) => setSellForm((f) => ({ ...f, customerName: e.target.value }))}
                className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
              />
              <input
                type="text"
                placeholder="Phone"
                value={sellForm.customerPhone}
                onChange={(e) => setSellForm((f) => ({ ...f, customerPhone: e.target.value }))}
                className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
              />
              <SpaSelect
                size="sm"
                value={sellForm.paymentMethod}
                searchable={false}
                onValueChange={(v) => setSellForm((f) => ({ ...f, paymentMethod: v }))}
                aria-label="Payment method"
                options={[
                  { value: 'CASH', label: 'Cash' },
                  { value: 'POS', label: 'POS / Card' },
                  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
                  ...(operatingMode === 'HOTEL_INTEGRATED'
                    ? [{ value: 'ROOM_CHARGE', label: 'Hotel Room Charge' }]
                    : []),
                ]}
              />
              {sellForm.paymentMethod === 'ROOM_CHARGE' && operatingMode === 'HOTEL_INTEGRATED' && (
                <div className="space-y-1.5">
                  <input
                    type="text"
                    placeholder="Search checked-in room #…"
                    value={sellForm.roomQuery}
                    onChange={(e) => setSellForm((f) => ({ ...f, roomQuery: e.target.value }))}
                    className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
                  />
                  {inHouseGuests.map((g) => (
                    <button
                      key={g.reservationId}
                      type="button"
                      onClick={() =>
                        setSellForm((f) => ({
                          ...f,
                          customerName: g.customerName,
                          folioId: g.folioId || '',
                          roomQuery: `Room ${g.roomNumber}`,
                        }))
                      }
                      className="flex w-full justify-between rounded-lg border border-white/[0.07] bg-[#0c1624] px-3 py-1.5 text-left"
                    >
                      <span>{g.customerName}</span>
                      <span className="text-indigo-300">Room {g.roomNumber}</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setSellTarget(null)} className="rounded-xl border border-white/[0.11] px-4 py-2 text-slate-300">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="rounded-xl bg-teal-500 px-4 py-2 font-bold text-slate-950">
                  {saving ? 'Recording…' : 'Complete Prepaid Sale'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
