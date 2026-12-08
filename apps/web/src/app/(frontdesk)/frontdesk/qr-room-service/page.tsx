'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useProperty } from '@/components/PropertyProvider';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { useNavigationModules } from '@/lib/auth/useNavigationModules';
import { goBack } from '@/lib/frontdesk-navigation';
import {
  ArrowLeft, QrCode, Printer, Search, Hotel, CheckCircle2,
  RefreshCw, Grid3X3, LayoutList, Eye, Loader2,
  Smartphone, Wifi, Star,
} from 'lucide-react';
import { QRCodeSVG, QRCodeCanvas } from 'qrcode.react';

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

/** Strip building/floor prefix: "1.3.302" → "302" */
function formatRoomNo(raw: string): string {
  if (!raw) return '';
  const parts = raw.split('.');
  return parts.length > 1 ? parts[parts.length - 1] : raw;
}

/** Build the signed room-service URL (token carries propertyId+roomId in HMAC). */
function buildRoomServiceUrl(token: string, roomNo: string): string {
  const base =
    process.env.NEXT_PUBLIC_WEBSITE_URL ||
    (typeof window !== 'undefined' ? window.location.origin : 'https://pms.zubplug.com.ng');
  return `${base}/room-service?t=${encodeURIComponent(token)}&rn=${encodeURIComponent(roomNo)}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Tent Card — screen preview (QRCodeSVG = inline SVG, fully offline)
// ─────────────────────────────────────────────────────────────────────────────
function TentCard({ room, token, propertyName }: {
  room: { id: string; number: string; name?: string; roomType?: { name: string } };
  token: string;
  propertyName: string;
}) {
  const url = token ? buildRoomServiceUrl(token, room.number) : '';
  const displayNo = formatRoomNo(room.number);
  return (
    <div
      className="tent-card bg-white rounded-2xl overflow-hidden shadow-xl border border-slate-200 w-[320px] shrink-0"
      style={{ pageBreakInside: 'avoid', breakInside: 'avoid' }}
    >
      {/* Dark header */}
      <div className="bg-[#09152d] px-5 pt-5 pb-4 text-white text-center relative overflow-hidden">
        <div className="absolute -right-8 -top-8 w-24 h-24 rounded-full bg-amber-500/10" />
        <div className="absolute -left-4 -bottom-4 w-16 h-16 rounded-full bg-cyan-500/10" />
        <div className="relative">
          <div className="flex items-center justify-center gap-2 mb-1">
            <Hotel className="w-4 h-4 text-amber-400" />
            <span className="text-xs font-bold text-amber-400/80 uppercase tracking-widest">In-Room Dining</span>
          </div>
          <h2 className="text-xl font-black tracking-tight">{propertyName}</h2>
          <p className="text-slate-400 text-xs mt-0.5">Room Service · Available 24/7</p>
        </div>
      </div>

      {/* QR Code — client-side SVG, no external network call */}
      <div className="bg-white px-6 py-5 flex flex-col items-center gap-3">
        <div className="bg-slate-50 p-3 rounded-2xl border-2 border-amber-200 shadow-inner">
          {url
            ? <QRCodeSVG value={url} size={160} level="M" includeMargin={false} />
            : <div className="w-[160px] h-[160px] flex items-center justify-center text-center text-slate-300 text-xs px-4">{typeof navigator !== 'undefined' && !navigator.onLine ? 'Connect once to refresh QR token' : 'Generating…'}</div>
          }
        </div>
        <div className="text-center">
          <div className="text-3xl font-black text-slate-900 tracking-tight">Room {displayNo}</div>
          {room.roomType?.name && (
            <div className="text-xs text-slate-400 font-medium mt-0.5">{room.roomType.name}</div>
          )}
        </div>
      </div>

      {/* Instructions */}
      <div className="bg-amber-50 border-t border-amber-100 px-5 py-4 text-center">
        <div className="flex items-center justify-center gap-2 mb-2">
          <Smartphone className="w-4 h-4 text-amber-600" />
          <span className="text-xs font-bold text-amber-800">How to order</span>
        </div>
        <ol className="text-[11px] text-amber-700 space-y-1 text-left max-w-[220px] mx-auto">
          <li className="flex gap-2"><span className="font-black text-amber-500">1.</span><span>Point your phone camera at this code</span></li>
          <li className="flex gap-2"><span className="font-black text-amber-500">2.</span><span>Browse our menu and add items to your cart</span></li>
          <li className="flex gap-2"><span className="font-black text-amber-500">3.</span><span>Checkout — charge to room or pay on delivery</span></li>
        </ol>
      </div>

      {/* Footer */}
      <div className="bg-[#09152d]/5 border-t border-slate-100 px-5 py-3 flex items-center justify-center gap-2">
        <Wifi className="w-3.5 h-3.5 text-slate-400" />
        <p className="text-[10px] text-slate-400 font-medium">Connect to hotel Wi-Fi · Dial 0 for assistance</p>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Main Page
// ─────────────────────────────────────────────────────────────────────────────
export default function QrRoomServicePage() {
  const router = useRouter();
  const { propertyId } = useProperty();
  const { provider, isOnline, isDesktopMode } = useLodgeCoreProvider();
  const { data: enabledModules = [] } = useNavigationModules(propertyId);

  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [previewRoom, setPreviewRoom] = useState<any | null>(null);
  const [isPrinting, setIsPrinting] = useState(false);
  /** roomId → signed HMAC token */
  const [tokenMap, setTokenMap] = useState<Record<string, string>>({});
  const printFrameRef = useRef<HTMLIFrameElement>(null);

  // ── Property name ─────────────────────────────────────────────────
  const [propertyName, setPropertyName] = useState('LodgeCore Hotel');
  useEffect(() => {
    if (!propertyId) return;
    let cancelled = false;
    void provider.properties.list().then((result: any) => {
      const list = Array.isArray(result?.data?.data)
        ? result.data.data
        : Array.isArray(result?.data) ? result.data : Array.isArray(result) ? result : [];
      const selected = list.find((property: any) => property.id === propertyId);
      if (!cancelled && selected?.name) setPropertyName(selected.name);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [propertyId, provider.properties]);

  // ── Fetch rooms ───────────────────────────────────────────────────
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['qr-room-service', 'rooms', propertyId],
    queryFn: () => provider.rooms.list(propertyId, { filter: 'ALL' }),
    enabled: !!propertyId,
    retry: false,
    staleTime: 60_000,
  });
  const rawRooms: any[] = Array.isArray(data) ? data : ((data as any)?.data ?? []);
  const roomIdsKey = rawRooms.map(room => room.id).join('|');

  // ── Fetch signed tokens once rooms are loaded ─────────────────────
  useEffect(() => {
    if (!rawRooms.length || !propertyId) return;

    const storageKey = `lodgecore:room-service-tokens:${propertyId}`;
    try {
      const cached = JSON.parse(localStorage.getItem(storageKey) || '{}');
      if (cached && typeof cached === 'object') setTokenMap(previous => ({ ...cached, ...previous }));
    } catch {
      // Ignore malformed local QR cache and continue with the online refresh.
    }

    // The desktop shell can be offline. Do not wait on a cloud token request;
    // use the last signed token cache and refresh it only when connected.
    if (isDesktopMode || !isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) return;

    const roomIds = rawRooms.map(r => r.id);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    const apiBase = process.env.NEXT_PUBLIC_API_URL || '';
    fetch(`${apiBase}/api/v1/room-service/room-tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ propertyId, roomIds }),
      signal: controller.signal,
    })
      .then(r => r.json())
      .then(json => {
        const map: Record<string, string> = {};
        (json?.data?.tokens || []).forEach((t: { roomId: string; token: string }) => {
          map[t.roomId] = t.token;
        });
        if (Object.keys(map).length) {
          setTokenMap(previous => ({ ...previous, ...map }));
          localStorage.setItem(storageKey, JSON.stringify(map));
        }
      })
      .catch(() => {})
      .finally(() => window.clearTimeout(timeout));
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [roomIdsKey, propertyId, isDesktopMode, isOnline]);

  const filteredRooms = rawRooms.filter(r => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      r.number?.toLowerCase().includes(q) ||
      formatRoomNo(r.number)?.toLowerCase().includes(q) ||
      r.roomType?.name?.toLowerCase().includes(q) ||
      r.floor?.number?.toString().includes(q)
    );
  });

  // ── Selection helpers ─────────────────────────────────────────────
  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const selectAll = () => setSelectedIds(new Set(filteredRooms.map(r => r.id)));
  const clearSelection = () => setSelectedIds(new Set());
  const selectedRooms = filteredRooms.filter(r => selectedIds.has(r.id));

  // ── Print engine ──────────────────────────────────────────────────
  // Uses QRCodeCanvas → hidden DOM canvas → toDataURL('image/png').
  // 100% browser-side, no react-dom/server, no external services.
  const handlePrint = useCallback(async (rooms: any[]) => {
    if (!rooms.length) return;
    setIsPrinting(true);

    // Mount hidden canvases, wait for paint, then read data URLs
    const { createRoot } = await import('react-dom/client');
    const holder = document.createElement('div');
    holder.style.cssText = 'position:fixed;left:-9999px;top:-9999px;visibility:hidden;pointer-events:none';
    document.body.appendChild(holder);

    const qrDataUrls: Record<string, string> = {};

    await new Promise<void>(resolve => {
      const root = createRoot(holder);
      root.render(
        React.createElement(
          React.Fragment,
          null,
          ...rooms.map(room =>
            React.createElement(
              'div',
              { key: room.id, id: `qr-holder-${room.id}` },
              React.createElement(QRCodeCanvas as any, {
                value: tokenMap[room.id]
                  ? buildRoomServiceUrl(tokenMap[room.id], room.number)
                  : 'https://lodgecore.zubplug.com.ng',
                size: 200,
                level: 'M',
                includeMargin: false,
              })
            )
          )
        )
      );
      setTimeout(() => {
        rooms.forEach(room => {
          const wrapper = holder.querySelector(`#qr-holder-${room.id}`);
          const canvas = wrapper?.querySelector('canvas') as HTMLCanvasElement | null;
          if (canvas) qrDataUrls[room.id] = canvas.toDataURL('image/png');
        });
        root.unmount();
        document.body.removeChild(holder);
        resolve();
      }, 250);
    });

    const cards = rooms.map(room => {
      const displayNo = formatRoomNo(room.number);
      const qrImg = qrDataUrls[room.id]
        ? `<img src="${qrDataUrls[room.id]}" width="180" height="180" alt="Room ${displayNo} QR" />`
        : `<div style="width:180px;height:180px;background:#f1f5f9;border-radius:6pt"></div>`;
      return `
        <div class="card">
          <div class="card-header">
            <div class="property-badge">In-Room Dining</div>
            <div class="property-name">${propertyName}</div>
            <div class="sub">Room Service · Available 24/7</div>
          </div>
          <div class="card-body">
            <div class="qr-wrap">${qrImg}</div>
            <div class="room-number">Room ${displayNo}</div>
            ${room.roomType?.name ? `<div class="room-type">${room.roomType.name}</div>` : ''}
          </div>
          <div class="card-instructions">
            <div class="how-title">📱 How to order</div>
            <ol>
              <li>Point your phone camera at the QR code</li>
              <li>Browse our menu and add items to your cart</li>
              <li>Checkout — charge to room or pay on delivery</li>
            </ol>
          </div>
          <div class="card-footer">Connect to hotel Wi-Fi · Dial 0 for assistance</div>
        </div>`;
    }).join('');

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Room Service QR Cards — ${propertyName}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    @page { size: A6 portrait; margin: 6mm; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #fff; }
    .cards-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8mm; }
    .card { break-inside: avoid; page-break-inside: avoid; border: 1.5pt solid #e2e8f0; border-radius: 12pt; overflow: hidden; }
    .card-header { background: #09152d; color: #fff; padding: 14pt 16pt 10pt; text-align: center; }
    .property-badge { font-size: 7pt; font-weight: 800; color: #f59e0b; letter-spacing: .12em; text-transform: uppercase; margin-bottom: 3pt; }
    .property-name { font-size: 13pt; font-weight: 900; letter-spacing: -.03em; }
    .sub { font-size: 7pt; color: #94a3b8; margin-top: 2pt; }
    .card-body { background: #fff; padding: 14pt 16pt 10pt; display: flex; flex-direction: column; align-items: center; gap: 8pt; }
    .qr-wrap { border: 2pt solid #fcd34d; border-radius: 8pt; padding: 6pt; background: #fefce8; }
    .qr-wrap img { display: block; border-radius: 4pt; }
    .room-number { font-size: 22pt; font-weight: 900; color: #0f172a; letter-spacing: -.04em; }
    .room-type { font-size: 8pt; color: #94a3b8; font-weight: 500; }
    .card-instructions { background: #fffbeb; border-top: 1pt solid #fde68a; padding: 10pt 16pt; }
    .how-title { font-size: 8pt; font-weight: 800; color: #92400e; margin-bottom: 5pt; }
    ol { padding-left: 14pt; color: #78350f; font-size: 7.5pt; line-height: 1.6; }
    .card-footer { background: rgba(15,23,45,.04); border-top: 1pt solid #f1f5f9; padding: 6pt 16pt; text-align: center; font-size: 7pt; color: #94a3b8; }
    @media print { .cards-grid { grid-template-columns: 1fr 1fr; } .card { break-inside: avoid; } }
  </style>
</head>
<body>
  <div class="cards-grid">${cards}</div>
  <script>window.onload=()=>{window.print();window.close();}<\/script>
</body>
</html>`;

    const blob = new Blob([html], { type: 'text/html' });
    const blobUrl = URL.createObjectURL(blob);
    const win = window.open(blobUrl, '_blank', 'width=900,height=700');
    if (!win) {
      const iframe = printFrameRef.current;
      if (iframe) {
        iframe.src = blobUrl;
        iframe.onload = () => setTimeout(() => { iframe.contentWindow?.print(); setIsPrinting(false); }, 300);
        return;
      }
    }
    setIsPrinting(false);
  }, [propertyName, tokenMap]);

  const totalRooms = rawRooms.length;

  if (!enabledModules.includes('MODULE_ADVANCED_FNB')) {
    return <div className="p-8 text-sm text-slate-400">QR Room Service is not included in this property’s subscription.</div>;
  }

  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top_right,rgba(79,70,229,0.08),transparent_55%),linear-gradient(180deg,#f0f4fa_0%,#e8eef7_100%)] pb-24">

      {/* ── Page Header */}
      <div className="relative overflow-hidden bg-[#09152d] px-5 py-8 text-white sm:px-8 lg:px-10">
        <div className="pointer-events-none absolute -right-24 -top-32 h-80 w-80 rounded-full bg-amber-500/15 blur-[80px]" />
        <div className="pointer-events-none absolute -left-12 bottom-0 h-48 w-48 rounded-full bg-cyan-500/10 blur-[60px]" />
        <div className="relative mx-auto max-w-[1440px]">
          <div className="mb-7 flex items-center gap-3">
            <button
              onClick={() => goBack(router, '/frontdesk')}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white"
              aria-label="Back"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <span className="text-xs font-semibold text-slate-500">Front Desk</span>
            <span className="text-slate-700">/</span>
            <span className="text-xs font-semibold text-amber-300">QR Room Service</span>
          </div>

          <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <div className="mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.24em] text-amber-300">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-amber-300/20 bg-amber-400/15">
                  <QrCode className="h-3.5 w-3.5" />
                </span>
                Tent Card Manager
              </div>
              <h1 className="text-3xl font-semibold tracking-[-0.045em] sm:text-4xl">QR Room Service Cards</h1>
              <p className="mt-2 text-sm text-slate-400">Generate and print QR tent cards for guest rooms.</p>
            </div>
            <div className="flex gap-3">
              {[{ label: 'Total Rooms', value: totalRooms, color: 'text-white' }, { label: 'Selected', value: selectedIds.size, color: 'text-amber-300' }].map(stat => (
                <div key={stat.label} className="flex min-w-[80px] flex-col items-center justify-center rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-center">
                  <span className={`text-2xl font-black ${stat.color}`}>{stat.value}</span>
                  <span className="text-[9px] font-bold uppercase tracking-wider text-slate-500">{stat.label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ── Toolbar */}
      <div className="mx-auto max-w-[1440px] px-4 pt-6 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-4 rounded-2xl border border-white/[0.08] bg-[#111216] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.03),0_16px_40px_rgba(0,0,0,0.45)] sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search room number or type…"
              className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#070d1b] pl-10 pr-4 text-sm font-medium text-white placeholder:text-slate-500 focus:border-indigo-400/50 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex overflow-hidden rounded-xl border border-white/[0.1] bg-[#070d1b]">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`px-3 py-2 transition ${
                  viewMode === 'grid'
                    ? 'bg-[#E5C17B] text-[#09090B]'
                    : 'text-slate-400 hover:bg-white/[0.05] hover:text-white'
                }`}
              >
                <Grid3X3 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`px-3 py-2 transition ${
                  viewMode === 'list'
                    ? 'bg-[#E5C17B] text-[#09090B]'
                    : 'text-slate-400 hover:bg-white/[0.05] hover:text-white'
                }`}
              >
                <LayoutList className="h-4 w-4" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => refetch()}
              className="flex h-10 items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.09]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            {selectedIds.size === 0 ? (
              <button
                type="button"
                onClick={selectAll}
                className="h-10 rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.09]"
              >
                Select All
              </button>
            ) : (
              <button
                type="button"
                onClick={clearSelection}
                className="h-10 rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.09]"
              >
                Clear ({selectedIds.size})
              </button>
            )}
            <button
              type="button"
              onClick={() => handlePrint(selectedIds.size > 0 ? selectedRooms : filteredRooms)}
              disabled={isPrinting || filteredRooms.length === 0}
              className="flex h-10 items-center gap-2 rounded-xl bg-amber-500 px-5 text-xs font-bold text-slate-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-400 disabled:opacity-50"
            >
              {isPrinting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Preparing…
                </>
              ) : (
                <>
                  <Printer className="h-4 w-4" /> Print{' '}
                  {selectedIds.size > 0
                    ? `${selectedIds.size} Selected`
                    : `All (${filteredRooms.length})`}
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* ── Info Banner */}
      <div className="mx-auto max-w-[1440px] px-4 pt-4 sm:px-6 lg:px-8">
        <div className="flex items-start gap-3 rounded-2xl border border-[#E5C17B]/25 bg-[#E5C17B]/[0.07] p-4">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#E5C17B]/30 bg-[#E5C17B]/12">
            <Star className="h-4 w-4 text-[#E5C17B]" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#E5C17B]">
              How It Works
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-300">
              Each QR code is cryptographically signed and unique to the room. Print and place the tent card on the room desk. Guests scan with any smartphone — no app needed. Orders arrive instantly in the POS with an audio chime.
            </p>
          </div>
        </div>
      </div>

      {/* ── Room Grid / List */}
      <div className="mx-auto max-w-[1440px] px-4 pt-6 sm:px-6 lg:px-8">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center gap-3 py-20">
            <Loader2 className="h-8 w-8 animate-spin text-[#E5C17B]" />
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Loading rooms…
            </p>
          </div>
        ) : isError ? (
          <div className="flex flex-col items-center justify-center gap-3 py-20">
            <QrCode className="h-12 w-12 text-rose-400" />
            <h3 className="font-bold text-white">Unable to load rooms</h3>
            <p className="text-xs text-slate-400">
              Reconnect or refresh desktop data, then try again.
            </p>
            <button
              type="button"
              onClick={() => refetch()}
              className="rounded-xl bg-[#E5C17B] px-4 py-2 text-xs font-bold text-[#09090B] hover:bg-[#F3DDA8]"
            >
              Retry
            </button>
          </div>
        ) : filteredRooms.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-white/[0.08] bg-[#111216] py-20">
            <QrCode className="h-10 w-10 text-slate-500" />
            <h3 className="text-sm font-bold text-white">No matching rooms</h3>
            <p className="text-xs text-slate-400">Adjust your search query.</p>
          </div>
        ) : viewMode === 'grid' ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {filteredRooms.map((room) => {
              const isSelected = selectedIds.has(room.id);
              const token = tokenMap[room.id] || '';
              const url = token ? buildRoomServiceUrl(token, room.number) : '';
              const displayNo = formatRoomNo(room.number);
              return (
                <div
                  key={room.id}
                  className={`group relative flex flex-col rounded-2xl border bg-[#111216] transition-all hover:-translate-y-0.5 ${
                    isSelected
                      ? 'border-amber-400/60 shadow-[0_12px_30px_rgba(245,158,11,0.16)]'
                      : 'border-white/[0.08] hover:border-indigo-400/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleSelect(room.id)}
                    className="absolute left-2.5 top-2.5 z-10"
                  >
                    <div
                      className={`flex h-5 w-5 items-center justify-center rounded-full border transition-all ${
                        isSelected
                          ? 'border-amber-400 bg-amber-500'
                          : 'border-white/20 bg-white/[0.05] group-hover:border-indigo-300'
                      }`}
                    >
                      {isSelected && <CheckCircle2 className="h-3.5 w-3.5 text-slate-950" />}
                    </div>
                  </button>
                  <div className="flex flex-col items-center gap-2 p-4 pt-8 text-center">
                    <div
                      className={`flex h-16 w-16 items-center justify-center overflow-hidden rounded-xl border bg-white p-1.5 ${
                        isSelected ? 'border-amber-400' : 'border-white/15'
                      }`}
                    >
                      {url ? (
                        <QRCodeSVG value={url} size={56} level="L" includeMargin={false} />
                      ) : (
                        <span className="text-[9px] text-slate-600">
                          {isOnline ? 'Generating…' : 'Needs sync'}
                        </span>
                      )}
                    </div>
                    <div className="text-2xl font-black text-white tabular-nums">{displayNo}</div>
                    <div className="text-[11px] font-medium leading-tight text-slate-400">
                      {room.roomType?.name || 'Room'}
                    </div>
                    {room.floor?.number && (
                      <div className="text-[10px] text-slate-500">Floor {room.floor.number}</div>
                    )}
                  </div>
                  <div className="mt-auto flex gap-1.5 border-t border-white/[0.06] p-2.5">
                    <button
                      type="button"
                      onClick={() => setPreviewRoom(room)}
                      className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] py-1.5 text-[11px] font-semibold text-slate-200 transition hover:bg-white/[0.1]"
                    >
                      <Eye className="h-3 w-3" /> Preview
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePrint([room])}
                      className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-amber-400/25 bg-amber-500/15 py-1.5 text-[11px] font-semibold text-amber-200 transition hover:bg-amber-500/25"
                    >
                      <Printer className="h-3 w-3" /> Print
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredRooms.map((room) => {
              const isSelected = selectedIds.has(room.id);
              const token = tokenMap[room.id] || '';
              const url = token ? buildRoomServiceUrl(token, room.number) : '';
              const displayNo = formatRoomNo(room.number);
              return (
                <div
                  key={room.id}
                  className={`flex items-center gap-4 rounded-2xl border bg-[#111216] p-4 transition-all ${
                    isSelected
                      ? 'border-amber-400/60'
                      : 'border-white/[0.08] hover:border-indigo-400/35'
                  }`}
                >
                  <button type="button" onClick={() => toggleSelect(room.id)}>
                    <div
                      className={`flex h-5 w-5 items-center justify-center rounded-full border transition-all ${
                        isSelected ? 'border-amber-400 bg-amber-500' : 'border-white/20 bg-white/[0.04]'
                      }`}
                    >
                      {isSelected && <CheckCircle2 className="h-3.5 w-3.5 text-slate-950" />}
                    </div>
                  </button>
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/15 bg-white p-1">
                    {url ? (
                      <QRCodeSVG value={url} size={38} level="L" includeMargin={false} />
                    ) : (
                      <span className="text-[9px] text-slate-600">
                        {isOnline ? '…' : 'Sync'}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-white tabular-nums">Room {displayNo}</div>
                    <div className="text-xs text-slate-400">
                      {room.roomType?.name || 'Standard'}
                      {room.floor?.number ? ` · Floor ${room.floor.number}` : ''}
                      {room.building?.name ? ` · ${room.building.name}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPreviewRoom(room)}
                      className="flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.1]"
                    >
                      <Eye className="h-3.5 w-3.5" /> Preview
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePrint([room])}
                      className="flex items-center gap-1.5 rounded-xl border border-amber-400/25 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25"
                    >
                      <Printer className="h-3.5 w-3.5" /> Print
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── Preview Modal */}
      {previewRoom && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setPreviewRoom(null)}
        >
          <div
            className="w-full max-w-sm overflow-hidden rounded-2xl border border-white/[0.1] bg-[#0D0E12] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#0b1120] px-5 py-4">
              <div>
                <h3 className="text-sm font-bold text-white">Tent Card Preview</h3>
                <p className="text-xs text-slate-400">Room {formatRoomNo(previewRoom.number)}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handlePrint([previewRoom])}
                  className="flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-400"
                >
                  <Printer className="h-3.5 w-3.5" /> Print
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewRoom(null)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.04] text-slate-400 transition hover:bg-white/[0.1] hover:text-white"
                >
                  ✕
                </button>
              </div>
            </div>
            <div className="flex justify-center bg-[#090e1a] p-6">
              <TentCard
                room={previewRoom}
                token={tokenMap[previewRoom.id] || ''}
                propertyName={propertyName}
              />
            </div>
          </div>
        </div>
      )}

      {/* Hidden print iframe fallback */}
      <iframe ref={printFrameRef} className="hidden" title="print-frame" />
    </div>
  );
}
