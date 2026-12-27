'use client';

import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { format } from 'date-fns';
import {
  Archive,
  ArrowLeft,
  Camera,
  CheckCircle2,
  Loader2,
  PackageCheck,
  PackageSearch,
  Plus,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useProperty } from '@/components/PropertyProvider';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { goBack } from '@/lib/frontdesk-navigation';
import {
  FrontDeskEmptyState,
  FrontDeskHeroHeader,
  FrontDeskMetricTile,
} from '@/components/frontdesk/frontdesk-ui';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  FRONTDESK_SELECT_CONTENT_CLASS,
  FRONTDESK_SELECT_TRIGGER_CLASS,
} from '@/components/frontdesk/frontdesk-modal-shell';
import { cn } from '@/lib/utils';

const CATEGORIES = [
  { value: 'ELECTRONICS', label: 'Electronics' },
  { value: 'JEWELRY', label: 'Jewelry / Watch' },
  { value: 'CLOTHING', label: 'Clothing' },
  { value: 'DOCUMENTS', label: 'ID / Documents' },
  { value: 'LUGGAGE', label: 'Luggage / Bag' },
  { value: 'KEYS', label: 'Keys' },
  { value: 'COSMETICS', label: 'Cosmetics' },
  { value: 'OTHER', label: 'Other' },
] as const;

const STATUS_TABS = ['ALL', 'FOUND', 'STORED', 'CLAIMED', 'RETURNED', 'DISPOSED'] as const;

function statusBadgeClass(status: string): string {
  switch (status) {
    case 'RETURNED':
      return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300';
    case 'CLAIMED':
      return 'border-sky-500/40 bg-sky-500/15 text-sky-300';
    case 'STORED':
      return 'border-[#E5C17B]/40 bg-[#E5C17B]/15 text-[#F3DDA8]';
    case 'DISPOSED':
      return 'border-slate-500/40 bg-slate-500/15 text-slate-400';
    default:
      return 'border-amber-500/40 bg-amber-500/15 text-amber-300';
  }
}

async function compressPhotoToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read photo file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const maxDim = 900;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export default function FrontDeskLostAndFoundPage() {
  const router = useRouter();
  const { propertyId } = useProperty();
  const { provider } = useLodgeCoreProvider();
  const queryClient = useQueryClient();

  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [returnItem, setReturnItem] = useState<any | null>(null);
  const [disposeItem, setDisposeItem] = useState<any | null>(null);
  const [storeItem, setStoreItem] = useState<any | null>(null);
  const [previewPhoto, setPreviewPhoto] = useState<{ url: string; title: string } | null>(null);

  const [form, setForm] = useState({
    itemName: '',
    category: 'ELECTRONICS',
    description: '',
    photoUrl: '',
    foundLocation: '',
    roomNumber: '',
    storageLocation: '',
    guestName: '',
    guestPhone: '',
  });

  const [returnForm, setReturnForm] = useState({
    returnedToName: '',
    returnedToPhone: '',
    returnedIdType: 'National ID / Passport',
    returnedNotes: '',
  });

  const [storageInput, setStorageInput] = useState('');
  const [disposeReason, setDisposeReason] = useState('');

  const { data: rawItems, isLoading } = useQuery({
    queryKey: ['frontdesk', 'lost-and-found', propertyId, statusFilter, categoryFilter],
    enabled: !!propertyId && !!provider.lostAndFound,
    queryFn: async () => {
      const res = await provider.lostAndFound!.list(propertyId!, {
        status: statusFilter,
        category: categoryFilter,
      });
      return Array.isArray(res?.data) ? res.data : Array.isArray(res?.data?.data) ? res.data.data : [];
    },
  });

  const items: any[] = useMemo(() => {
    const list = Array.isArray(rawItems) ? rawItems : [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter((it) =>
      String(it.itemName || '').toLowerCase().includes(q) ||
      String(it.referenceCode || '').toLowerCase().includes(q) ||
      String(it.foundLocation || '').toLowerCase().includes(q) ||
      String(it.roomNumber || '').toLowerCase().includes(q) ||
      String(it.guestName || '').toLowerCase().includes(q),
    );
  }, [rawItems, search]);

  const stats = useMemo(() => {
    const list = Array.isArray(rawItems) ? rawItems : [];
    return {
      total: list.length,
      inCustody: list.filter((i) => i.status === 'FOUND' || i.status === 'STORED' || i.status === 'CLAIMED').length,
      returned: list.filter((i) => i.status === 'RETURNED').length,
      withPhoto: list.filter((i) => Boolean(i.photoUrl)).length,
    };
  }, [rawItems]);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['frontdesk', 'lost-and-found', propertyId] });
  };

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressPhotoToDataUrl(file);
      setForm((f) => ({ ...f, photoUrl: dataUrl }));
      toast.success('Photo attached (saved offline-ready)');
    } catch (err: any) {
      toast.error(err?.message || 'Unable to attach photo');
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!propertyId || !provider.lostAndFound) return;
    if (!form.itemName.trim() || !form.foundLocation.trim()) {
      toast.error('Please enter item name and found location.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await provider.lostAndFound.create({
        propertyId,
        itemName: form.itemName.trim(),
        category: form.category,
        description: form.description.trim() || null,
        photoUrl: form.photoUrl || null,
        foundLocation: form.foundLocation.trim(),
        roomNumber: form.roomNumber.trim() || null,
        storageLocation: form.storageLocation.trim() || null,
        guestName: form.guestName.trim() || null,
        guestPhone: form.guestPhone.trim() || null,
      });
      if (res?.error) throw new Error(res.error);
      toast.success('Item logged to Lost & Found (offline-ready)');
      setCreateOpen(false);
      setForm({
        itemName: '',
        category: 'ELECTRONICS',
        description: '',
        photoUrl: '',
        foundLocation: '',
        roomNumber: '',
        storageLocation: '',
        guestName: '',
        guestPhone: '',
      });
      await refresh();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to log item');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickAction = async (id: string, payload: any, successMsg: string) => {
    if (!provider.lostAndFound) return;
    setSubmitting(true);
    try {
      const res = await provider.lostAndFound.update(id, payload);
      if (res?.error) throw new Error(res.error);
      toast.success(successMsg);
      setReturnItem(null);
      setDisposeItem(null);
      setStoreItem(null);
      await refresh();
    } catch (err: any) {
      toast.error(err?.message || 'Update failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#09090B] text-white px-4 py-6 sm:px-6 lg:px-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => goBack(router, '/frontdesk')}
          className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.07] transition"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Desk
        </button>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-2 rounded-xl bg-[#E5C17B] px-4 py-2 text-xs font-bold text-[#09090B] hover:bg-[#f0cf8c] transition"
        >
          <Plus className="h-4 w-4" /> Log Found Item
        </button>
      </div>

      <FrontDeskHeroHeader
        eyebrow="Custody & Returns · Offline Ready"
        title="Lost & Found Register"
        description="Log discovered guest items with photos, assign storage bins, and record verified guest returns or disposal offline or online."
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <FrontDeskMetricTile label="Visible Items" value={String(stats.total)} icon={<PackageSearch className="h-5 w-5" />} />
        <FrontDeskMetricTile label="In Custody" value={String(stats.inCustody)} icon={<Archive className="h-5 w-5" />} tone={stats.inCustody > 0 ? 'amber' : 'emerald'} />
        <FrontDeskMetricTile label="Returned" value={String(stats.returned)} icon={<PackageCheck className="h-5 w-5" />} tone="emerald" />
        <FrontDeskMetricTile label="With Photo" value={String(stats.withPhoto)} icon={<Camera className="h-5 w-5" />} tone="gold" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {STATUS_TABS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatusFilter(s)}
              className={cn(
                'rounded-full px-3 py-1.5 text-xs font-semibold transition border',
                statusFilter === s
                  ? 'border-[#E5C17B] bg-[#E5C17B]/15 text-[#E5C17B]'
                  : 'border-white/10 bg-white/[0.02] text-slate-400 hover:text-white',
              )}
            >
              {s}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search item, ref, room…"
              className="w-48 rounded-xl border border-white/10 bg-[#121216] pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500"
            />
          </div>
          <Select value={categoryFilter} onValueChange={(v) => setCategoryFilter(v ?? 'ALL')}>
            <SelectTrigger className={cn(FRONTDESK_SELECT_TRIGGER_CLASS, 'h-9 w-44 text-xs')}>
              <SelectValue placeholder="All Categories" />
            </SelectTrigger>
            <SelectContent className={FRONTDESK_SELECT_CONTENT_CLASS}>
              <SelectItem value="ALL">All Categories</SelectItem>
              {CATEGORIES.map((c) => (
                <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-16 text-slate-400 text-sm gap-2">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading lost &amp; found register…
        </div>
      ) : items.length === 0 ? (
        <FrontDeskEmptyState
          icon={<PackageSearch className="h-6 w-6" />}
          title="No lost & found items here"
          description="Log any item found in a room or public area with an optional photo and storage location."
        />
      ) : (
        <div className="grid gap-3">
          {items.map((item) => {
            const isClosed = item.status === 'RETURNED' || item.status === 'DISPOSED';
            return (
              <div
                key={item.id}
                className="rounded-2xl border border-white/[0.08] bg-[#111216] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  {item.photoUrl ? (
                    <button
                      type="button"
                      onClick={() => setPreviewPhoto({ url: item.photoUrl, title: item.itemName })}
                      className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-white/15 bg-black/40"
                    >
                      <img src={item.photoUrl} alt={item.itemName} className="h-full w-full object-cover" />
                    </button>
                  ) : (
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] text-slate-500">
                      <PackageSearch className="h-5 w-5" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-white">{item.itemName}</span>
                      <span className="font-mono text-[10px] rounded bg-white/[0.06] px-1.5 py-0.5 text-slate-300">
                        {item.referenceCode}
                      </span>
                      <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-bold', statusBadgeClass(item.status))}>
                        {item.status}
                      </span>
                      <span className="rounded-full border border-white/10 bg-white/[0.03] px-2 py-0.5 text-[10px] text-slate-300">
                        {item.category}
                      </span>
                    </div>
                    {item.description && <p className="mt-1 text-xs text-slate-300">{item.description}</p>}
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
                      <span>Found: <strong className="text-slate-200">{item.foundLocation}</strong>{item.roomNumber ? ` (Room ${item.roomNumber})` : ''}</span>
                      {item.storageLocation && <span>Bin: <strong className="text-[#E5C17B]">{item.storageLocation}</strong></span>}
                      {item.foundAt && <span>{format(new Date(item.foundAt), 'd MMM yyyy · HH:mm')}</span>}
                      {item.guestName && <span>Guest: <strong className="text-sky-300">{item.guestName}</strong>{item.guestPhone ? ` · ${item.guestPhone}` : ''}</span>}
                    </div>
                    {item.status === 'RETURNED' && item.returnedToName && (
                      <p className="mt-1.5 text-[11px] text-emerald-300 flex items-center gap-1">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Returned to {item.returnedToName} {item.returnedIdType ? `(${item.returnedIdType})` : ''}
                        {item.returnedAt ? ` · ${format(new Date(item.returnedAt), 'd MMM yyyy · HH:mm')}` : ''}
                      </p>
                    )}
                    {item.status === 'DISPOSED' && item.disposedReason && (
                      <p className="mt-1.5 text-[11px] text-slate-400">
                        Disposed: {item.disposedReason}
                      </p>
                    )}
                  </div>
                </div>

                {!isClosed && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {item.status === 'FOUND' && (
                      <button
                        type="button"
                        onClick={() => {
                          setStorageInput(item.storageLocation || '');
                          setStoreItem(item);
                        }}
                        className="rounded-lg border border-[#E5C17B]/40 bg-[#E5C17B]/10 px-3 py-1.5 text-[11px] font-semibold text-[#F3DDA8] hover:bg-[#E5C17B]/20"
                      >
                        Store in Bin
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setReturnForm({
                          returnedToName: item.guestName || '',
                          returnedToPhone: item.guestPhone || '',
                          returnedIdType: 'National ID / Passport',
                          returnedNotes: '',
                        });
                        setReturnItem(item);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
                    >
                      <UserCheck className="h-3.5 w-3.5" /> Mark Returned
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDisposeReason('');
                        setDisposeItem(item);
                      }}
                      className="rounded-lg border border-white/10 p-1.5 text-slate-400 hover:border-rose-500/40 hover:text-rose-300"
                      title="Dispose item"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Log Found Item Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="bg-[#111216] border border-white/10 text-white max-w-lg rounded-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-white">Log Found Item</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreate} className="space-y-3.5 mt-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Item Name *</label>
                <input
                  required
                  value={form.itemName}
                  onChange={(e) => setForm((f) => ({ ...f, itemName: e.target.value }))}
                  placeholder="e.g., Black iPhone 15 Pro"
                  className="mt-1 w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Category</label>
                <Select value={form.category} onValueChange={(v) => setForm((f) => ({ ...f, category: v ?? 'OTHER' }))}>
                  <SelectTrigger className={cn(FRONTDESK_SELECT_TRIGGER_CLASS, 'mt-1 h-9 text-xs')}>
                    <SelectValue placeholder="Category" />
                  </SelectTrigger>
                  <SelectContent className={FRONTDESK_SELECT_CONTENT_CLASS}>
                    {CATEGORIES.map((c) => (
                      <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Found Location *</label>
                <input
                  required
                  value={form.foundLocation}
                  onChange={(e) => setForm((f) => ({ ...f, foundLocation: e.target.value }))}
                  placeholder="e.g., Room 204 / Lobby"
                  className="mt-1 w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Storage Bin / Safe</label>
                <input
                  value={form.storageLocation}
                  onChange={(e) => setForm((f) => ({ ...f, storageLocation: e.target.value }))}
                  placeholder="e.g., Front Desk Safe #2"
                  className="mt-1 w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Room #</label>
                <input
                  value={form.roomNumber}
                  onChange={(e) => setForm((f) => ({ ...f, roomNumber: e.target.value }))}
                  placeholder="204"
                  className="mt-1 w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Possible Guest</label>
                <input
                  value={form.guestName}
                  onChange={(e) => setForm((f) => ({ ...f, guestName: e.target.value }))}
                  placeholder="Guest name"
                  className="mt-1 w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Guest Phone</label>
                <input
                  value={form.guestPhone}
                  onChange={(e) => setForm((f) => ({ ...f, guestPhone: e.target.value }))}
                  placeholder="+234…"
                  className="mt-1 w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white"
                />
              </div>
            </div>
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Description / Identifying Marks</label>
              <textarea
                rows={2}
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="Color, case, brand, condition…"
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Item Photo (stored offline-ready)</label>
              <div className="mt-1.5 flex items-center gap-3">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-white/20 bg-white/[0.03] px-3 py-2 text-xs text-slate-200 hover:bg-white/[0.07]">
                  <Camera className="h-4 w-4 text-[#E5C17B]" />
                  {form.photoUrl ? 'Replace Photo' : 'Attach / Take Photo'}
                  <input type="file" accept="image/*" capture="environment" className="hidden" onChange={handlePhotoSelect} />
                </label>
                {form.photoUrl && (
                  <div className="relative h-12 w-12 overflow-hidden rounded-lg border border-white/15">
                    <img src={form.photoUrl} alt="Preview" className="h-full w-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, photoUrl: '' }))}
                      className="absolute top-0.5 right-0.5 rounded-full bg-black/70 p-0.5 text-white"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                )}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCreateOpen(false)} className="rounded-xl border border-white/10 px-4 py-2 text-xs text-slate-300">Cancel</button>
              <button type="submit" disabled={submitting} className="rounded-xl bg-[#E5C17B] px-4 py-2 text-xs font-bold text-[#09090B] disabled:opacity-50">
                {submitting ? 'Saving…' : 'Save Found Item'}
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Store in Bin Dialog */}
      <Dialog open={!!storeItem} onOpenChange={(o) => !o && setStoreItem(null)}>
        <DialogContent className="bg-[#111216] border border-white/10 text-white max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-white">Store Item — {storeItem?.referenceCode}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 mt-1">
            <input
              value={storageInput}
              onChange={(e) => setStorageInput(e.target.value)}
              placeholder="e.g., Front Desk Safe #2 / HK Bin B"
              className="w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setStoreItem(null)} className="rounded-xl border border-white/10 px-3 py-1.5 text-xs text-slate-300">Cancel</button>
              <button
                type="button"
                disabled={submitting || !storageInput.trim()}
                onClick={() => void handleQuickAction(storeItem.id, { action: 'STORE', storageLocation: storageInput.trim() }, 'Item marked stored')}
                className="rounded-xl bg-[#E5C17B] px-3.5 py-1.5 text-xs font-bold text-[#09090B] disabled:opacity-50"
              >
                Save Location
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Mark Returned Dialog */}
      <Dialog open={!!returnItem} onOpenChange={(o) => !o && setReturnItem(null)}>
        <DialogContent className="bg-[#111216] border border-white/10 text-white max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-white">Return Item — {returnItem?.itemName}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 mt-1">
            <input
              value={returnForm.returnedToName}
              onChange={(e) => setReturnForm((f) => ({ ...f, returnedToName: e.target.value }))}
              placeholder="Recipient full name *"
              className="w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                value={returnForm.returnedToPhone}
                onChange={(e) => setReturnForm((f) => ({ ...f, returnedToPhone: e.target.value }))}
                placeholder="Phone number"
                className="w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white"
              />
              <input
                value={returnForm.returnedIdType}
                onChange={(e) => setReturnForm((f) => ({ ...f, returnedIdType: e.target.value }))}
                placeholder="ID verified"
                className="w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white"
              />
            </div>
            <textarea
              rows={2}
              value={returnForm.returnedNotes}
              onChange={(e) => setReturnForm((f) => ({ ...f, returnedNotes: e.target.value }))}
              placeholder="Handover notes / courier reference…"
              className="w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReturnItem(null)} className="rounded-xl border border-white/10 px-3 py-1.5 text-xs text-slate-300">Cancel</button>
              <button
                type="button"
                disabled={submitting || !returnForm.returnedToName.trim()}
                onClick={() => void handleQuickAction(returnItem.id, { action: 'RETURN', ...returnForm }, 'Item marked returned & verified')}
                className="rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-emerald-950 disabled:opacity-50"
              >
                Confirm Return
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Dispose Dialog */}
      <Dialog open={!!disposeItem} onOpenChange={(o) => !o && setDisposeItem(null)}>
        <DialogContent className="bg-[#111216] border border-white/10 text-white max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-white">Dispose Unclaimed Item</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 mt-1">
            <textarea
              rows={2}
              value={disposeReason}
              onChange={(e) => setDisposeReason(e.target.value)}
              placeholder="Reason (e.g., Unclaimed after 90 days per policy)"
              className="w-full rounded-xl border border-white/10 bg-[#09090B] px-3 py-2 text-xs text-white"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDisposeItem(null)} className="rounded-xl border border-white/10 px-3 py-1.5 text-xs text-slate-300">Cancel</button>
              <button
                type="button"
                disabled={submitting || !disposeReason.trim()}
                onClick={() => void handleQuickAction(disposeItem.id, { action: 'DISPOSE', disposedReason: disposeReason.trim() }, 'Item marked disposed')}
                className="rounded-xl bg-rose-500 px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-50"
              >
                Confirm Disposal
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Photo Preview Dialog */}
      <Dialog open={!!previewPhoto} onOpenChange={(o) => !o && setPreviewPhoto(null)}>
        <DialogContent className="bg-[#111216] border border-white/10 text-white max-w-xl rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-white">{previewPhoto?.title}</DialogTitle>
          </DialogHeader>
          {previewPhoto && (
            <img src={previewPhoto.url} alt={previewPhoto.title} className="w-full max-h-[70vh] object-contain rounded-xl bg-black/50" />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
