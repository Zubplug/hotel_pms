'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';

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
  allowPause: boolean;
  isActive: boolean;
  category: { id: string; name: string } | null;
  posProduct: { id: string; itemCode: string | null; isActive: boolean } | null;
};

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
    description: '',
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

  async function handleCreateService(e: React.FormEvent) {
    e.preventDefault();
    if (!locationId) return;
    setSaving(true);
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
    });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Treatment added & synced with Spa POS');
    setForm((prev) => ({ ...prev, name: '', code: '', description: '' }));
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
                  className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-white/[0.06] bg-[#08101c] p-4"
                >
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
                    </div>
                    <p className="text-xs text-slate-400 mt-1">
                      {svc.durationMinutes} min (+{svc.bufferMinutes} min turnaround) ·{' '}
                      {svc.requiresRoomType || 'Any room'} · POS SKU:{' '}
                      <span className="font-mono text-slate-300">{svc.posProduct?.itemCode || '—'}</span>
                    </p>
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
