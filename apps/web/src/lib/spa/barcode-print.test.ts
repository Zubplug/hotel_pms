import { describe, expect, it } from 'vitest';
import {
  buildBarcodeSvgMarkup,
  buildLabelPrintDocumentHtml,
  DEFAULT_LABEL_OPTIONS,
  escapeHtml,
  expandLabelPrintQueue,
  getLabelPreset,
  MAX_TOTAL_LABELS,
} from './barcode-print';

describe('barcode-print isolated engine', () => {
  it('escapes HTML special characters to prevent markup injection in labels', () => {
    expect(escapeHtml(`<script>alert("x&y")</script>`)).toBe(
      '&lt;script&gt;alert(&quot;x&amp;y&quot;)&lt;/script&gt;',
    );
  });

  it('builds crisp vector EAN-13 SVG markup and falls back for custom codes', () => {
    const eanSvg = buildBarcodeSvgMarkup('4006381333931');
    expect(eanSvg).toContain('<svg');
    expect(eanSvg).toContain('shape-rendering="crispEdges"');
    expect(eanSvg).toContain('#000000');
    expect(eanSvg).toContain('333931');

    const custom = buildBarcodeSvgMarkup('SKU-CUSTOM-01');
    expect(custom).toContain('custom-code');
    expect(custom).toContain('SKU-CUSTOM-01');
  });

  it('expands label print queues according to copy count and caps at MAX_TOTAL_LABELS', () => {
    const items = [
      { id: '1', name: 'Oil A', barcode: '4006381333931', copies: 3 },
      { id: '2', name: 'No Barcode', barcode: '', copies: 5 },
      { id: '3', name: 'Oil B', barcode: '4006381333931', copies: 999 },
    ];
    const expanded = expandLabelPrintQueue(items);
    expect(expanded).toHaveLength(MAX_TOTAL_LABELS);
    expect(expanded[0].name).toBe('Oil A');
    expect(expanded[3].name).toBe('Oil B');
  });

  it('generates exact thermal @page dimensions with one label per thermal-page', () => {
    const html = buildLabelPrintDocumentHtml({
      items: [
        {
          id: '1',
          name: 'Lavender Oil',
          sku: 'RET-LAVEN',
          barcode: '4006381333931',
          retailPrice: 12000,
          brand: 'SpaHouse',
          variantLabel: '500ml',
          batchNumber: 'LOT-001',
          expiryDate: '2027-06-30',
          copies: 2,
        },
      ],
      preset: getLabelPreset('thermal-50x30'),
      options: { ...DEFAULT_LABEL_OPTIONS, showStoreName: true, showBatchExpiry: true },
      storeName: 'Zubplug Spa',
    });

    expect(html).toContain('size: 50mm 30mm;');
    expect(html.match(/class="thermal-page"/g)).toHaveLength(2);
    expect(html).toContain('Zubplug Spa');
    expect(html).toContain('Lot LOT-001');
    expect(html).toContain('Exp 2027-06-30');
    expect(html).toContain('RET-LAVEN');
  });

  it('generates A4 sheet grid with blank skipped slots for partially used sticker sheets', () => {
    const html = buildLabelPrintDocumentHtml({
      items: [{ id: '1', name: 'Body Scrub', barcode: '4006381333931', copies: 3 }],
      preset: getLabelPreset('a4-24'),
      options: DEFAULT_LABEL_OPTIONS,
      skipSlots: 5,
    });

    expect(html).toContain('size: 210mm 297mm;');
    expect(html.match(/class="sheet-cell sheet-cell-empty"/g)).toHaveLength(5);
    expect(html.match(/class="label"/g)).toHaveLength(3);
  });
});
