'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useProperty } from '@/components/PropertyProvider';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { goBack } from '@/lib/frontdesk-navigation';
import {
  ArrowLeft,
  QrCode,
  Printer,
  Search,
  CheckCircle2,
  RefreshCw,
  Eye,
  Loader2,
  Smartphone,
  Wifi,
  MapPin,
} from 'lucide-react';
import { QRCodeSVG, QRCodeCanvas } from 'qrcode.react';

type SpaLocationItem = {
  id: string;
  name: string;
  code: string;
  isActive: boolean;
  allowOnlineBooking?: boolean;
};

const ZONE_PRESETS = [
  'Reception',
  'Treatment Room',
  'Poolside',
  'Cabana',
  'Lounge',
  'Table',
];

function sanitizeZone(raw: string): string {
  return raw.trim().replace(/[^a-zA-Z0-9 _-]/g, '').slice(0, 60);
}

function buildSpaUrl(
  websiteOrigin: string,
  publicSlug: string,
  customDomain: string | null,
  propertyType: string | null,
  code: string,
  zone: string,
): string {
  const base =
    customDomain && propertyType === 'STANDALONE_SPA'
      ? `https://${customDomain}`
      : customDomain
        ? `https://${customDomain}/spa`
        : `${websiteOrigin}/spa-book/${publicSlug}`;
  const url = new URL(base);
  url.searchParams.set('location', code);
  url.searchParams.set('source', 'qr');
  if (zone) url.searchParams.set('zone', zone);
  return url.toString();
}

export default function SpaQrMenuPage() {
  const router = useRouter();
  const { propertyId } = useProperty();
  const { provider, isOnline, isDesktopMode } = useLodgeCoreProvider();

  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [previewLocation, setPreviewLocation] = useState<SpaLocationItem | null>(null);
  const [isPrinting, setIsPrinting] = useState(false);
  const [zoneInput, setZoneInput] = useState('');
  const [propertyName, setPropertyName] = useState('LodgeCore Spa');
  const printFrameRef = React.useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (!propertyId) return;
    let cancelled = false;
    void provider.properties.list().then((result: any) => {
      const list = Array.isArray(result?.data?.data)
        ? result.data.data
        : Array.isArray(result?.data)
          ? result.data
          : Array.isArray(result)
            ? result
            : [];
      const selected = list.find((p: any) => p.id === propertyId);
      if (!cancelled && selected?.name) setPropertyName(selected.name);
    }).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [propertyId, provider.properties]);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['spa-qr', 'settings', propertyId || 'active'],
    queryFn: async () => {
      const res = await provider.spa.getSettingsOverview();
      if (res.error) throw new Error(res.error);
      return res.data;
    },
    retry: false,
    staleTime: 60_000,
  });

  const settings = (data as any) ?? null;
  const locations: SpaLocationItem[] = settings?.locations ?? [];
  const publicSlug: string | null = settings?.publicSlug ?? null;
  const customDomain: string | null = settings?.customDomain ?? null;
  const websiteOrigin: string = settings?.websiteOrigin || 'https://lodgecore.zubplug.com.ng';
  const propertyType: string | null = settings?.propertyType ?? null;

  const safeZone = sanitizeZone(zoneInput);

  const filteredLocations = locations.filter((l) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return l.name.toLowerCase().includes(q) || l.code.toLowerCase().includes(q);
  });

  const activeLocations = filteredLocations.filter((l) => l.isActive && l.allowOnlineBooking !== false);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const selectAll = () => setSelectedIds(new Set(activeLocations.map((l) => l.id)));
  const clearSelection = () => setSelectedIds(new Set());

  const selectedLocations = activeLocations.filter((l) => selectedIds.has(l.id));

  const handlePrint = useCallback(
    async (locs: SpaLocationItem[]) => {
      if (!locs.length || !publicSlug) return;
      setIsPrinting(true);

      const { createRoot } = await import('react-dom/client');
      const holder = document.createElement('div');
      holder.style.cssText = 'position:fixed;left:-9999px;top:-9999px;visibility:hidden;pointer-events:none';
      document.body.appendChild(holder);

      const qrDataUrls: Record<string, string> = {};

      await new Promise<void>((resolve) => {
        const root = createRoot(holder);
        root.render(
          React.createElement(
            React.Fragment,
            null,
            ...locs.map((loc) =>
              React.createElement('div', { key: loc.id, id: `qr-holder-${loc.id}` }, React.createElement(QRCodeCanvas as any, {
                value: buildSpaUrl(websiteOrigin, publicSlug, customDomain, propertyType, loc.code, safeZone),
                size: 200,
                level: 'M',
                includeMargin: false,
              })),
            ),
          ),
        );
        setTimeout(() => {
          locs.forEach((loc) => {
            const wrapper = holder.querySelector(`#qr-holder-${loc.id}`);
            const canvas = wrapper?.querySelector('canvas') as HTMLCanvasElement | null;
            if (canvas) qrDataUrls[loc.id] = canvas.toDataURL('image/png');
          });
          root.unmount();
          document.body.removeChild(holder);
          resolve();
        }, 250);
      });

      const cards = locs
        .map((loc) => {
          const url = buildSpaUrl(websiteOrigin, publicSlug, customDomain, propertyType, loc.code, safeZone);
          const qrImg = qrDataUrls[loc.id]
            ? `<img src="${qrDataUrls[loc.id]}" width="180" height="180" alt="${loc.name} QR" />`
            : `<div style="width:180px;height:180px;background:#f1f5f9;border-radius:6pt"></div>`;
          const zoneLabel = safeZone ? safeZone : 'All zones';
          return `
        <div class="card">
          <div class="card-header">
            <div class="property-badge">Spa Menu</div>
            <div class="property-name">${propertyName}</div>
            <div class="sub">${loc.name} · ${loc.code}</div>
          </div>
          <div class="card-body">
            <div class="qr-wrap">${qrImg}</div>
            <div class="zone-label">${zoneLabel}</div>
          </div>
          <div class="card-instructions">
            <div class="how-title">📱 How to use</div>
            <ol>
              <li>Point your phone camera at the QR code</li>
              <li>Browse treatments, products, and packages</li>
              <li>Book or buy directly from your phone</li>
            </ol>
          </div>
          <div class="card-footer">Connect to spa Wi-Fi · Ask reception for help</div>
        </div>`;
        })
        .join('');

      const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Spa QR Menu Cards — ${propertyName}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    @page { size: A6 portrait; margin: 6mm; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #fff; }
    .cards-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8mm; }
    .card { break-inside: avoid; page-break-inside: avoid; border: 1.5pt solid #e2e8f0; border-radius: 12pt; overflow: hidden; }
    .card-header { background: #0f3d2e; color: #fff; padding: 14pt 16pt 10pt; text-align: center; }
    .property-badge { font-size: 7pt; font-weight: 800; color: #d4a853; letter-spacing: .12em; text-transform: uppercase; margin-bottom: 3pt; }
    .property-name { font-size: 13pt; font-weight: 900; letter-spacing: -.03em; }
    .sub { font-size: 7pt; color: #b8d4c4; margin-top: 2pt; }
    .card-body { background: #fff; padding: 14pt 16pt 10pt; display: flex; flex-direction: column; align-items: center; gap: 8pt; }
    .qr-wrap { border: 2pt solid #d4a853; border-radius: 8pt; padding: 6pt; background: #fbf7ee; }
    .qr-wrap img { display: block; border-radius: 4pt; }
    .zone-label { font-size: 10pt; font-weight: 700; color: #0f3d2e; }
    .card-instructions { background: #f3f8f5; border-top: 1pt solid #d9e8df; padding: 10pt 16pt; }
    .how-title { font-size: 8pt; font-weight: 800; color: #0f3d2e; margin-bottom: 5pt; }
    ol { padding-left: 14pt; color: #2d5a47; font-size: 7.5pt; line-height: 1.6; }
    .card-footer { background: rgba(15,61,46,.04); border-top: 1pt solid #e2e8f0; padding: 6pt 16pt; text-align: center; font-size: 7pt; color: #94a3b8; }
    @media print { .cards-grid { grid-template-columns: 1fr 1fr; } .card { break-inside: avoid; } }
  </style>
</head>
<body>
  <div class="cards-grid">${cards}</div>
  <script>window.onload=()=>{window.print();window.close();}<\\/script>
</body>
</html>`;

      const blob = new Blob([html], { type: 'text/html' });
      const blobUrl = URL.createObjectURL(blob);
      const win = window.open(blobUrl, '_blank', 'width=900,height=700');
      if (!win) {
        const iframe = printFrameRef.current;
        if (iframe) {
          iframe.src = blobUrl;
          iframe.onload = () => setTimeout(() => {
            iframe.contentWindow?.print();
            setIsPrinting(false);
          }, 300);
          return;
        }
      }
      setIsPrinting(false);
    },
    [propertyName, publicSlug, websiteOrigin, customDomain, propertyType, safeZone],
  );

  return (
    <div className="-mx-4 -mt-4 sm:-mx-6 sm:-mt-6 lg:-mx-7 lg:-mt-7 min-h-screen w-[calc(100%+2rem)] sm:w-[calc(100%+3rem)] lg:w-[calc(100%+3.5rem)] overflow-x-hidden bg-[#070e18] pb-24 text-slate-100">
      <div className="border-b border-white/[0.07] bg-gradient-to-b from-[#0c1624] to-[#08111e] px-5 py-6 text-white sm:px-6 sm:py-8">
        <div className="mx-auto max-w-[1440px]">
          <div className="mb-5 flex items-center gap-2.5">
            <button
              onClick={() => goBack(router, '/spa/settings')}
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/[0.09] bg-white/[0.04] text-slate-300 transition hover:bg-white/[0.08] hover:text-white"
              aria-label="Back"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <span className="text-xs font-medium text-slate-400">Spa Settings</span>
            <span className="text-slate-600">/</span>
            <span className="text-xs font-semibold text-[#e5c177]">In-Spa QR Menus</span>
          </div>

          <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#d894a3]">
                <span className="flex h-6 w-6 items-center justify-center rounded-lg border border-[#d4a853]/25 bg-[#d4a853]/10 text-[#e5c177]">
                  <QrCode className="h-3.5 w-3.5" />
                </span>
                In-Spa QR Menus
              </div>
              <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">Spa QR Menu Cards</h1>
              <p className="max-w-xl text-xs text-slate-400 sm:text-sm">
                Print branded QR cards for each branch. Guests scan to browse services and book online.
              </p>
            </div>
            <div className="flex gap-3">
              <div className="flex min-w-[88px] flex-col items-center justify-center rounded-2xl border border-white/[0.08] bg-[#08111e] px-4 py-3 text-center">
                <span className="text-2xl font-semibold text-white tabular-nums">{locations.length}</span>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Branches</span>
              </div>
              <div className="flex min-w-[88px] flex-col items-center justify-center rounded-2xl border border-[#d4a853]/25 bg-[#d4a853]/10 px-4 py-3 text-center">
                <span className="text-2xl font-semibold text-[#e5c177] tabular-nums">{selectedIds.size}</span>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#e5c177]/80">Selected</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-[1440px] px-4 pt-6 sm:px-6 lg:px-8">
        <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-white/[0.07] bg-[#0c1624] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search branch name or code…"
              className="h-10 w-full rounded-xl border border-white/[0.1] bg-[#08111e] pl-10 pr-4 text-sm font-medium text-white placeholder:text-slate-500 focus:border-[#d4a853]/50 focus:outline-none focus:ring-2 focus:ring-[#d4a853]/20"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={zoneInput}
              onChange={(e) => setZoneInput(e.target.value)}
              className="h-10 rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-xs font-medium text-white"
            >
              <option value="">All zones</option>
              {ZONE_PRESETS.map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={zoneInput && !ZONE_PRESETS.includes(zoneInput) ? zoneInput : ''}
              onChange={(e) => setZoneInput(e.target.value)}
              placeholder="Custom zone"
              className="h-10 w-36 rounded-xl border border-white/[0.1] bg-[#08111e] px-3 text-xs font-medium text-white placeholder:text-slate-500"
            />
            <button
              type="button"
              onClick={() => refetch()}
              className="flex h-10 items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.09]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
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
              onClick={() => handlePrint(selectedIds.size > 0 ? selectedLocations : activeLocations)}
              disabled={isPrinting || activeLocations.length === 0 || !publicSlug}
              className="flex h-10 items-center gap-2 rounded-xl bg-[#d4a853] px-5 text-xs font-bold text-[#0f3d2e] shadow-lg shadow-[#d4a853]/20 transition hover:bg-[#e0b96a] disabled:opacity-50"
            >
              {isPrinting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Preparing…
                </>
              ) : (
                <>
                  <Printer className="h-4 w-4" /> Print{' '}
                  {selectedIds.size > 0 ? `${selectedIds.size} Selected` : `All (${activeLocations.length})`}
                </>
              )}
            </button>
          </div>
        </div>

        {isLoading ? (
          <div className="flex flex-col items-center justify-center gap-3 py-20">
            <Loader2 className="h-8 w-8 animate-spin text-[#d4a853]" />
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Loading branches…</p>
          </div>
        ) : isError ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-white/[0.07] bg-[#0c1624] px-6 py-20 text-center">
            <QrCode className="h-12 w-12 text-rose-400" />
            <h3 className="font-bold text-white">Unable to load branches</h3>
            <p className="max-w-md text-xs text-slate-400">
              {error instanceof Error ? error.message : 'Reconnect and try again.'}
            </p>
            <button
              type="button"
              onClick={() => refetch()}
              className="rounded-xl bg-[#d4a853] px-4 py-2 text-xs font-bold text-[#0f3d2e] hover:bg-[#e0b96a]"
            >
              Retry
            </button>
          </div>
        ) : !publicSlug ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-white/[0.07] bg-[#0c1624] px-6 py-20 text-center">
            <QrCode className="h-10 w-10 text-slate-500" />
            <h3 className="text-sm font-bold text-white">
              {isDesktopMode
                ? 'In-Spa QR codes require the online web portal'
                : 'Public booking link not available'}
            </h3>
            <p className="max-w-md text-xs text-slate-400">
              {isDesktopMode
                ? 'Open the web manager portal to generate and print QR menu cards.'
                : 'Enable online booking for a branch in Spa Settings to generate in-spa QR codes.'}
            </p>
            <div className="mt-1 flex items-center gap-2">
              <button
                type="button"
                onClick={() => router.push('/spa/settings')}
                className="rounded-xl bg-[#d4a853] px-4 py-2 text-xs font-bold text-[#0f3d2e] hover:bg-[#e0b96a]"
              >
                Open Spa Settings
              </button>
              <button
                type="button"
                onClick={() => refetch()}
                className="rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-white/[0.09]"
              >
                Retry
              </button>
            </div>
          </div>
        ) : activeLocations.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-white/[0.07] bg-[#0c1624] px-6 py-20 text-center">
            <QrCode className="h-10 w-10 text-slate-500" />
            <h3 className="text-sm font-bold text-white">No branches with online booking</h3>
            <p className="text-xs text-slate-400">Enable online booking for a branch in Spa Settings.</p>
            <button
              type="button"
              onClick={() => router.push('/spa/settings')}
              className="mt-1 rounded-xl bg-[#d4a853] px-4 py-2 text-xs font-bold text-[#0f3d2e] hover:bg-[#e0b96a]"
            >
              Open Spa Settings
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {activeLocations.map((loc) => {
              const isSelected = selectedIds.has(loc.id);
              const url = publicSlug
                ? buildSpaUrl(websiteOrigin, publicSlug, customDomain, propertyType, loc.code, safeZone)
                : '';
              return (
                <div
                  key={loc.id}
                  className={`group relative flex flex-col rounded-2xl border bg-[#0c1624] transition-all hover:-translate-y-0.5 ${
                    isSelected
                      ? 'border-[#d4a853]/60 shadow-[0_12px_30px_rgba(212,168,83,0.16)]'
                      : 'border-white/[0.07] hover:border-[#d4a853]/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleSelect(loc.id)}
                    className="absolute left-2.5 top-2.5 z-10"
                  >
                    <div
                      className={`flex h-5 w-5 items-center justify-center rounded-full border transition-all ${
                        isSelected
                          ? 'border-[#d4a853] bg-[#d4a853]'
                          : 'border-white/20 bg-white/[0.05] group-hover:border-[#d4a853]'
                      }`}
                    >
                      {isSelected && <CheckCircle2 className="h-3.5 w-3.5 text-[#0f3d2e]" />}
                    </div>
                  </button>
                  <div className="flex flex-col items-center gap-2 p-4 pt-8 text-center">
                    <div
                      className={`flex h-16 w-16 items-center justify-center overflow-hidden rounded-xl border bg-white p-1.5 ${
                        isSelected ? 'border-[#d4a853]' : 'border-white/[0.12]'
                      }`}
                    >
                      {url ? (
                        <QRCodeSVG value={url} size={56} level="L" includeMargin={false} />
                      ) : (
                        <span className="text-[9px] text-slate-600">…</span>
                      )}
                    </div>
                    <div className="text-lg font-black text-white tabular-nums">{loc.code}</div>
                    <div className="text-[11px] font-medium leading-tight text-slate-400">{loc.name}</div>
                    {safeZone && <div className="text-[10px] text-[#d4a853]">{safeZone}</div>}
                  </div>
                  <div className="mt-auto flex gap-1.5 border-t border-white/[0.06] p-2.5">
                    <button
                      type="button"
                      onClick={() => setPreviewLocation(loc)}
                      className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.04] py-1.5 text-[11px] font-semibold text-slate-200 transition hover:bg-white/[0.1]"
                    >
                      <Eye className="h-3 w-3" /> Preview
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePrint([loc])}
                      className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-[#d4a853]/25 bg-[#d4a853]/15 py-1.5 text-[11px] font-semibold text-[#d4a853] transition hover:bg-[#d4a853]/25"
                    >
                      <Printer className="h-3 w-3" /> Print
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="mt-6 flex items-start gap-3 rounded-2xl border border-[#d4a853]/25 bg-[#d4a853]/[0.07] p-4">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#d4a853]/30 bg-[#d4a853]/12">
            <MapPin className="h-4 w-4 text-[#d4a853]" />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#d4a853]">How It Works</p>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-300">
              Each QR code points to the public spa storefront for the selected branch. Choose a zone to label cards for a table, cabana, or lounge. Printed codes never expire.
            </p>
          </div>
        </div>
      </div>

      {previewLocation && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setPreviewLocation(null)}
        >
          <div
            className="w-full max-w-sm overflow-hidden rounded-2xl border border-white/[0.1] bg-[#0D0E12] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/[0.07] bg-[#0b1120] px-5 py-4">
              <div>
                <h3 className="text-sm font-bold text-white">QR Card Preview</h3>
                <p className="text-xs text-slate-400">
                  {previewLocation.name} · {previewLocation.code}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handlePrint([previewLocation])}
                  className="flex items-center gap-1.5 rounded-xl bg-[#d4a853] px-3.5 py-2 text-xs font-bold text-[#0f3d2e] transition hover:bg-[#e0b96a]"
                >
                  <Printer className="h-3.5 w-3.5" /> Print
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewLocation(null)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.04] text-slate-400 transition hover:bg-white/[0.1] hover:text-white"
                >
                  ✕
                </button>
              </div>
            </div>
            <div className="flex justify-center bg-[#090e1a] p-6">
              <div className="w-[320px] max-w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
                <div className="bg-[#0f3d2e] px-5 pt-5 pb-4 text-center text-white">
                  <div className="text-[10px] font-bold uppercase tracking-widest text-[#d4a853]">Spa Menu</div>
                  <div className="mt-1 text-xl font-black">{propertyName}</div>
                  <div className="mt-0.5 text-xs text-slate-300">
                    {previewLocation.name} · {previewLocation.code}
                  </div>
                </div>
                <div className="flex flex-col items-center gap-3 bg-white px-6 py-5">
                  <div className="rounded-2xl border-2 border-[#d4a853] bg-[#fbf7ee] p-3">
                    {publicSlug ? (
                      <QRCodeSVG
                        value={buildSpaUrl(websiteOrigin, publicSlug, customDomain, propertyType, previewLocation.code, safeZone)}
                        size={160}
                        level="M"
                        includeMargin={false}
                      />
                    ) : (
                      <div className="flex h-[160px] w-[160px] items-center justify-center text-xs text-slate-400">No URL</div>
                    )}
                  </div>
                  <div className="text-sm font-bold text-[#0f3d2e]">{safeZone || 'All zones'}</div>
                </div>
                <div className="bg-[#f3f8f5] px-5 py-4 text-center">
                  <div className="mb-2 flex items-center justify-center gap-2 text-xs font-bold text-[#0f3d2e]">
                    <Smartphone className="h-4 w-4" /> How to use
                  </div>
                  <ol className="mx-auto max-w-[220px] space-y-1 text-left text-[11px] text-[#2d5a47]">
                    <li>1. Point your phone camera at the code</li>
                    <li>2. Browse treatments, products, and packages</li>
                    <li>3. Book or buy directly from your phone</li>
                  </ol>
                </div>
                <div className="border-t border-slate-100 bg-slate-50 px-5 py-3 text-center text-[10px] text-slate-400">
                  <Wifi className="mr-1 inline h-3 w-3" /> Connect to spa Wi-Fi · Ask reception for help
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <iframe ref={printFrameRef} className="hidden" title="print-frame" />
    </div>
  );
}
