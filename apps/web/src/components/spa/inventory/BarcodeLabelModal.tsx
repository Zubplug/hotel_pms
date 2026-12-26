'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Grid3X3,
  Loader2,
  Minus,
  Plus,
  Printer,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { isValidEan13 } from '@/lib/spa/code-gen';
import {
  buildLabelPrintDocumentHtml,
  DEFAULT_LABEL_OPTIONS,
  encodeEan13Bits,
  getLabelPreset,
  LABEL_PRESETS,
  MAX_TOTAL_LABELS,
  printBarcodeLabelsViaIframe,
  type LabelFieldOptions,
  type LabelPresetId,
  type LabelPrintItem,
} from '@/lib/spa/barcode-print';
import { formatNaira } from '@/lib/spa/phase2-types';

export function BarcodeSvg({ code, className = '' }: { code: string; className?: string }) {
  const eanBits = useMemo(() => encodeEan13Bits(code), [code]);

  if (!eanBits) {
    return (
      <div className={`flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white px-4 py-2.5 text-slate-900 ${className}`}>
        <span className="font-mono text-sm font-bold tracking-[0.16em]">{code}</span>
        <span className="mt-0.5 text-[10px] uppercase tracking-wider text-slate-500">Custom Code</span>
      </div>
    );
  }

  const barWidth = 2;
  const quietZone = 18;
  const width = eanBits.length * barWidth + quietZone * 2;
  const height = 70;

  const rects: Array<{ x: number; h: number }> = [];
  for (let i = 0; i < eanBits.length; i++) {
    if (eanBits[i] !== '1') continue;
    const isGuard = i < 3 || (i >= 45 && i < 50) || i >= eanBits.length - 3;
    rects.push({ x: quietZone + i * barWidth, h: isGuard ? 54 : 46 });
  }

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={`h-auto w-full max-w-[240px] bg-white ${className}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={`EAN-13 barcode ${code}`}
    >
      <rect x="0" y="0" width={width} height={height} fill="#ffffff" />
      {rects.map((bar, idx) => (
        <rect key={idx} x={bar.x} y="3" width={barWidth} height={bar.h} fill="#000000" />
      ))}
      <text x="7" y="65" fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace" fontSize="11" fontWeight="700" fill="#000000">
        {code[0]}
      </text>
      <text
        x={quietZone + 24}
        y="65"
        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        fontSize="11"
        fontWeight="700"
        letterSpacing="2.2"
        fill="#000000"
      >
        {code.slice(1, 7)}
      </text>
      <text
        x={quietZone + 118}
        y="65"
        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        fontSize="11"
        fontWeight="700"
        letterSpacing="2.2"
        fill="#000000"
      >
        {code.slice(7)}
      </text>
    </svg>
  );
}

const PRESET_STORAGE_KEY = 'lodgecore.spa.labelPreset';

export function BarcodeLabelModal({
  open,
  onClose,
  items,
  storeName,
}: {
  open: boolean;
  onClose: () => void;
  items: LabelPrintItem[];
  storeName?: string | null;
}) {
  const [queue, setQueue] = useState<LabelPrintItem[]>([]);
  const [presetId, setPresetId] = useState<LabelPresetId>('thermal-50x30');
  const [skipSlots, setSkipSlots] = useState(0);
  const [options, setOptions] = useState<LabelFieldOptions>(DEFAULT_LABEL_OPTIONS);
  const [printing, setPrinting] = useState(false);
  const [copied, setCopied] = useState<'sku' | 'barcode' | null>(null);

  useEffect(() => {
    if (!open) return;
    setQueue(items.filter((i) => i.barcode?.trim()));
    setSkipSlots(0);
    // Auto-enable batch/expiry toggle when opened right after receiving a batch
    const hasBatch = items.some((i) => Boolean(i.batchNumber?.trim() || i.expiryDate?.trim()));
    setOptions((prev) => ({
      ...prev,
      showBatchExpiry: hasBatch ? true : prev.showBatchExpiry,
    }));
    try {
      const saved = window.localStorage.getItem(PRESET_STORAGE_KEY) as LabelPresetId | null;
      if (saved && LABEL_PRESETS.some((p) => p.id === saved)) {
        setPresetId(saved);
      }
    } catch {
      // ignore storage errors
    }
  }, [open, items]);

  const preset = useMemo(() => getLabelPreset(presetId), [presetId]);
  const totalLabels = useMemo(
    () => queue.reduce((sum, item) => sum + Math.max(0, Math.floor(Number(item.copies) || 0)), 0),
    [queue],
  );
  const cappedLabels = Math.min(totalLabels, MAX_TOTAL_LABELS);
  const previewItem = queue[0] ?? null;
  const perSheet = preset.columns * preset.rows;
  const sheetCount =
    preset.kind === 'A4_SHEET'
      ? Math.max(1, Math.ceil((skipSlots + cappedLabels) / perSheet))
      : cappedLabels;

  if (!open || queue.length === 0) return null;

  const updateCopies = (id: string, nextCopies: number) => {
    const safe = Math.max(0, Math.min(MAX_TOTAL_LABELS, Math.floor(nextCopies) || 0));
    setQueue((prev) => prev.map((item) => (item.id === id ? { ...item, copies: safe } : item)));
  };

  const removeItem = (id: string) => {
    setQueue((prev) => prev.filter((item) => item.id !== id));
  };

  const handlePresetChange = (nextId: LabelPresetId) => {
    setPresetId(nextId);
    setSkipSlots(0);
    try {
      window.localStorage.setItem(PRESET_STORAGE_KEY, nextId);
    } catch {
      // ignore
    }
  };

  const handleCopy = (kind: 'sku' | 'barcode', value: string) => {
    void navigator.clipboard?.writeText(value);
    setCopied(kind);
    toast.success(kind === 'sku' ? 'SKU copied' : 'Barcode copied');
    setTimeout(() => setCopied(null), 1500);
  };

  const handlePrint = async () => {
    if (cappedLabels <= 0) {
      toast.error('Set at least 1 label copy to print.');
      return;
    }
    setPrinting(true);
    try {
      const html = buildLabelPrintDocumentHtml({
        items: queue,
        preset,
        options,
        storeName,
        skipSlots: preset.kind === 'A4_SHEET' ? skipSlots : 0,
      });
      await printBarcodeLabelsViaIframe(html);
      if (totalLabels > MAX_TOTAL_LABELS) {
        toast.info(`Capped print job at ${MAX_TOTAL_LABELS} labels.`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to open print preview');
    } finally {
      setPrinting(false);
    }
  };

  const isSingle = queue.length === 1;
  const previewIsEan = previewItem ? isValidEan13(previewItem.barcode) : false;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-5">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Print barcode labels"
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#08111e] text-slate-100 shadow-2xl"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] bg-[#0a1526] px-5 py-4">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#d894a3]">
              Isolated Vector Label Print
            </p>
            <h2 className="mt-0.5 truncate text-base font-bold text-white">
              {isSingle ? 'Print Barcode Label' : `Batch Print Labels (${queue.length} products)`}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close label modal"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.04] text-slate-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="grid flex-1 grid-cols-1 gap-5 overflow-y-auto p-5 lg:grid-cols-12">
          {/* Left: Live Sticker Preview & Layout Info */}
          <div className="space-y-4 lg:col-span-5">
            <div>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Label Preview ({preset.shortLabel})
              </p>
              {previewItem && (
                <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-white px-4 py-4 text-center text-slate-900 shadow-sm">
                  {(options.showStoreName && storeName) || (options.showBrandVariant && (previewItem.brand || previewItem.variantLabel)) ? (
                    <p className="max-w-full truncate text-[9.5px] font-bold uppercase tracking-wider text-slate-500">
                      {[
                        options.showStoreName ? storeName : null,
                        options.showBrandVariant ? previewItem.brand : null,
                        options.showBrandVariant ? previewItem.variantLabel : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  ) : null}
                  <p className="mt-0.5 text-sm font-bold leading-tight text-black">
                    {previewItem.name}
                  </p>
                  <div className="mt-2 flex w-full justify-center">
                    <BarcodeSvg code={previewItem.barcode} />
                  </div>
                  {options.showBatchExpiry && (previewItem.batchNumber || previewItem.expiryDate) && (
                    <p className="mt-1 font-mono text-[9.5px] text-slate-700">
                      {[
                        previewItem.batchNumber ? `Lot ${previewItem.batchNumber}` : null,
                        previewItem.expiryDate ? `Exp ${previewItem.expiryDate.slice(0, 10)}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                  {(options.showSku || options.showPrice) && (
                    <div className="mt-2 flex w-full items-center justify-between gap-2 border-t border-slate-200 pt-1.5 text-[11px]">
                      <span className="truncate font-mono font-semibold text-slate-700">
                        {options.showSku ? previewItem.sku || '' : ''}
                      </span>
                      <span className="shrink-0 font-bold text-black">
                        {options.showPrice && previewItem.retailPrice != null && previewItem.retailPrice > 0
                          ? formatNaira(previewItem.retailPrice)
                          : ''}
                      </span>
                    </div>
                  )}
                </div>
              )}
              <p className="mt-2 text-[11px] text-slate-400">
                {previewIsEan
                  ? 'Vector GS1 EAN-13 (#000 on #FFF with quiet zone) — prints crisp at 203 dpi.'
                  : 'Custom product code label (non-EAN-13).'}
              </p>
            </div>

            {/* A4 Sheet Slot Map Preview */}
            {preset.kind === 'A4_SHEET' && (
              <div className="rounded-xl border border-white/[0.08] bg-[#0c1624] p-3">
                <div className="mb-2 flex items-center justify-between text-[11px]">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-slate-200">
                    <Grid3X3 className="h-3.5 w-3.5 text-teal-300" />
                    Sheet 1 Layout ({preset.columns}×{preset.rows})
                  </span>
                  <span className="text-slate-400">
                    {sheetCount} sheet{sheetCount === 1 ? '' : 's'} total
                  </span>
                </div>
                <div
                  className="grid gap-1"
                  style={{ gridTemplateColumns: `repeat(${preset.columns}, minmax(0, 1fr))` }}
                >
                  {Array.from({ length: perSheet }).map((_, idx) => {
                    const isSkipped = idx < skipSlots;
                    const isFilled = !isSkipped && idx < skipSlots + cappedLabels;
                    return (
                      <div
                        key={idx}
                        className={`h-2.5 rounded-xs border ${
                          isSkipped
                            ? 'border-dashed border-slate-600 bg-transparent'
                            : isFilled
                              ? 'border-teal-400/50 bg-teal-400/35'
                              : 'border-white/[0.08] bg-white/[0.03]'
                        }`}
                      />
                    );
                  })}
                </div>
                <p className="mt-2 text-[10px] text-slate-400">
                  Dashed = skipped used slots · Teal = printed labels
                </p>
              </div>
            )}

            {/* Single-item Copy Helpers */}
            {isSingle && previewItem && (
              <div className="grid grid-cols-2 gap-2 text-xs">
                {previewItem.sku && (
                  <button
                    type="button"
                    onClick={() => handleCopy('sku', previewItem.sku!)}
                    className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] font-medium text-slate-200 hover:bg-white/[0.08]"
                  >
                    {copied === 'sku' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5 text-slate-400" />}
                    Copy SKU
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleCopy('barcode', previewItem.barcode)}
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] font-medium text-slate-200 hover:bg-white/[0.08]"
                >
                  {copied === 'barcode' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5 text-slate-400" />}
                  Copy Barcode
                </button>
              </div>
            )}
          </div>

          {/* Right: Paper Preset, Field Toggles & Print Queue */}
          <div className="space-y-4 text-xs lg:col-span-7">
            {/* Printer / Paper Preset */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className={preset.kind === 'A4_SHEET' ? '' : 'sm:col-span-2'}>
                <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Printer / Label Size
                </label>
                <select
                  value={presetId}
                  onChange={(e) => handlePresetChange(e.target.value as LabelPresetId)}
                  className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#0c1624] px-3 text-xs text-white outline-none focus:border-teal-400/60"
                >
                  {LABEL_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>

              {preset.kind === 'A4_SHEET' && (
                <div>
                  <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Skip Used Slots (0–{perSheet - 1})
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={perSheet - 1}
                    value={skipSlots}
                    onChange={(e) =>
                      setSkipSlots(
                        Math.max(0, Math.min(perSheet - 1, Math.floor(Number(e.target.value) || 0))),
                      )
                    }
                    className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#0c1624] px-3 text-xs tabular-nums text-white outline-none focus:border-teal-400/60"
                  />
                </div>
              )}
            </div>

            {/* Label Fields */}
            <div>
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Include On Label
              </p>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { key: 'showPrice', label: 'Retail Price' },
                    { key: 'showSku', label: 'SKU' },
                    { key: 'showBrandVariant', label: 'Brand / Size' },
                    { key: 'showBatchExpiry', label: 'Lot / Expiry' },
                    { key: 'showStoreName', label: 'Spa Name' },
                  ] as const
                ).map((toggle) => {
                  const active = options[toggle.key];
                  return (
                    <button
                      key={toggle.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        setOptions((prev) => ({ ...prev, [toggle.key]: !prev[toggle.key] }))
                      }
                      className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-semibold transition ${
                        active
                          ? 'border-teal-400/40 bg-teal-500/15 text-teal-200'
                          : 'border-white/[0.08] bg-[#0c1624] text-slate-400 hover:text-white'
                      }`}
                    >
                      {active && <Check className="h-3 w-3" />}
                      {toggle.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Print Queue */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Label Queue ({cappedLabels} total)
                </p>
                {queue.some((i) => (i.onHand ?? 0) > 0) && (
                  <button
                    type="button"
                    onClick={() =>
                      setQueue((prev) =>
                        prev.map((i) => ({
                          ...i,
                          copies: i.onHand && i.onHand > 0 ? Math.min(MAX_TOTAL_LABELS, Math.ceil(i.onHand)) : i.copies,
                        })),
                      )
                    }
                    className="text-[11px] font-semibold text-teal-300 hover:underline"
                  >
                    Match On-Hand Qty
                  </button>
                )}
              </div>

              <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                {queue.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#0c1624] p-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-white">{item.name}</p>
                      <p className="truncate font-mono text-[10px] text-slate-400">
                        {item.barcode}
                        {item.sku ? ` · ${item.sku}` : ''}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => updateCopies(item.id, item.copies - 1)}
                        aria-label="Decrease copies"
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.1] bg-[#08111e] text-slate-300 hover:text-white"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <input
                        type="number"
                        min={0}
                        max={MAX_TOTAL_LABELS}
                        value={item.copies}
                        onChange={(e) => updateCopies(item.id, Number(e.target.value))}
                        className="h-7 w-14 rounded-lg border border-white/[0.1] bg-[#08111e] text-center text-xs font-bold tabular-nums text-white outline-none focus:border-teal-400/60"
                      />
                      <button
                        type="button"
                        onClick={() => updateCopies(item.id, item.copies + 1)}
                        aria-label="Increase copies"
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.1] bg-[#08111e] text-slate-300 hover:text-white"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                      {!isSingle && (
                        <button
                          type="button"
                          onClick={() => removeItem(item.id)}
                          aria-label="Remove from queue"
                          className="ml-1 flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.08] text-rose-300 hover:bg-rose-500/15"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] bg-[#0a1526] px-5 py-3.5 text-xs">
          <span className="text-slate-400">
            {preset.kind === 'A4_SHEET'
              ? `${cappedLabels} label${cappedLabels === 1 ? '' : 's'} across ${sheetCount} A4 sheet${sheetCount === 1 ? '' : 's'}`
              : `${cappedLabels} thermal label${cappedLabels === 1 ? '' : 's'} (${preset.shortLabel})`}
            {totalLabels > MAX_TOTAL_LABELS ? ` · max ${MAX_TOTAL_LABELS}/job` : ''}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded-xl border border-white/[0.11] px-4 font-semibold text-slate-300 hover:bg-white/[0.06]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={printing || cappedLabels <= 0}
              onClick={() => void handlePrint()}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-gradient-to-r from-teal-400 to-emerald-400 px-5 font-bold text-slate-950 hover:brightness-105 disabled:opacity-50"
            >
              {printing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Printer className="h-3.5 w-3.5" />}
              Print {cappedLabels} Label{cappedLabels === 1 ? '' : 's'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
