'use client';

import React, { useMemo } from 'react';
import { Printer, X, Copy, Check } from 'lucide-react';
import { isValidEan13 } from '@/lib/spa/code-gen';
import { formatNaira } from '@/lib/spa/phase2-types';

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

function encodeEan13Bits(code: string): string | null {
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

export function BarcodeSvg({ code, className = '' }: { code: string; className?: string }) {
  const eanBits = useMemo(() => encodeEan13Bits(code), [code]);

  if (!eanBits) {
    return (
      <div className={`flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white px-4 py-3 text-slate-900 ${className}`}>
        <span className="font-mono text-sm font-bold tracking-[0.18em]">{code}</span>
        <span className="mt-1 text-[10px] uppercase tracking-wider text-slate-500">Custom Code</span>
      </div>
    );
  }

  const barWidth = 2;
  const quietZone = 18;
  const width = eanBits.length * barWidth + quietZone * 2;
  const height = 74;

  const rects: Array<{ x: number; h: number }> = [];
  for (let i = 0; i < eanBits.length; i++) {
    if (eanBits[i] !== '1') continue;
    const isGuard =
      i < 3 ||
      (i >= 45 && i < 50) ||
      i >= eanBits.length - 3;
    rects.push({ x: quietZone + i * barWidth, h: isGuard ? 58 : 50 });
  }

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={`h-auto w-full max-w-[260px] bg-white ${className}`}
      role="img"
      aria-label={`EAN-13 barcode ${code}`}
    >
      <rect x="0" y="0" width={width} height={height} fill="#ffffff" />
      {rects.map((bar, idx) => (
        <rect key={idx} x={bar.x} y="4" width={barWidth} height={bar.h} fill="#0f172a" />
      ))}
      <text
        x="7"
        y="68"
        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        fontSize="11"
        fontWeight="700"
        fill="#0f172a"
      >
        {code[0]}
      </text>
      <text
        x={quietZone + 24}
        y="68"
        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        fontSize="11"
        fontWeight="700"
        letterSpacing="2.2"
        fill="#0f172a"
      >
        {code.slice(1, 7)}
      </text>
      <text
        x={quietZone + 118}
        y="68"
        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        fontSize="11"
        fontWeight="700"
        letterSpacing="2.2"
        fill="#0f172a"
      >
        {code.slice(7)}
      </text>
    </svg>
  );
}

export function BarcodeLabelModal({
  open,
  onClose,
  name,
  sku,
  barcode,
  retailPrice,
  brand,
  variantLabel,
}: {
  open: boolean;
  onClose: () => void;
  name: string;
  sku?: string | null;
  barcode?: string | null;
  retailPrice?: number | null;
  brand?: string | null;
  variantLabel?: string | null;
}) {
  const [copied, setCopied] = React.useState<'sku' | 'barcode' | null>(null);
  if (!open || !barcode) return null;

  const isEan = isValidEan13(barcode);

  const handleCopy = (kind: 'sku' | 'barcode', value: string) => {
    void navigator.clipboard?.writeText(value);
    setCopied(kind);
    setTimeout(() => setCopied(null), 1500);
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm print:bg-white print:p-0 print:backdrop-blur-none">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Printable barcode label"
        className="w-full max-w-sm overflow-hidden rounded-2xl border border-white/[0.1] bg-[#08111e] text-slate-100 shadow-2xl print:max-w-none print:rounded-none print:border-0 print:bg-white print:shadow-none"
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5 print:hidden">
          <div>
            <h2 className="text-sm font-bold text-white">Barcode Label</h2>
            <p className="text-[11px] text-slate-400">
              {isEan ? 'Scannable GS1 internal EAN-13 label' : 'Custom product code label'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close label modal"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] text-slate-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 print:flex print:min-h-screen print:items-center print:justify-center print:p-0">
          {/* Printable white sticker card */}
          <div className="mx-auto flex flex-col items-center rounded-xl border border-slate-200 bg-white px-5 py-4 text-center text-slate-900 shadow-sm print:w-[280px] print:shadow-none">
            {(brand || variantLabel) && (
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                {[brand, variantLabel].filter(Boolean).join(' · ')}
              </p>
            )}
            <p className="mt-0.5 text-sm font-bold leading-snug text-slate-900">{name}</p>
            <div className="mt-2.5 flex justify-center">
              <BarcodeSvg code={barcode} />
            </div>
            <div className="mt-2 flex w-full items-center justify-between border-t border-slate-200 pt-2 text-[11px]">
              <span className="font-mono font-semibold text-slate-600">{sku || '—'}</span>
              {retailPrice != null && retailPrice > 0 ? (
                <span className="font-bold text-slate-900">{formatNaira(retailPrice)}</span>
              ) : (
                <span className="text-slate-400">Supply</span>
              )}
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 text-xs print:hidden">
            {sku && (
              <button
                type="button"
                onClick={() => handleCopy('sku', sku)}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] font-medium text-slate-200 hover:bg-white/[0.08]"
              >
                {copied === 'sku' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5 text-slate-400" />}
                Copy SKU
              </button>
            )}
            <button
              type="button"
              onClick={() => handleCopy('barcode', barcode)}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] font-medium text-slate-200 hover:bg-white/[0.08]"
            >
              {copied === 'barcode' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5 text-slate-400" />}
              Copy Barcode
            </button>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-white/[0.08] px-5 py-3.5 print:hidden">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-xl border border-white/[0.1] px-4 text-xs font-medium text-slate-300 hover:bg-white/[0.06]"
          >
            Close
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-teal-500 px-4 text-xs font-bold text-slate-950 hover:bg-teal-400"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Label
          </button>
        </div>
      </div>
    </div>
  );
}
