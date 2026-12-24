'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Building2, CreditCard, Globe, MapPin, Monitor, Plus, Settings } from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import {
  SPA_SERVICE_HUB_KEYS,
  SPA_SERVICE_HUB_META,
  type SpaServiceHubKey,
} from '@hotel-pms/types';
import { SpaPageHeader } from '@/components/spa/admin/SpaAdminPrimitives';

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
  } | null;
  enabledHubCategories?: SpaServiceHubKey[] | null;
  consultationTranscriptRetentionMonths?: number;
  isActive: boolean;
  posOutlet: { id: string; name: string; type: string; posType: string; desktopTerminalEnabled: boolean } | null;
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
  domainRequests: Array<{ id: string; domain: string; status: string; createdAt: string }>;
};

export default function SpaSettingsPage() {
  const { provider } = useLodgeCoreProvider();
  const [locations, setLocations] = useState<SpaLocationItem[]>([]);
  const [publicSlug, setPublicSlug] = useState<string | null>(null);
  const [customDomain, setCustomDomain] = useState<string | null>(null);
  const [websiteOrigin, setWebsiteOrigin] = useState('https://lodgecore.zubplug.com.ng');
  const [propertyType, setPropertyType] = useState<string | null>(null);
  const [domainInfo, setDomainInfo] = useState<DomainInfo | null>(null);
  const [domainInput, setDomainInput] = useState('');
  const [domainBusy, setDomainBusy] = useState(false);
  const [payInfo, setPayInfo] = useState<{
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
  } | null>(null);
  const [payForm, setPayForm] = useState({
    provider: 'PAYSTACK' as 'PAYSTACK' | 'FLUTTERWAVE',
    publicKey: '',
    secretKey: '',
    webhookSecret: '',
    currency: 'NGN',
  });
  const [payBusy, setPayBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [converting, setConverting] = useState(false);
  const [feeEdits, setFeeEdits] = useState<Record<string, { HOTEL_ROOM: number; HOME_SERVICE: number; OFFICE_SERVICE: number }>>({});
  const [savingFeesId, setSavingFeesId] = useState<string | null>(null);
  const [retentionEdits, setRetentionEdits] = useState<Record<string, number>>({});
  const [savingRetentionId, setSavingRetentionId] = useState<string | null>(null);
  const [hubEdits, setHubEdits] = useState<Record<string, SpaServiceHubKey[] | null>>({});
  const [savingHubId, setSavingHubId] = useState<string | null>(null);

  const [newLoc, setNewLoc] = useState({
    name: '',
    code: '',
    defaultTurnaroundMinutes: 15,
    allowOnlineBooking: false,
  });

  const loadLocations = useCallback(async () => {
    setLoading(true);
    const res = await provider.spa.getSettingsOverview();
    if (res.error) {
      toast.error(res.error);
    } else if (res.data) {
      const json = res.data;
      const locs: SpaLocationItem[] = json.locations ?? [];
      setLocations(locs);
      const initialFeeEdits: Record<string, { HOTEL_ROOM: number; HOME_SERVICE: number; OFFICE_SERVICE: number }> = {};
      const initialRetentionEdits: Record<string, number> = {};
      const initialHubEdits: Record<string, SpaServiceHubKey[] | null> = {};
      for (const loc of locs) {
        initialFeeEdits[loc.id] = {
          HOTEL_ROOM: Number(loc.deliveryFeeConfig?.HOTEL_ROOM ?? 0),
          HOME_SERVICE: Number(loc.deliveryFeeConfig?.HOME_SERVICE ?? 0),
          OFFICE_SERVICE: Number(loc.deliveryFeeConfig?.OFFICE_SERVICE ?? 0),
        };
        initialRetentionEdits[loc.id] = Number(loc.consultationTranscriptRetentionMonths ?? 12);
        initialHubEdits[loc.id] = Array.isArray(loc.enabledHubCategories)
          ? [...loc.enabledHubCategories]
          : null;
      }
      setFeeEdits(initialFeeEdits);
      setRetentionEdits(initialRetentionEdits);
      setHubEdits(initialHubEdits);
      setPublicSlug(json.publicSlug ?? null);
      setCustomDomain(json.customDomain ?? null);
      if (json.websiteOrigin) setWebsiteOrigin(json.websiteOrigin);
      setPropertyType(json.propertyType ?? null);
      if (json.domainInfo) {
        const dJson = json.domainInfo;
        setDomainInfo(dJson);
        setDomainInput(dJson.bookingSite?.customDomain || dJson.domainRequests?.[0]?.domain || '');
      }
      if (json.payInfo) {
        const pJson = json.payInfo;
        setPayInfo(pJson);
        setPayForm((prev) => ({
          ...prev,
          provider: pJson.account?.provider === 'FLUTTERWAVE' ? 'FLUTTERWAVE' : 'PAYSTACK',
          publicKey: pJson.account?.publicKey || '',
          currency: pJson.account?.currency || pJson.defaultCurrency || 'NGN',
          secretKey: '',
          webhookSecret: '',
        }));
      }
    }
    setLoading(false);
  }, [provider]);

  useEffect(() => {
    void loadLocations();
  }, [loadLocations]);

  async function handleCreateLocation(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const res = await provider.spa.mutateSetup('locations', 'POST', {
      ...newLoc,
      defaultTurnaroundMinutes: Number(newLoc.defaultTurnaroundMinutes),
    });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Spa branch provisioned with POS outlet & warehouse');
    setNewLoc({ name: '', code: '', defaultTurnaroundMinutes: 15, allowOnlineBooking: false });
    await loadLocations();
  }

  async function toggleOnlineBooking(loc: SpaLocationItem) {
    const res = await provider.spa.mutateSetup('locations', 'PATCH', {
      id: loc.id,
      allowOnlineBooking: !loc.allowOnlineBooking,
    });
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Location settings updated');
    await loadLocations();
  }

  async function saveLocationDeliveryFees(locId: string) {
    const fees = feeEdits[locId];
    if (!fees) return;
    setSavingFeesId(locId);
    const res = await provider.spa.mutateSetup('locations', 'PATCH', {
      id: locId,
      deliveryFeeConfig: {
        IN_SPA: 0,
        HOTEL_ROOM: Number(fees.HOTEL_ROOM || 0),
        HOME_SERVICE: Number(fees.HOME_SERVICE || 0),
        OFFICE_SERVICE: Number(fees.OFFICE_SERVICE || 0),
      },
    });
    setSavingFeesId(null);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Off-site delivery fees saved');
    await loadLocations();
  }

  async function saveLocationRetention(locId: string) {
    const months = Number(retentionEdits[locId] ?? 12);
    if (!Number.isFinite(months) || months < 0 || months > 120) {
      toast.error('Enter retention between 0 and 120 months');
      return;
    }
    setSavingRetentionId(locId);
    const res = await provider.spa.mutateSetup('locations', 'PATCH', {
      id: locId,
      consultationTranscriptRetentionMonths: Math.round(months),
    });
    setSavingRetentionId(null);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Consultation transcript retention saved');
    await loadLocations();
  }

  function toggleHubCategory(locId: string, key: SpaServiceHubKey) {
    setHubEdits((prev) => {
      const current = prev[locId] ?? [...SPA_SERVICE_HUB_KEYS];
      const next = current.includes(key) ? current.filter((k) => k !== key) : [...current, key];
      return { ...prev, [locId]: next };
    });
  }

  async function saveLocationHubCategories(locId: string, override?: SpaServiceHubKey[] | null) {
    const payload = override !== undefined ? override : (hubEdits[locId] ?? null);
    setSavingHubId(locId);
    const res = await provider.spa.mutateSetup('locations', 'PATCH', {
      id: locId,
      enabledHubCategories: payload,
    });
    setSavingHubId(null);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(
      payload === null
        ? 'Portal set to Auto (shows categories with active items)'
        : 'Customer portal Service Hub categories saved',
    );
    await loadLocations();
  }

  async function handleConvertToHybrid() {
    setConverting(true);
    const res = await provider.spa.mutateSetup('settings/convert-to-hybrid', 'POST', {});
    setConverting(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(
      res.data?.alreadyHotelEnabled
        ? 'Property already supports Hotel + Spa operations'
        : 'Upgraded account to Hybrid Hotel + Spa mode with all Spa history preserved',
    );
    window.location.reload();
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-6">
      <SpaPageHeader
        eyebrow="Branch Configuration & Portal"
        title="Spa Locations & Settings"
        description="Each Spa location owns one unified POS outlet, one dedicated Store Warehouse, delivery fee rules, and its own Customer Portal Service Hub visibility."
      />

      <div className="grid gap-6 lg:grid-cols-[1.25fr_1fr]">
        <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <MapPin className="h-4 w-4 text-rose-300" />
              Configured Locations ({locations.length})
            </h2>
            <a
              href="/spa/qr"
              className="rounded-lg border border-[#d4a853]/30 bg-[#d4a853]/10 px-3 py-1.5 text-xs font-semibold text-[#d4a853] hover:bg-[#d4a853]/20"
            >
              In-Spa QR Menus
            </a>
          </div>

          {loading ? (
            <p className="text-sm text-slate-400 py-6">Loading locations…</p>
          ) : (
            <div className="space-y-3">
              {locations.map((loc) => (
                <div
                  key={loc.id}
                  className="rounded-xl border border-white/[0.06] bg-[#08111e] p-4 space-y-3"
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="min-w-0 break-words font-semibold text-white">{loc.name}</span>
                        <span className="shrink-0 rounded bg-white/[0.06] px-2 py-0.5 text-[10px] font-mono text-slate-300">
                          {loc.code}
                        </span>
                      </div>
                      <p className="mt-1 break-words text-xs text-slate-400">
                        Timezone: {loc.timezone} · Default turnaround: {loc.defaultTurnaroundMinutes} mins
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleOnlineBooking(loc)}
                      className={`shrink-0 self-start rounded-lg border px-2.5 py-1 text-xs font-medium ${
                        loc.allowOnlineBooking
                          ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                          : 'border-white/[0.09] bg-white/[0.04] text-slate-300'
                      }`}
                    >
                      {loc.allowOnlineBooking ? 'Online Booking On' : 'Online Booking Off'}
                    </button>
                  </div>

                  <div className="grid min-w-0 gap-2 border-t border-white/[0.06] pt-2 text-xs sm:grid-cols-2">
                    <div className="flex min-w-0 items-start gap-2 text-slate-300">
                      <Monitor className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-300" />
                      <span className="min-w-0 break-words">
                        Outlet: <strong>{loc.posOutlet?.name || 'Unlinked'}</strong> ({loc.posOutlet?.type || '—'})
                      </span>
                    </div>
                    <div className="flex min-w-0 items-start gap-2 text-slate-300">
                      <Settings className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
                      <span className="min-w-0 break-words">
                        Warehouse: <strong>{loc.warehouse?.name || 'Unlinked'}</strong>
                      </span>
                    </div>
                  </div>
                  <div className="rounded-lg border border-white/[0.07] bg-[#0c1624] p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-200">
                        Default Off-Site Callout Surcharges (₦)
                      </span>
                      <button
                        type="button"
                        disabled={savingFeesId === loc.id}
                        onClick={() => void saveLocationDeliveryFees(loc.id)}
                        className="rounded-lg border border-teal-400/40 bg-teal-500/15 px-2.5 py-1 text-[11px] font-semibold text-teal-200 hover:bg-teal-500/25 disabled:opacity-50"
                      >
                        {savingFeesId === loc.id ? 'Saving…' : 'Save Fees'}
                      </button>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-3 text-xs">
                      <label className="block">
                        <span className="text-[10px] text-slate-400">Hotel Room Service</span>
                        <input
                          type="number"
                          min={0}
                          value={feeEdits[loc.id]?.HOTEL_ROOM ?? 0}
                          onChange={(e) =>
                            setFeeEdits((prev) => ({
                              ...prev,
                              [loc.id]: {
                                ...(prev[loc.id] ?? { HOTEL_ROOM: 0, HOME_SERVICE: 0, OFFICE_SERVICE: 0 }),
                                HOTEL_ROOM: Number(e.target.value),
                              },
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-white/[0.09] bg-[#08111e] px-2.5 py-1.5 text-xs text-white"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[10px] text-slate-400">Home Service</span>
                        <input
                          type="number"
                          min={0}
                          value={feeEdits[loc.id]?.HOME_SERVICE ?? 0}
                          onChange={(e) =>
                            setFeeEdits((prev) => ({
                              ...prev,
                              [loc.id]: {
                                ...(prev[loc.id] ?? { HOTEL_ROOM: 0, HOME_SERVICE: 0, OFFICE_SERVICE: 0 }),
                                HOME_SERVICE: Number(e.target.value),
                              },
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-white/[0.09] bg-[#08111e] px-2.5 py-1.5 text-xs text-white"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[10px] text-slate-400">Office Service</span>
                        <input
                          type="number"
                          min={0}
                          value={feeEdits[loc.id]?.OFFICE_SERVICE ?? 0}
                          onChange={(e) =>
                            setFeeEdits((prev) => ({
                              ...prev,
                              [loc.id]: {
                                ...(prev[loc.id] ?? { HOTEL_ROOM: 0, HOME_SERVICE: 0, OFFICE_SERVICE: 0 }),
                                OFFICE_SERVICE: Number(e.target.value),
                              },
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-white/[0.09] bg-[#08111e] px-2.5 py-1.5 text-xs text-white"
                        />
                      </label>
                    </div>
                  </div>
                  <div className="rounded-lg border border-white/[0.07] bg-[#0c1624] p-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <div className="text-[11px] font-semibold text-slate-200">
                        Consultation Transcript Retention
                      </div>
                      <p className="text-[10px] text-slate-400">
                        Months before ended consultation messages are purged (0 disables auto-purge).
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        type="number"
                        min={0}
                        max={120}
                        value={retentionEdits[loc.id] ?? 12}
                        onChange={(e) =>
                          setRetentionEdits((prev) => ({
                            ...prev,
                            [loc.id]: Number(e.target.value),
                          }))
                        }
                        className="w-20 rounded-lg border border-white/[0.09] bg-[#08111e] px-2.5 py-1.5 text-xs text-white text-center"
                      />
                      <span className="text-[11px] text-slate-400">mo</span>
                      <button
                        type="button"
                        disabled={savingRetentionId === loc.id}
                        onClick={() => void saveLocationRetention(loc.id)}
                        className="rounded-lg border border-amber-400/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
                      >
                        {savingRetentionId === loc.id ? 'Saving…' : 'Save'}
                      </button>
                    </div>
                  </div>
                  {(() => {
                    const currentHub = hubEdits[loc.id];
                    const isAuto = currentHub === null || currentHub === undefined;
                    const activeKeys = new Set<SpaServiceHubKey>(
                      isAuto ? SPA_SERVICE_HUB_KEYS : currentHub,
                    );
                    return (
                      <div className="rounded-lg border border-white/[0.07] bg-[#0c1624] p-3 space-y-2.5">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="text-[11px] font-semibold text-slate-200">
                              Customer Portal Service Hub Categories
                            </div>
                            <p className="text-[10px] text-slate-400 mt-0.5">
                              {isAuto
                                ? 'Auto mode: customers only see categories with active services, products, or packages at this branch.'
                                : 'Custom mode: customers only see the exact categories checked below.'}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {!isAuto && (
                              <button
                                type="button"
                                disabled={savingHubId === loc.id}
                                onClick={() => void saveLocationHubCategories(loc.id, null)}
                                className="rounded-lg border border-white/[0.12] bg-white/[0.04] px-2 py-1 text-[10px] font-medium text-slate-300 hover:bg-white/[0.08] disabled:opacity-50"
                              >
                                Reset to Auto
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={savingHubId === loc.id}
                              onClick={() =>
                                void saveLocationHubCategories(
                                  loc.id,
                                  isAuto ? [...SPA_SERVICE_HUB_KEYS] : currentHub,
                                )
                              }
                              className="rounded-lg border border-rose-400/40 bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
                            >
                              {savingHubId === loc.id
                                ? 'Saving…'
                                : isAuto
                                  ? 'Customize'
                                  : 'Save'}
                            </button>
                          </div>
                        </div>
                        <div className="grid gap-1.5 sm:grid-cols-2">
                          {SPA_SERVICE_HUB_KEYS.map((key) => {
                            const meta = SPA_SERVICE_HUB_META[key];
                            const checked = activeKeys.has(key);
                            return (
                              <label
                                key={key}
                                className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 text-xs transition cursor-pointer ${
                                  checked
                                    ? 'border-rose-400/35 bg-rose-500/10 text-white'
                                    : 'border-white/[0.06] bg-[#08111e] text-slate-400 hover:border-white/[0.12]'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleHubCategory(loc.id, key)}
                                  className="mt-0.5 h-3.5 w-3.5 accent-rose-400"
                                />
                                <span className="min-w-0">
                                  <span className="block font-medium leading-tight">{meta.label}</span>
                                  <span className="block text-[10px] text-slate-400 leading-snug">
                                    {meta.description}
                                  </span>
                                </span>
                              </label>
                            );
                          })}
                        </div>
                        <p className="text-[10px] text-slate-500">
                          My Bookings and Support are always visible so guests can manage visits and contact reception.
                        </p>
                      </div>
                    );
                  })()}
                  {loc.allowOnlineBooking && publicSlug && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                        <span className="truncate font-mono">
                          {websiteOrigin}/spa-book/{publicSlug}?location={loc.code}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const url = `${websiteOrigin}/spa-book/${publicSlug}?location=${encodeURIComponent(loc.code)}`;
                            void navigator.clipboard?.writeText(url);
                            toast.success('Copied full public booking URL');
                          }}
                          className="shrink-0 rounded bg-emerald-500/20 px-2 py-0.5 font-semibold text-emerald-100 hover:bg-emerald-500/30"
                        >
                          Copy URL
                        </button>
                      </div>
                      {customDomain && (
                        <div className="flex items-center justify-between gap-2 rounded-lg border border-cyan-500/25 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-200">
                          <span className="truncate font-mono">
                            https://{customDomain}
                            {propertyType === 'STANDALONE_SPA' ? '' : '/spa'}?location={loc.code}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              const url = `https://${customDomain}${propertyType === 'STANDALONE_SPA' ? '' : '/spa'}?location=${encodeURIComponent(loc.code)}`;
                              void navigator.clipboard?.writeText(url);
                              toast.success('Copied custom domain booking URL');
                            }}
                            className="shrink-0 rounded bg-cyan-500/20 px-2 py-0.5 font-semibold text-cyan-100 hover:bg-cyan-500/30"
                          >
                            Copy Custom URL
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <form
          onSubmit={handleCreateLocation}
          className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5 space-y-4 self-start"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Plus className="h-4 w-4 text-rose-300" />
            Add Spa Branch / Location
          </div>
          <p className="text-xs text-slate-400">
            Business &amp; Enterprise plans support multiple Spa branches with separate POS outlets and stores.
          </p>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Branch Name</label>
            <input
              required
              value={newLoc.name}
              onChange={(e) => setNewLoc({ ...newLoc, name: e.target.value })}
              placeholder="Victoria Island Flagship Spa"
              className="w-full rounded-xl border border-white/[0.09] bg-[#08111e] px-3 py-2 text-sm text-white"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Code</label>
              <input
                required
                value={newLoc.code}
                onChange={(e) => setNewLoc({ ...newLoc, code: e.target.value })}
                placeholder="SPA-VI"
                className="w-full rounded-xl border border-white/[0.09] bg-[#08111e] px-3 py-2 text-sm font-mono text-white uppercase"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Turnaround (min)</label>
              <input
                type="number"
                min={0}
                max={120}
                value={newLoc.defaultTurnaroundMinutes}
                onChange={(e) => setNewLoc({ ...newLoc, defaultTurnaroundMinutes: Number(e.target.value) })}
                className="w-full rounded-xl border border-white/[0.09] bg-[#08111e] px-3 py-2 text-sm text-white"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-4 py-2.5 text-sm font-semibold text-[#15080d] hover:brightness-105 disabled:opacity-50"
          >
            {saving ? 'Provisioning…' : 'Create Spa Location'}
          </button>
        </form>
      </div>

      {/* Custom Domain & Branded Booking URL */}
      <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Globe className="h-4 w-4 text-cyan-300" />
              Branded Custom Domain for Online Booking &amp; Storefront
            </div>
            <p className="text-xs text-slate-400 mt-1">
              {propertyType === 'STANDALONE_SPA'
                ? 'Point your own domain (e.g. book.yourspa.com) directly to your Spa booking, packages, and online storefront.'
                : 'Point your property custom domain (e.g. book.yourhotel.com) so /spa serves your hotel Spa booking and storefront.'}
            </p>
          </div>
          <span
            className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
              domainInfo?.hasCustomDomainAddon
                ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                : 'border-amber-400/30 bg-amber-500/10 text-amber-200'
            }`}
          >
            {domainInfo?.hasCustomDomainAddon ? 'Custom Domain Add-on Active' : 'Requires ADDON_CUSTOM_DOMAIN'}
          </span>
        </div>

        <div className="grid gap-3 md:grid-cols-[1fr_auto_auto_auto] items-center">
          <input
            type="text"
            value={domainInput}
            onChange={(e) => setDomainInput(e.target.value.trim().toLowerCase())}
            placeholder="book.yourspa.com"
            className="w-full rounded-xl border border-white/[0.09] bg-[#08111e] px-3 py-2 text-sm font-mono text-white"
          />
          <button
            type="button"
            disabled={domainBusy || !domainInput}
            onClick={async () => {
              setDomainBusy(true);
              const res = await provider.spa.mutateSetup('domain', 'POST', {
                action: 'REQUEST_DOMAIN',
                domain: domainInput,
              });
              setDomainBusy(false);
              if (res.error) {
                toast.error(res.error);
                return;
              }
              toast.success('Custom domain requested. Complete add-on activation in Portal Billing, then click Save Domain.');
              await loadLocations();
            }}
            className="rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.08] disabled:opacity-50"
          >
            1. Request Domain
          </button>
          <button
            type="button"
            disabled={domainBusy || !domainInput}
            onClick={async () => {
              setDomainBusy(true);
              const res = await provider.spa.mutateSetup('domain', 'POST', {
                action: 'SAVE_DOMAIN',
                customDomain: domainInput,
              });
              setDomainBusy(false);
              if (res.error) {
                toast.error(res.error);
                return;
              }
              toast.success('Domain saved. Add the TXT record shown below, then click Verify DNS.');
              await loadLocations();
            }}
            className="rounded-xl border border-cyan-400/35 bg-cyan-500/15 px-3.5 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50"
          >
            2. Save Domain
          </button>
          <button
            type="button"
            disabled={domainBusy || !domainInfo?.bookingSite?.customDomain}
            onClick={async () => {
              setDomainBusy(true);
              const res = await provider.spa.mutateSetup('domain', 'POST', { action: 'VERIFY_DNS' });
              setDomainBusy(false);
              if (res.error) {
                toast.error(res.error);
                return;
              }
              toast.success(`Verified ${res.data?.bookingSite?.customDomain} (${res.data?.bookingSite?.domainStatus})`);
              await loadLocations();
            }}
            className="rounded-xl bg-cyan-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
          >
            3. Verify DNS
          </button>
        </div>

        {domainInfo?.bookingSite?.verificationToken && (
          <div className="rounded-xl border border-white/[0.07] bg-[#08111e] p-3 text-xs text-slate-300 space-y-1">
            <div>
              Status: <strong className="text-cyan-300">{domainInfo.bookingSite.domainStatus || 'PENDING'}</strong>
              {domainInfo.bookingSite.verifiedAt ? ` • Verified ${new Date(domainInfo.bookingSite.verifiedAt).toLocaleString()}` : ''}
            </div>
            <div>
              DNS TXT Record on <code className="text-white">{domainInfo.bookingSite.customDomain}</code>:{' '}
              <code className="rounded bg-white/10 px-1.5 py-0.5 text-emerald-300">{domainInfo.bookingSite.verificationToken}</code>
            </div>
            <div className="text-[11px] text-slate-400">
              Also point your subdomain CNAME record to <code className="text-slate-200">cname.vercel-dns.com</code> (or your LodgeCore custom domain target).
            </div>
          </div>
        )}
      </div>

      {/* Online Payment Gateway (Paystack / Flutterwave) & Webhook URL */}
      <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <CreditCard className="h-4 w-4 text-teal-300" />
              Online Payment Gateway (Paystack / Flutterwave)
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Connect your own Paystack or Flutterwave merchant keys so online Spa bookings, packages, memberships, and storefront purchases settle directly to your account.
            </p>
          </div>
          <span
            className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
              payInfo?.account?.hasSecret
                ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                : 'border-white/[0.11] bg-white/[0.06] text-slate-300'
            }`}
          >
            {payInfo?.account?.hasSecret
              ? `Connected: ${payInfo.account.provider} (${payInfo.account.currency})`
              : 'Not Configured'}
          </span>
        </div>

        {/* Webhook URL Display */}
        <div className="rounded-xl border border-teal-500/25 bg-[#08111e] p-3.5 space-y-2 text-xs">
          <div className="font-semibold text-teal-200">
            Webhook URL (paste into your Paystack / Flutterwave Dashboard → Settings → Webhooks)
          </div>
          <div className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.09] bg-[#08111e] px-3 py-2">
            <code className="truncate font-mono text-emerald-300">
              {payInfo?.webhookUrl || `${websiteOrigin}/api/v1/public/payment/webhook`}
            </code>
            <button
              type="button"
              onClick={() => {
                const url = payInfo?.webhookUrl || `${websiteOrigin}/api/v1/public/payment/webhook`;
                void navigator.clipboard?.writeText(url);
                toast.success('Copied Payment Webhook URL');
              }}
              className="shrink-0 rounded bg-teal-500/20 px-2.5 py-1 text-[11px] font-semibold text-teal-200 hover:bg-teal-500/30"
            >
              Copy Webhook URL
            </button>
          </div>
          {payInfo?.customDomainWebhookUrl && (
            <div className="text-[11px] text-slate-400">
              Custom domain webhook equivalent:{' '}
              <code className="text-cyan-300">{payInfo.customDomainWebhookUrl}</code>
            </div>
          )}
        </div>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setPayBusy(true);
            const res = await provider.spa.mutateSetup('payment-account', 'POST', payForm);
            setPayBusy(false);
            if (res.error) {
              toast.error(res.error);
              return;
            }
            toast.success(`${payForm.provider} credentials encrypted & saved`);
            setPayForm((f) => ({ ...f, secretKey: '', webhookSecret: '' }));
            await loadLocations();
          }}
          className="grid gap-3 md:grid-cols-2"
        >
          <div>
            <label className="block text-xs text-slate-400 mb-1">Gateway Provider</label>
            <select
              value={payForm.provider}
              onChange={(e) => setPayForm((f) => ({ ...f, provider: e.target.value as 'PAYSTACK' | 'FLUTTERWAVE' }))}
              className="w-full rounded-xl border border-white/[0.09] bg-[#08111e] px-3 py-2 text-sm text-white"
            >
              <option value="PAYSTACK">Paystack</option>
              <option value="FLUTTERWAVE">Flutterwave</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Settlement Currency</label>
            <input
              value={payForm.currency}
              onChange={(e) => setPayForm((f) => ({ ...f, currency: e.target.value.toUpperCase() }))}
              placeholder="NGN"
              className="w-full rounded-xl border border-white/[0.09] bg-[#08111e] px-3 py-2 text-sm font-mono uppercase text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">
              {payForm.provider === 'PAYSTACK' ? 'Paystack Secret Key (sk_live_… / sk_test_…)' : 'Flutterwave Secret Key (FLWSECK-…)'}
            </label>
            <input
              type="password"
              autoComplete="new-password"
              value={payForm.secretKey}
              onChange={(e) => setPayForm((f) => ({ ...f, secretKey: e.target.value }))}
              placeholder={payInfo?.account?.hasSecret ? 'Leave blank to keep saved secret key' : payForm.provider === 'PAYSTACK' ? 'sk_live_…' : 'FLWSECK-…'}
              className="w-full rounded-xl border border-white/[0.09] bg-[#08111e] px-3 py-2 text-sm font-mono text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">
              {payForm.provider === 'PAYSTACK' ? 'Paystack Public Key (Optional: pk_live_…)' : 'Flutterwave Webhook Secret Hash (verif-hash)'}
            </label>
            {payForm.provider === 'PAYSTACK' ? (
              <input
                type="text"
                value={payForm.publicKey}
                onChange={(e) => setPayForm((f) => ({ ...f, publicKey: e.target.value }))}
                placeholder="pk_live_…"
                className="w-full rounded-xl border border-white/[0.09] bg-[#08111e] px-3 py-2 text-sm font-mono text-white"
              />
            ) : (
              <input
                type="password"
                autoComplete="new-password"
                value={payForm.webhookSecret}
                onChange={(e) => setPayForm((f) => ({ ...f, webhookSecret: e.target.value }))}
                placeholder={payInfo?.account?.hasWebhookSecret ? 'Leave blank to keep saved secret hash' : 'Your Flutterwave webhook secret hash'}
                className="w-full rounded-xl border border-white/[0.09] bg-[#08111e] px-3 py-2 text-sm font-mono text-white"
              />
            )}
          </div>
          <div className="md:col-span-2 flex justify-end">
            <button
              type="submit"
              disabled={payBusy}
              className="rounded-xl bg-teal-500 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-teal-400 disabled:opacity-50"
            >
              {payBusy ? 'Encrypting & Saving…' : `Save ${payForm.provider === 'PAYSTACK' ? 'Paystack' : 'Flutterwave'} Keys`}
            </button>
          </div>
        </form>
      </div>

      {/* Standalone → Hybrid Hotel + Spa Upgrade */}
      <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Building2 className="h-4 w-4 text-emerald-300" />
            Operating Model &amp; Hotel Expansion
            {propertyType && (
              <span className="rounded-full border border-white/[0.09] bg-white/[0.05] px-2.5 py-0.5 text-[10px] font-mono text-slate-300">
                {propertyType}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400 max-w-2xl">
            {propertyType && propertyType !== 'STANDALONE_SPA'
              ? 'This property already operates with Hotel PMS + Spa capabilities enabled (in-house room lookup, guest folio posting, and hybrid walk-in checkout).'
              : 'Running as a Standalone Spa? Expand into a Hybrid Hotel Resort or Destination Spa at any time without losing historical treatments, memberships, or POS sales.'}
          </p>
        </div>
        {propertyType === 'STANDALONE_SPA' ? (
          <button
            type="button"
            disabled={converting}
            onClick={() => void handleConvertToHybrid()}
            className="shrink-0 rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-4 py-2.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50"
          >
            {converting ? 'Upgrading…' : 'Upgrade to Hybrid Hotel + Spa'}
          </button>
        ) : (
          <span className="shrink-0 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300">
            Hotel + Spa Active
          </span>
        )}
      </div>
    </div>
  );
}
