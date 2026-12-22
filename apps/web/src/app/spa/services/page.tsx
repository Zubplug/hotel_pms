'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Sparkles, Users } from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { SpaImageInput } from '@/components/spa/SpaImageInput';
import { SPA_DELIVERY_MODE_LABELS, type SpaDeliveryMode } from '@/lib/spa/phase2-types';

type Category = { id: string; name: string; sortOrder: number; isActive: boolean };
type SpaServiceItem = {
  id: string;
  name: string;
  code: string;
  description: string | null;
  treatmentType: string;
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
  category: { id: string; name: string } | null;
  posProduct: { id: string; itemCode: string | null; isActive: boolean } | null;
};

const DELIVERY_MODE_KEYS: SpaDeliveryMode[] = ['IN_SPA', 'HOTEL_ROOM', 'HOME_SERVICE', 'OFFICE_SERVICE'];

const TREATMENT_TYPES = [
  'MASSAGE',
  'FACIAL',
  'BODY_TREATMENT',
  'SCRUB',
  'AROMATHERAPY',
  'HYDROTHERAPY',
  'OTHER',
] as const;

export default function SpaServicesPage() {
  const { provider } = useLodgeCoreProvider();
  const [locationId, setLocationId] = useState<string>('');
  const [categories, setCategories] = useState<Category[]>([]);
  const [services, setServices] = useState<SpaServiceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [newCategoryName, setNewCategoryName] = useState('');
  const [form, setForm] = useState({
    name: '',
    code: '',
    categoryId: '',
    treatmentType: 'MASSAGE',
    durationMinutes: 60,
    bufferMinutes: 15,
    price: 35000,
    taxRate: 7.5,
    taxTreatment: 'STANDARD',
    requiresRoomType: 'SINGLE',
    imageUrl: '',
    supportedDeliveryModes: ['IN_SPA'] as SpaDeliveryMode[],
    deliverySurcharges: { HOTEL_ROOM: '', HOME_SERVICE: '', OFFICE_SERVICE: '' } as Record<string, string>,
    requiredTherapists: 1,
    description: '',
    isConsultation: false,
    consultationTier: 'STANDARD' as string,
    consultationChannels: ['CHAT'] as string[],
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    const res = await provider.spa.getCatalogAndResources();
    if (res.error) {
      toast.error(res.error);
    } else if (res.data) {
      setLocationId(res.data.defaultLocationId || '');
      setCategories(res.data.categories ?? []);
      setServices(res.data.services ?? []);
    }
    setLoading(false);
  }, [provider]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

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

  function toggleDeliveryMode(mode: SpaDeliveryMode) {
    setForm((prev) => {
      const exists = prev.supportedDeliveryModes.includes(mode);
      const next = exists
        ? prev.supportedDeliveryModes.filter((m) => m !== mode)
        : [...prev.supportedDeliveryModes, mode];
      return { ...prev, supportedDeliveryModes: next.length > 0 ? next : ['IN_SPA'] };
    });
  }

  async function handleCreateService(e: React.FormEvent) {
    e.preventDefault();
    if (!locationId) return;
    setSaving(true);
    const surchargePayload: Record<string, number> = {};
    for (const mode of ['HOTEL_ROOM', 'HOME_SERVICE', 'OFFICE_SERVICE'] as const) {
      const raw = form.deliverySurcharges[mode];
      if (raw !== '' && Number.isFinite(Number(raw)) && Number(raw) >= 0) {
        surchargePayload[mode] = Number(raw);
      }
    }
    const res = await provider.spa.mutateSetup('services', 'POST', {
      kind: 'SERVICE',
      spaLocationId: locationId,
      categoryId: form.categoryId || null,
      name: form.name,
      code: form.code,
      description: form.description || null,
      treatmentType: form.treatmentType,
      durationMinutes: Number(form.durationMinutes),
      bufferMinutes: Number(form.bufferMinutes),
      price: Number(form.price),
      taxRate: Number(form.taxRate),
      taxTreatment: form.taxTreatment,
      requiresRoomType: form.requiresRoomType || null,
      imageUrl: form.imageUrl.trim() || null,
      supportedDeliveryModes: form.supportedDeliveryModes,
      deliverySurcharges: Object.keys(surchargePayload).length > 0 ? surchargePayload : null,
      requiredTherapists: Number(form.requiredTherapists || 1),
      allowPause: true,
      isConsultation: form.isConsultation,
      consultationTier: form.isConsultation ? form.consultationTier : 'STANDARD',
      consultationChannels: form.isConsultation ? form.consultationChannels : [],
    });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Treatment added & synced with Spa POS');
    setForm((prev) => ({ ...prev, name: '', code: '', description: '', imageUrl: '', requiredTherapists: 1 }));
    await loadData();
  }

  async function toggleServiceActive(service: SpaServiceItem) {
    const res = await provider.spa.mutateSetup('services', 'PATCH', {
      id: service.id,
      isActive: !service.isActive,
    });
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(service.isActive ? 'Treatment paused' : 'Treatment activated');
    await loadData();
  }

  return (
    <div className="space-y-6 max-w-6xl">
      <div>
        <h1 className="text-2xl font-bold text-white">Treatments &amp; Service Catalogue</h1>
        <p className="text-sm text-slate-400 mt-1">
          Every treatment automatically syncs a linked POS product so Reception and Spa Cashiers bill from one catalogue.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_1.45fr]">
        <div className="space-y-6">
          <form
            onSubmit={handleCreateService}
            className="rounded-2xl border border-white/[0.08] bg-[#0e192b] p-5 space-y-4"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Plus className="h-4 w-4 text-rose-300" />
              Add Treatment / Service
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Treatment Name</label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="60-Min Deep Tissue Massage"
                  className="w-full rounded-xl border border-white/10 bg-[#08101c] px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Code</label>
                <input
                  required
                  value={form.code}
                  onChange={(e) => setForm({ ...form, code: e.target.value })}
                  placeholder="DEEP-60"
                  className="w-full rounded-xl border border-white/10 bg-[#08101c] px-3 py-2 text-sm font-mono text-white uppercase"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Category</label>
                <select
                  value={form.categoryId}
                  onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
                  className="w-full rounded-xl border border-white/10 bg-[#08101c] px-3 py-2 text-sm text-white"
                >
                  <option value="">Uncategorized</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Treatment Type</label>
                <select
                  value={form.treatmentType}
                  onChange={(e) => setForm({ ...form, treatmentType: e.target.value })}
                  className="w-full rounded-xl border border-white/10 bg-[#08101c] px-3 py-2 text-sm text-white"
                >
                  {TREATMENT_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Duration (min)</label>
                <input
                  type="number"
                  min={5}
                  max={480}
                  value={form.durationMinutes}
                  onChange={(e) => setForm({ ...form, durationMinutes: Number(e.target.value) })}
                  className="w-full rounded-xl border border-white/10 bg-[#08101c] px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Turnaround (min)</label>
                <input
                  type="number"
                  min={0}
                  max={120}
                  value={form.bufferMinutes}
                  onChange={(e) => setForm({ ...form, bufferMinutes: Number(e.target.value) })}
                  className="w-full rounded-xl border border-white/10 bg-[#08101c] px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Price (NGN)</label>
                <input
                  type="number"
                  min={0}
                  value={form.price}
                  onChange={(e) => setForm({ ...form, price: Number(e.target.value) })}
                  className="w-full rounded-xl border border-white/10 bg-[#08101c] px-3 py-2 text-sm text-white"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Required Room Type</label>
                <select
                  value={form.requiresRoomType}
                  onChange={(e) => setForm({ ...form, requiresRoomType: e.target.value })}
                  className="w-full rounded-xl border border-white/10 bg-[#08101c] px-3 py-2 text-sm text-white"
                >
                  <option value="">Any Room</option>
                  <option value="SINGLE">Single Room</option>
                  <option value="COUPLES">Couples Suite</option>
                  <option value="SUITE">VIP Suite</option>
                  <option value="STEAM_SAUNA">Steam / Sauna</option>
                  <option value="HYDRO">Hydrotherapy</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Tax Rate (%)</label>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  max={100}
                  value={form.taxRate}
                  onChange={(e) => setForm({ ...form, taxRate: Number(e.target.value) })}
                  className="w-full rounded-xl border border-white/10 bg-[#08101c] px-3 py-2 text-sm text-white"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Practitioners Required</label>
                <select
                  value={form.requiredTherapists}
                  onChange={(e) => setForm({ ...form, requiredTherapists: Number(e.target.value) })}
                  className="w-full rounded-xl border border-white/10 bg-[#08101c] px-3 py-2 text-sm text-white"
                >
                  <option value={1}>1 Therapist (Standard)</option>
                  <option value={2}>2 Therapists (Four-Hands / Couples)</option>
                  <option value={3}>3 Therapists (VIP / Ritual Trio)</option>
                  <option value={4}>4 Therapists</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Description (optional)</label>
                <input
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Highlights for POS & online menu"
                  className="w-full rounded-xl border border-white/10 bg-[#08101c] px-3 py-2 text-sm text-white"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-sm text-slate-300">
              <input type="checkbox" checked={form.isConsultation} onChange={(e) => setForm({ ...form, isConsultation: e.target.checked })} />
              This is a virtual consultation service
            </label>
            {form.isConsultation && (
              <div>
                <label className="block text-xs text-slate-400 mb-1">Consultation Tier</label>
                <select
                  value={form.consultationTier}
                  onChange={(e) => setForm({ ...form, consultationTier: e.target.value })}
                  className="w-full rounded-xl border border-white/10 bg-[#08101c] px-3 py-2 text-sm text-white"
                >
                  <option value="STANDARD">Standard (one-on-one)</option>
                  <option value="PROFESSIONAL">Professional (one-on-one, premium)</option>
                </select>
              </div>
            )}
            {form.isConsultation && (
              <div>
                <label className="block text-xs text-slate-400 mb-1">Consultation Channels</label>
                <div className="flex gap-3 text-sm text-slate-300">
                  {['CHAT', 'VOICE', 'VIDEO'].map((ch) => (
                    <label key={ch} className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={form.consultationChannels.includes(ch)}
                        onChange={(e) => {
                          setForm((prev) => ({
                            ...prev,
                            consultationChannels: e.target.checked
                              ? [...prev.consultationChannels, ch]
                              : prev.consultationChannels.filter((c) => c !== ch),
                          }));
                        }}
                      />
                      {ch}
                    </label>
                  ))}
                </div>
              </div>
            )}

            <SpaImageInput
              label="Treatment Photo (shown on Spa POS & Online Store)"
              value={form.imageUrl}
              onChange={(url) => setForm((prev) => ({ ...prev, imageUrl: url }))}
            />

            <div className="space-y-2 rounded-xl border border-white/[0.08] bg-[#08101c] p-3">
              <label className="block text-xs font-semibold text-slate-300">
                Delivery Modes &amp; Extra Callout Surcharges (Optional Override)
              </label>
              <div className="grid gap-2 sm:grid-cols-2">
                {DELIVERY_MODE_KEYS.map((mode) => {
                  const enabled = form.supportedDeliveryModes.includes(mode);
                  return (
                    <div key={mode} className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#0e192b] px-2.5 py-1.5 text-xs">
                      <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={enabled}
                          onChange={() => toggleDeliveryMode(mode)}
                          className="accent-rose-500"
                        />
                        <span>{SPA_DELIVERY_MODE_LABELS[mode]}</span>
                      </label>
                      {enabled && mode !== 'IN_SPA' && (
                        <input
                          type="number"
                          min={0}
                          placeholder="Location fee"
                          value={form.deliverySurcharges[mode] ?? ''}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              deliverySurcharges: { ...prev.deliverySurcharges, [mode]: e.target.value },
                            }))
                          }
                          className="w-24 rounded border border-white/10 bg-[#08101c] px-2 py-1 text-[11px] text-white"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <button
              type="submit"
              disabled={saving || !locationId}
              className="w-full rounded-xl bg-rose-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-400 disabled:opacity-50 transition"
            >
              {saving ? 'Saving…' : 'Create Treatment'}
            </button>
          </form>

          <form
            onSubmit={handleAddCategory}
            className="rounded-2xl border border-white/[0.08] bg-[#0e192b] p-5 flex gap-2"
          >
            <input
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              placeholder="New category (e.g. Couples Rituals)"
              className="flex-1 rounded-xl border border-white/10 bg-[#08101c] px-3 py-2 text-sm text-white"
            />
            <button
              type="submit"
              disabled={saving || !newCategoryName.trim()}
              className="rounded-xl border border-white/15 bg-white/[0.06] px-4 py-2 text-xs font-semibold text-white hover:bg-white/[0.12] disabled:opacity-50"
            >
              Add Category
            </button>
          </form>
        </div>

        <div className="rounded-2xl border border-white/[0.08] bg-[#0e192b] p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-rose-300" />
              Active Menu ({services.length})
            </h2>
          </div>

          {loading ? (
            <p className="text-sm text-slate-400 py-8 text-center">Loading services…</p>
          ) : services.length === 0 ? (
            <p className="text-sm text-slate-400 py-8 text-center">
              No treatments added yet. Create your first massage or facial on the left.
            </p>
          ) : (
            <div className="space-y-2.5">
              {services.map((svc) => (
                <div
                  key={svc.id}
                  className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-white/[0.06] bg-[#08101c] p-4"
                >
                  <div className="flex items-start gap-3">
                    {svc.imageUrl ? (
                      <img
                        src={svc.imageUrl}
                        alt={svc.name}
                        className="h-12 w-12 shrink-0 rounded-xl border border-white/10 object-cover"
                      />
                    ) : (
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#0e192b] text-rose-300">
                        <Sparkles className="h-4 w-4" />
                      </div>
                    )}
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-white text-sm">{svc.name}</span>
                        <span className="rounded bg-white/[0.06] px-2 py-0.5 text-[10px] font-mono text-slate-300">
                          {svc.code}
                        </span>
                        {svc.category && (
                          <span className="rounded bg-rose-500/15 px-2 py-0.5 text-[10px] text-rose-200">
                            {svc.category.name}
                          </span>
                        )}
                        {(svc.requiredTherapists ?? 1) > 1 && (
                          <span className="inline-flex items-center gap-1 rounded bg-indigo-500/15 px-2 py-0.5 text-[10px] font-semibold text-indigo-200">
                            <Users className="h-3 w-3" /> {svc.requiredTherapists} Therapists
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400 mt-1">
                        {svc.durationMinutes} min (+{svc.bufferMinutes} min turnaround) ·{' '}
                        {svc.requiresRoomType || 'Any room'} · Modes:{' '}
                        {(svc.supportedDeliveryModes?.length ? svc.supportedDeliveryModes : ['IN_SPA']).join(', ')} · POS SKU:{' '}
                        <span className="font-mono text-slate-300">{svc.posProduct?.itemCode || '—'}</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="text-sm font-bold text-emerald-300">
                      ₦{Number(svc.price).toLocaleString()}
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleServiceActive(svc)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                        svc.isActive
                          ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                          : 'border-slate-600 bg-slate-800 text-slate-400'
                      }`}
                    >
                      {svc.isActive ? 'Active' : 'Paused'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
