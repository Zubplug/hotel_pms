'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Printer, Plus, Trash2, Wifi, CheckCircle, XCircle, Loader2,
  ChevronRight, Settings2, ArrowLeft, Search, CreditCard,
  Zap, Monitor, Radio, ChevronDown, X, AlertTriangle,
} from 'lucide-react';
import { invokeDesktop } from '@/lib/desktop/IpcBridge';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { useProperty } from '@/components/PropertyProvider';
import { useGuestAccessMode } from '@/components/frontdesk/useGuestAccessMode';
import { useRouter } from 'next/navigation';
import { goBack } from '@/lib/frontdesk-navigation';
import {
  FrontDeskHeroHeader,
  FrontDeskPanel,
  FrontDeskEmptyState,
} from '@/components/frontdesk/frontdesk-ui';
import {
  FRONTDESK_INPUT_CLASS,
  FRONTDESK_SELECT_CONTENT_CLASS,
  FRONTDESK_SELECT_TRIGGER_CLASS,
  FrontDeskModalCallout,
  FrontDeskModalHeader,
} from '@/components/frontdesk/frontdesk-modal-shell';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

// ─── Types ──────────────────────────────────────────────────────────────────
interface PrinterConfig {
  id: string;
  name: string;
  printerRole: 'RECEIPT' | 'KITCHEN' | 'FRONTDESK';
  connectionType: 'NETWORK' | 'USB' | 'SERIAL';
  devicePath: string;
  baudRate: number;
  ipAddress: string;
  port: number;
  paperWidth: number;
  hotelName: string;
  hotelAddress: string;
  outletId: string | null;
  openCashDrawer: boolean;
  isActive: boolean;
}

type TestStatus = 'idle' | 'testing' | 'success' | 'failed';

const ROLES = [
  { value: 'FRONTDESK', label: 'Front Desk Printer', desc: 'Prints folios and reservation documents', color: 'bg-violet-500', dot: 'bg-violet-500' },
  { value: 'RECEIPT',   label: 'Receipt Printer',    desc: 'Prints customer receipts at checkout',  color: 'bg-blue-500',   dot: 'bg-blue-500'   },
];

const PAPER_WIDTHS = [
  { value: 32, label: '58mm (32 chars)' },
  { value: 48, label: '80mm (48 chars)' },
];

const BLANK_PRINTER: Omit<PrinterConfig, 'id'> = {
  name: '', printerRole: 'FRONTDESK', connectionType: 'NETWORK',
  devicePath: '', baudRate: 9600, ipAddress: '', port: 9100,
  paperWidth: 48, hotelName: '', hotelAddress: '',
  outletId: null, openCashDrawer: false, isActive: true,
};

// ─── Lock Providers ──────────────────────────────────────────────────────────
const LOCK_PROVIDERS = [
  { value: 'deluns',  label: 'Deluns',                 sub: 'Standard RFID lock system',        icon: '🔒' },
  { value: 'rfv2016', label: 'RFV2016',                sub: 'RF-based keycard encoder v2016',   icon: '📡' },
  { value: 'hslock',  label: 'HsLock',                 sub: 'HsLock hotel keycard system',      icon: '🏨' },
  { value: 'xeeder',  label: 'Xeeder',                 sub: 'Xeeder smart lock platform',       icon: '⚡' },
  { value: 'prousb',  label: 'ACS Hotel / proUSB',     sub: 'Q508 proUSB card encoder (China)', icon: '🔑' },
];

// ─── Custom Searchable Dropdown ──────────────────────────────────────────────
function ProviderDropdown({
  value, onChange, disabled,
}: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const current = LOCK_PROVIDERS.find(p => p.value === value) ?? LOCK_PROVIDERS[0];
  const filtered = LOCK_PROVIDERS.filter(p =>
    p.label.toLowerCase().includes(query.toLowerCase()) ||
    p.sub.toLowerCase().includes(query.toLowerCase())
  );

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false); setQuery('');
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 60);
  }, [open]);

  return (
    <div ref={ref} className="relative w-full">
      {/* Trigger */}
      <button
        type="button"
        disabled={disabled}
        onClick={() => { setOpen(o => !o); setQuery(''); }}
        className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl border bg-[#060b16] transition-all text-left group
          ${open
            ? 'border-indigo-400/60 ring-2 ring-indigo-500/20 shadow-lg shadow-indigo-950/40'
            : 'border-white/[0.1] hover:border-white/[0.2] hover:bg-[#0b1324]'}
          ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
      >
        <span className="text-xl shrink-0">{current.icon}</span>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-white truncate">{current.label}</p>
          <p className="text-[11px] text-slate-400 truncate">{current.sub}</p>
        </div>
        <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform duration-200 shrink-0 ${open ? 'rotate-180 text-indigo-300' : ''}`} />
      </button>

      {/* Dropdown Panel */}
      {open && (
        <div className="absolute top-full left-0 right-0 mt-2 z-50 bg-[#0b1324] border border-white/[0.12] rounded-2xl shadow-2xl shadow-black/70 overflow-hidden backdrop-blur-xl">
          {/* Search */}
          <div className="p-3 border-b border-white/[0.08]">
            <div className="flex items-center gap-2.5 px-3 py-2 bg-[#060b16] rounded-xl border border-white/[0.1] focus-within:border-indigo-400/60 transition-colors">
              <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <input
                ref={inputRef}
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search providers..."
                className="flex-1 bg-transparent text-sm text-white placeholder-slate-500 outline-none"
              />
              {query && (
                <button type="button" onClick={() => setQuery('')} className="text-slate-400 hover:text-white">
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Options */}
          <div className="max-h-64 overflow-y-auto py-1.5">
            {filtered.length === 0 ? (
              <div className="px-4 py-6 text-center text-sm text-slate-400">No providers match your search</div>
            ) : filtered.map(p => (
              <button
                key={p.value}
                type="button"
                onClick={() => { onChange(p.value); setOpen(false); setQuery(''); }}
                className={`w-full flex items-center gap-3 px-4 py-3 text-left transition-colors
                  ${value === p.value
                    ? 'bg-indigo-500/15'
                    : 'hover:bg-white/[0.04]'}`}
              >
                <span className="text-xl shrink-0">{p.icon}</span>
                <div className="flex-1 min-w-0">
                  <p className={`text-sm font-medium truncate ${value === p.value ? 'text-indigo-300' : 'text-white'}`}>{p.label}</p>
                  <p className="text-[11px] text-slate-400 truncate">{p.sub}</p>
                </div>
                {value === p.value && <CheckCircle className="w-4 h-4 text-indigo-400 shrink-0" />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── ProUSB Settings Modal ───────────────────────────────────────────────────
function ProUsbSettingsModal({ onClose }: { onClose: () => void }) {
  const [hotelCode, setHotelCode] = useState('');
  const [usbPort, setUsbPort] = useState('1');
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<'idle' | 'saved' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const [discovered, setDiscovered] = useState<string | null>(null);

  useEffect(() => {
    invokeDesktop('hardware.getExtendedSettings').then((res: unknown) => {
      const data = typeof res === 'string' ? JSON.parse(res) : (res as { data?: { proUsbHotelCode?: string; proUsbPort?: string } });
      if (data?.data) {
        setHotelCode(data.data.proUsbHotelCode ?? '');
        setUsbPort(data.data.proUsbPort ?? '1');
        setDiscovered(data.data.proUsbHotelCode || null);
      }
      setLoaded(true);
    }).catch(() => setLoaded(true));
  }, []);

  const handleSave = async () => {
    setSaving(true); setStatus('idle');
    try {
      const res: unknown = await invokeDesktop('hardware.setExtendedSettings', {
        proUsbHotelCode: hotelCode.trim(),
        proUsbPort: usbPort.trim(),
      });
      const data = typeof res === 'string' ? JSON.parse(res) : (res as { success?: boolean; error?: string });
      if (data?.success) {
        setStatus('saved');
        setTimeout(() => { setStatus('idle'); onClose(); }, 1800);
      } else { setStatus('error'); setErrorMsg(data?.error ?? 'Save failed'); }
    } catch (e: unknown) { setStatus('error'); setErrorMsg(e instanceof Error ? e.message : 'Unknown error'); }
    setSaving(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
      onClick={e => e.target === e.currentTarget && onClose()}
    >
      <div className="w-full max-w-md bg-[#0b1324] border border-white/[0.12] rounded-2xl shadow-2xl shadow-black/70 overflow-hidden text-slate-100">
        <FrontDeskModalHeader
          icon={<CreditCard className="h-5 w-5" />}
          eyebrow="ACS Hotel · Q508"
          title="proUSB Lock Settings"
          subtitle="Configure the encoder connection for this terminal."
          tone="indigo"
          onClose={onClose}
        />

        {/* Body */}
        <div className="px-6 py-5 space-y-5">
          {!loaded ? (
            <div className="h-12 rounded-xl bg-white/[0.04] animate-pulse" />
          ) : discovered ? (
            <FrontDeskModalCallout tone="emerald" icon={<CheckCircle className="h-4 w-4" />} title="Hotel code saved">
              Code <span className="font-mono font-bold text-white">{discovered}</span> is active. Update below if needed.
            </FrontDeskModalCallout>
          ) : (
            <FrontDeskModalCallout tone="cyan" icon={<Zap className="h-4 w-4" />} title="Auto-discovery active">
              Leave blank — agent reads <span className="font-mono text-white">dlsCoID</span> from <span className="font-mono text-white">System.ini</span> automatically.
            </FrontDeskModalCallout>
          )}

          {/* Hotel Code */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              Hotel Code
              <span className="ml-2 font-mono text-[10px] px-1.5 py-0.5 bg-white/[0.06] border border-white/[0.08] rounded text-slate-300">dlsCoID</span>
              <span className="ml-2 font-normal text-slate-500">— blank = auto-discover</span>
            </label>
            <input
              id="prousb-hotel-code"
              type="number"
              value={hotelCode}
              onChange={e => setHotelCode(e.target.value)}
              placeholder="e.g. 7823"
              className={`${FRONTDESK_INPUT_CLASS} font-mono`}
            />
            <p className="mt-1.5 text-[11px] text-slate-500">
              Find this in <span className="font-mono text-slate-300">C:\CardLock\System.ini</span> -&gt; <span className="font-mono text-slate-300">[SYSTEM] dlsCoID</span>
            </p>
          </div>

          {/* USB Port */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              USB Encoder Port <span className="font-normal text-slate-500">— almost always 1</span>
            </label>
            <div className="flex gap-2">
              {[1, 2, 3, 4].map(n => (
                <button key={n} type="button" onClick={() => setUsbPort(String(n))}
                  className={`flex-1 py-2.5 rounded-xl border text-sm font-mono font-semibold transition-all
                    ${usbPort === String(n)
                      ? 'border-indigo-400/60 bg-indigo-500/20 text-indigo-200 shadow-sm'
                      : 'border-white/[0.1] bg-[#060b16] text-slate-400 hover:border-white/[0.2] hover:text-white'}`}
                >{n}</button>
              ))}
            </div>
          </div>

          {status === 'saved' && (
            <FrontDeskModalCallout tone="emerald" icon={<CheckCircle className="h-4 w-4" />}>
              Settings saved — restart desktop to apply.
            </FrontDeskModalCallout>
          )}
          {status === 'error' && (
            <FrontDeskModalCallout tone="rose" icon={<XCircle className="h-4 w-4" />}>
              {errorMsg}
            </FrontDeskModalCallout>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-white/[0.08] bg-[#080e1c] flex gap-3">
          <button type="button" onClick={onClose} className="flex-1 py-2.5 rounded-xl border border-white/[0.12] bg-white/[0.03] text-sm font-medium text-slate-300 hover:bg-white/[0.08] hover:text-white transition-colors">
            Cancel
          </button>
          <button
            id="prousb-save-btn"
            type="button"
            onClick={handleSave}
            disabled={saving || status === 'saved'}
            className="flex-1 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold transition-colors disabled:opacity-60 flex items-center justify-center gap-2 shadow-lg shadow-indigo-950/40"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}
            {saving ? 'Saving...' : status === 'saved' ? 'Saved!' : 'Save Settings'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Printer Card ────────────────────────────────────────────────────────────
function PrinterCard({ printer, onEdit, onDelete }: {
  printer: PrinterConfig; onEdit: () => void; onDelete: () => void;
}) {
  const [testStatus, setTestStatus] = useState<TestStatus>('idle');
  const [testMsg, setTestMsg] = useState('');
  const role = ROLES.find(r => r.value === printer.printerRole) ?? ROLES[0];

  const handleTest = async () => {
    setTestStatus('testing');
    try {
      const res = await invokeDesktop('hardware.testPrinter', { config: JSON.stringify(printer) });
      if (res?.success) { setTestStatus('success'); setTestMsg(res.message ?? 'Connected!'); }
      else              { setTestStatus('failed');  setTestMsg(res?.error ?? 'Connection failed'); }
    } catch { setTestStatus('failed'); setTestMsg('Could not reach printer'); }
    setTimeout(() => setTestStatus('idle'), 4000);
  };

  const connLabel = printer.connectionType === 'NETWORK'
    ? `${printer.ipAddress}:${printer.port}`
    : printer.devicePath || '—';

  return (
    <div className="group relative bg-[#111216] border border-white/[0.08] rounded-2xl overflow-hidden shadow-lg shadow-black/25 hover:border-[#E5C17B]/30 transition-all duration-200">
      {/* Top accent */}
      <div className={`h-1 w-full ${role.color}`} />

      <div className="p-5">
        <div className="flex items-start justify-between gap-2 mb-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 bg-white/[0.05] border border-white/[0.08] rounded-xl flex items-center justify-center shrink-0">
              <Printer className="w-5 h-5 text-slate-200" />
            </div>
            <div className="min-w-0">
              <h3 className="font-semibold text-white text-sm leading-tight truncate">{printer.name}</h3>
              <span className="text-[11px] text-slate-400">{role.label}</span>
            </div>
          </div>
          {printer.isActive ? (
            <span className="flex items-center gap-1.5 text-[10px] font-semibold text-emerald-300 bg-emerald-500/15 border border-emerald-400/25 px-2.5 py-1 rounded-full shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" /> Active
            </span>
          ) : (
            <span className="text-[10px] font-semibold text-slate-400 bg-white/[0.05] border border-white/[0.08] px-2.5 py-1 rounded-full shrink-0">Inactive</span>
          )}
        </div>

        {/* Meta */}
        <div className="space-y-2 mb-4 rounded-xl bg-[#060b16] border border-white/[0.06] p-3">
          <div className="flex justify-between items-center gap-2">
            <span className="text-[11px] text-slate-400 flex items-center gap-1.5">
              {printer.connectionType === 'NETWORK' ? <Wifi className="w-3 h-3 text-cyan-400" /> : <Radio className="w-3 h-3 text-indigo-400" />}
              {printer.connectionType}
            </span>
            <span className="text-[11px] font-mono text-slate-200 bg-white/[0.05] border border-white/[0.08] px-2 py-0.5 rounded-md truncate max-w-[180px]">{connLabel}</span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-[11px] text-slate-400">Paper</span>
            <span className="text-[11px] font-mono text-slate-200">{printer.paperWidth === 32 ? '58mm' : '80mm'}</span>
          </div>
        </div>

        {/* Test feedback */}
        {testStatus !== 'idle' && (
          <div className={`mb-3 flex items-center gap-2 text-xs px-3 py-2 rounded-xl border ${
            testStatus === 'testing' ? 'bg-cyan-500/10 border-cyan-400/25 text-cyan-300' :
            testStatus === 'success' ? 'bg-emerald-500/10 border-emerald-400/25 text-emerald-300' :
            'bg-rose-500/10 border-rose-400/25 text-rose-300'
          }`}>
            {testStatus === 'testing' && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
            {testStatus === 'success' && <CheckCircle className="w-3.5 h-3.5 shrink-0" />}
            {testStatus === 'failed'  && <XCircle    className="w-3.5 h-3.5 shrink-0" />}
            <span className="truncate">{testStatus === 'testing' ? 'Connecting...' : testMsg}</span>
          </div>
        )}

        <div className="flex gap-2">
          <button type="button" onClick={handleTest} disabled={testStatus === 'testing'}
            className="flex-1 flex items-center justify-center gap-1.5 py-2 text-xs font-semibold text-slate-200 border border-white/[0.1] bg-white/[0.04] rounded-xl hover:bg-white/[0.09] transition-colors disabled:opacity-60">
            {testStatus === 'testing' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wifi className="w-3.5 h-3.5 text-cyan-400" />}
            Test
          </button>
          <button type="button" onClick={onEdit}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-200 border border-white/[0.1] bg-white/[0.04] rounded-xl hover:bg-white/[0.09] transition-colors">
            <Settings2 className="w-3.5 h-3.5 text-indigo-300" /> Edit
          </button>
          <button type="button" onClick={onDelete}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-rose-300 border border-rose-500/25 bg-rose-500/10 rounded-xl hover:bg-rose-500/20 transition-colors">
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Printer Form Modal ──────────────────────────────────────────────────────
function PrinterForm({ initial, onSave, onCancel, saving }: {
  initial: Partial<PrinterConfig>;
  onSave: (p: Omit<PrinterConfig, 'id'> & { id?: string }) => void;
  onCancel: () => void;
  saving: boolean;
}) {
  const [form, setForm] = useState<Omit<PrinterConfig, 'id'> & { id?: string }>({ ...BLANK_PRINTER, ...initial });
  const [availablePorts, setAvailablePorts] = useState<string[]>([]);
  const [discovering, setDiscovering] = useState(false);
  const set = (key: string, val: unknown) => setForm(f => ({ ...f, [key]: val }));

  const discoverPrinters = async () => {
    setDiscovering(true);
    try {
      const res = await invokeDesktop('hardware.getAvailableHardwarePrinters');
      if (res?.success && Array.isArray(res.data)) setAvailablePorts(res.data);
    } catch { /* ignore */ }
    setDiscovering(false);
  };

  useEffect(() => { if (form.connectionType !== 'NETWORK') void discoverPrinters(); }, [form.connectionType]);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-md p-4"
      onClick={e => e.target === e.currentTarget && onCancel()}>
      <div className="w-full max-w-lg bg-[#0b1324] border border-white/[0.12] rounded-2xl shadow-2xl shadow-black/70 overflow-hidden text-slate-100">
        <FrontDeskModalHeader
          icon={<Printer className="w-5 h-5" />}
          eyebrow="Terminal Peripheral"
          title={form.id ? 'Edit Printer' : 'Add Printer'}
          subtitle="Configure a thermal printer for this terminal"
          tone="indigo"
          onClose={onCancel}
        />

        <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
          {/* Name */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Printer Name *</label>
            <input value={form.name} onChange={e => set('name', e.target.value)}
              placeholder="e.g. Front Desk Receipt Printer"
              className={FRONTDESK_INPUT_CLASS} />
          </div>

          {/* Role */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-2">Printer Role *</label>
            <div className="grid grid-cols-2 gap-2.5">
              {ROLES.map(r => (
                <button key={r.value} type="button" onClick={() => set('printerRole', r.value)}
                  className={`p-3.5 rounded-xl border text-left transition-all ${
                    form.printerRole === r.value
                      ? 'border-indigo-400/60 bg-indigo-500/15'
                      : 'border-white/[0.08] bg-[#060b16] hover:border-white/[0.2]'}`}>
                  <div className={`w-2 h-2 rounded-full ${r.dot} mb-1.5`} />
                  <p className="text-xs font-semibold text-white">{r.label}</p>
                  <p className="text-[10px] text-slate-400 mt-0.5 leading-tight">{r.desc}</p>
                </button>
              ))}
            </div>
          </div>

          {/* Connection Type */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-2">Connection *</label>
            <div className="flex gap-2">
              {(['NETWORK', 'USB', 'SERIAL'] as const).map(type => (
                <button key={type} type="button" onClick={() => set('connectionType', type)}
                  className={`flex-1 py-2.5 rounded-xl border text-xs font-semibold transition-all ${
                    form.connectionType === type
                      ? 'border-indigo-400/60 bg-indigo-500/20 text-indigo-200'
                      : 'border-white/[0.08] bg-[#060b16] text-slate-400 hover:border-white/[0.2] hover:text-white'}`}>
                  {type}
                </button>
              ))}
            </div>
          </div>

          {/* IP/Port */}
          {form.connectionType === 'NETWORK' && (
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">IP Address *</label>
                <input value={form.ipAddress} onChange={e => set('ipAddress', e.target.value)} placeholder="192.168.1.100"
                  className={`${FRONTDESK_INPUT_CLASS} font-mono`} />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">Port</label>
                <input type="number" value={form.port} onChange={e => set('port', Number(e.target.value))}
                  className={`${FRONTDESK_INPUT_CLASS} font-mono`} />
              </div>
            </div>
          )}

          {/* USB/Serial */}
          {form.connectionType !== 'NETWORK' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-300">Detected Devices *</label>
                <button type="button" onClick={discoverPrinters} disabled={discovering}
                  className="text-xs text-indigo-300 font-medium flex items-center gap-1 hover:text-indigo-200">
                  {discovering && <Loader2 className="w-3 h-3 animate-spin" />} Refresh
                </button>
              </div>
              {availablePorts.length > 0 ? (
                <Select value={form.devicePath} onValueChange={(val) => set('devicePath', val ?? '')}>
                  <SelectTrigger className={FRONTDESK_SELECT_TRIGGER_CLASS}>
                    <SelectValue placeholder="Select a device..." />
                  </SelectTrigger>
                  <SelectContent className={FRONTDESK_SELECT_CONTENT_CLASS}>
                    {availablePorts.map(p => (
                      <SelectItem key={p} value={p} className="focus:bg-white/[0.08] focus:text-white">
                        {p}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <FrontDeskModalCallout tone="amber" icon={<AlertTriangle className="h-3.5 w-3.5" />}>
                  No devices found automatically. Enter device path manually below.
                </FrontDeskModalCallout>
              )}
              <input value={form.devicePath} onChange={e => set('devicePath', e.target.value)}
                placeholder={form.connectionType === 'USB' ? 'e.g. USB001' : 'e.g. COM3'}
                className={`${FRONTDESK_INPUT_CLASS} font-mono`} />
              {form.connectionType === 'SERIAL' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">Baud Rate</label>
                  <input type="number" value={form.baudRate} onChange={e => set('baudRate', Number(e.target.value))}
                    className={`${FRONTDESK_INPUT_CLASS} font-mono`} />
                </div>
              )}
            </div>
          )}

          {/* Paper Width */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-2">Paper Width</label>
            <div className="flex gap-2">
              {PAPER_WIDTHS.map(w => (
                <button key={w.value} type="button" onClick={() => set('paperWidth', w.value)}
                  className={`flex-1 py-2.5 rounded-xl border text-xs font-semibold transition-all ${
                    form.paperWidth === w.value
                      ? 'border-indigo-400/60 bg-indigo-500/20 text-indigo-200'
                      : 'border-white/[0.08] bg-[#060b16] text-slate-400 hover:border-white/[0.2] hover:text-white'}`}>
                  {w.label}
                </button>
              ))}
            </div>
          </div>

          {/* Hotel Name */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Hotel / Property Name</label>
            <input value={form.hotelName} onChange={e => set('hotelName', e.target.value)} placeholder="Grand Palace Hotel"
              className={FRONTDESK_INPUT_CLASS} />
          </div>

          {/* Hotel Address */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Address Line</label>
            <input value={form.hotelAddress} onChange={e => set('hotelAddress', e.target.value)} placeholder="123 Victoria Island, Lagos"
              className={FRONTDESK_INPUT_CLASS} />
          </div>

          {/* Cash Drawer */}
          {form.printerRole === 'RECEIPT' && (
            <label className="flex items-center justify-between p-4 bg-[#060b16] border border-white/[0.08] rounded-xl cursor-pointer">
              <div>
                <p className="text-sm font-medium text-white">Open Cash Drawer on Print</p>
                <p className="text-xs text-slate-400 mt-0.5">Kicks the drawer each time a receipt prints</p>
              </div>
              <button type="button" onClick={() => set('openCashDrawer', !form.openCashDrawer)}
                className={`relative w-11 h-6 rounded-full transition-colors ${form.openCashDrawer ? 'bg-indigo-600' : 'bg-white/15'}`}>
                <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${form.openCashDrawer ? 'translate-x-5' : 'translate-x-0'}`} />
              </button>
            </label>
          )}

          {/* Active */}
          <label className="flex items-center justify-between p-4 bg-[#060b16] border border-white/[0.08] rounded-xl cursor-pointer">
            <div>
              <p className="text-sm font-medium text-white">Active</p>
              <p className="text-xs text-slate-400 mt-0.5">Disable to temporarily stop printing to this printer</p>
            </div>
            <button type="button" onClick={() => set('isActive', !form.isActive)}
              className={`relative w-11 h-6 rounded-full transition-colors ${form.isActive ? 'bg-indigo-600' : 'bg-white/15'}`}>
              <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${form.isActive ? 'translate-x-5' : 'translate-x-0'}`} />
            </button>
          </label>
        </div>

        <div className="px-6 py-4 border-t border-white/[0.08] bg-[#080e1c] flex gap-3">
          <button type="button" onClick={onCancel}
            className="flex-1 py-2.5 rounded-xl border border-white/[0.12] bg-white/[0.03] text-sm font-medium text-slate-300 hover:bg-white/[0.08] hover:text-white transition-colors">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onSave(form)}
            disabled={saving || !form.name.trim() || (form.connectionType === 'NETWORK' && !form.ipAddress.trim()) || (form.connectionType !== 'NETWORK' && !form.devicePath?.trim())}
            className="flex-1 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold transition-colors disabled:opacity-60 flex items-center justify-center gap-2 shadow-lg shadow-indigo-950/40">
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            {saving ? 'Saving...' : 'Save Printer'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Main Page ───────────────────────────────────────────────────────────────
export default function HardwareSettingsPage() {
  const router = useRouter();
  const { isDesktopMode } = useLodgeCoreProvider();
  const { propertyId } = useProperty();
  const { isManualKeyMode, isAccessModeLoading } = useGuestAccessMode(propertyId);
  const [printers,  setPrinters]  = useState<PrinterConfig[]>([]);
  const [lockStatus, setLockStatus] = useState<{ configuredProvider: string; activeProvider: string; restartRequired: boolean } | null>(null);
  const [loading,   setLoading]   = useState(true);
  const [showForm,  setShowForm]  = useState(false);
  const [editPrinter, setEditPrinter] = useState<Partial<PrinterConfig> | null>(null);
  const [saving,    setSaving]    = useState(false);
  const [savingLock, setSavingLock] = useState(false);
  const [showProUsb, setShowProUsb] = useState(false);

  const loadHardware = async () => {
    if (!isDesktopMode) { setLoading(false); return; }
    try {
      const res = await invokeDesktop('hardware.getPrinters');
      if (res?.success) setPrinters((res.data ?? []).filter((p: PrinterConfig) => p.printerRole === 'FRONTDESK' || p.printerRole === 'RECEIPT'));
      if (!isManualKeyMode) {
        const lockRes = await invokeDesktop('hardware.getLockProvider');
        if (lockRes) setLockStatus(typeof lockRes === 'string' ? JSON.parse(lockRes) : lockRes);
      } else setLockStatus(null);
    } catch { /* ignore */ }
    setLoading(false);
  };

  useEffect(() => { loadHardware(); }, [isDesktopMode, isManualKeyMode]);

  const handleLockChange = async (provider: string) => {
    setSavingLock(true);
    try {
      const res = await invokeDesktop('hardware.setLockProvider', { provider });
      if (res) setLockStatus(typeof res === 'string' ? JSON.parse(res) : res);
    } catch { /* ignore */ }
    setSavingLock(false);
  };

  const handleSave = async (form: Omit<PrinterConfig, 'id'> & { id?: string }) => {
    setSaving(true);
    try {
      const res = await invokeDesktop('hardware.savePrinter', { config: JSON.stringify(form) });
      if (res?.success) { setShowForm(false); setEditPrinter(null); await loadHardware(); }
    } catch { /* ignore */ }
    setSaving(false);
  };

  const handleDelete = async (id: string) => {
    try { await invokeDesktop('hardware.deletePrinter', { id }); await loadHardware(); } catch { /* ignore */ }
  };

  const currentProvider = LOCK_PROVIDERS.find(p => p.value === lockStatus?.configuredProvider);

  // ── Not desktop ─────────────────────────────────────────────────────────
  if (!isDesktopMode) {
    return (
      <div className="min-h-screen bg-[#09090B] text-[#F8F6F0]">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-12">
          <FrontDeskEmptyState
            icon={<Monitor className="h-7 w-7 text-indigo-300" />}
            title="Desktop App Only"
            description="Hardware configuration (USB keycard encoders and local thermal printers) is only available inside the LodgeCore Desktop App."
            action={
              <Link
                href="/frontdesk"
                onClick={e => { e.preventDefault(); goBack(router, '/frontdesk'); }}
                className="inline-flex items-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.04] px-4 py-2.5 text-sm font-semibold text-slate-200 hover:bg-white/[0.08] hover:text-white transition-colors"
              >
                <ArrowLeft className="h-4 w-4" />
                Back to Front Desk
              </Link>
            }
          />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#09090B] text-[#F8F6F0]">
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        <FrontDeskHeroHeader
          eyebrow="Front Desk · Terminal Hardware"
          title="Hardware Settings"
          description={isManualKeyMode ? 'Configure local thermal receipt printers for this workstation. Electronic keycard hardware is not used by this property.' : 'Configure keycard lock encoders and local thermal receipt printers for this workstation.'}
          pulseTone={lockStatus?.restartRequired ? 'amber' : 'emerald'}
          statusBadge={
            lockStatus
              ? `${currentProvider?.label ?? lockStatus.configuredProvider} · ${printers.length} printer${printers.length === 1 ? '' : 's'}`
              : 'Desktop Terminal'
          }
          actions={
            <div className="flex flex-wrap items-center gap-2.5">
              <Link
                href="/frontdesk"
                onClick={e => { e.preventDefault(); goBack(router, '/frontdesk'); }}
                className="inline-flex items-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.08] hover:text-white transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                Back
              </Link>
              <button
                type="button"
                onClick={() => { setEditPrinter(null); setShowForm(true); }}
                className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-semibold rounded-xl transition-colors shadow-lg shadow-indigo-950/50"
              >
                <Plus className="w-4 h-4" /> Add Printer
              </button>
            </div>
          }
        />

        {/* ── Lock System Card ──────────────────────────────────────────── */}
        {!isAccessModeLoading && !isManualKeyMode && <FrontDeskPanel
          eyebrow="Keycard Access"
          title="Keycard Lock System"
          subtitle="Select the lock system driver and inspect active encoder runtime status"
          icon={<CreditCard className="w-4 h-4" />}
          tone="indigo"
          bodyClassName="p-0"
        >
          <div className="grid md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-white/[0.08]">
            {/* Left: Provider Selector */}
            <div className="p-6">
              <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-3">Select Provider</p>
              <ProviderDropdown
                value={lockStatus?.configuredProvider ?? 'deluns'}
                onChange={handleLockChange}
                disabled={savingLock}
              />
              {savingLock && (
                <div className="mt-3 flex items-center gap-2 text-xs text-indigo-300">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Applying driver...
                </div>
              )}

              {/* proUSB configure button */}
              {lockStatus?.configuredProvider?.toLowerCase() === 'prousb' && (
                <button
                  id="prousb-configure-btn"
                  type="button"
                  onClick={() => setShowProUsb(true)}
                  className="mt-4 w-full flex items-center justify-between px-4 py-3 rounded-xl border border-indigo-400/30 bg-indigo-500/10 hover:bg-indigo-500/20 transition-colors group"
                >
                  <div className="flex items-center gap-3">
                    <span className="text-lg">🔑</span>
                    <div className="text-left">
                      <p className="text-xs font-semibold text-indigo-200">Configure proUSB Encoder</p>
                      <p className="text-[11px] text-indigo-300/80 mt-0.5">Hotel code · USB port</p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-indigo-300 group-hover:translate-x-0.5 transition-transform" />
                </button>
              )}
            </div>

            {/* Right: Status Panel */}
            <div className="p-6 bg-[#060b16]/50">
              <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-3">Runtime Status</p>

              {lockStatus ? (
                <div className="space-y-4">
                  {/* Provider info chip */}
                  {currentProvider && (
                    <div className="flex items-center gap-3 p-3.5 rounded-xl bg-[#0b1324] border border-white/[0.08]">
                      <span className="text-2xl">{currentProvider.icon}</span>
                      <div>
                        <p className="text-sm font-semibold text-white">{currentProvider.label}</p>
                        <p className="text-[11px] text-slate-400">{currentProvider.sub}</p>
                      </div>
                    </div>
                  )}

                  <div className="space-y-2 rounded-xl bg-[#0b1324] border border-white/[0.06] p-3.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-400">Configured</span>
                      <span className="font-mono font-semibold text-slate-100 capitalize">{lockStatus.configuredProvider}</span>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-400">Active (running)</span>
                      <span className="font-mono font-semibold text-emerald-300 capitalize">{lockStatus.activeProvider}</span>
                    </div>
                  </div>

                  {lockStatus.restartRequired ? (
                    <FrontDeskModalCallout tone="amber" icon={<AlertTriangle className="w-3.5 h-3.5" />}>
                      Restart LodgeCore Desktop to apply the new lock system.
                    </FrontDeskModalCallout>
                  ) : (
                    <FrontDeskModalCallout tone="emerald" icon={<CheckCircle className="w-3.5 h-3.5" />}>
                      Provider is active and running.
                    </FrontDeskModalCallout>
                  )}
                </div>
              ) : loading ? (
                <div className="space-y-3">
                  {[1, 2, 3].map(n => <div key={n} className="h-8 bg-white/[0.04] rounded-lg animate-pulse" />)}
                </div>
              ) : (
                <p className="text-sm text-slate-400">Lock system status unavailable.</p>
              )}
            </div>
          </div>
        </FrontDeskPanel>}

        {!isAccessModeLoading && isManualKeyMode && (
          <FrontDeskPanel
            eyebrow="Manual Room Access"
            title="Electronic keycards are not enabled"
            subtitle="This property issues physical room keys through its normal front-desk procedure."
            icon={<CreditCard className="w-4 h-4" />}
            tone="indigo"
          >
            <div className="p-6 text-sm leading-relaxed text-slate-300">
              Guest check-in, room moves, stay extensions, checkout, folio posting and audit history remain available. No encoder driver, master card, card read, card erase, or re-encode action is required.
            </div>
          </FrontDeskPanel>
        )}

        {/* ── Printers Section ──────────────────────────────────────────── */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-500/15 border border-cyan-400/25 text-cyan-300">
                <Printer className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-bold text-white uppercase tracking-wider">Configured Printers</h2>
                  {printers.length > 0 && (
                    <span className="text-[10px] font-bold text-indigo-200 bg-indigo-500/20 border border-indigo-400/30 px-2 py-0.5 rounded-full tabular-nums">
                      {printers.length}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-400">Thermal printers bound to this front desk terminal</p>
              </div>
            </div>
          </div>

          {loading ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3].map(n => <div key={n} className="h-52 bg-[#0b1324] rounded-2xl border border-white/[0.08] animate-pulse" />)}
            </div>
          ) : printers.length === 0 ? (
            <FrontDeskEmptyState
              icon={<Printer className="w-7 h-7 text-slate-400" />}
              title="No Printers Configured"
              description="Add a thermal printer to start printing receipts and folios from this terminal."
              action={
                <button type="button" onClick={() => { setEditPrinter(null); setShowForm(true); }}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold rounded-xl transition-colors">
                  <Plus className="w-4 h-4" /> Add First Printer
                </button>
              }
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {printers.map(p => (
                <PrinterCard key={p.id} printer={p}
                  onEdit={() => { setEditPrinter(p); setShowForm(true); }}
                  onDelete={() => handleDelete(p.id)}
                />
              ))}
              {/* Add another */}
              <button type="button" onClick={() => { setEditPrinter(null); setShowForm(true); }}
                className="h-full min-h-[190px] flex flex-col items-center justify-center gap-3 border-2 border-dashed border-white/[0.12] bg-[#0b1324]/40 rounded-2xl hover:border-indigo-400/50 hover:bg-indigo-500/[0.06] transition-all group">
                <div className="w-12 h-12 rounded-xl bg-white/[0.05] border border-white/[0.08] group-hover:bg-indigo-500/20 group-hover:border-indigo-400/30 flex items-center justify-center transition-colors">
                  <Plus className="w-5 h-5 text-slate-400 group-hover:text-indigo-300 transition-colors" />
                </div>
                <p className="text-sm font-medium text-slate-400 group-hover:text-indigo-300 transition-colors">Add Printer</p>
              </button>
            </div>
          )}
        </section>

        {/* ── Role legend ───────────────────────────────────────────────── */}
        {printers.length > 0 && (
          <div className="flex items-center gap-6 flex-wrap rounded-2xl border border-white/[0.08] bg-[#0b1324]/70 px-4 py-3">
            {ROLES.map(r => (
              <div key={r.value} className="flex items-center gap-2 text-xs text-slate-400">
                <div className={`w-2 h-2 rounded-full ${r.dot}`} />
                <span className="font-semibold text-slate-200">{r.label}</span>
                <span>— {r.desc}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── Modals ────────────────────────────────────────────────────────── */}
      {showForm && (
        <PrinterForm
          initial={editPrinter ?? {}}
          onSave={handleSave}
          onCancel={() => { setShowForm(false); setEditPrinter(null); }}
          saving={saving}
        />
      )}
      {showProUsb && <ProUsbSettingsModal onClose={() => setShowProUsb(false)} />}
    </div>
  );
}
