'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArchiveRestore,
  ArrowRightLeft,
  Barcode,
  Boxes,
  CalendarClock,
  ClipboardList,
  Layers,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { SpaImageInput } from '@/components/spa/SpaImageInput';
import { INVENTORY_UNITS } from '@/lib/inventory/units';
import { formatNaira } from '@/lib/spa/phase2-types';

type StockItemRow = {
  id: string;
  name: string;
  sku?: string | null;
  barcode?: string | null;
  baseUnit: string;
  stockType: string;
  costPrice: string | number;
  quantityOnHand: string | number;
  reorderLevel?: string | number | null;
  trackBatches?: boolean;
  spaRetailProducts?: Array<{ id: string; retailPrice: string | number; brand?: string | null; variantLabel?: string | null; imageUrl?: string | null; posProductId: string; isSellableOnline?: boolean }>;
};

type BatchRow = {
  id: string;
  stockItemId: string;
  batchNumber: string;
  expiryDate?: string | null;
  quantityReceived: string | number;
  quantityRemaining: string | number;
  unitCost: string | number;
  supplierName?: string | null;
  receivedAt: string;
  isExpired?: boolean;
  stockItem?: { id: string; name: string; baseUnit: string; stockType?: string };
};

type RetailProductRow = {
  id: string;
  posProductId: string;
  stockItemId?: string | null;
  brand?: string | null;
  variantLabel?: string | null;
  barcode?: string | null;
  imageUrl?: string | null;
  retailPrice: string | number;
  isSellableOnline?: boolean;
  posProduct?: { id: string; name: string; itemCode?: string | null; price: string | number; imageUrl?: string | null };
  stockItem?: { id: string; name: string; baseUnit: string; quantityOnHand: string | number };
};

type ServiceBomRow = {
  id: string;
  name: string;
  treatmentType?: string;
  price: string | number;
  consumables?: Array<{
    id?: string;
    stockItemId: string;
    quantity: string | number;
    unitOfMeasure: string;
    consumptionType: 'CONSUMABLE' | 'DISPOSABLE' | 'LAUNDRY_ALLOCATION';
    autoDeductOnComplete: boolean;
    stockItem?: { id: string; name: string; baseUnit: string; costPrice: string | number };
  }>;
  productRecommendations?: Array<{
    id?: string;
    posProductId: string;
    reasonNote?: string | null;
    priority?: number;
    posProduct?: { id: string; name: string; price: string | number };
  }>;
};

type StockTxRow = {
  id: string;
  source: string;
  quantity: string | number;
  unitCost: string | number;
  quantityBefore: string | number;
  quantityAfter: string | number;
  totalValue: string | number;
  reference?: string | null;
  notes?: string | null;
  reason?: string | null;
  timestamp: string;
  stockItem?: { id: string; name: string; baseUnit: string };
  stockBatch?: { id: string; batchNumber: string } | null;
};

type AlertRow = {
  id: string;
  type: string;
  message: string;
  stockItem?: { id: string; name: string; quantityOnHand: string | number; baseUnit: string };
};

type TabKey = 'CATALOG' | 'BATCHES' | 'BOM' | 'LEDGER';

function expiryStatus(expiryIso: string | null | undefined, isExpired?: boolean): { label: string; badgeClass: string } {
  if (isExpired) return { label: 'Expired', badgeClass: 'border-rose-500/40 bg-rose-500/15 text-rose-300' };
  if (!expiryIso) return { label: 'No Expiry', badgeClass: 'border-white/[0.11] bg-white/[0.06] text-slate-300' };
  const diffDays = Math.ceil((new Date(expiryIso).getTime() - Date.now()) / (24 * 60 * 60_000));
  if (diffDays <= 0) return { label: 'Expired', badgeClass: 'border-rose-500/40 bg-rose-500/15 text-rose-300' };
  if (diffDays <= 30) return { label: `Expiring (${diffDays}d)`, badgeClass: 'border-amber-500/40 bg-amber-500/15 text-amber-300' };
  return { label: `${expiryIso.slice(0, 10)}`, badgeClass: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' };
}

export default function SpaInventoryPage() {
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const [tab, setTab] = useState<TabKey>('CATALOG');
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'SELLABLE' | 'CONSUMABLE' | 'HOUSEKEEPING'>('ALL');

  const [locationId, setLocationId] = useState('');
  const [locationWarehouseId, setLocationWarehouseId] = useState('');
  const [warehouses, setWarehouses] = useState<Array<{ id: string; name: string; code?: string | null; type?: string; isDefault?: boolean }>>([]);
  const [stockItems, setStockItems] = useState<StockItemRow[]>([]);
  const [retailProducts, setRetailProducts] = useState<RetailProductRow[]>([]);
  const [batches, setBatches] = useState<BatchRow[]>([]);
  const [services, setServices] = useState<ServiceBomRow[]>([]);
  const [transactions, setTransactions] = useState<StockTxRow[]>([]);
  const [alerts, setAlerts] = useState<AlertRow[]>([]);

  // New / Edit Product modal
  const [createOpen, setCreateOpen] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [itemForm, setItemForm] = useState({
    name: '',
    sku: '',
    barcode: '',
    baseUnit: 'BOTTLE',
    stockType: 'SELLABLE',
    costPrice: 4500,
    reorderLevel: 5,
    sellInPos: true,
    isSellableOnline: true,
    retailPrice: 12000,
    brand: '',
    variantLabel: '',
    imageUrl: '',
    initialQuantity: 10,
    initialBatchNumber: '',
    initialExpiryDate: '',
  });

  // Receive batch modal
  const [batchModalItem, setBatchModalItem] = useState<StockItemRow | null>(null);
  const [batchForm, setBatchForm] = useState({
    batchNumber: '',
    expiryDate: '',
    quantity: 10,
    unitCost: 0,
    supplierName: '',
    notes: '',
  });

  // Adjust / Waste modal
  const [adjustTarget, setAdjustTarget] = useState<{ item: StockItemRow; batch?: BatchRow | null } | null>(null);
  const [adjustForm, setAdjustForm] = useState({
    quantityDelta: -1,
    reason: 'WASTE',
    notes: '',
  });

  // Cross-warehouse stock transfer modal
  const [transferTarget, setTransferTarget] = useState<StockItemRow | null>(null);
  const [transferForm, setTransferForm] = useState({
    fromWarehouseId: '',
    toWarehouseId: '',
    quantity: 1,
    notes: '',
  });

  // BOM Editor state
  const [selectedServiceId, setSelectedServiceId] = useState('');
  const [bomConsumables, setBomConsumables] = useState<
    Array<{
      stockItemId: string;
      quantity: number;
      unitOfMeasure: string;
      consumptionType: 'CONSUMABLE' | 'DISPOSABLE' | 'LAUNDRY_ALLOCATION';
      autoDeductOnComplete: boolean;
    }>
  >([]);
  const [bomRecs, setBomRecs] = useState<Array<{ posProductId: string; reasonNote: string }>>([]);

  const loadInventory = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      const res = await provider.spa.getInventory({ spaLocationId: locationId || null });
      if (res.error) {
        toast.error(res.error);
      } else if (res.data) {
        const d = res.data;
        if (d.location?.id && !locationId) setLocationId(d.location.id);
        if (d.location?.warehouseId) setLocationWarehouseId(d.location.warehouseId);
        setWarehouses(d.warehouses ?? []);
        setStockItems(d.stockItems ?? []);
        setRetailProducts(d.retailProducts ?? []);
        setBatches(d.batches ?? []);
        setServices(d.services ?? []);
        setTransactions(d.transactions ?? []);
        setAlerts(d.alerts ?? []);
        if (!selectedServiceId && d.services?.length > 0) {
          setSelectedServiceId(d.services[0].id);
        }
      }
      if (!silent) setLoading(false);
    },
    [provider, locationId, selectedServiceId],
  );

  useEffect(() => {
    void loadInventory();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Sync BOM editor state when selectedServiceId or services change
  useEffect(() => {
    const svc = services.find((s) => s.id === selectedServiceId);
    if (!svc) return;
    setBomConsumables(
      (svc.consumables ?? []).map((c) => ({
        stockItemId: c.stockItemId,
        quantity: Number(c.quantity),
        unitOfMeasure: c.unitOfMeasure,
        consumptionType: c.consumptionType || 'CONSUMABLE',
        autoDeductOnComplete: c.autoDeductOnComplete ?? true,
      })),
    );
    setBomRecs(
      (svc.productRecommendations ?? []).map((r) => ({
        posProductId: r.posProductId,
        reasonNote: r.reasonNote ?? '',
      })),
    );
  }, [selectedServiceId, services]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return stockItems.filter((item) => {
      if (typeFilter !== 'ALL' && item.stockType !== typeFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.barcode || '').toLowerCase().includes(q) ||
        (item.sku || '').toLowerCase().includes(q)
      );
    });
  }, [stockItems, typeFilter, search]);

  const totalValuation = useMemo(
    () => stockItems.reduce((sum, i) => sum + Math.max(0, Number(i.quantityOnHand)) * Number(i.costPrice), 0),
    [stockItems],
  );

  const expiringCount = useMemo(
    () =>
      batches.filter((b) => {
        if (Number(b.quantityRemaining) <= 0) return false;
        const st = expiryStatus(b.expiryDate, b.isExpired);
        return st.label === 'Expired' || st.label.startsWith('Expiring');
      }).length,
    [batches],
  );

  function openCreateItem() {
    setEditingItemId(null);
    setItemForm({
      name: '',
      sku: '',
      barcode: '',
      baseUnit: 'BOTTLE',
      stockType: 'SELLABLE',
      costPrice: 4500,
      reorderLevel: 5,
      sellInPos: true,
      isSellableOnline: true,
      retailPrice: 12000,
      brand: '',
      variantLabel: '',
      imageUrl: '',
      initialQuantity: 10,
      initialBatchNumber: '',
      initialExpiryDate: '',
    });
    setCreateOpen(true);
  }

  function openEditItem(item: StockItemRow) {
    const retail = item.spaRetailProducts?.[0];
    setEditingItemId(item.id);
    setItemForm({
      name: item.name || '',
      sku: item.sku || '',
      barcode: item.barcode || '',
      baseUnit: item.baseUnit || 'UNIT',
      stockType: item.stockType || 'SELLABLE',
      costPrice: Number(item.costPrice ?? 0),
      reorderLevel: item.reorderLevel == null ? 5 : Number(item.reorderLevel),
      sellInPos: Boolean(retail),
      isSellableOnline: Boolean(retail?.isSellableOnline),
      retailPrice: retail ? Number(retail.retailPrice ?? 0) : Number(item.costPrice ?? 0),
      brand: retail?.brand || '',
      variantLabel: retail?.variantLabel || '',
      imageUrl: retail?.imageUrl || '',
      initialQuantity: 0,
      initialBatchNumber: '',
      initialExpiryDate: '',
    });
    setCreateOpen(true);
  }

  async function handleCreateItem(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const res = await provider.spa.upsertInventoryItem({
      spaLocationId: locationId || undefined,
      ...(editingItemId ? { stockItemId: editingItemId } : {}),
      name: itemForm.name.trim(),
      sku: itemForm.sku.trim() || null,
      barcode: itemForm.barcode.trim() || null,
      baseUnit: itemForm.baseUnit,
      stockType: itemForm.stockType,
      costPrice: Number(itemForm.costPrice),
      reorderLevel: Number(itemForm.reorderLevel),
      trackBatches: true,
      sellInPos: itemForm.sellInPos,
      isSellableOnline: itemForm.sellInPos && itemForm.isSellableOnline,
      retailPrice: itemForm.sellInPos ? Number(itemForm.retailPrice) : null,
      brand: itemForm.brand.trim() || null,
      variantLabel: itemForm.variantLabel.trim() || null,
      imageUrl: itemForm.imageUrl.trim() || null,
      initialQuantity: Number(itemForm.initialQuantity || 0),
      initialBatchNumber: itemForm.initialBatchNumber.trim() || null,
      initialExpiryDate: itemForm.initialExpiryDate || null,
    });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(editingItemId ? 'Spa inventory item updated' : 'Spa inventory item saved');
    setCreateOpen(false);
    setEditingItemId(null);
    setItemForm((f) => ({ ...f, name: '', sku: '', barcode: '', imageUrl: '', initialBatchNumber: '', initialExpiryDate: '' }));
    await loadInventory(true);
  }

  async function handleReceiveBatch(e: React.FormEvent) {
    e.preventDefault();
    if (!batchModalItem) return;
    setSaving(true);
    const res = await provider.spa.receiveStockBatch({
      spaLocationId: locationId || undefined,
      stockItemId: batchModalItem.id,
      batchNumber: batchForm.batchNumber.trim(),
      expiryDate: batchForm.expiryDate || null,
      quantity: Number(batchForm.quantity),
      unitCost: Number(batchForm.unitCost),
      supplierName: batchForm.supplierName.trim() || null,
      notes: batchForm.notes.trim() || null,
    });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(`Received batch ${batchForm.batchNumber}`);
    setBatchModalItem(null);
    await loadInventory(true);
  }

  async function handleAdjustStock(e: React.FormEvent) {
    e.preventDefault();
    if (!adjustTarget) return;
    setSaving(true);
    const res = await provider.spa.adjustStock({
      spaLocationId: locationId || undefined,
      stockItemId: adjustTarget.item.id,
      stockBatchId: adjustTarget.batch?.id ?? null,
      quantityDelta: Number(adjustForm.quantityDelta),
      reason: adjustForm.reason,
      notes: adjustForm.notes.trim() || null,
    });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Stock adjustment recorded');
    setAdjustTarget(null);
    await loadInventory(true);
  }

  async function handleSaveBom() {
    if (!selectedServiceId) return;
    setSaving(true);
    const res = await provider.spa.saveServiceBom({
      spaServiceId: selectedServiceId,
      consumables: bomConsumables.filter((c) => c.stockItemId && c.quantity > 0),
      recommendations: bomRecs
        .filter((r) => r.posProductId)
        .map((r, idx) => ({ posProductId: r.posProductId, reasonNote: r.reasonNote, priority: idx })),
    });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Treatment consumables & retail recommendations saved');
    await loadInventory(true);
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#d894a3]">
            Stock &amp; Retail Control
          </p>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight text-white sm:text-2xl">
              Spa Inventory, Retail &amp; Consumables
            </h1>
            {isDesktopMode && (
              <span className="rounded-full border border-teal-400/30 bg-teal-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-teal-300">
                Offline-Ready
              </span>
            )}
          </div>
          <p className="max-w-2xl text-xs leading-relaxed text-slate-400 sm:text-[13px]">
            Manage retail skincare/oils, treatment consumables, batch/expiry FEFO tracking, and post-treatment retail recommendations.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadInventory()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.11] bg-[#0c1624] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/[0.07]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={openCreateItem}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-4 py-2 text-xs font-semibold text-[#15080d] hover:brightness-105"
          >
            <Plus className="h-4 w-4" />
            Add Product / Supply
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Active SKUs</div>
          <div className="mt-1 text-2xl font-bold text-white">{stockItems.length}</div>
          <div className="mt-0.5 text-[11px] text-teal-300">
            {retailProducts.length} linked to Spa POS · {retailProducts.filter((r) => r.isSellableOnline).length} published online
          </div>
        </div>
        <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Stock Valuation</div>
          <div className="mt-1 text-2xl font-bold text-emerald-300">{formatNaira(totalValuation)}</div>
        </div>
        <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-400">Low Stock Alerts</div>
          <div className="mt-1 text-2xl font-bold text-amber-300">{alerts.length}</div>
        </div>
        <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-rose-400">Expiring / Expired Batches</div>
          <div className="mt-1 text-2xl font-bold text-rose-300">{expiringCount}</div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-white/[0.07] pb-3">
        {(
          [
            { key: 'CATALOG', label: 'Retail & Supplies', icon: Boxes },
            { key: 'BATCHES', label: 'Batches & Expiry (FEFO)', icon: CalendarClock },
            { key: 'BOM', label: 'Treatment Consumables & Upsells', icon: Layers },
            { key: 'LEDGER', label: 'Consumption & Stock Ledger', icon: ClipboardList },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                active ? 'bg-teal-500/20 text-teal-300 border border-teal-500/30' : 'text-slate-400 hover:bg-[#0c1624] hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="flex h-64 items-center justify-center rounded-2xl border border-white/[0.07] bg-[#0c1624]/70 text-sm text-slate-400">
          Loading Spa inventory…
        </div>
      ) : tab === 'CATALOG' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-full max-w-sm">
              <Search className="absolute left-3.5 top-2.5 h-4 w-4 text-slate-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search item, SKU, or barcode…"
                className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] py-2 pl-10 pr-4 text-xs text-slate-100"
              />
            </div>

            <div className="flex rounded-xl border border-white/[0.07] bg-[#0c1624] p-1 text-xs">
              {(['ALL', 'SELLABLE', 'CONSUMABLE', 'HOUSEKEEPING'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTypeFilter(t)}
                  className={`rounded-lg px-3 py-1.5 font-medium ${
                    typeFilter === t ? 'bg-teal-500/20 text-teal-300' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {t === 'ALL' ? 'All' : t === 'SELLABLE' ? 'Retail POS' : t === 'CONSUMABLE' ? 'Treatment Oils & Supplies' : 'Towels & Robes'}
                </button>
              ))}
            </div>
          </div>

          <div className="w-full min-w-0 overflow-x-auto rounded-2xl border border-white/[0.07] bg-[#0c1624]">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="border-b border-white/[0.07] bg-[#08111e]/75 text-[11px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-4 py-3">Item &amp; Barcode</th>
                  <th className="px-4 py-3">Classification</th>
                  <th className="px-4 py-3">On Hand</th>
                  <th className="px-4 py-3">Unit Cost / Retail</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {filteredItems.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-12 text-center text-slate-500">
                      No Spa products or supplies yet. Click &ldquo;Add Product / Supply&rdquo; to stock oils, skincare, or disposables.
                    </td>
                  </tr>
                ) : (
                  filteredItems.map((item) => {
                    const qty = Number(item.quantityOnHand);
                    const reorder = item.reorderLevel == null ? null : Number(item.reorderLevel);
                    const isLow = qty <= 0 || (reorder != null && qty <= reorder);
                    const retail = item.spaRetailProducts?.[0];
                    return (
                      <tr key={item.id} className="hover:bg-white/[0.03]">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            {retail?.imageUrl ? (
                              <img
                                src={retail.imageUrl}
                                alt={item.name}
                                className="h-10 w-10 shrink-0 rounded-lg border border-white/[0.11] object-cover"
                              />
                            ) : (
                              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/[0.07] bg-[#0c1624] text-slate-500">
                                <Package className="h-4 w-4" />
                              </div>
                            )}
                            <div>
                              <div className="font-semibold text-white">{item.name}</div>
                              <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-400">
                                {item.sku && <span>SKU: {item.sku}</span>}
                                {item.barcode && (
                                  <span className="inline-flex items-center gap-1">
                                    <Barcode className="h-3 w-3" /> {item.barcode}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span className="rounded-full border border-white/[0.11] bg-white/[0.06] px-2.5 py-0.5 text-[10px] font-semibold text-slate-200">
                            {item.stockType}
                          </span>
                          {retail && (
                            <span className="ml-1.5 rounded-full border border-teal-500/30 bg-teal-500/15 px-2 py-0.5 text-[10px] font-semibold text-teal-300">
                              POS Retail
                            </span>
                          )}
                          {retail?.isSellableOnline && (
                            <span className="ml-1.5 rounded-full border border-indigo-500/30 bg-indigo-500/15 px-2 py-0.5 text-[10px] font-semibold text-indigo-200">
                              Online Store
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`font-bold ${isLow ? 'text-amber-300' : 'text-white'}`}>
                            {qty} {item.baseUnit}
                          </span>
                          {isLow && (
                            <span className="ml-1.5 inline-flex items-center gap-1 text-[10px] font-semibold text-amber-400">
                              <AlertTriangle className="h-3 w-3" /> Reorder
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-300">
                          <div>Cost: {formatNaira(item.costPrice)}</div>
                          {retail && <div className="text-[11px] text-teal-300">Retail: {formatNaira(retail.retailPrice)}</div>}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditItem(item)}
                              className="inline-flex items-center gap-1 rounded-lg border border-teal-500/35 bg-teal-500/10 px-2.5 py-1 text-[11px] font-semibold text-teal-200 hover:bg-teal-500/20"
                            >
                              <Pencil className="h-3 w-3" /> Edit / Online
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setBatchModalItem(item);
                                setBatchForm({
                                  batchNumber: `LOT-${Date.now().toString().slice(-5)}`,
                                  expiryDate: '',
                                  quantity: 10,
                                  unitCost: Number(item.costPrice ?? 0),
                                  supplierName: '',
                                  notes: '',
                                });
                              }}
                              className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
                            >
                              + Receive Batch
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const defaultFrom = locationWarehouseId || warehouses[0]?.id || '';
                                const defaultTo = warehouses.find((w) => w.id !== defaultFrom)?.id || defaultFrom;
                                setTransferTarget(item);
                                setTransferForm({
                                  fromWarehouseId: defaultFrom,
                                  toWarehouseId: defaultTo,
                                  quantity: 1,
                                  notes: '',
                                });
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/20"
                            >
                              <ArrowRightLeft className="h-3 w-3" /> Transfer
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setAdjustTarget({ item, batch: null });
                                setAdjustForm({ quantityDelta: -1, reason: 'WASTE', notes: '' });
                              }}
                              className="rounded-lg border border-white/[0.11] px-2.5 py-1 text-[11px] text-slate-300 hover:bg-white/[0.07]"
                            >
                              Adjust / Waste
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : tab === 'BATCHES' ? (
        <div className="w-full min-w-0 overflow-x-auto rounded-2xl border border-white/[0.07] bg-[#0c1624]">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="border-b border-white/[0.07] bg-[#08111e]/75 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-3">Item</th>
                <th className="px-4 py-3">Batch / Lot #</th>
                <th className="px-4 py-3">Expiry Status</th>
                <th className="px-4 py-3">Remaining</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {batches.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center text-slate-500">
                    No batches recorded yet. Receive stock to track lot numbers &amp; FEFO expiry.
                  </td>
                </tr>
              ) : (
                batches.map((b) => {
                  const st = expiryStatus(b.expiryDate, b.isExpired);
                  const rem = Number(b.quantityRemaining);
                  return (
                    <tr key={b.id} className="hover:bg-white/[0.03]">
                      <td className="px-4 py-3 font-semibold text-white">{b.stockItem?.name || 'Item'}</td>
                      <td className="px-4 py-3 font-mono text-slate-200">{b.batchNumber}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${st.badgeClass}`}>
                          {st.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-200">
                        {rem} / {Number(b.quantityReceived)} {b.stockItem?.baseUnit || ''}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {rem > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              const parentItem = stockItems.find((s) => s.id === b.stockItemId);
                              if (!parentItem) return;
                              setAdjustTarget({ item: parentItem, batch: b });
                              setAdjustForm({
                                quantityDelta: -rem,
                                reason: st.label === 'Expired' ? 'EXPIRY' : 'DAMAGE',
                                notes: `Write-off batch ${b.batchNumber}`,
                              });
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/20"
                          >
                            <ArchiveRestore className="h-3 w-3" /> Write Off
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      ) : tab === 'BOM' ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4 space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-400">Select Treatment Service</div>
            {services.length === 0 ? (
              <div className="py-6 text-xs text-slate-500">Add treatments first under Treatments &amp; Services.</div>
            ) : (
              services.map((svc) => (
                <button
                  key={svc.id}
                  type="button"
                  onClick={() => setSelectedServiceId(svc.id)}
                  className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-xs transition ${
                    selectedServiceId === svc.id
                      ? 'border-teal-500/50 bg-teal-500/15 text-white'
                      : 'border-white/[0.07] bg-[#08111e] text-slate-300 hover:border-white/[0.11]'
                  }`}
                >
                  <div>
                    <div className="font-semibold">{svc.name}</div>
                    <div className="text-[11px] text-slate-400">
                      {(svc.consumables ?? []).length} consumables • {(svc.productRecommendations ?? []).length} upsells
                    </div>
                  </div>
                  <span className="font-semibold text-teal-300">{formatNaira(svc.price)}</span>
                </button>
              ))
            )}
          </div>

          <div className="lg:col-span-2 space-y-5 rounded-2xl border border-white/[0.07] bg-[#0c1624] p-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-white">Consumables BOM (Auto-Deducted on Session Completion)</h2>
                <p className="text-xs text-slate-400">
                  Configure massage oil (e.g. 30 ML), disposable sheets, or reusable laundry towels per treatment.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setBomConsumables((prev) => [
                    ...prev,
                    {
                      stockItemId: stockItems[0]?.id || '',
                      quantity: 30,
                      unitOfMeasure: 'ML',
                      consumptionType: 'CONSUMABLE',
                      autoDeductOnComplete: true,
                    },
                  ])
                }
                className="rounded-xl border border-teal-500/40 bg-teal-500/15 px-3 py-1.5 text-xs font-semibold text-teal-300"
              >
                + Add Consumable
              </button>
            </div>

            <div className="space-y-2">
              {bomConsumables.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/[0.07] py-6 text-center text-xs text-slate-500">
                  No consumables configured for this service yet.
                </div>
              ) : (
                bomConsumables.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-1 gap-2 rounded-xl border border-white/[0.07] bg-[#08111e] p-3 sm:grid-cols-12">
                    <select
                      value={row.stockItemId}
                      onChange={(e) =>
                        setBomConsumables((p) => p.map((r, i) => (i === idx ? { ...r, stockItemId: e.target.value } : r)))
                      }
                      className="sm:col-span-4 rounded-lg border border-white/[0.07] bg-[#0c1624] px-2.5 py-1.5 text-xs text-slate-100"
                    >
                      {stockItems.map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.name} ({it.baseUnit})
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      value={row.quantity}
                      onChange={(e) =>
                        setBomConsumables((p) => p.map((r, i) => (i === idx ? { ...r, quantity: Number(e.target.value) } : r)))
                      }
                      className="sm:col-span-2 rounded-lg border border-white/[0.07] bg-[#0c1624] px-2.5 py-1.5 text-xs text-slate-100"
                    />
                    <select
                      value={row.unitOfMeasure}
                      onChange={(e) =>
                        setBomConsumables((p) => p.map((r, i) => (i === idx ? { ...r, unitOfMeasure: e.target.value } : r)))
                      }
                      className="sm:col-span-2 rounded-lg border border-white/[0.07] bg-[#0c1624] px-2 py-1.5 text-xs text-slate-100"
                    >
                      {INVENTORY_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                    <select
                      value={row.consumptionType}
                      onChange={(e) =>
                        setBomConsumables((p) =>
                          p.map((r, i) => (i === idx ? { ...r, consumptionType: e.target.value as any } : r)),
                        )
                      }
                      className="sm:col-span-3 rounded-lg border border-white/[0.07] bg-[#0c1624] px-2 py-1.5 text-xs text-slate-100"
                    >
                      <option value="CONSUMABLE">Oil / Serum (Deduct)</option>
                      <option value="DISPOSABLE">Disposable (Deduct)</option>
                      <option value="LAUNDRY_ALLOCATION">Reusable Towel (Track Only)</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setBomConsumables((p) => p.filter((_, i) => i !== idx))}
                      className="sm:col-span-1 flex items-center justify-center rounded-lg border border-white/[0.07] text-rose-400 hover:bg-rose-500/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="border-t border-white/[0.07] pt-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="flex items-center gap-1.5 text-sm font-bold text-white">
                    <Sparkles className="h-4 w-4 text-teal-400" />
                    Configurable Retail Product Recommendations
                  </h3>
                  <p className="text-xs text-slate-400">Suggest related retail products to guests after completion.</p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setBomRecs((prev) => [
                      ...prev,
                      { posProductId: retailProducts[0]?.posProductId || '', reasonNote: 'Recommended after treatment' },
                    ])
                  }
                  disabled={retailProducts.length === 0}
                  className="rounded-xl border border-teal-500/40 bg-teal-500/15 px-3 py-1.5 text-xs font-semibold text-teal-300 disabled:opacity-40"
                >
                  + Add Retail Suggestion
                </button>
              </div>

              {bomRecs.map((rec, idx) => (
                <div key={idx} className="grid grid-cols-1 gap-2 rounded-xl border border-white/[0.07] bg-[#08111e] p-3 sm:grid-cols-12">
                  <select
                    value={rec.posProductId}
                    onChange={(e) =>
                      setBomRecs((p) => p.map((r, i) => (i === idx ? { ...r, posProductId: e.target.value } : r)))
                    }
                    className="sm:col-span-5 rounded-lg border border-white/[0.07] bg-[#0c1624] px-2.5 py-1.5 text-xs text-slate-100"
                  >
                    {retailProducts.map((rp) => (
                      <option key={rp.posProductId} value={rp.posProductId}>
                        {rp.posProduct?.name || 'Retail Item'} ({formatNaira(rp.retailPrice)})
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={rec.reasonNote}
                    onChange={(e) =>
                      setBomRecs((p) => p.map((r, i) => (i === idx ? { ...r, reasonNote: e.target.value } : r)))
                    }
                    placeholder="e.g. Muscle recovery balm for home care"
                    className="sm:col-span-6 rounded-lg border border-white/[0.07] bg-[#0c1624] px-2.5 py-1.5 text-xs text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => setBomRecs((p) => p.filter((_, i) => i !== idx))}
                    className="sm:col-span-1 flex items-center justify-center rounded-lg border border-white/[0.07] text-rose-400 hover:bg-rose-500/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={saving || !selectedServiceId}
                onClick={() => void handleSaveBom()}
                className="rounded-xl bg-teal-500 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-teal-400 disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Save Treatment Recipe & Upsells'}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="w-full min-w-0 overflow-x-auto rounded-2xl border border-white/[0.07] bg-[#0c1624]">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="border-b border-white/[0.07] bg-[#08111e]/75 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-3">Date / Time</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Item &amp; Batch</th>
                <th className="px-4 py-3">Change</th>
                <th className="px-4 py-3">Value</th>
                <th className="px-4 py-3">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {transactions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-slate-500">
                    No stock movements logged yet.
                  </td>
                </tr>
              ) : (
                transactions.map((tx) => {
                  const qty = Number(tx.quantity);
                  return (
                    <tr key={tx.id} className="hover:bg-white/[0.03]">
                      <td className="px-4 py-3 text-slate-300">{new Date(tx.timestamp).toLocaleString()}</td>
                      <td className="px-4 py-3">
                        <span className="rounded-full border border-white/[0.11] bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold text-teal-300">
                          {tx.source}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-white">{tx.stockItem?.name || 'Item'}</div>
                        {tx.stockBatch && <div className="text-[11px] text-slate-400">Batch: {tx.stockBatch.batchNumber}</div>}
                      </td>
                      <td className={`px-4 py-3 font-bold ${qty < 0 ? 'text-rose-300' : 'text-emerald-300'}`}>
                        {qty > 0 ? `+${qty}` : qty} {tx.stockItem?.baseUnit || ''}
                      </td>
                      <td className="px-4 py-3 text-slate-300">{formatNaira(tx.totalValue)}</td>
                      <td className="px-4 py-3 text-slate-400">{tx.notes || tx.reference || '—'}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Create / Edit Item Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-white/[0.07] bg-[#08111e] p-5">
            <div className="flex items-center justify-between border-b border-white/[0.07] pb-3">
              <h2 className="text-sm font-bold text-white">
                {editingItemId ? 'Edit Spa Retail Product or Supply' : 'Add Spa Retail Product or Supply'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setCreateOpen(false);
                  setEditingItemId(null);
                }}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateItem} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <label className="mb-1 block text-slate-400">Product / Supply Name *</label>
                  <input
                    type="text"
                    required
                    value={itemForm.name}
                    onChange={(e) => setItemForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="e.g. Aromatherapy Lavender Oil 500ml"
                    className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Classification</label>
                  <select
                    value={itemForm.stockType}
                    onChange={(e) =>
                      setItemForm((f) => ({ ...f, stockType: e.target.value, sellInPos: e.target.value === 'SELLABLE' }))
                    }
                    className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
                  >
                    <option value="SELLABLE">Retail Product (Sellable)</option>
                    <option value="CONSUMABLE">Treatment Consumable (Oils / Disposables)</option>
                    <option value="HOUSEKEEPING">Towels, Robes &amp; Linen</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Base Unit</label>
                  <select
                    value={itemForm.baseUnit}
                    onChange={(e) => setItemForm((f) => ({ ...f, baseUnit: e.target.value }))}
                    className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
                  >
                    {['BOTTLE', 'LITRE', 'ML', 'UNIT', 'JAR', 'PACK', 'PIECE', 'KG', 'GRAM', 'SET'].map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">SKU</label>
                  <input
                    type="text"
                    value={itemForm.sku}
                    onChange={(e) => setItemForm((f) => ({ ...f, sku: e.target.value }))}
                    className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Barcode</label>
                  <input
                    type="text"
                    value={itemForm.barcode}
                    onChange={(e) => setItemForm((f) => ({ ...f, barcode: e.target.value }))}
                    className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Unit Cost (₦)</label>
                  <input
                    type="number"
                    min="0"
                    value={itemForm.costPrice}
                    onChange={(e) => setItemForm((f) => ({ ...f, costPrice: Number(e.target.value) }))}
                    className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Reorder Threshold</label>
                  <input
                    type="number"
                    min="0"
                    value={itemForm.reorderLevel}
                    onChange={(e) => setItemForm((f) => ({ ...f, reorderLevel: Number(e.target.value) }))}
                    className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
                  />
                </div>
                {!editingItemId && (
                  <>
                    <div>
                      <label className="mb-1 block text-slate-400">Opening Stock Qty</label>
                      <input
                        type="number"
                        min="0"
                        value={itemForm.initialQuantity}
                        onChange={(e) => setItemForm((f) => ({ ...f, initialQuantity: Number(e.target.value) }))}
                        className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-slate-400">Opening Expiry Date</label>
                      <input
                        type="date"
                        value={itemForm.initialExpiryDate}
                        onChange={(e) => setItemForm((f) => ({ ...f, initialExpiryDate: e.target.value }))}
                        className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
                      />
                    </div>
                  </>
                )}
                <div className="col-span-2 flex flex-col gap-2 rounded-xl border border-white/[0.07] bg-[#0c1624] p-3">
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-2 font-semibold text-slate-200">
                      <input
                        type="checkbox"
                        checked={itemForm.sellInPos}
                        onChange={(e) => setItemForm((f) => ({ ...f, sellInPos: e.target.checked }))}
                      />
                      List on Spa POS for Retail Sale
                    </label>
                    {itemForm.sellInPos && (
                      <input
                        type="number"
                        min="0"
                        value={itemForm.retailPrice}
                        onChange={(e) => setItemForm((f) => ({ ...f, retailPrice: Number(e.target.value) }))}
                        placeholder="Retail Price"
                        className="w-32 rounded-lg border border-white/[0.11] bg-[#08111e] px-2.5 py-1 text-slate-100"
                      />
                    )}
                  </div>
                  {itemForm.sellInPos && (
                    <div className="space-y-3 pt-1">
                      <label className="flex items-center gap-2 text-xs text-teal-300">
                        <input
                          type="checkbox"
                          checked={itemForm.isSellableOnline}
                          onChange={(e) => setItemForm((f) => ({ ...f, isSellableOnline: e.target.checked }))}
                        />
                        Publish to Online Spa Storefront (customers can buy &amp; pay online)
                      </label>
                      <SpaImageInput
                        label="Retail Product Photo (displayed on Spa POS & Online Store)"
                        value={itemForm.imageUrl}
                        onChange={(url) => setItemForm((f) => ({ ...f, imageUrl: url }))}
                      />
                    </div>
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setCreateOpen(false);
                    setEditingItemId(null);
                  }}
                  className="rounded-xl border border-white/[0.11] px-4 py-2 text-slate-300"
                >
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="rounded-xl bg-teal-500 px-4 py-2 font-bold text-slate-950 hover:bg-teal-400">
                  {saving ? 'Saving…' : 'Save Item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Receive Batch Modal */}
      {batchModalItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-white/[0.07] bg-[#08111e] p-5">
            <div className="flex items-center justify-between border-b border-white/[0.07] pb-3">
              <h2 className="text-sm font-bold text-white">Receive Stock Batch — {batchModalItem.name}</h2>
              <button type="button" onClick={() => setBatchModalItem(null)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleReceiveBatch} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-slate-400">Batch / Lot Number *</label>
                  <input
                    type="text"
                    required
                    value={batchForm.batchNumber}
                    onChange={(e) => setBatchForm((f) => ({ ...f, batchNumber: e.target.value }))}
                    className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Expiry Date</label>
                  <input
                    type="date"
                    value={batchForm.expiryDate}
                    onChange={(e) => setBatchForm((f) => ({ ...f, expiryDate: e.target.value }))}
                    className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Quantity ({batchModalItem.baseUnit}) *</label>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={batchForm.quantity}
                    onChange={(e) => setBatchForm((f) => ({ ...f, quantity: Number(e.target.value) }))}
                    className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Unit Cost (₦)</label>
                  <input
                    type="number"
                    min="0"
                    value={batchForm.unitCost}
                    onChange={(e) => setBatchForm((f) => ({ ...f, unitCost: Number(e.target.value) }))}
                    className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
                  />
                </div>
              </div>
              <input
                type="text"
                placeholder="Supplier name (optional)"
                value={batchForm.supplierName}
                onChange={(e) => setBatchForm((f) => ({ ...f, supplierName: e.target.value }))}
                className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setBatchModalItem(null)} className="rounded-xl border border-white/[0.11] px-4 py-2 text-slate-300">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="rounded-xl bg-teal-500 px-4 py-2 font-bold text-slate-950">
                  {saving ? 'Saving…' : 'Receive Batch'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Adjust / Waste Modal */}
      {adjustTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-white/[0.07] bg-[#08111e] p-5">
            <div className="flex items-center justify-between border-b border-white/[0.07] pb-3">
              <h2 className="text-sm font-bold text-white">Adjust / Wastage — {adjustTarget.item.name}</h2>
              <button type="button" onClick={() => setAdjustTarget(null)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleAdjustStock} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-slate-400">Quantity Change (+/-)</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={adjustForm.quantityDelta}
                    onChange={(e) => setAdjustForm((f) => ({ ...f, quantityDelta: Number(e.target.value) }))}
                    className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Reason</label>
                  <select
                    value={adjustForm.reason}
                    onChange={(e) => setAdjustForm((f) => ({ ...f, reason: e.target.value }))}
                    className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
                  >
                    <option value="WASTE">Wastage / Spillage</option>
                    <option value="DAMAGE">Damaged Bottle / Item</option>
                    <option value="EXPIRY">Expired Write-Off</option>
                    <option value="MISCOUNT">Stocktake Variance</option>
                    <option value="OTHER">Other Adjustment</option>
                  </select>
                </div>
              </div>
              <input
                type="text"
                placeholder="Reason notes…"
                value={adjustForm.notes}
                onChange={(e) => setAdjustForm((f) => ({ ...f, notes: e.target.value }))}
                className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setAdjustTarget(null)} className="rounded-xl border border-white/[0.11] px-4 py-2 text-slate-300">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="rounded-xl bg-rose-500 px-4 py-2 font-bold text-white">
                  {saving ? 'Recording…' : 'Record Adjustment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Cross-Warehouse Stock Transfer Modal */}
      {transferTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-white/[0.07] bg-[#08111e] p-6 text-xs">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <ArrowRightLeft className="h-4 w-4 text-cyan-300" />
                Transfer Stock — {transferTarget.name}
              </h3>
              <button type="button" onClick={() => setTransferTarget(null)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (isDesktopMode && typeof navigator !== 'undefined' && !navigator.onLine) {
                  toast.error('Cross-warehouse transfers require an active connection.');
                  return;
                }
                if (!transferForm.fromWarehouseId || !transferForm.toWarehouseId) {
                  toast.error('Select source and destination warehouses.');
                  return;
                }
                if (transferForm.fromWarehouseId === transferForm.toWarehouseId) {
                  toast.error('Source and destination warehouses must differ.');
                  return;
                }
                setSaving(true);
                const res = await provider.spa.transferStock({
                  stockItemId: transferTarget.id,
                  fromWarehouseId: transferForm.fromWarehouseId,
                  toWarehouseId: transferForm.toWarehouseId,
                  quantity: transferForm.quantity,
                  notes: transferForm.notes.trim() || null,
                });
                setSaving(false);
                if (res.error) {
                  toast.error(res.error);
                  return;
                }
                toast.success(`Transferred ${transferForm.quantity} ${transferTarget.baseUnit} successfully`);
                setTransferTarget(null);
                await loadInventory(true);
              }}
              className="space-y-3"
            >
              <div>
                <label className="mb-1 block text-slate-400">From Warehouse</label>
                <select
                  required
                  value={transferForm.fromWarehouseId}
                  onChange={(e) => setTransferForm((f) => ({ ...f, fromWarehouseId: e.target.value }))}
                  className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
                >
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} {w.type ? `(${w.type})` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-slate-400">To Warehouse</label>
                <select
                  required
                  value={transferForm.toWarehouseId}
                  onChange={(e) => setTransferForm((f) => ({ ...f, toWarehouseId: e.target.value }))}
                  className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
                >
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} {w.type ? `(${w.type})` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-slate-400">
                  Quantity ({transferTarget.baseUnit}) — On hand: {Number(transferTarget.quantityOnHand ?? 0)}
                </label>
                <input
                  type="number"
                  min={0.01}
                  step="0.01"
                  required
                  value={transferForm.quantity}
                  onChange={(e) => setTransferForm((f) => ({ ...f, quantity: Number(e.target.value) }))}
                  className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-400">Transfer Reference / Notes</label>
                <input
                  type="text"
                  placeholder="Restock Spa cabinet / branch transfer…"
                  value={transferForm.notes}
                  onChange={(e) => setTransferForm((f) => ({ ...f, notes: e.target.value }))}
                  className="w-full rounded-xl border border-white/[0.07] bg-[#0c1624] px-3 py-2 text-slate-100"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTransferTarget(null)}
                  className="rounded-xl border border-white/[0.11] px-4 py-2 text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || warehouses.length < 2}
                  className="rounded-xl bg-cyan-500 px-4 py-2 font-bold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
                >
                  {saving ? 'Transferring…' : warehouses.length < 2 ? 'Need 2+ Warehouses' : 'Execute Transfer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
