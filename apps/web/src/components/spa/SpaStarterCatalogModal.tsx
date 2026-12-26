'use client';

import React, { useMemo, useState } from 'react';
import { Check, Loader2, Package, Sparkles, WifiOff } from 'lucide-react';
import { toast } from 'sonner';
import { SpaModal } from '@/components/spa/admin/SpaModal';
import { STARTER_PACKS, STARTER_PRESETS } from '@/lib/spa/starter-catalog';
import { cn } from '@/lib/utils';

type StarterImportResponse = {
  ok?: boolean;
  activateImmediately?: boolean;
  imported?: {
    categoriesCreated: number;
    servicesCreated: number;
    servicesSkipped: number;
    variantsCreated: number;
    addonsCreated: number;
    retailCreated: number;
    retailSkipped: number;
    retailNeedsOutlet: boolean;
  };
};

export function SpaStarterCatalogModal({
  open,
  onOpenChange,
  spaLocationId,
  existingServiceCodes,
  isDesktopMode,
  mutateSetup,
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  spaLocationId: string;
  existingServiceCodes: string[];
  isDesktopMode: boolean;
  mutateSetup: (
    endpoint: string,
    method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    body?: unknown,
  ) => Promise<{ data: unknown; error: string | null }>;
  onImported: () => Promise<void>;
}) {
  const [selectedKeys, setSelectedKeys] = useState<string[]>([
    'massages',
    'facials',
    'body_treatments',
    'hydrotherapy',
    'rituals',
  ]);
  const [activateImmediately, setActivateImmediately] = useState(false);
  const [importing, setImporting] = useState(false);

  const existingCodeSet = useMemo(() => new Set(existingServiceCodes), [existingServiceCodes]);

  const totals = useMemo(() => {
    let servicesToAdd = 0;
    let retailSelected = 0;
    let addonsSelected = 0;
    for (const pack of STARTER_PACKS) {
      if (!selectedKeys.includes(pack.key)) continue;
      servicesToAdd += pack.services.filter((s) => !existingCodeSet.has(s.code)).length;
      retailSelected += pack.retailProducts.length;
      addonsSelected += pack.addons.length;
    }
    return { servicesToAdd, retailSelected, addonsSelected };
  }, [selectedKeys, existingCodeSet]);

  function togglePack(key: string) {
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key],
    );
  }

  async function handleImport() {
    if (isDesktopMode) {
      toast.error('Starter catalog import requires an online connection.');
      return;
    }
    if (!spaLocationId) {
      toast.error('Select a Spa branch first.');
      return;
    }
    if (selectedKeys.length === 0) {
      toast.error('Select at least one starter pack to import.');
      return;
    }

    setImporting(true);
    const res = await mutateSetup('services/starter-catalog', 'POST', {
      spaLocationId,
      packKeys: selectedKeys,
      activateImmediately,
    });
    setImporting(false);

    if (res.error) {
      toast.error(res.error);
      return;
    }

    const payload = res.data as StarterImportResponse | null;
    const stats = payload?.imported;
    if (stats) {
      const parts: string[] = [];
      if (stats.servicesCreated > 0) parts.push(`${stats.servicesCreated} services`);
      if (stats.variantsCreated > 0) parts.push(`${stats.variantsCreated} variants`);
      if (stats.addonsCreated > 0) parts.push(`${stats.addonsCreated} add-ons`);
      if (stats.retailCreated > 0) parts.push(`${stats.retailCreated} retail products`);

      if (parts.length > 0) {
        toast.success(
          `Added ${parts.join(', ')}${activateImmediately ? ' (live)' : ' as paused drafts'}.`,
        );
      } else {
        toast.info('All selected starter items were already in your catalog.');
      }

      if (stats.retailNeedsOutlet) {
        toast.warning('Link a POS outlet to this Spa branch to import retail products.');
      }
    } else {
      toast.success('Starter catalog imported.');
    }

    await onImported();
    onOpenChange(false);
  }

  return (
    <SpaModal
      open={open}
      onOpenChange={onOpenChange}
      eyebrow="Quick Onboarding"
      title="Load Starter Catalog"
      subtitle="Pick the service & retail packs your business actually offers. Existing items and customized prices are never overwritten."
      maxWidth="max-w-3xl"
      footer={
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[11px] text-slate-400">
            {selectedKeys.length} pack{selectedKeys.length === 1 ? '' : 's'} selected ·{' '}
            <span className="text-slate-200">{totals.servicesToAdd} new services</span>
            {totals.addonsSelected > 0 ? ` · ${totals.addonsSelected} add-ons` : ''}
            {totals.retailSelected > 0 ? ` · ${totals.retailSelected} retail items` : ''}
          </p>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              disabled={importing}
              className="rounded-xl border border-white/[0.12] px-4 py-2 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.06] disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleImport()}
              disabled={importing || isDesktopMode || selectedKeys.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#d894a3] to-[#c47a8b] px-4 py-2 text-xs font-semibold text-[#15080d] transition hover:brightness-105 disabled:opacity-50"
            >
              {importing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Importing…
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5" />
                  Import Selected Packs
                </>
              )}
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {isDesktopMode && (
          <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            <WifiOff className="h-4 w-4 shrink-0" />
            Starter catalog import is managed from the online web manager portal.
          </div>
        )}

        {/* Quick Presets */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Presets:
          </span>
          {STARTER_PRESETS.map((preset) => (
            <button
              key={preset.key}
              type="button"
              onClick={() => setSelectedKeys(preset.packKeys)}
              className="rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:border-[#d894a3]/40 hover:bg-[#d894a3]/10 hover:text-white"
            >
              {preset.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setSelectedKeys([])}
            className="rounded-lg px-2 py-1 text-[11px] font-medium text-slate-400 transition hover:text-white"
          >
            Clear
          </button>
        </div>

        {/* Pack Cards */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {STARTER_PACKS.map((pack) => {
            const checked = selectedKeys.includes(pack.key);
            const totalSvc = pack.services.length;
            const alreadyAddedSvc = pack.services.filter((s) => existingCodeSet.has(s.code)).length;
            const allAdded = totalSvc > 0 && alreadyAddedSvc === totalSvc;
            const isRetail = pack.department === 'RETAIL';

            return (
              <button
                key={pack.key}
                type="button"
                onClick={() => togglePack(pack.key)}
                className={cn(
                  'flex items-start gap-3 rounded-2xl border p-3 text-left transition',
                  checked
                    ? 'border-[#d894a3]/50 bg-[#d894a3]/[0.09]'
                    : 'border-white/[0.08] bg-[#0c1624] hover:border-white/[0.16] hover:bg-white/[0.03]',
                )}
              >
                <span
                  className={cn(
                    'mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border',
                    checked
                      ? 'border-[#d894a3] bg-[#d894a3] text-[#15080d]'
                      : 'border-white/25 bg-transparent',
                  )}
                >
                  {checked && <Check className="h-3 w-3" />}
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-white">
                      {isRetail && <Package className="h-3.5 w-3.5 text-amber-300" />}
                      {pack.label}
                    </span>
                    {allAdded ? (
                      <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                        All added
                      </span>
                    ) : alreadyAddedSvc > 0 ? (
                      <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold text-sky-300">
                        {alreadyAddedSvc}/{totalSvc} added
                      </span>
                    ) : (
                      <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-medium text-slate-400">
                        {isRetail ? `${pack.retailProducts.length} items` : `${totalSvc} services`}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] leading-relaxed text-slate-400">{pack.description}</p>
                </div>
              </button>
            );
          })}
        </div>

        {/* Publish Mode Toggle */}
        <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-teal-500/25 bg-teal-500/[0.06] p-3 text-xs">
          <input
            type="checkbox"
            checked={!activateImmediately}
            onChange={(e) => setActivateImmediately(!e.target.checked)}
            className="mt-0.5 accent-teal-400"
          />
          <span className="space-y-0.5">
            <span className="block font-semibold text-teal-200">
              Import as Paused Drafts (Recommended)
            </span>
            <span className="block text-[11px] leading-relaxed text-slate-300">
              Review and adjust the starter NGN prices before turning them active on your POS and online booking portal. Uncheck to publish immediately.
            </span>
          </span>
        </label>
      </div>
    </SpaModal>
  );
}
