'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { SpaContentSkeleton } from '@/components/spa/SpaContentSkeleton';
import { useSpaPageLoading } from '@/components/spa/SpaRouteLoadingGate';
import { getSpaViewCache, setSpaViewCache } from '@/lib/spa/spa-view-cache';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowRightLeft,
  Barcode,
  Boxes,
  CalendarClock,
  Check,
  ClipboardList,
  Copy,
  Download,
  Globe,
  Layers,
  Package,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { INVENTORY_UNITS } from '@/lib/inventory/units';
import { encodeBatchNotesWithMfd, extractBatchMfd, getExpiryHealth } from '@/lib/spa/inventory-utils';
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
import { SpaSelect } from '@/components/spa/admin/SpaSelect';
import {
  SpaProductModal,
  type SpaProductFormState,
} from '@/components/spa/inventory/SpaProductModal';
import { BarcodeLabelModal } from '@/components/spa/inventory/BarcodeLabelModal';
import type { LabelPrintItem } from '@/lib/spa/barcode-print';

type StockItemRow = {
  id: string;
  name: string;
  sku?: string | null;
  barcode?: string | null;
  baseUnit: string;
  stockType: 'SELLABLE' | 'CONSUMABLE' | 'HOUSEKEEPING' | string;
  costPrice: string | number;
  quantityOnHand: string | number;
  reorderLevel?: string | number | null;
  trackBatches?: boolean;
  spaRetailProducts?: Array<{
    id: string;
    retailPrice: string | number;
    brand?: string | null;
    variantLabel?: string | null;
    imageUrl?: string | null;
    posProductId: string;
    isSellableOnline?: boolean;
    barcode?: string | null;
  }>;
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
  notes?: string | null;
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
type HealthFilter = 'ALL' | 'LOW_STOCK' | 'OUT_OF_STOCK' | 'POS' | 'ONLINE';

const EMPTY_PRODUCT_FORM: SpaProductFormState = {
  name: '',
  brand: '',
  variantLabel: '',
  sku: '',
  barcode: '',
  baseUnit: 'BOTTLE',
  stockType: 'SELLABLE',
  costPrice: '',
  reorderLevel: '5',
  sellInPos: true,
  isSellableOnline: false,
  retailPrice: '',
  imageUrl: '',
  initialQuantity: '0',
  initialBatchNumber: '',
  initialManufacturedDate: '',
  initialExpiryDate: '',
};

function expiryStatus(expiryIso: string | null | undefined, isExpired?: boolean) {
  return getExpiryHealth(expiryIso, isExpired);
}

function formatTypeLabel(type: string) {
  if (type === 'SELLABLE') return 'Retail';
  if (type === 'CONSUMABLE') return 'Supply';
  if (type === 'HOUSEKEEPING') return 'Linen';
  return type;
}

export default function SpaInventoryPage() {
  const { provider, isDesktopMode } = useLodgeCoreProvider();
  const [tab, setTab] = useState<TabKey>('CATALOG');
  const [loading, setLoading] = useState(true);
  const [backfilling, setBackfilling] = useState(false);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'SELLABLE' | 'CONSUMABLE' | 'HOUSEKEEPING'>('ALL');
  const [healthFilter, setHealthFilter] = useState<HealthFilter>('ALL');
  const [batchExpiryFilter, setBatchExpiryFilter] = useState<'ALL' | 'EXPIRED' | 'CRITICAL' | 'WATCH'>('ALL');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [locationId, setLocationId] = useState('');
  const [locationName, setLocationName] = useState('');
  const [locationWarehouseId, setLocationWarehouseId] = useState('');
  const [warehouses, setWarehouses] = useState<Array<{ id: string; name: string; code?: string | null; type?: string; isDefault?: boolean }>>([]);
  const [stockItems, setStockItems] = useState<StockItemRow[]>([]);
  const [retailProducts, setRetailProducts] = useState<RetailProductRow[]>([]);
  const [batches, setBatches] = useState<BatchRow[]>([]);
  const [services, setServices] = useState<ServiceBomRow[]>([]);
  const [transactions, setTransactions] = useState<StockTxRow[]>([]);
  const [alerts, setAlerts] = useState<AlertRow[]>([]);

  // Create / Edit Product modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [itemForm, setItemForm] = useState<SpaProductFormState>(EMPTY_PRODUCT_FORM);

  // Isolated Barcode Label print modal (single or batch)
  const [labelQueue, setLabelQueue] = useState<LabelPrintItem[]>([]);
  const [selectedLabelIds, setSelectedLabelIds] = useState<string[]>([]);

  // Archive / Delete confirmation modal
  const [archiveTarget, setArchiveTarget] = useState<StockItemRow | null>(null);

  // Receive batch modal
  const [batchModalItem, setBatchModalItem] = useState<StockItemRow | null>(null);
  const [batchForm, setBatchForm] = useState({
    batchNumber: '',
    manufacturedDate: '',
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
        if (d.location?.name) setLocationName(String(d.location.name));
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
        if (Number(d.autoBackfilledCount || 0) > 0) {
          toast.success(
            `Auto-generated SKU & EAN-13 barcode for ${d.autoBackfilledCount} existing item${d.autoBackfilledCount === 1 ? '' : 's'}`,
          );
        }
      }
      if (!silent) setLoading(false);
    },
    [provider, locationId, selectedServiceId],
  );

  useEffect(() => {
    void loadInventory();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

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

  const missingCodeCount = useMemo(
    () => stockItems.filter((i) => !i.sku?.trim() || !i.barcode?.trim()).length,
    [stockItems],
  );

  const existingSkus = useMemo(
    () =>
      stockItems
        .filter((i) => i.id !== editingItemId && i.sku)
        .map((i) => String(i.sku)),
    [stockItems, editingItemId],
  );

  const existingBarcodes = useMemo(
    () =>
      stockItems
        .filter((i) => i.id !== editingItemId && i.barcode)
        .map((i) => String(i.barcode)),
    [stockItems, editingItemId],
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return stockItems.filter((item) => {
      if (typeFilter !== 'ALL' && item.stockType !== typeFilter) return false;
      const qty = Number(item.quantityOnHand);
      const reorder = item.reorderLevel == null ? null : Number(item.reorderLevel);
      const retail = item.spaRetailProducts?.[0];
      if (healthFilter === 'OUT_OF_STOCK' && qty > 0) return false;
      if (healthFilter === 'LOW_STOCK' && !(qty > 0 && reorder != null && qty <= reorder)) return false;
      if (healthFilter === 'POS' && !retail) return false;
      if (healthFilter === 'ONLINE' && !retail?.isSellableOnline) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.barcode || '').toLowerCase().includes(q) ||
        (item.sku || '').toLowerCase().includes(q) ||
        (retail?.brand || '').toLowerCase().includes(q) ||
        (retail?.variantLabel || '').toLowerCase().includes(q)
      );
    });
  }, [stockItems, typeFilter, healthFilter, search]);

  const metrics = useMemo(() => {
    let costValue = 0;
    let retailValue = 0;
    let lowOrOutCount = 0;
    let outCount = 0;
    for (const i of stockItems) {
      const qty = Math.max(0, Number(i.quantityOnHand));
      const reorder = i.reorderLevel == null ? null : Number(i.reorderLevel);
      costValue += qty * Number(i.costPrice);
      const rp = i.spaRetailProducts?.[0];
      if (rp) retailValue += qty * Number(rp.retailPrice);
      if (qty <= 0) {
        outCount += 1;
        lowOrOutCount += 1;
      } else if (reorder != null && qty <= reorder) {
        lowOrOutCount += 1;
      }
    }
    const expiringCount = batches.filter((b) => {
      if (Number(b.quantityRemaining) <= 0) return false;
      const st = expiryStatus(b.expiryDate, b.isExpired);
      return st.label === 'Expired' || st.label.startsWith('Expiring');
    }).length;
    return { costValue, retailValue, lowOrOutCount, outCount, expiringCount };
  }, [stockItems, batches]);

  const handleCopy = (key: string, value: string, label: string) => {
    void navigator.clipboard?.writeText(value);
    setCopiedKey(key);
    toast.success(`${label} copied`);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const handleBackfillCodes = async () => {
    setBackfilling(true);
    try {
      const res = await fetch('/api/v1/spa/inventory/backfill-codes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ spaLocationId: locationId || undefined }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Failed to generate codes');
      toast.success(
        json.updatedCount > 0
          ? `Generated codes for ${json.updatedCount} item${json.updatedCount === 1 ? '' : 's'}`
          : 'All items already have SKU & barcode',
      );
      await loadInventory(true);
    } catch (err: any) {
      toast.error(err?.message || 'Unable to generate missing codes');
    } finally {
      setBackfilling(false);
    }
  };

  const handleExportCsv = () => {
    const header = ['Name', 'Brand', 'Variant', 'Type', 'SKU', 'Barcode', 'Unit', 'OnHand', 'ReorderLevel', 'CostPrice', 'RetailPrice', 'OnlineStore'];
    const lines = filteredItems.map((item) => {
      const rp = item.spaRetailProducts?.[0];
      return [
        item.name,
        rp?.brand || '',
        rp?.variantLabel || '',
        item.stockType,
        item.sku || '',
        item.barcode || '',
        item.baseUnit,
        String(Number(item.quantityOnHand)),
        item.reorderLevel == null ? '' : String(Number(item.reorderLevel)),
        String(Number(item.costPrice)),
        rp ? String(Number(rp.retailPrice)) : '',
        rp?.isSellableOnline ? 'Yes' : 'No',
      ]
        .map((cell) => `"${String(cell).replace(/"/g, '""')}"`)
        .join(',');
    });
    const csv = [header.join(','), ...lines].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `spa-inventory-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  function openCreateItem() {
    setEditingItemId(null);
    setItemForm(EMPTY_PRODUCT_FORM);
    setModalOpen(true);
  }

  function openEditItem(item: StockItemRow) {
    const retail = item.spaRetailProducts?.[0];
    setEditingItemId(item.id);
    setItemForm({
      name: item.name || '',
      brand: retail?.brand || '',
      variantLabel: retail?.variantLabel || '',
      sku: item.sku || '',
      barcode: item.barcode || '',
      baseUnit: item.baseUnit || 'UNIT',
      stockType:
        item.stockType === 'CONSUMABLE' || item.stockType === 'HOUSEKEEPING'
          ? item.stockType
          : 'SELLABLE',
      costPrice: String(Number(item.costPrice ?? 0)),
      reorderLevel: item.reorderLevel == null ? '' : String(Number(item.reorderLevel)),
      sellInPos: Boolean(retail),
      isSellableOnline: Boolean(retail?.isSellableOnline),
      retailPrice: retail ? String(Number(retail.retailPrice ?? 0)) : '',
      imageUrl: retail?.imageUrl || '',
      initialQuantity: '0',
      initialBatchNumber: '',
      initialExpiryDate: '',
    });
    setModalOpen(true);
  }

  async function handleSaveItem(e: React.FormEvent) {
    e.preventDefault();
    const cost = Number(itemForm.costPrice || 0);
    const retail = Number(itemForm.retailPrice || 0);
    if (!Number.isFinite(cost) || cost < 0) {
      toast.error('Unit cost must be 0 or greater');
      return;
    }
    if (itemForm.sellInPos && (!Number.isFinite(retail) || retail <= 0)) {
      toast.error('Enter a positive retail selling price for POS items');
      return;
    }

    setSaving(true);
    const res = await provider.spa.upsertInventoryItem({
      spaLocationId: locationId || undefined,
      ...(editingItemId ? { stockItemId: editingItemId } : {}),
      name: itemForm.name.trim(),
      sku: itemForm.sku.trim() || null,
      barcode: itemForm.barcode.trim() || null,
      baseUnit: itemForm.baseUnit,
      stockType: itemForm.stockType,
      costPrice: cost,
      reorderLevel: itemForm.reorderLevel.trim() === '' ? null : Number(itemForm.reorderLevel),
      trackBatches: true,
      sellInPos: itemForm.sellInPos,
      isSellableOnline: itemForm.sellInPos && itemForm.isSellableOnline,
      retailPrice: itemForm.sellInPos ? retail : null,
      brand: itemForm.brand.trim() || null,
      variantLabel: itemForm.variantLabel.trim() || null,
      imageUrl: itemForm.imageUrl.trim() || null,
      initialQuantity: editingItemId ? 0 : Number(itemForm.initialQuantity || 0),
      initialBatchNumber: itemForm.initialBatchNumber.trim() || null,
      initialExpiryDate: itemForm.initialExpiryDate || null,
    });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    const savedItem = res.data?.stockItem;
    toast.success(
      editingItemId
        ? `Updated ${itemForm.name.trim()}`
        : `Created ${itemForm.name.trim()}${savedItem?.barcode ? ` · Barcode ${savedItem.barcode}` : ''}`,
    );
    setModalOpen(false);
    setEditingItemId(null);
    await loadInventory(true);
  }

  async function handleArchiveItem() {
    if (!archiveTarget) return;
    setSaving(true);
    try {
      const qs = new URLSearchParams({ stockItemId: archiveTarget.id });
      if (locationId) qs.set('spaLocationId', locationId);
      const res = await fetch(`/api/v1/spa/inventory?${qs.toString()}`, { method: 'DELETE' });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Unable to archive item');
      toast.success(`Archived ${archiveTarget.name}`);
      setArchiveTarget(null);
      await loadInventory(true);
    } catch (err: any) {
      toast.error(err?.message || 'Unable to archive item');
    } finally {
      setSaving(false);
    }
  }

  const toLabelPrintItem = useCallback(
    (
      item: StockItemRow,
      overrides?: { copies?: number; batchNumber?: string | null; expiryDate?: string | null },
    ): LabelPrintItem => {
      const rp = item.spaRetailProducts?.[0];
      return {
        id: item.id,
        name: item.name,
        sku: item.sku ?? null,
        barcode: String(item.barcode || '').trim(),
        retailPrice: rp ? Number(rp.retailPrice) : null,
        brand: rp?.brand ?? null,
        variantLabel: rp?.variantLabel ?? null,
        batchNumber: overrides?.batchNumber ?? null,
        expiryDate: overrides?.expiryDate ?? null,
        onHand: Number(item.quantityOnHand ?? 0),
        copies: overrides?.copies ?? 1,
      };
    },
    [],
  );

  const visibleBarcodedIds = useMemo(
    () => filteredItems.filter((i) => Boolean(i.barcode?.trim())).map((i) => i.id),
    [filteredItems],
  );

  const allVisibleSelected =
    visibleBarcodedIds.length > 0 &&
    visibleBarcodedIds.every((id) => selectedLabelIds.includes(id));

  const toggleSelectLabel = (id: string) => {
    setSelectedLabelIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const toggleSelectAllVisible = () => {
    setSelectedLabelIds((prev) => {
      if (allVisibleSelected) {
        const drop = new Set(visibleBarcodedIds);
        return prev.filter((id) => !drop.has(id));
      }
      return Array.from(new Set([...prev, ...visibleBarcodedIds]));
    });
  };

  const openBatchPrintModal = () => {
    const queue = stockItems
      .filter((item) => selectedLabelIds.includes(item.id) && Boolean(item.barcode?.trim()))
      .map((item) => toLabelPrintItem(item, { copies: 1 }));
    if (queue.length === 0) {
      toast.error('Select at least one product with a barcode.');
      return;
    }
    setLabelQueue(queue);
  };

  async function handleReceiveBatch(e: React.FormEvent) {
    e.preventDefault();
    if (!batchModalItem) return;
    const receivedItem = batchModalItem;
    const receivedQty = Math.max(1, Math.ceil(Number(batchForm.quantity) || 1));
    const receivedBatchNo = batchForm.batchNumber.trim();
    const receivedExpiry = batchForm.expiryDate || null;

    setSaving(true);
    const res = await provider.spa.receiveStockBatch({
      spaLocationId: locationId || undefined,
      stockItemId: receivedItem.id,
      batchNumber: receivedBatchNo,
      expiryDate: receivedExpiry,
      quantity: Number(batchForm.quantity),
      unitCost: Number(batchForm.unitCost),
      supplierName: batchForm.supplierName.trim() || null,
      notes: encodeBatchNotesWithMfd(batchForm.notes, batchForm.manufacturedDate),
    });
    setSaving(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    setBatchModalItem(null);
    await loadInventory(true);

    if (receivedItem.barcode?.trim()) {
      toast.success(`Received batch ${receivedBatchNo}`, {
        duration: 8000,
        action: {
          label: `Print ${receivedQty} Label${receivedQty === 1 ? '' : 's'}`,
          onClick: () => {
            setLabelQueue([
              toLabelPrintItem(receivedItem, {
                copies: receivedQty,
                batchNumber: receivedBatchNo,
                expiryDate: receivedExpiry,
              }),
            ]);
          },
        },
      });
    } else {
      toast.success(`Received batch ${receivedBatchNo}`);
    }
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
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5 overflow-x-hidden">
      <SpaPageHeader
        eyebrow="Stock & Retail Control"
        title="Inventory, Retail & Consumables"
        description="Manage retail products, treatment supplies, auto-generated SKUs & EAN-13 barcodes, FEFO batches, and printable barcode labels."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {stockItems.length > 0 && (
              <button type="button" onClick={handleExportCsv} className={spaSecondaryBtnClass}>
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
            )}
            <button type="button" onClick={openCreateItem} className={spaPrimaryBtnClass}>
              <Plus className="h-4 w-4" />
              Add Product / Supply
            </button>
          </div>
        }
      />

      {/* Manual backfill banner if any item still lacks SKU/Barcode (e.g. offline cache) */}
      {!loading && missingCodeCount > 0 && !isDesktopMode && (
        <div className="flex flex-col gap-3 rounded-2xl border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-100 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <Barcode className="h-4 w-4 shrink-0 text-amber-300" />
            <span>
              <strong>{missingCodeCount}</strong> product{missingCodeCount === 1 ? ' is' : 's are'} missing a SKU or EAN-13 barcode.
            </span>
          </div>
          <button
            type="button"
            disabled={backfilling}
            onClick={() => void handleBackfillCodes()}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl bg-amber-400 px-3 text-xs font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {backfilling ? 'Generating…' : 'Auto-Generate Missing Codes'}
          </button>
        </div>
      )}

      {/* Clickable KPI Summary Cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => {
            setTab('CATALOG');
            setHealthFilter('ALL');
          }}
          className="text-left"
        >
          <SpaKpiCard
            label="Active Products"
            value={String(stockItems.length)}
            sublabel={`${retailProducts.length} POS · ${retailProducts.filter((r) => r.isSellableOnline).length} online`}
            icon={Boxes}
            tone="neutral"
          />
        </button>
        <SpaKpiCard
          label="Stock Value (Cost)"
          value={formatNaira(metrics.costValue)}
          sublabel={metrics.retailValue > 0 ? `Retail value: ${formatNaira(metrics.retailValue)}` : 'All active store items'}
          icon={TrendingUp}
          tone="teal"
        />
        <button
          type="button"
          onClick={() => {
            setTab('CATALOG');
            setHealthFilter((prev) => (prev === 'LOW_STOCK' ? 'ALL' : 'LOW_STOCK'));
          }}
          className="text-left"
        >
          <SpaKpiCard
            label="Low / Out of Stock"
            value={String(alerts.length || metrics.lowOrOutCount)}
            sublabel={metrics.outCount > 0 ? `${metrics.outCount} out of stock` : 'At or below reorder point'}
            icon={AlertTriangle}
            tone={metrics.lowOrOutCount > 0 ? 'gold' : 'neutral'}
          />
        </button>
        <button
          type="button"
          onClick={() => setTab('BATCHES')}
          className="text-left"
        >
          <SpaKpiCard
            label="Expiring / Expired"
            value={String(metrics.expiringCount)}
            sublabel="FEFO batch alerts (≤ 30 days)"
            icon={CalendarClock}
            tone={metrics.expiringCount > 0 ? 'rose' : 'neutral'}
          />
        </button>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-2xl border border-white/[0.08] bg-[#0b1525] p-1.5">
        {(
          [
            { key: 'CATALOG', label: 'Catalog & Stock', icon: Boxes, count: stockItems.length },
            { key: 'BATCHES', label: 'Batches & Expiry (FEFO)', icon: CalendarClock, count: batches.length },
            { key: 'BOM', label: 'Treatment Recipes & Upsells', icon: Layers },
            { key: 'LEDGER', label: 'Stock Ledger', icon: ClipboardList },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                active
                  ? 'border border-[#d4a853]/30 bg-gradient-to-r from-[#d4a853]/20 to-[#d4a853]/10 text-[#f0d08a]'
                  : 'border border-transparent text-slate-400 hover:bg-white/[0.04] hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{item.label}</span>
              {'count' in item && (
                <span className="rounded-full bg-white/[0.07] px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-slate-300">
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {loading && stockItems.length === 0 && retailProducts.length === 0 ? (
        <SpaContentSkeleton variant="table" rows={6} />
      ) : tab === 'CATALOG' ? (
        <div className="space-y-4">
          {/* Search & Filters */}
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative w-full lg:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, brand, SKU, or barcode…"
                className={`${spaInputClass} h-9 pl-9 text-xs`}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-xl border border-white/[0.08] bg-[#0c1624] p-1 text-[11px]">
                {(['ALL', 'SELLABLE', 'CONSUMABLE', 'HOUSEKEEPING'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTypeFilter(t)}
                    className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                      typeFilter === t ? 'bg-teal-500/20 text-teal-200' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {t === 'ALL' ? 'All Types' : formatTypeLabel(t)}
                  </button>
                ))}
              </div>

              <div className="flex rounded-xl border border-white/[0.08] bg-[#0c1624] p-1 text-[11px]">
                {(
                  [
                    { key: 'ALL', label: 'All' },
                    { key: 'LOW_STOCK', label: 'Low' },
                    { key: 'OUT_OF_STOCK', label: 'Out' },
                    { key: 'POS', label: 'POS' },
                    { key: 'ONLINE', label: 'Online' },
                  ] as const
                ).map((chip) => (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={() => setHealthFilter(chip.key)}
                    className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                      healthFilter === chip.key ? 'bg-[#d4a853]/20 text-[#f0d08a]' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {selectedLabelIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-teal-400/35 bg-teal-500/10 px-4 py-2.5 text-xs text-teal-100">
              <span className="font-semibold">
                {selectedLabelIds.length} product{selectedLabelIds.length === 1 ? '' : 's'} selected for label printing
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedLabelIds([])}
                  className="h-8 rounded-lg border border-white/[0.15] px-3 text-[11px] font-medium text-slate-200 hover:bg-white/[0.08]"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={openBatchPrintModal}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-teal-400 px-3 text-[11px] font-bold text-slate-950 hover:bg-teal-300"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print Labels ({selectedLabelIds.length})
                </button>
              </div>
            </div>
          )}

          <div className={`${spaCardClass} overflow-hidden`}>
            {filteredItems.length === 0 ? (
              <SpaEmptyState
                icon={Package}
                title="No inventory items match"
                description={
                  stockItems.length === 0
                    ? 'Add your first retail product, massage oil, or linen item. Unique SKUs and EAN-13 barcodes are generated automatically.'
                    : 'Clear your search or filters to see all stocked items.'
                }
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[860px] text-left text-xs">
                  <thead className={spaTableHeadClass}>
                    <tr>
                      <th className="w-10 px-3 py-3 text-center">
                        <input
                          type="checkbox"
                          aria-label="Select all visible products for barcode printing"
                          checked={allVisibleSelected}
                          disabled={visibleBarcodedIds.length === 0}
                          onChange={toggleSelectAllVisible}
                          className="h-3.5 w-3.5 rounded accent-teal-500 disabled:opacity-40"
                        />
                      </th>
                      <th className="px-4 py-3">Product &amp; Identifiers</th>
                      <th className="px-4 py-3">Type &amp; Channels</th>
                      <th className="px-4 py-3">Stock Level</th>
                      <th className="px-4 py-3">Pricing &amp; Margin</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {filteredItems.map((item) => {
                      const qty = Number(item.quantityOnHand);
                      const reorder = item.reorderLevel == null ? null : Number(item.reorderLevel);
                      const isOut = qty <= 0;
                      const isLow = !isOut && reorder != null && qty <= reorder;
                      const retail = item.spaRetailProducts?.[0];
                      const cost = Number(item.costPrice);
                      const sell = retail ? Number(retail.retailPrice) : null;
                      const marginPct = sell && sell > 0 ? Math.round(((sell - cost) / sell) * 100) : null;
                      const healthPct =
                        reorder && reorder > 0
                          ? Math.min(100, Math.round((qty / (reorder * 2)) * 100))
                          : qty > 0
                            ? 100
                            : 0;
                      const hasBarcode = Boolean(item.barcode?.trim());
                      const isSelected = selectedLabelIds.includes(item.id);

                      return (
                        <tr
                          key={item.id}
                          className={`transition ${isSelected ? 'bg-teal-500/[0.06]' : 'hover:bg-white/[0.025]'}`}
                        >
                          <td className="px-3 py-3 text-center">
                            <input
                              type="checkbox"
                              aria-label={`Select ${item.name} for barcode printing`}
                              checked={isSelected}
                              disabled={!hasBarcode}
                              onChange={() => toggleSelectLabel(item.id)}
                              className="h-3.5 w-3.5 rounded accent-teal-500 disabled:opacity-30"
                            />
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-start gap-3">
                              {retail?.imageUrl ? (
                                <img
                                  src={retail.imageUrl}
                                  alt={item.name}
                                  className="h-11 w-11 shrink-0 rounded-xl border border-white/[0.1] object-cover"
                                />
                              ) : (
                                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-[#08111e] text-slate-500">
                                  <Package className="h-4 w-4" />
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="font-semibold text-white">{item.name}</div>
                                {(retail?.brand || retail?.variantLabel) && (
                                  <p className="text-[11px] text-slate-400">
                                    {[retail.brand, retail.variantLabel].filter(Boolean).join(' · ')}
                                  </p>
                                )}
                                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                                  {item.sku ? (
                                    <button
                                      type="button"
                                      onClick={() => handleCopy(`sku-${item.id}`, item.sku!, 'SKU')}
                                      title="Copy SKU"
                                      className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#08111e] px-1.5 py-0.5 font-mono text-slate-300 hover:border-teal-400/40 hover:text-teal-200"
                                    >
                                      {copiedKey === `sku-${item.id}` ? <Check className="h-2.5 w-2.5 text-emerald-400" /> : <Copy className="h-2.5 w-2.5 text-slate-500" />}
                                      {item.sku}
                                    </button>
                                  ) : (
                                    <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-amber-300">No SKU</span>
                                  )}
                                  {item.barcode ? (
                                    <button
                                      type="button"
                                      onClick={() => setLabelQueue([toLabelPrintItem(item)])}
                                      title="View & print barcode label"
                                      className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#08111e] px-1.5 py-0.5 font-mono text-slate-300 hover:border-teal-400/40 hover:text-teal-200"
                                    >
                                      <Barcode className="h-2.5 w-2.5 text-slate-500" />
                                      {item.barcode}
                                    </button>
                                  ) : (
                                    <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-amber-300">No Barcode</span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="rounded-full border border-white/[0.1] bg-white/[0.05] px-2.5 py-0.5 text-[10px] font-semibold text-slate-200">
                                {formatTypeLabel(item.stockType)}
                              </span>
                              {retail && (
                                <span className="rounded-full border border-teal-400/30 bg-teal-500/15 px-2 py-0.5 text-[10px] font-semibold text-teal-200">
                                  POS
                                </span>
                              )}
                              {retail?.isSellableOnline && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-indigo-400/30 bg-indigo-500/15 px-2 py-0.5 text-[10px] font-semibold text-indigo-200">
                                  <Globe className="h-2.5 w-2.5" />
                                  Online
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="w-32">
                              <div className="flex items-center justify-between gap-1">
                                <span className={`font-bold tabular-nums ${isOut ? 'text-rose-300' : isLow ? 'text-amber-300' : 'text-white'}`}>
                                  {qty} {item.baseUnit}
                                </span>
                                {isOut ? (
                                  <span className="text-[10px] font-bold text-rose-400">OUT</span>
                                ) : isLow ? (
                                  <span className="text-[10px] font-bold text-amber-400">LOW</span>
                                ) : null}
                              </div>
                              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
                                <div
                                  className={`h-full rounded-full ${isOut ? 'bg-rose-500' : isLow ? 'bg-amber-400' : 'bg-emerald-400'}`}
                                  style={{ width: `${healthPct}%` }}
                                />
                              </div>
                              {reorder != null && (
                                <p className="mt-0.5 text-[10px] text-slate-500">Min: {reorder}</p>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="text-slate-300 tabular-nums">Cost: {formatNaira(cost)}</div>
                            {sell != null && (
                              <div className="mt-0.5 flex items-center gap-1.5 tabular-nums">
                                <span className="font-semibold text-teal-300">{formatNaira(sell)}</span>
                                {marginPct != null && (
                                  <span
                                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                      marginPct < 0
                                        ? 'bg-rose-500/20 text-rose-300'
                                        : 'bg-emerald-500/15 text-emerald-300'
                                    }`}
                                  >
                                    {marginPct}%
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditItem(item)}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-teal-500/35 bg-teal-500/10 px-2.5 text-[11px] font-semibold text-teal-200 hover:bg-teal-500/20"
                              >
                                <Pencil className="h-3 w-3" /> Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setBatchModalItem(item);
                                  setBatchForm({
                                    batchNumber: `LOT-${Date.now().toString().slice(-5)}`,
                                    manufacturedDate: '',
                                    expiryDate: '',
                                    quantity: 10,
                                    unitCost: Number(item.costPrice ?? 0),
                                    supplierName: '',
                                    notes: '',
                                  });
                                }}
                                className="inline-flex h-8 items-center rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20"
                              >
                                + Receive
                              </button>
                              {item.barcode && (
                                <button
                                  type="button"
                                  onClick={() => setLabelQueue([toLabelPrintItem(item)])}
                                  title="Print barcode label"
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.04] text-slate-300 hover:bg-white/[0.09] hover:text-white"
                                >
                                  <Printer className="h-3.5 w-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  const defaultFrom = locationWarehouseId || warehouses[0]?.id || '';
                                  const defaultTo = warehouses.find((w) => w.id !== defaultFrom)?.id || defaultFrom;
                                  setTransferTarget(item);
                                  setTransferForm({ fromWarehouseId: defaultFrom, toWarehouseId: defaultTo, quantity: 1, notes: '' });
                                }}
                                title="Transfer stock between warehouses"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20"
                              >
                                <ArrowRightLeft className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setAdjustTarget({ item, batch: null });
                                  setAdjustForm({ quantityDelta: -1, reason: 'WASTE', notes: '' });
                                }}
                                className="inline-flex h-8 items-center rounded-lg border border-white/[0.1] px-2.5 text-[11px] text-slate-300 hover:bg-white/[0.07]"
                              >
                                Adjust
                              </button>
                              {!isDesktopMode && (
                                <button
                                  type="button"
                                  onClick={() => setArchiveTarget(item)}
                                  title="Archive product"
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/25 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
                                >
                                  <Archive className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : tab === 'BATCHES' ? (() => {
        const counts = { EXPIRED: 0, CRITICAL: 0, WATCH: 0 };
        let valueAtRisk = 0;
        for (const b of batches) {
          const h = expiryStatus(b.expiryDate, b.isExpired);
          const rem = Number(b.quantityRemaining || 0);
          if (h.level === 'EXPIRED' || h.level === 'CRITICAL' || h.level === 'WATCH') {
            counts[h.level] += 1;
            if (rem > 0) valueAtRisk += rem * Number(b.unitCost || 0);
          }
        }
        const filteredBatches = batches.filter((b) => {
          if (batchExpiryFilter === 'ALL') return true;
          return expiryStatus(b.expiryDate, b.isExpired).level === batchExpiryFilter;
        });
        const chipList: Array<{ id: 'ALL' | 'EXPIRED' | 'CRITICAL' | 'WATCH'; label: string; count: number; cls: string }> = [
          { id: 'ALL', label: 'All Batches', count: batches.length, cls: 'border-teal-400/50 bg-teal-500/20 text-teal-100' },
          { id: 'EXPIRED', label: 'Expired', count: counts.EXPIRED, cls: 'border-rose-500/50 bg-rose-500/20 text-rose-200' },
          { id: 'CRITICAL', label: 'Critical (≤30d)', count: counts.CRITICAL, cls: 'border-orange-500/50 bg-orange-500/20 text-orange-200' },
          { id: 'WATCH', label: 'Expiring (31–90d)', count: counts.WATCH, cls: 'border-amber-500/50 bg-amber-500/20 text-amber-200' },
        ];
        return (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {chipList.map((c) => {
                  const active = batchExpiryFilter === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setBatchExpiryFilter(c.id)}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11px] font-semibold transition ${
                        active ? c.cls : 'border-white/10 bg-[#08111e] text-slate-400 hover:text-white'
                      }`}
                    >
                      <span>{c.label}</span>
                      <span className="rounded bg-black/25 px-1.5 py-0.5 font-mono text-[10px]">{c.count}</span>
                    </button>
                  );
                })}
              </div>
              {valueAtRisk > 0 && (
                <div className="inline-flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] font-semibold text-amber-200">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>Value at Risk: {formatNaira(valueAtRisk)}</span>
                </div>
              )}
            </div>

            <div className={`${spaCardClass} overflow-x-auto`}>
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className={spaTableHeadClass}>
                  <tr>
                    <th className="px-4 py-3">Item</th>
                    <th className="px-4 py-3">Batch / Lot #</th>
                    <th className="px-4 py-3">MFD</th>
                    <th className="px-4 py-3">Expiry Status</th>
                    <th className="px-4 py-3">Remaining</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {filteredBatches.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-12 text-center text-slate-500">
                        {batchExpiryFilter === 'ALL'
                          ? 'No batches recorded yet. Receive stock to track lot numbers, MFD & FEFO expiry.'
                          : 'No batches match this expiry filter.'}
                      </td>
                    </tr>
                  ) : (
                    filteredBatches.map((b) => {
                      const st = expiryStatus(b.expiryDate, b.isExpired);
                      const mfd = extractBatchMfd(b.notes);
                      const rem = Number(b.quantityRemaining);
                      return (
                        <tr key={b.id} className="hover:bg-white/[0.03]">
                          <td className="px-4 py-3 font-semibold text-white">{b.stockItem?.name || 'Item'}</td>
                          <td className="px-4 py-3 font-mono text-slate-200">{b.batchNumber}</td>
                          <td className="px-4 py-3 font-mono text-[11px] text-slate-400">{mfd || '—'}</td>
                          <td className="px-4 py-3">
                            <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${st.badgeClass}`}>
                              {st.label}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-slate-200 tabular-nums">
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
                                    reason: st.level === 'EXPIRED' ? 'EXPIRY' : 'DAMAGE',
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
          </div>
        );
      })() : tab === 'BOM' ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className={`${spaCardClass} space-y-2 p-4`}>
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
                      {(svc.consumables ?? []).length} consumables · {(svc.productRecommendations ?? []).length} upsells
                    </div>
                  </div>
                  <span className="font-semibold text-teal-300">{formatNaira(svc.price)}</span>
                </button>
              ))
            )}
          </div>

          <div className={`${spaCardClass} space-y-5 p-5 lg:col-span-2`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-white">Consumables BOM (Auto-Deducted on Completion)</h2>
                <p className="text-xs text-slate-400">
                  Configure massage oil (e.g. 30 ML), disposables, or reusable laundry towels per treatment.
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
                    <div className="sm:col-span-4">
                      <SpaSelect
                        size="sm"
                        value={row.stockItemId}
                        onValueChange={(v) =>
                          setBomConsumables((p) => p.map((r, i) => (i === idx ? { ...r, stockItemId: v } : r)))
                        }
                        searchPlaceholder="Search stock items…"
                        aria-label="Stock item"
                        options={stockItems.map((it) => ({
                          value: it.id,
                          label: it.name,
                          description: it.baseUnit,
                        }))}
                      />
                    </div>
                    <input
                      type="number"
                      step="0.01"
                      value={row.quantity}
                      onChange={(e) =>
                        setBomConsumables((p) => p.map((r, i) => (i === idx ? { ...r, quantity: Number(e.target.value) } : r)))
                      }
                      className="h-9 rounded-lg border border-white/[0.07] bg-[#0c1624] px-2.5 py-1.5 text-xs text-slate-100 sm:col-span-2"
                    />
                    <div className="sm:col-span-2">
                      <SpaSelect
                        size="sm"
                        value={row.unitOfMeasure}
                        onValueChange={(v) =>
                          setBomConsumables((p) => p.map((r, i) => (i === idx ? { ...r, unitOfMeasure: v } : r)))
                        }
                        searchable={INVENTORY_UNITS.length >= 7}
                        aria-label="Unit of measure"
                        options={INVENTORY_UNITS.map((u) => ({ value: u, label: u }))}
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <SpaSelect
                        size="sm"
                        value={row.consumptionType}
                        searchable={false}
                        onValueChange={(v) =>
                          setBomConsumables((p) =>
                            p.map((r, i) => (i === idx ? { ...r, consumptionType: v as any } : r)),
                          )
                        }
                        aria-label="Consumption type"
                        options={[
                          { value: 'CONSUMABLE', label: 'Oil / Serum (Deduct)' },
                          { value: 'DISPOSABLE', label: 'Disposable (Deduct)' },
                          { value: 'LAUNDRY_ALLOCATION', label: 'Reusable Towel (Track)' },
                        ]}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setBomConsumables((p) => p.filter((_, i) => i !== idx))}
                      className="flex h-9 items-center justify-center rounded-lg border border-white/[0.07] text-rose-400 hover:bg-rose-500/10 sm:col-span-1"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-3 border-t border-white/[0.07] pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="flex items-center gap-1.5 text-sm font-bold text-white">
                    <Sparkles className="h-4 w-4 text-teal-400" />
                    Retail Product Recommendations
                  </h3>
                  <p className="text-xs text-slate-400">Suggest related retail products after treatment completion.</p>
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
                  + Add Suggestion
                </button>
              </div>

              {bomRecs.map((rec, idx) => (
                <div key={idx} className="grid grid-cols-1 gap-2 rounded-xl border border-white/[0.07] bg-[#08111e] p-3 sm:grid-cols-12">
                  <div className="sm:col-span-5">
                    <SpaSelect
                      size="sm"
                      value={rec.posProductId}
                      onValueChange={(v) =>
                        setBomRecs((p) => p.map((r, i) => (i === idx ? { ...r, posProductId: v } : r)))
                      }
                      searchPlaceholder="Search retail products…"
                      aria-label="Retail product recommendation"
                      options={retailProducts.map((rp) => ({
                        value: rp.posProductId,
                        label: rp.posProduct?.name || 'Retail Item',
                        description: formatNaira(rp.retailPrice),
                        imageUrl: rp.imageUrl || rp.posProduct?.imageUrl || null,
                      }))}
                    />
                  </div>
                  <input
                    type="text"
                    value={rec.reasonNote}
                    onChange={(e) =>
                      setBomRecs((p) => p.map((r, i) => (i === idx ? { ...r, reasonNote: e.target.value } : r)))
                    }
                    placeholder="e.g. Muscle recovery balm for home care"
                    className="rounded-lg border border-white/[0.07] bg-[#0c1624] px-2.5 py-1.5 text-xs text-slate-100 sm:col-span-6"
                  />
                  <button
                    type="button"
                    onClick={() => setBomRecs((p) => p.filter((_, i) => i !== idx))}
                    className="flex items-center justify-center rounded-lg border border-white/[0.07] text-rose-400 hover:bg-rose-500/10 sm:col-span-1"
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
        <div className={`${spaCardClass} overflow-x-auto`}>
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className={spaTableHeadClass}>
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
                      <td className={`px-4 py-3 font-bold tabular-nums ${qty < 0 ? 'text-rose-300' : 'text-emerald-300'}`}>
                        {qty > 0 ? `+${qty}` : qty} {tx.stockItem?.baseUnit || ''}
                      </td>
                      <td className="px-4 py-3 text-slate-300 tabular-nums">{formatNaira(tx.totalValue)}</td>
                      <td className="px-4 py-3 text-slate-400">{tx.notes || tx.reference || '—'}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Redesigned Create / Edit Product Modal */}
      <SpaProductModal
        open={modalOpen}
        editing={Boolean(editingItemId)}
        saving={saving}
        form={itemForm}
        existingSkus={existingSkus}
        existingBarcodes={existingBarcodes}
        onChange={setItemForm}
        onClose={() => {
          setModalOpen(false);
          setEditingItemId(null);
        }}
        onSubmit={handleSaveItem}
      />

      {/* Isolated Vector EAN-13 Barcode Label Print Modal (Single & Batch) */}
      <BarcodeLabelModal
        open={labelQueue.length > 0}
        onClose={() => setLabelQueue([])}
        items={labelQueue}
        storeName={locationName}
      />

      {/* Archive / Delete Confirmation Modal */}
      {archiveTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#08111e] p-5 text-xs">
            <h2 className="text-sm font-bold text-white">Archive Product?</h2>
            <p className="mt-2 leading-relaxed text-slate-400">
              Archive <strong className="text-white">{archiveTarget.name}</strong>? It will be hidden from inventory, Spa POS, and the online storefront, while keeping all historical sales and stock ledger records intact.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setArchiveTarget(null)}
                className="h-9 rounded-xl border border-white/[0.1] px-4 text-slate-300 hover:bg-white/[0.06]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleArchiveItem()}
                className="h-9 rounded-xl bg-rose-600 px-4 font-bold text-white hover:bg-rose-500 disabled:opacity-50"
              >
                {saving ? 'Archiving…' : 'Archive Product'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Receive Batch Modal */}
      {batchModalItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-white/[0.08] bg-[#08111e] p-5">
            <div className="flex items-center justify-between border-b border-white/[0.07] pb-3">
              <h2 className="text-sm font-bold text-white">Receive Stock — {batchModalItem.name}</h2>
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
                    className="w-full rounded-xl border border-white/[0.08] bg-[#0c1624] px-3 py-2 font-mono text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Manufacturing Date (MFD)</label>
                  <input
                    type="date"
                    value={batchForm.manufacturedDate}
                    onChange={(e) => setBatchForm((f) => ({ ...f, manufacturedDate: e.target.value }))}
                    className="w-full rounded-xl border border-white/[0.08] bg-[#0c1624] px-3 py-2 text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Expiry Date (EXP)</label>
                  <input
                    type="date"
                    value={batchForm.expiryDate}
                    onChange={(e) => setBatchForm((f) => ({ ...f, expiryDate: e.target.value }))}
                    className="w-full rounded-xl border border-white/[0.08] bg-[#0c1624] px-3 py-2 text-slate-100"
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
                    className="w-full rounded-xl border border-white/[0.08] bg-[#0c1624] px-3 py-2 text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Unit Cost (₦)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={batchForm.unitCost}
                    onChange={(e) => setBatchForm((f) => ({ ...f, unitCost: Number(e.target.value) }))}
                    className="w-full rounded-xl border border-white/[0.08] bg-[#0c1624] px-3 py-2 text-slate-100"
                  />
                </div>
              </div>
              <input
                type="text"
                placeholder="Supplier name (optional)"
                value={batchForm.supplierName}
                onChange={(e) => setBatchForm((f) => ({ ...f, supplierName: e.target.value }))}
                className="w-full rounded-xl border border-white/[0.08] bg-[#0c1624] px-3 py-2 text-slate-100"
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-white/[0.08] bg-[#08111e] p-5">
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
                    className="w-full rounded-xl border border-white/[0.08] bg-[#0c1624] px-3 py-2 text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">Reason</label>
                  <SpaSelect
                    size="sm"
                    value={adjustForm.reason}
                    searchable={false}
                    onValueChange={(v) => setAdjustForm((f) => ({ ...f, reason: v }))}
                    aria-label="Adjustment reason"
                    options={[
                      { value: 'WASTE', label: 'Wastage / Spillage' },
                      { value: 'DAMAGE', label: 'Damaged Bottle / Item' },
                      { value: 'EXPIRY', label: 'Expired Write-Off' },
                      { value: 'MISCOUNT', label: 'Stocktake Variance' },
                      { value: 'OTHER', label: 'Other Adjustment' },
                    ]}
                  />
                </div>
              </div>
              <input
                type="text"
                placeholder="Reason notes…"
                value={adjustForm.notes}
                onChange={(e) => setAdjustForm((f) => ({ ...f, notes: e.target.value }))}
                className="w-full rounded-xl border border-white/[0.08] bg-[#0c1624] px-3 py-2 text-slate-100"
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-white/[0.08] bg-[#08111e] p-6 text-xs">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-base font-bold text-white">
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
                <SpaSelect
                  size="sm"
                  value={transferForm.fromWarehouseId}
                  onValueChange={(v) => setTransferForm((f) => ({ ...f, fromWarehouseId: v }))}
                  searchable={warehouses.length >= 7}
                  aria-label="From warehouse"
                  options={warehouses.map((w) => ({
                    value: w.id,
                    label: w.name,
                    description: w.type || undefined,
                  }))}
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-400">To Warehouse</label>
                <SpaSelect
                  size="sm"
                  value={transferForm.toWarehouseId}
                  onValueChange={(v) => setTransferForm((f) => ({ ...f, toWarehouseId: v }))}
                  searchable={warehouses.length >= 7}
                  aria-label="To warehouse"
                  options={warehouses.map((w) => ({
                    value: w.id,
                    label: w.name,
                    description: w.type || undefined,
                  }))}
                />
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
                  className="w-full rounded-xl border border-white/[0.08] bg-[#0c1624] px-3 py-2 text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-400">Transfer Reference / Notes</label>
                <input
                  type="text"
                  placeholder="Restock Spa cabinet / branch transfer…"
                  value={transferForm.notes}
                  onChange={(e) => setTransferForm((f) => ({ ...f, notes: e.target.value }))}
                  className="w-full rounded-xl border border-white/[0.08] bg-[#0c1624] px-3 py-2 text-slate-100"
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
