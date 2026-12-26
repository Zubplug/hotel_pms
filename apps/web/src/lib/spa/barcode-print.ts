import { isValidEan13 } from '@/lib/spa/code-gen';

const L_CODES = [
  '0001101', '0011001', '0010011', '0111101', '0100011',
  '0110001', '0101111', '0111011', '0110111', '0001011',
] as const;

const R_CODES = [
  '1110010', '1100110', '1101100', '1000010', '1011100',
  '1001110', '1010000', '1000100', '1001000', '1110100',
] as const;

const G_CODES = [
  '0100111', '0110011', '0011011', '0100001', '0011101',
  '0111001', '0000101', '0010001', '0001001', '0010111',
] as const;

const PARITY = [
  'LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG',
  'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL',
] as const;

export type LabelPresetId =
  | 'thermal-50x30'
  | 'thermal-40x30'
  | 'thermal-58x40'
  | 'a4-24'
  | 'a4-21';

export interface LabelPreset {
  id: LabelPresetId;
  label: string;
  shortLabel: string;
  kind: 'THERMAL' | 'A4_SHEET';
  widthMm: number;
  heightMm: number;
  columns: number;
  rows: number;
  pageWidthMm: number;
  pageHeightMm: number;
  pageMarginTopMm: number;
  pageMarginSideMm: number;
  gapXMm: number;
  gapYMm: number;
}

export const LABEL_PRESETS: readonly LabelPreset[] = [
  {
    id: 'thermal-50x30',
    label: 'Thermal Roll · 50 × 30 mm (Standard)',
    shortLabel: '50×30mm',
    kind: 'THERMAL',
    widthMm: 50,
    heightMm: 30,
    columns: 1,
    rows: 1,
    pageWidthMm: 50,
    pageHeightMm: 30,
    pageMarginTopMm: 0,
    pageMarginSideMm: 0,
    gapXMm: 0,
    gapYMm: 0,
  },
  {
    id: 'thermal-40x30',
    label: 'Thermal Roll · 40 × 30 mm (Compact)',
    shortLabel: '40×30mm',
    kind: 'THERMAL',
    widthMm: 40,
    heightMm: 30,
    columns: 1,
    rows: 1,
    pageWidthMm: 40,
    pageHeightMm: 30,
    pageMarginTopMm: 0,
    pageMarginSideMm: 0,
    gapXMm: 0,
    gapYMm: 0,
  },
  {
    id: 'thermal-58x40',
    label: 'Thermal Roll · 58 × 40 mm (Large)',
    shortLabel: '58×40mm',
    kind: 'THERMAL',
    widthMm: 58,
    heightMm: 40,
    columns: 1,
    rows: 1,
    pageWidthMm: 58,
    pageHeightMm: 40,
    pageMarginTopMm: 0,
    pageMarginSideMm: 0,
    gapXMm: 0,
    gapYMm: 0,
  },
  {
    id: 'a4-24',
    label: 'A4 Sheet · 3 × 8 (24 labels/sheet)',
    shortLabel: 'A4 · 24/sheet',
    kind: 'A4_SHEET',
    widthMm: 70,
    heightMm: 37,
    columns: 3,
    rows: 8,
    pageWidthMm: 210,
    pageHeightMm: 297,
    pageMarginTopMm: 0.5,
    pageMarginSideMm: 0,
    gapXMm: 0,
    gapYMm: 0,
  },
  {
    id: 'a4-21',
    label: 'A4 Sheet · 3 × 7 (21 labels/sheet)',
    shortLabel: 'A4 · 21/sheet',
    kind: 'A4_SHEET',
    widthMm: 63.5,
    heightMm: 38.1,
    columns: 3,
    rows: 7,
    pageWidthMm: 210,
    pageHeightMm: 297,
    pageMarginTopMm: 15.1,
    pageMarginSideMm: 7.2,
    gapXMm: 2.5,
    gapYMm: 0,
  },
] as const;

export interface LabelPrintItem {
  id: string;
  name: string;
  sku?: string | null;
  barcode: string;
  retailPrice?: number | null;
  brand?: string | null;
  variantLabel?: string | null;
  batchNumber?: string | null;
  expiryDate?: string | null;
  onHand?: number | null;
  copies: number;
}

export interface LabelFieldOptions {
  showStoreName: boolean;
  showBrandVariant: boolean;
  showSku: boolean;
  showPrice: boolean;
  showBatchExpiry: boolean;
}

export const DEFAULT_LABEL_OPTIONS: LabelFieldOptions = {
  showStoreName: false,
  showBrandVariant: true,
  showSku: true,
  showPrice: true,
  showBatchExpiry: false,
};

export const MAX_TOTAL_LABELS = 500;

export function getLabelPreset(id: LabelPresetId): LabelPreset {
  return LABEL_PRESETS.find((p) => p.id === id) ?? LABEL_PRESETS[0];
}

export function escapeHtml(value: string | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function encodeEan13Bits(code: string): string | null {
  if (!isValidEan13(code)) return null;
  const first = Number(code[0]);
  const pattern = PARITY[first];
  let bits = '101';
  for (let i = 0; i < 6; i++) {
    const digit = Number(code[i + 1]);
    bits += pattern[i] === 'L' ? L_CODES[digit] : G_CODES[digit];
  }
  bits += '01010';
  for (let i = 0; i < 6; i++) {
    const digit = Number(code[i + 7]);
    bits += R_CODES[digit];
  }
  bits += '101';
  return bits;
}

/**
 * Generates crisp pure-SVG markup for a GS1 EAN-13 barcode (black #000 on
 * white #fff with full quiet zone) suitable for 203 dpi thermal printers.
 */
export function buildBarcodeSvgMarkup(code: string): string {
  const eanBits = encodeEan13Bits(code);
  if (!eanBits) {
    return `<div class="custom-code">${escapeHtml(code)}</div>`;
  }

  const barWidth = 2;
  const quietZone = 18;
  const width = eanBits.length * barWidth + quietZone * 2;
  const height = 70;
  let bars = '';

  for (let i = 0; i < eanBits.length; i++) {
    if (eanBits[i] !== '1') continue;
    const isGuard = i < 3 || (i >= 45 && i < 50) || i >= eanBits.length - 3;
    const h = isGuard ? 54 : 46;
    bars += `<rect x="${quietZone + i * barWidth}" y="3" width="${barWidth}" height="${h}" fill="#000000"/>`;
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" class="barcode-svg" shape-rendering="crispEdges">`,
    `<rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff"/>`,
    bars,
    `<text x="7" y="65" font-family="monospace" font-size="11" font-weight="700" fill="#000000">${escapeHtml(code[0])}</text>`,
    `<text x="${quietZone + 24}" y="65" font-family="monospace" font-size="11" font-weight="700" letter-spacing="2.2" fill="#000000">${escapeHtml(code.slice(1, 7))}</text>`,
    `<text x="${quietZone + 118}" y="65" font-family="monospace" font-size="11" font-weight="700" letter-spacing="2.2" fill="#000000">${escapeHtml(code.slice(7))}</text>`,
    `</svg>`,
  ].join('');
}

function formatPriceNaira(amount: number): string {
  return `₦${amount.toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;
}

export function expandLabelPrintQueue(
  items: readonly LabelPrintItem[],
  maxTotal = MAX_TOTAL_LABELS,
): LabelPrintItem[] {
  const expanded: LabelPrintItem[] = [];
  for (const item of items) {
    if (!item.barcode?.trim()) continue;
    const copies = Math.max(0, Math.floor(Number(item.copies) || 0));
    for (let i = 0; i < copies; i++) {
      if (expanded.length >= maxTotal) return expanded;
      expanded.push(item);
    }
  }
  return expanded;
}

function renderStickerHtml(
  item: LabelPrintItem,
  options: LabelFieldOptions,
  storeName?: string | null,
): string {
  const topMeta: string[] = [];
  if (options.showStoreName && storeName?.trim()) {
    topMeta.push(escapeHtml(storeName.trim()));
  }
  if (options.showBrandVariant) {
    const bv = [item.brand?.trim(), item.variantLabel?.trim()].filter(Boolean).join(' · ');
    if (bv) topMeta.push(escapeHtml(bv));
  }

  const batchLine =
    options.showBatchExpiry && (item.batchNumber?.trim() || item.expiryDate?.trim())
      ? [
          item.batchNumber?.trim() ? `Lot ${escapeHtml(item.batchNumber.trim())}` : null,
          item.expiryDate?.trim() ? `Exp ${escapeHtml(item.expiryDate.trim().slice(0, 10))}` : null,
        ]
          .filter(Boolean)
          .join(' · ')
      : '';

  const showFooterLeft = options.showSku && Boolean(item.sku?.trim());
  const showFooterRight = options.showPrice && item.retailPrice != null && item.retailPrice > 0;
  const showFooter = showFooterLeft || showFooterRight;

  return `
    <div class="label">
      ${topMeta.length > 0 ? `<div class="meta">${topMeta.join(' · ')}</div>` : ''}
      <div class="name">${escapeHtml(item.name)}</div>
      <div class="barcode-wrap">${buildBarcodeSvgMarkup(item.barcode.trim())}</div>
      ${batchLine ? `<div class="batch">${batchLine}</div>` : ''}
      ${
        showFooter
          ? `<div class="footer">
              <span class="sku">${showFooterLeft ? escapeHtml(item.sku) : ''}</span>
              <span class="price">${showFooterRight ? escapeHtml(formatPriceNaira(item.retailPrice!)) : ''}</span>
            </div>`
          : ''
      }
    </div>
  `;
}

/**
 * Builds a complete, standalone HTML document sized exactly to the chosen
 * thermal roll or A4 sticker sheet. Contains zero app chrome or dark styles.
 */
export function buildLabelPrintDocumentHtml(params: {
  items: readonly LabelPrintItem[];
  preset: LabelPreset;
  options: LabelFieldOptions;
  storeName?: string | null;
  skipSlots?: number;
}): string {
  const { preset, options, storeName } = params;
  const expanded = expandLabelPrintQueue(params.items);
  const perSheet = preset.columns * preset.rows;
  const safeSkip =
    preset.kind === 'A4_SHEET'
      ? Math.max(0, Math.min(perSheet - 1, Math.floor(Number(params.skipSlots) || 0)))
      : 0;

  let bodyHtml = '';

  if (preset.kind === 'THERMAL') {
    bodyHtml = expanded
      .map((item) => `<div class="thermal-page">${renderStickerHtml(item, options, storeName)}</div>`)
      .join('\n');
  } else {
    const slots: Array<LabelPrintItem | null> = [
      ...Array.from({ length: safeSkip }, () => null),
      ...expanded,
    ];
    const pages: Array<Array<LabelPrintItem | null>> = [];
    for (let i = 0; i < slots.length; i += perSheet) {
      pages.push(slots.slice(i, i + perSheet));
    }
    bodyHtml = pages
      .map((pageSlots) => {
        const cells = pageSlots
          .map((slot) =>
            slot
              ? `<div class="sheet-cell">${renderStickerHtml(slot, options, storeName)}</div>`
              : `<div class="sheet-cell sheet-cell-empty"></div>`,
          )
          .join('\n');
        return `<div class="a4-page">${cells}</div>`;
      })
      .join('\n');
  }

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Barcode Labels</title>
<style>
  @page {
    size: ${preset.pageWidthMm}mm ${preset.pageHeightMm}mm;
    margin: 0;
  }
  * {
    box-sizing: border-box;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  html, body {
    margin: 0;
    padding: 0;
    background: #ffffff;
    color: #000000;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
  }
  .thermal-page {
    width: ${preset.widthMm}mm;
    height: ${preset.heightMm}mm;
    padding: 1.5mm 2mm;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    page-break-after: always;
    break-after: page;
  }
  .thermal-page:last-child {
    page-break-after: auto;
    break-after: auto;
  }
  .a4-page {
    width: ${preset.pageWidthMm}mm;
    height: ${preset.pageHeightMm}mm;
    padding: ${preset.pageMarginTopMm}mm ${preset.pageMarginSideMm}mm 0;
    display: grid;
    grid-template-columns: repeat(${preset.columns}, ${preset.widthMm}mm);
    grid-auto-rows: ${preset.heightMm}mm;
    column-gap: ${preset.gapXMm}mm;
    row-gap: ${preset.gapYMm}mm;
    overflow: hidden;
    page-break-after: always;
    break-after: page;
  }
  .a4-page:last-child {
    page-break-after: auto;
    break-after: auto;
  }
  .sheet-cell {
    width: ${preset.widthMm}mm;
    height: ${preset.heightMm}mm;
    padding: 2.2mm 3mm;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
  }
  .label {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    overflow: hidden;
  }
  .meta {
    font-size: ${preset.heightMm <= 30 ? '5.5pt' : '6.5pt'};
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: #333333;
    max-width: 100%;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    margin-bottom: 0.4mm;
  }
  .name {
    font-size: ${preset.heightMm <= 30 ? '7pt' : '8pt'};
    font-weight: 700;
    line-height: 1.15;
    max-width: 100%;
    max-height: 2.35em;
    overflow: hidden;
    color: #000000;
  }
  .barcode-wrap {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    margin: 0.8mm 0 0.3mm;
    min-height: 0;
    flex: 1 1 auto;
  }
  .barcode-svg {
    display: block;
    width: 100%;
    max-width: ${preset.widthMm - 5}mm;
    max-height: ${preset.heightMm <= 30 ? '13.5mm' : '18mm'};
    height: auto;
  }
  .custom-code {
    font-family: monospace;
    font-size: 8.5pt;
    font-weight: 700;
    letter-spacing: 0.12em;
    border: 0.3mm dashed #444444;
    padding: 1.5mm 3mm;
  }
  .batch {
    font-family: monospace;
    font-size: 5.5pt;
    color: #222222;
    margin-bottom: 0.4mm;
  }
  .footer {
    width: 100%;
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 2mm;
    border-top: 0.2mm solid #d1d5db;
    padding-top: 0.5mm;
    font-size: ${preset.heightMm <= 30 ? '6.5pt' : '7.5pt'};
  }
  .sku {
    font-family: monospace;
    font-weight: 600;
    color: #222222;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .price {
    font-weight: 800;
    color: #000000;
    white-space: nowrap;
  }
</style>
</head>
<body>
${bodyHtml}
</body>
</html>`;
}

/**
 * Prints standalone barcode label HTML inside a temporary hidden iframe.
 * Avoids popup blockers and guarantees zero leaked app/modal DOM.
 */
export function printBarcodeLabelsViaIframe(html: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof document === 'undefined') {
      reject(new Error('Printing is only available in the browser.'));
      return;
    }

    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';

    const cleanup = () => {
      setTimeout(() => {
        iframe.remove();
      }, 1500);
    };

    iframe.onload = () => {
      try {
        const win = iframe.contentWindow;
        if (!win) {
          cleanup();
          reject(new Error('Unable to access print frame.'));
          return;
        }
        win.focus();
        win.print();
        cleanup();
        resolve();
      } catch (err) {
        cleanup();
        reject(err instanceof Error ? err : new Error('Print failed.'));
      }
    };

    iframe.srcdoc = html;
    document.body.appendChild(iframe);
  });
}
