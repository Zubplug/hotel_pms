'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  ScanBarcode,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { HardwareBridge } from '@/lib/desktop/HardwareBridge';
import { invokeDesktop } from '@/lib/desktop/IpcBridge';
import {
  loadTerminalHardwareConfig,
  resetTerminalHardwareConfig,
  saveTerminalHardwareConfig,
  type BarcodeSuffix,
  type TerminalHardwareConfig,
  type ThermalPaperWidth,
} from '@/lib/spa/terminal-hardware';
import { useBarcodeScanner, type BarcodeScanMeta } from '@/lib/spa/useBarcodeScanner';
import {
  SpaPageHeader,
  SpaSectionCard,
} from '@/components/spa/admin/SpaAdminPrimitives';
import { cn } from '@/lib/utils';

interface DetectedPrinter {
  name: string;
  isDefault?: boolean;
}

export default function SpaPosHardwareSettingsPage() {
  const { isDesktopMode } = useLodgeCoreProvider();
  const [config, setConfig] = useState<TerminalHardwareConfig>(() => loadTerminalHardwareConfig());
  const [dirty, setDirty] = useState(false);

  const [detectedPrinters, setDetectedPrinters] = useState<DetectedPrinter[]>([]);
  const [savedPrinterId, setSavedPrinterId] = useState<string | null>(null);
  const [detectingPrinters, setDetectingPrinters] = useState(false);
  const [testingPrint, setTestingPrint] = useState(false);
  const [openingDrawer, setOpeningDrawer] = useState(false);
  const [saving, setSaving] = useState(false);

  const [lastScan, setLastScan] = useState<BarcodeScanMeta | null>(null);
  const [scanHistory, setScanHistory] = useState<BarcodeScanMeta[]>([]);

  useEffect(() => {
    setConfig(loadTerminalHardwareConfig());
  }, []);

  const hasHardwareBridge = typeof window !== 'undefined' && HardwareBridge.isAvailable();

  const buildLocalPrinterConfig = useCallback(
    (cfg: TerminalHardwareConfig) => {
      const printerName = cfg.printer.printerName.trim();
      const isSerial = /^COM\d+$/i.test(printerName);
      const ipMatch = printerName.match(/^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d+))?$/);
      const isNetwork = Boolean(ipMatch);
      return {
        ...(savedPrinterId ? { Id: savedPrinterId } : {}),
        Name: printerName || 'Spa Receipt Printer',
        PrinterRole: 'RECEIPT',
        ConnectionType: isSerial ? 'SERIAL' : isNetwork ? 'NETWORK' : 'USB',
        IpAddress: ipMatch ? ipMatch[1] : '',
        Port: ipMatch?.[2] ? Number(ipMatch[2]) : 9100,
        DevicePath: isNetwork ? null : printerName,
        BaudRate: 9600,
        PaperWidth: cfg.printer.paperWidth === '58mm' ? 32 : 48,
        IsActive: true,
        OpenCashDrawer: cfg.printer.autoOpenDrawer,
      };
    },
    [savedPrinterId],
  );

  const handleDetectPrinters = useCallback(
    async (silent = false) => {
      if (!hasHardwareBridge) {
        if (!silent) {
          toast.info('Connect from LodgeCore Desktop on Windows to auto-detect thermal printers.');
        }
        return;
      }
      setDetectingPrinters(true);
      try {
        const seen = new Set<string>();
        const found: DetectedPrinter[] = [];

        const pushPrinter = (name: string, isDefault = false) => {
          const trimmed = name.trim();
          if (!trimmed) return;
          const key = trimmed.toLowerCase();
          if (seen.has(key)) return;
          seen.add(key);
          found.push({ name: trimmed, isDefault });
        };

        // 1. Read saved SQLite printers (same source as FrontDesk & PMS POS)
        try {
          const savedRes = await invokeDesktop('hardware.getPrinters');
          const savedList = Array.isArray(savedRes?.data) ? savedRes.data : [];
          const receiptSaved =
            savedList.find((p: any) => String(p?.printerRole ?? p?.PrinterRole ?? '').toUpperCase() === 'RECEIPT') ??
            savedList[0];
          if (receiptSaved) {
            const existingId = receiptSaved.id ?? receiptSaved.Id ?? null;
            if (existingId) setSavedPrinterId(String(existingId));
            const savedTarget = String(receiptSaved.devicePath ?? receiptSaved.DevicePath ?? receiptSaved.name ?? receiptSaved.Name ?? '').trim();
            if (savedTarget) {
              pushPrinter(savedTarget, true);
              setConfig((prev) =>
                prev.printer.printerName
                  ? prev
                  : { ...prev, printer: { ...prev.printer, printerName: savedTarget } },
              );
            }
          }
          for (const item of savedList) {
            const n = String(item?.devicePath ?? item?.DevicePath ?? item?.name ?? item?.Name ?? '').trim();
            if (n) pushPrinter(n);
          }
        } catch {
          // continue to hardware discovery
        }

        // 2. Discover installed Windows printers & COM ports (returns { success, data: string[] })
        const res = await HardwareBridge.getAvailablePrinters();
        const raw = Array.isArray(res?.data)
          ? res.data
          : Array.isArray(res)
            ? res
            : Array.isArray((res as any)?.printers)
              ? (res as any).printers
              : [];

        for (const item of raw) {
          if (typeof item === 'string') {
            pushPrinter(item);
          } else if (item?.devicePath || item?.DevicePath || item?.name || item?.Name) {
            pushPrinter(
              String(item.devicePath ?? item.DevicePath ?? item.name ?? item.Name),
              Boolean(item.isDefault ?? item.IsDefault),
            );
          }
        }

        setDetectedPrinters(found);
        if (found.length > 0) {
          if (!silent) {
            toast.success(`Detected ${found.length} printer${found.length === 1 ? '' : 's'} on this terminal`);
          }
          setConfig((prev) => {
            if (prev.printer.printerName) return prev;
            const preferred = found.find((p) => p.isDefault) ?? found[0];
            return {
              ...prev,
              printer: { ...prev.printer, printerName: preferred.name },
            };
          });
        } else if (!silent) {
          toast.warning('No printers detected yet. You can type your Windows printer name manually.');
        }
      } catch (err: any) {
        if (!silent) {
          toast.error(err?.message || 'Unable to query terminal printers');
        }
      } finally {
        setDetectingPrinters(false);
      }
    },
    [hasHardwareBridge],
  );

  // Auto-discover installed printers on Desktop when opening Hardware settings
  useEffect(() => {
    if (hasHardwareBridge) {
      void handleDetectPrinters(true);
    }
  }, [hasHardwareBridge, handleDetectPrinters]);

  const updatePrinter = <K extends keyof TerminalHardwareConfig['printer']>(
    key: K,
    value: TerminalHardwareConfig['printer'][K],
  ) => {
    setConfig((prev) => ({
      ...prev,
      printer: { ...prev.printer, [key]: value },
    }));
    setDirty(true);
  };

  const updateScanner = <K extends keyof TerminalHardwareConfig['scanner']>(
    key: K,
    value: TerminalHardwareConfig['scanner'][K],
  ) => {
    setConfig((prev) => ({
      ...prev,
      scanner: { ...prev.scanner, [key]: value },
    }));
    setDirty(true);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const saved = saveTerminalHardwareConfig(config);
      setConfig(saved);
      if (hasHardwareBridge && saved.printer.printerName) {
        const res = await invokeDesktop('hardware.savePrinter', {
          config: JSON.stringify(buildLocalPrinterConfig(saved)),
        });
        if (!res?.success) {
          toast.error(res?.error || 'Saved locally, but could not register printer with Desktop service');
          return;
        }
        const savedId = res?.data?.id ?? res?.data?.Id ?? null;
        if (savedId) setSavedPrinterId(String(savedId));
      }
      setDirty(false);
      toast.success(
        hasHardwareBridge && saved.printer.printerName
          ? 'Printer registered with Desktop & hardware settings saved offline'
          : 'Terminal hardware settings saved locally (100% offline)',
      );
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save terminal hardware settings');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    const defaults = resetTerminalHardwareConfig();
    setConfig(defaults);
    setDirty(false);
    toast.success('Reset hardware settings to defaults');
  };

  const handleTestPrint = async () => {
    setTestingPrint(true);
    try {
      const printerPayload = buildLocalPrinterConfig(config);
      if (isDesktopMode) {
        if (!hasHardwareBridge) {
          toast.error('Terminal thermal printer bridge is unavailable on this desktop session.');
          return;
        }
        const res = await HardwareBridge.testPrinter(printerPayload);
        if (res && res.success === false) {
          toast.error(res.error || res.message || 'Test print failed — verify printer name and cable');
          return;
        }
        toast.success('Test slip sent to thermal printer');
        return;
      }
      if (hasHardwareBridge) {
        const res = await HardwareBridge.testPrinter(printerPayload);
        if (res && res.success === false) {
          toast.error(res.error || res.message || 'Test print failed — verify printer name and cable');
          return;
        }
        toast.success('Test slip sent to thermal printer');
      } else {
        toast.info('Desktop printer bridge not active here — opening browser print preview.');
        window.print();
      }
    } catch (err: any) {
      toast.error(err?.message || 'Test print failed — verify printer name and cable');
    } finally {
      setTestingPrint(false);
    }
  };

  const handleTestDrawer = async () => {
    if (!hasHardwareBridge) {
      toast.info('Cash drawer pulse requires LodgeCore Desktop on Windows.');
      return;
    }
    setOpeningDrawer(true);
    try {
      await HardwareBridge.openCashDrawer();
      toast.success('Cash drawer pulse sent');
    } catch (err: any) {
      toast.error(err?.message || 'Unable to open cash drawer');
    } finally {
      setOpeningDrawer(false);
    }
  };

  // Live barcode scanner test listener using current draft settings.
  useBarcodeScanner({
    configOverride: config.scanner,
    onScan: (code, meta) => {
      setLastScan(meta);
      setScanHistory((prev) => [meta, ...prev.slice(0, 7)]);
      toast.success(`Scanned: ${code} (${meta.avgIntervalMs} ms/key)`);
    },
  });

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1440px] space-y-5 overflow-x-hidden pb-6">
      <SpaPageHeader
        eyebrow="Offline Terminal Hardware"
        title="Printer & Barcode Scanner"
        description="Configure your local thermal receipt printer, cash drawer pulse, and physical USB/Bluetooth barcode scanner. Stored 100% offline on this terminal."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3 text-[11px] font-semibold text-emerald-200">
              <WifiOff className="h-3.5 w-3.5 shrink-0" />
              {isDesktopMode ? 'Desktop Offline Mode' : 'Local Browser Config'}
            </span>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3.5 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.09]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving}
              className={cn(
                'inline-flex h-10 items-center gap-1.5 rounded-xl px-4 text-xs font-bold transition disabled:opacity-50',
                dirty
                  ? 'bg-gradient-to-r from-emerald-400 to-teal-500 text-[#041410] hover:brightness-105'
                  : 'border border-emerald-400/35 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25',
              )}
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Saving…' : dirty ? 'Save Changes' : 'Saved'}
            </button>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Thermal Printer Setup */}
        <SpaSectionCard
          title="Thermal Receipt Printer"
          subtitle="Used for POS receipts, Shift X-Reading slips, and cash drawer kick pulses."
          icon={Printer}
        >
          <div className="space-y-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1">
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Windows Printer Name
                </label>
                <input
                  value={config.printer.printerName}
                  onChange={(e) => updatePrinter('printerName', e.target.value)}
                  placeholder="e.g. EPSON TM-T20III or POS-80C"
                  className="h-11 w-full rounded-xl border border-white/[0.11] bg-[#08111e] px-3 text-sm text-white placeholder:text-slate-500 outline-none focus:border-emerald-400/60"
                />
              </div>
              <button
                type="button"
                onClick={() => void handleDetectPrinters(false)}
                disabled={detectingPrinters}
                className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-white/[0.12] bg-white/[0.05] px-3.5 text-xs font-semibold text-slate-100 transition hover:bg-white/[0.1] disabled:opacity-50"
              >
                <RefreshCw className={cn('h-3.5 w-3.5', detectingPrinters && 'animate-spin')} />
                Detect Printers
              </button>
            </div>

            {detectedPrinters.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-medium text-slate-400">Detected on this PC</p>
                <div className="flex flex-wrap gap-2">
                  {detectedPrinters.map((p) => {
                    const selected = config.printer.printerName === p.name;
                    return (
                      <button
                        key={p.name}
                        type="button"
                        onClick={() => updatePrinter('printerName', p.name)}
                        className={cn(
                          'inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition',
                          selected
                            ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                            : 'border-white/[0.09] bg-[#08111e] text-slate-300 hover:border-white/20',
                        )}
                      >
                        {selected && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
                        <span className="break-all">{p.name}</span>
                        {p.isDefault && (
                          <span className="rounded bg-white/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-slate-300">
                            Default
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Paper Width
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(['58mm', '80mm'] as ThermalPaperWidth[]).map((w) => {
                    const selected = config.printer.paperWidth === w;
                    return (
                      <button
                        key={w}
                        type="button"
                        onClick={() => updatePrinter('paperWidth', w)}
                        className={cn(
                          'relative z-10 h-11 cursor-pointer select-none rounded-xl border text-xs font-bold transition',
                          selected
                            ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100 ring-1 ring-emerald-400/40'
                            : 'border-white/[0.1] bg-[#08111e] text-slate-300 hover:bg-white/[0.06]',
                        )}
                      >
                        {w}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Receipt Copies
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {([1, 2] as const).map((c) => {
                    const selected = Number(config.printer.copies) === c;
                    return (
                      <button
                        key={c}
                        type="button"
                        onClick={() => updatePrinter('copies', c)}
                        className={cn(
                          'relative z-10 h-11 cursor-pointer select-none rounded-xl border text-xs font-bold transition',
                          selected
                            ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100 ring-1 ring-emerald-400/40'
                            : 'border-white/[0.1] bg-[#08111e] text-slate-300 hover:bg-white/[0.06]',
                        )}
                      >
                        {c} {c === 1 ? 'Copy' : 'Copies'}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="space-y-2.5">
              <ToggleRow
                label="Auto-print receipt on checkout"
                description="Send completed receipts straight to the configured thermal printer."
                checked={config.printer.autoPrintReceipt}
                onChange={(v) => updatePrinter('autoPrintReceipt', v)}
              />
              <ToggleRow
                label="Auto-open cash drawer on cash sales"
                description="Trigger the RJ11 drawer kick pulse whenever a cash payment completes."
                checked={config.printer.autoOpenDrawer}
                onChange={(v) => updatePrinter('autoOpenDrawer', v)}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Receipt Footer Note
              </label>
              <input
                value={config.printer.receiptFooter}
                onChange={(e) => updatePrinter('receiptFooter', e.target.value)}
                placeholder="Thank you for visiting us!"
                className="h-11 w-full rounded-xl border border-white/[0.11] bg-[#08111e] px-3 text-sm text-white placeholder:text-slate-500 outline-none focus:border-emerald-400/60"
              />
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleTestPrint()}
                disabled={testingPrint}
                className="inline-flex h-11 flex-1 min-w-[140px] items-center justify-center gap-2 rounded-xl border border-[#d4a853]/35 bg-[#d4a853]/12 px-4 text-xs font-bold text-[#f0cf88] transition hover:bg-[#d4a853]/20 disabled:opacity-50"
              >
                <Printer className="h-4 w-4" />
                {testingPrint ? 'Sending Test…' : 'Test Print'}
              </button>
              <button
                type="button"
                onClick={() => void handleTestDrawer()}
                disabled={openingDrawer}
                className="inline-flex h-11 flex-1 min-w-[140px] items-center justify-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.05] px-4 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.1] disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4" />
                {openingDrawer ? 'Opening…' : 'Test Cash Drawer'}
              </button>
            </div>
          </div>
        </SpaSectionCard>

        {/* Physical Barcode Scanner Setup */}
        <SpaSectionCard
          title="Physical Barcode Scanner"
          subtitle="Works with any USB or Bluetooth HID barcode scanner — no drivers required."
          icon={ScanBarcode}
        >
          <div className="space-y-4">
            <ToggleRow
              label="Enable global barcode listener"
              description="Automatically detect fast scanner bursts on the POS Register even when the cursor is not in the barcode box."
              checked={config.scanner.enabled}
              onChange={(v) => updateScanner('enabled', v)}
            />

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Suffix Key
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(['Enter', 'Tab'] as BarcodeSuffix[]).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => updateScanner('suffix', s)}
                      className={cn(
                        'h-11 rounded-xl border text-xs font-bold transition',
                        config.scanner.suffix === s
                          ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                          : 'border-white/[0.09] bg-[#08111e] text-slate-300 hover:bg-white/[0.05]',
                      )}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Min Length
                </label>
                <input
                  type="number"
                  min={2}
                  max={24}
                  value={config.scanner.minLength}
                  onChange={(e) => updateScanner('minLength', Number(e.target.value || 4))}
                  className="h-11 w-full rounded-xl border border-white/[0.11] bg-[#08111e] px-3 text-sm font-bold text-white outline-none focus:border-emerald-400/60"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Max Speed (ms)
                </label>
                <input
                  type="number"
                  min={15}
                  max={250}
                  value={config.scanner.maxIntervalMs}
                  onChange={(e) => updateScanner('maxIntervalMs', Number(e.target.value || 65))}
                  className="h-11 w-full rounded-xl border border-white/[0.11] bg-[#08111e] px-3 text-sm font-bold text-white outline-none focus:border-emerald-400/60"
                />
              </div>
            </div>

            {/* Live Scanner Test Box */}
            <div className="rounded-2xl border border-dashed border-emerald-400/35 bg-[#06121b] p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      'h-2.5 w-2.5 rounded-full',
                      config.scanner.enabled
                        ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]'
                        : 'bg-slate-500',
                    )}
                  />
                  <p className="text-xs font-bold uppercase tracking-wider text-emerald-200">
                    Live Scanner Test
                  </p>
                </div>
                {scanHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setLastScan(null);
                      setScanHistory([]);
                    }}
                    className="text-[11px] font-medium text-slate-400 hover:text-white"
                  >
                    Clear
                  </button>
                )}
              </div>

              <p className="mt-1.5 text-xs text-slate-400">
                Point your barcode scanner at any product label or E-Gift Card and pull the trigger
                anywhere on this screen.
              </p>

              {lastScan ? (
                <div className="mt-3 rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="break-all font-mono text-base font-bold text-white">
                      {lastScan.code}
                    </span>
                    <span className="rounded-full bg-emerald-400/20 px-2.5 py-0.5 text-[10px] font-bold text-emerald-200">
                      {lastScan.avgIntervalMs} ms/key
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-emerald-100/80">
                    {lastScan.length} chars · total burst {lastScan.durationMs} ms ·{' '}
                    {new Date(lastScan.scannedAt).toLocaleTimeString()}
                  </p>
                </div>
              ) : (
                <div className="mt-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-4 text-center text-xs text-slate-500">
                  Waiting for barcode scan…
                </div>
              )}

              {scanHistory.length > 1 && (
                <div className="mt-3 space-y-1.5 border-t border-white/[0.06] pt-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Recent Scans
                  </p>
                  {scanHistory.slice(1, 5).map((item) => (
                    <div
                      key={`${item.code}-${item.scannedAt}`}
                      className="flex items-center justify-between gap-2 text-[11px]"
                    >
                      <span className="truncate font-mono text-slate-300">{item.code}</span>
                      <span className="shrink-0 tabular-nums text-slate-500">
                        {item.avgIntervalMs} ms · {new Date(item.scannedAt).toLocaleTimeString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </SpaSectionCard>
      </div>
    </div>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#08111e] p-3 text-left transition hover:border-white/[0.16]"
    >
      <div className="min-w-0">
        <p className="text-xs font-semibold text-white">{label}</p>
        <p className="mt-0.5 text-[11px] leading-snug text-slate-400">{description}</p>
      </div>
      <span
        className={cn(
          'relative flex h-6 w-11 shrink-0 items-center rounded-full border transition',
          checked
            ? 'border-emerald-400/60 bg-emerald-500/30'
            : 'border-white/15 bg-white/[0.06]',
        )}
      >
        <span
          className={cn(
            'h-4 w-4 rounded-full bg-white shadow transition-transform',
            checked ? 'translate-x-5' : 'translate-x-1',
          )}
        />
      </span>
    </button>
  );
}
