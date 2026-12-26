'use client';

import React, { useEffect, useState } from 'react';
import { Bell, CheckCircle2, Loader2, Plus, Save, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  DEFAULT_GUEST_SERVICE_CATALOG,
  GUEST_SERVICE_TYPE_OPTIONS,
  GUEST_SERVICE_UNIT_OPTIONS,
  type GuestServiceCatalogItem,
  type GuestServiceChargeUnit,
  type GuestServiceType,
} from '@/lib/guest-service-catalog';

interface GuestServiceCatalogCardProps {
  propertyId: string;
}

export function GuestServiceCatalogCard({ propertyId }: GuestServiceCatalogCardProps) {
  const [items, setItems] = useState<GuestServiceCatalogItem[]>(DEFAULT_GUEST_SERVICE_CATALOG);
  const [currency, setCurrency] = useState('NGN');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);

  useEffect(() => {
    if (!propertyId) return;
    setLoading(true);
    fetch(`/api/v1/properties/${propertyId}/guest-service-catalog`)
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body?.error?.message || 'Unable to load guest services catalog');
        if (Array.isArray(body?.data?.items)) setItems(body.data.items);
        if (body?.data?.baseCurrency) setCurrency(body.data.baseCurrency);
      })
      .catch((err) => setNotice({ text: err instanceof Error ? err.message : 'Unable to load catalog', error: true }))
      .finally(() => setLoading(false));
  }, [propertyId]);

  const updateItem = (idx: number, patch: Partial<GuestServiceCatalogItem>) => {
    setItems((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  };

  const addItem = () => {
    const id = `svc-${Date.now()}`;
    setItems((prev) => [
      ...prev,
      {
        id,
        name: '',
        type: 'SPECIAL_REQUEST',
        price: 0,
        unit: 'PER_REQUEST',
        taxable: true,
        allowPriceOverride: false,
        active: true,
      },
    ]);
  };

  const removeItem = (idx: number) => {
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSave = async () => {
    const cleaned = items.filter((i) => i.name.trim().length > 0);
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/v1/properties/${propertyId}/guest-service-catalog`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: cleaned }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error?.message || 'Unable to save catalog');
      setItems(cleaned);
      setNotice({ text: 'Extra guest services catalog saved.' });
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : 'Unable to save catalog', error: true });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Bell className="h-5 w-5 text-amber-600" />
            Extra guest services &amp; pricing
          </CardTitle>
          <CardDescription>
            Pre-configured services shown to Front Desk staff on <strong>Wake-Up Calls &amp; Requests</strong> (online and offline). Prices are tax-inclusive and auto-split into Net + VAT + Service Charge.
          </CardDescription>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={addItem} className="shrink-0 gap-1.5">
          <Plus className="h-3.5 w-3.5" /> Add service
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {notice && (
          <div className={`flex items-center gap-2 rounded-lg border p-2.5 text-xs ${notice.error ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {notice.text}
          </div>
        )}
        {loading ? (
          <div className="flex items-center gap-2 py-6 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading guest services…
          </div>
        ) : (
          <>
            <div className="space-y-3">
              {items.length === 0 ? (
                <p className="rounded-xl border border-dashed p-6 text-center text-xs text-muted-foreground">
                  No services configured yet. Click <strong>Add service</strong> to create one.
                </p>
              ) : (
                items.map((item, idx) => (
                  <div
                    key={item.id}
                    className={`rounded-xl border p-3.5 space-y-3 ${item.active ? 'bg-slate-50/60' : 'bg-slate-100/70 opacity-75'}`}
                  >
                    <div className="grid gap-3 sm:grid-cols-12 items-end">
                      <label className="space-y-1 text-xs font-medium text-slate-700 sm:col-span-4">
                        <span>Service name</span>
                        <Input
                          className="h-9 text-xs bg-white"
                          value={item.name}
                          placeholder="e.g., Airport Pickup — Sedan"
                          onChange={(e) => updateItem(idx, { name: e.target.value })}
                        />
                      </label>
                      <label className="space-y-1 text-xs font-medium text-slate-700 sm:col-span-3">
                        <span>Type / Category</span>
                        <select
                          className="h-9 w-full rounded-md border bg-white px-2.5 text-xs"
                          value={item.type}
                          onChange={(e) => updateItem(idx, { type: e.target.value as GuestServiceType })}
                        >
                          {GUEST_SERVICE_TYPE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                          ))}
                        </select>
                      </label>
                      <label className="space-y-1 text-xs font-medium text-slate-700 sm:col-span-2">
                        <span>Price ({currency})</span>
                        <Input
                          type="number"
                          min="0"
                          step="100"
                          className="h-9 text-xs bg-white"
                          value={String(item.price)}
                          onChange={(e) => updateItem(idx, { price: Math.max(0, Number(e.target.value) || 0) })}
                        />
                      </label>
                      <label className="space-y-1 text-xs font-medium text-slate-700 sm:col-span-2">
                        <span>Unit</span>
                        <select
                          className="h-9 w-full rounded-md border bg-white px-2 text-xs"
                          value={item.unit}
                          onChange={(e) => updateItem(idx, { unit: e.target.value as GuestServiceChargeUnit })}
                        >
                          {GUEST_SERVICE_UNIT_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                          ))}
                        </select>
                      </label>
                      <div className="sm:col-span-1 flex justify-end">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => removeItem(idx)}
                          className="h-9 w-9 p-0 text-slate-400 hover:text-rose-600"
                          title="Remove service"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-700">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={item.taxable}
                          onChange={(e) => updateItem(idx, { taxable: e.target.checked })}
                        />
                        Tax-inclusive (Net + VAT + SC)
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={item.allowPriceOverride}
                          onChange={(e) => updateItem(idx, { allowPriceOverride: e.target.checked })}
                        />
                        Allow staff price edit
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={item.active}
                          onChange={(e) => updateItem(idx, { active: e.target.checked })}
                        />
                        Active
                      </label>
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="flex justify-end pt-1">
              <Button size="sm" onClick={() => void handleSave()} disabled={saving} className="gap-1.5">
                <Save className="h-3.5 w-3.5" />
                {saving ? 'Saving…' : 'Save guest services catalog'}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
