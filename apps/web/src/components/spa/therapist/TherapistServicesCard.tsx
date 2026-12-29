'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Briefcase, Check, Loader2, Save, Search } from 'lucide-react';
import { toast } from 'sonner';

type ServiceOption = {
  id: string;
  name: string;
  department: string;
  serviceType: string;
  categoryName: string;
  durationMinutes: number;
  price: number;
};

export function TherapistServicesCard() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [activeDept, setActiveDept] = useState<string>('ALL');

  async function load() {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/spa/therapist/services', { cache: 'no-store' });
      if (!res.ok) return;
      const json = await res.json();
      setServices(json.services ?? []);
      const ids = Array.isArray(json.selectedServiceIds) ? json.selectedServiceIds : [];
      setSelectedIds(ids);
      setSavedIds(ids);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const departments = useMemo(() => {
    const set = new Set<string>();
    for (const s of services) set.add(s.department || 'SPA');
    return ['ALL', ...Array.from(set).sort()];
  }, [services]);

  const grouped = useMemo(() => {
    const q = search.trim().toLowerCase();
    const map = new Map<string, ServiceOption[]>();
    for (const s of services) {
      if (activeDept !== 'ALL' && s.department !== activeDept) continue;
      if (q && !s.name.toLowerCase().includes(q) && !s.categoryName.toLowerCase().includes(q)) {
        continue;
      }
      const key = s.categoryName || s.department || 'Other';
      const arr = map.get(key) ?? [];
      arr.push(s);
      map.set(key, arr);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [services, search, activeDept]);

  const isDirty = useMemo(() => {
    if (selectedIds.length !== savedIds.length) return true;
    const savedSet = new Set(savedIds);
    return selectedIds.some((id) => !savedSet.has(id));
  }, [selectedIds, savedIds]);

  function toggleService(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  function selectAllInGroup(items: ServiceOption[]) {
    const ids = items.map((i) => i.id);
    const allSelected = ids.every((id) => selectedIds.includes(id));
    if (allSelected) {
      const removeSet = new Set(ids);
      setSelectedIds((prev) => prev.filter((id) => !removeSet.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...ids])));
    }
  }

  async function saveServices() {
    setSaving(true);
    try {
      const res = await fetch('/api/v1/spa/therapist/services', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serviceIds: selectedIds }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json.error || 'Could not save your service selection.');
        return;
      }
      const nextIds = Array.isArray(json.selectedServiceIds) ? json.selectedServiceIds : selectedIds;
      setSelectedIds(nextIds);
      setSavedIds(nextIds);
      toast.success(json.message || 'Services updated.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5 text-slate-100">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-white">
            <Briefcase className="h-4 w-4 text-teal-400" />
            Services I Perform ({selectedIds.length} selected)
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Select the exact treatments, nail services, barber cuts, or beauty items you offer. Clients and auto-dispatch will only assign these services to you.
          </p>
        </div>
        <button
          type="button"
          disabled={saving || !isDirty || loading}
          onClick={saveServices}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-teal-500 px-4 text-xs font-bold text-slate-950 transition hover:bg-teal-400 disabled:opacity-45"
        >
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          {saving ? 'Saving…' : 'Save My Services'}
        </button>
      </div>

      {loading ? (
        <p className="text-xs text-slate-400">Loading available services…</p>
      ) : services.length === 0 ? (
        <p className="rounded-xl border border-dashed border-white/10 p-4 text-center text-xs text-slate-400">
          No active services are configured for this branch yet.
        </p>
      ) : (
        <>
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search services (e.g. Fade, Gel, Deep Tissue)…"
                className="h-9 w-full rounded-xl border border-white/10 bg-[#07101c] pl-8 pr-3 text-xs text-white placeholder:text-slate-500 outline-none focus:border-teal-400"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {departments.map((dept) => (
                <button
                  key={dept}
                  type="button"
                  onClick={() => setActiveDept(dept)}
                  className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide transition ${
                    activeDept === dept
                      ? 'border-teal-400 bg-teal-500/20 text-teal-200'
                      : 'border-white/10 bg-white/5 text-slate-400 hover:text-white'
                  }`}
                >
                  {dept.replace(/_/g, ' ')}
                </button>
              ))}
            </div>
          </div>

          <div className="max-h-96 space-y-3 overflow-y-auto pr-1">
            {grouped.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">
                No services match your search.
              </p>
            ) : (
              grouped.map(([groupName, items]) => {
                const allChecked = items.every((i) => selectedIds.includes(i.id));
                const checkedCount = items.filter((i) => selectedIds.includes(i.id)).length;
                return (
                  <div
                    key={groupName}
                    className="space-y-2 rounded-xl border border-white/[0.06] bg-[#08111e] p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wide text-slate-300">
                        {groupName}{' '}
                        <span className="font-normal text-slate-500">
                          ({checkedCount}/{items.length})
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => selectAllInGroup(items)}
                        className="text-[10px] font-semibold text-teal-300 hover:text-teal-200"
                      >
                        {allChecked ? 'Deselect all' : 'Select all'}
                      </button>
                    </div>
                    <div className="grid gap-1.5 sm:grid-cols-2">
                      {items.map((svc) => {
                        const checked = selectedIds.includes(svc.id);
                        return (
                          <button
                            key={svc.id}
                            type="button"
                            onClick={() => toggleService(svc.id)}
                            className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition ${
                              checked
                                ? 'border-teal-400/50 bg-teal-500/15 text-white'
                                : 'border-white/[0.06] bg-[#0c1624] text-slate-300 hover:border-white/20'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="truncate text-xs font-medium">{svc.name}</div>
                              <div className="text-[10px] text-slate-400">
                                {svc.durationMinutes} min · ₦{Number(svc.price).toLocaleString('en-NG')}
                              </div>
                            </div>
                            <span
                              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                checked
                                  ? 'border-teal-400 bg-teal-400 text-slate-950'
                                  : 'border-white/20 bg-transparent'
                              }`}
                            >
                              {checked && <Check className="h-3 w-3 stroke-[3]" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {selectedIds.length === 0 && (
            <p className="rounded-lg border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-100">
              No specific services selected yet — pick the items you specialize in so clients only book you for the right services.
            </p>
          )}
        </>
      )}
    </section>
  );
}
