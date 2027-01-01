import type { SpaPayslipEmailInput } from './spa-payslip-email';

/**
 * Pure TypeScript zero-dependency vector A4 PDF generator for confidential
 * Spa Payslips & Official Payment Receipts. Works identically on Node,
 * serverless, and edge-adjacent runtimes with zero font/canvas binaries.
 */

const PAGE_W = 595.28; // A4 width (pt)
const PAGE_H = 841.89; // A4 height (pt)
const MARGIN_X = 44;
const CONTENT_W = PAGE_W - MARGIN_X * 2;

/** Escapes PDF literal string characters and replaces unsupported non-WinAnsi chars. */
function pdfText(raw: string): string {
  return String(raw || '')
    .replace(/₦/g, 'NGN ')
    .replace(/—|–/g, '-')
    .replace(/•/g, '*')
    .replace(/·/g, '|')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function fmtPdfMoney(amount: number, currency = 'NGN'): string {
  const num = Number(amount || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${currency.toUpperCase()} ${num}`;
}

function trunc(s: string, max: number): string {
  const clean = s.trim();
  return clean.length > max ? `${clean.slice(0, max - 3)}...` : clean;
}

class PdfCanvas {
  private ops: string[] = [];

  /** Draws a filled rectangle using top-left coordinates (x, y from top of page). */
  fillRect(x: number, y: number, w: number, h: number, r: number, g: number, b: number) {
    const py = PAGE_H - y - h;
    this.ops.push(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg`);
    this.ops.push(`${x.toFixed(2)} ${py.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
  }

  /** Draws a stroked rectangle using top-left coordinates. */
  strokeRect(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    g: number,
    b: number,
    lineWidth = 0.75,
  ) {
    const py = PAGE_H - y - h;
    this.ops.push(`${lineWidth.toFixed(2)} w`);
    this.ops.push(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} RG`);
    this.ops.push(`${x.toFixed(2)} ${py.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S`);
  }

  /** Draws a horizontal hairline rule. */
  line(x1: number, y: number, x2: number, r: number, g: number, b: number, width = 0.6) {
    const py = PAGE_H - y;
    this.ops.push(`${width.toFixed(2)} w`);
    this.ops.push(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} RG`);
    this.ops.push(`${x1.toFixed(2)} ${py.toFixed(2)} m ${x2.toFixed(2)} ${py.toFixed(2)} l S`);
  }

  /** Draws left-aligned text. Font: F1 = Helvetica, F2 = Helvetica-Bold. */
  text(
    x: number,
    y: number,
    str: string,
    opts?: { font?: 'F1' | 'F2'; size?: number; color?: [number, number, number] },
  ) {
    const font = opts?.font ?? 'F1';
    const size = opts?.size ?? 10;
    const [r, g, b] = opts?.color ?? [0.1, 0.14, 0.2];
    const py = PAGE_H - y;
    this.ops.push(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg`);
    this.ops.push(`BT /${font} ${size} Tf ${x.toFixed(2)} ${py.toFixed(2)} Td (${pdfText(str)}) Tj ET`);
  }

  /** Approximates right-aligned text using standard Helvetica glyph width factor. */
  textRight(
    rightX: number,
    y: number,
    str: string,
    opts?: { font?: 'F1' | 'F2'; size?: number; color?: [number, number, number] },
  ) {
    const size = opts?.size ?? 10;
    const factor = opts?.font === 'F2' ? 0.54 : 0.51;
    const clean = String(str || '').replace(/₦/g, 'NGN ');
    const estWidth = clean.length * size * factor;
    this.text(Math.max(MARGIN_X, rightX - estWidth), y, str, opts);
  }

  toStream(): string {
    return this.ops.join('\n');
  }
}

export function buildSpaPayslipPdfBuffer(input: SpaPayslipEmailInput): Buffer {
  const c = new PdfCanvas();
  const cur = (input.currency || 'NGN').toUpperCase();
  const brand = trunc(input.propertyName || 'Spa & Wellness', 44);
  const name = trunc(input.recipientName || 'Team Member', 40);
  const role = trunc(input.roleLabel || 'Team Member', 32);
  const period = trunc(input.periodLabel, 30);
  const paidDateStr = input.paidAt.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });

  // ── Header Banner (Deep Navy + Champagne Gold accent bar) ─────────────
  c.fillRect(0, 0, PAGE_W, 112, 0.047, 0.09, 0.149); // #0c1726
  c.fillRect(0, 112, PAGE_W, 4, 0.831, 0.659, 0.325); // #d4a853

  c.text(MARGIN_X, 38, brand.toUpperCase(), {
    font: 'F2',
    size: 10,
    color: [0.831, 0.659, 0.325],
  });
  c.text(MARGIN_X, 66, 'PAYSLIP & PAYMENT RECEIPT', {
    font: 'F2',
    size: 20,
    color: [1, 1, 1],
  });
  c.text(MARGIN_X, 88, `Confidential Payroll Statement  |  Period: ${period}`, {
    font: 'F1',
    size: 9.5,
    color: [0.68, 0.75, 0.82],
  });

  // PAID Stamp Pill
  const badgeW = 72;
  const badgeX = PAGE_W - MARGIN_X - badgeW;
  c.fillRect(badgeX, 42, badgeW, 26, 0.063, 0.725, 0.506); // #10b981
  c.text(badgeX + 20, 59, 'PAID', { font: 'F2', size: 11, color: [1, 1, 1] });
  c.textRight(PAGE_W - MARGIN_X, 88, `Issued: ${paidDateStr}`, {
    font: 'F1',
    size: 8,
    color: [0.68, 0.75, 0.82],
  });

  // ── Employee & Payout Metadata Card ───────────────────────────────────
  let y = 138;
  c.fillRect(MARGIN_X, y, CONTENT_W, 74, 0.969, 0.976, 0.988);
  c.strokeRect(MARGIN_X, y, CONTENT_W, 74, 0.85, 0.88, 0.92, 0.75);

  const midX = MARGIN_X + CONTENT_W / 2 + 10;
  c.text(MARGIN_X + 14, y + 20, 'EMPLOYEE DETAILS', {
    font: 'F2',
    size: 7.5,
    color: [0.42, 0.48, 0.56],
  });
  c.text(MARGIN_X + 14, y + 38, name, { font: 'F2', size: 12, color: [0.06, 0.09, 0.16] });
  c.text(MARGIN_X + 14, y + 54, `Role: ${role}`, { font: 'F1', size: 9, color: [0.3, 0.36, 0.44] });
  if (input.to) {
    c.text(MARGIN_X + 14, y + 66, trunc(input.to, 42), {
      font: 'F1',
      size: 8.5,
      color: [0.42, 0.48, 0.56],
    });
  }

  c.text(midX, y + 20, 'DISBURSEMENT SUMMARY', {
    font: 'F2',
    size: 7.5,
    color: [0.42, 0.48, 0.56],
  });
  c.text(midX, y + 38, trunc(input.paymentMethodLabel, 34), {
    font: 'F2',
    size: 10.5,
    color: [0.06, 0.09, 0.16],
  });
  const bankLabel = input.accountLast4
    ? `${input.bankName || 'Bank'} ****${input.accountLast4}`
    : 'Manual Disbursement';
  c.text(midX, y + 54, trunc(bankLabel, 38), { font: 'F1', size: 9, color: [0.3, 0.36, 0.44] });
  c.text(midX, y + 66, `Ref: ${trunc(input.paymentReference, 36)}`, {
    font: 'F1',
    size: 8,
    color: [0.35, 0.42, 0.52],
  });

  // ── Highlighted Net Pay Card ──────────────────────────────────────────
  y = 228;
  c.fillRect(MARGIN_X, y, CONTENT_W, 56, 0.925, 0.992, 0.961); // soft emerald
  c.strokeRect(MARGIN_X, y, CONTENT_W, 56, 0.063, 0.725, 0.506, 1.0);
  c.text(MARGIN_X + 16, y + 23, 'NET PAY RECEIVED', {
    font: 'F2',
    size: 8.5,
    color: [0.02, 0.47, 0.34],
  });
  c.text(MARGIN_X + 16, y + 42, 'Total amount paid after all additions and deductions', {
    font: 'F1',
    size: 8.5,
    color: [0.2, 0.42, 0.34],
  });
  c.textRight(PAGE_W - MARGIN_X - 16, y + 37, fmtPdfMoney(input.netPay, cur), {
    font: 'F2',
    size: 18,
    color: [0.02, 0.35, 0.25],
  });

  // ── Earnings Table ────────────────────────────────────────────────────
  y = 310;
  c.text(MARGIN_X, y, 'EARNINGS BREAKDOWN', { font: 'F2', size: 9, color: [0.06, 0.09, 0.16] });
  y += 10;
  c.fillRect(MARGIN_X, y, CONTENT_W, 22, 0.94, 0.955, 0.975);
  c.text(MARGIN_X + 12, y + 14.5, 'Description', { font: 'F2', size: 8.5, color: [0.28, 0.34, 0.42] });
  c.textRight(PAGE_W - MARGIN_X - 12, y + 14.5, 'Amount', {
    font: 'F2',
    size: 8.5,
    color: [0.28, 0.34, 0.42],
  });
  y += 22;

  const earningsRows: Array<{ label: string; amount: number }> = [];
  if (input.baseSalary > 0) earningsRows.push({ label: 'Basic Salary', amount: input.baseSalary });
  if ((input.housingAllowance ?? 0) > 0) {
    earningsRows.push({ label: 'Housing Allowance', amount: input.housingAllowance ?? 0 });
  }
  if ((input.transportAllowance ?? 0) > 0) {
    earningsRows.push({ label: 'Transport Allowance', amount: input.transportAllowance ?? 0 });
  }
  if ((input.otherAllowances ?? 0) > 0) {
    earningsRows.push({ label: 'Other Allowances', amount: input.otherAllowances ?? 0 });
  }
  if (input.approvedCommissions > 0) {
    earningsRows.push({ label: 'Approved Service Commissions', amount: input.approvedCommissions });
  }
  for (const adj of input.adjustments.filter((a) => a.type === 'EARNING')) {
    earningsRows.push({ label: trunc(adj.label, 58), amount: adj.amount });
  }
  if (earningsRows.length === 0) {
    earningsRows.push({ label: 'Payroll Payout', amount: input.totalGross });
  }

  const rowH = earningsRows.length > 6 ? 17 : 20;
  for (const row of earningsRows.slice(0, 10)) {
    y += rowH;
    c.text(MARGIN_X + 12, y - 5.5, row.label, { font: 'F1', size: 8.8, color: [0.15, 0.2, 0.28] });
    c.textRight(PAGE_W - MARGIN_X - 12, y - 5.5, fmtPdfMoney(row.amount, cur), {
      font: 'F1',
      size: 8.8,
      color: [0.06, 0.09, 0.16],
    });
    c.line(MARGIN_X, y, PAGE_W - MARGIN_X, 0.9, 0.92, 0.95);
  }

  // Total Gross Row
  y += 22;
  c.fillRect(MARGIN_X, y - 22, CONTENT_W, 22, 0.97, 0.98, 0.99);
  c.text(MARGIN_X + 12, y - 7.5, 'TOTAL GROSS EARNINGS', {
    font: 'F2',
    size: 8.5,
    color: [0.06, 0.09, 0.16],
  });
  c.textRight(PAGE_W - MARGIN_X - 12, y - 7.5, fmtPdfMoney(input.totalGross, cur), {
    font: 'F2',
    size: 9,
    color: [0.06, 0.09, 0.16],
  });
  c.line(MARGIN_X, y, PAGE_W - MARGIN_X, 0.78, 0.82, 0.88, 0.9);

  // ── Statutory & Other Deductions Table ────────────────────────────────
  const deductionRows: Array<{ label: string; amount: number }> = [];
  if ((input.payeTax ?? 0) > 0) {
    deductionRows.push({
      label: `PAYE Income Tax${input.taxRegime ? ` (${input.taxRegime.replace('_', ' ')})` : ''}`,
      amount: input.payeTax ?? 0,
    });
  }
  if ((input.pensionEmployee ?? 0) > 0) {
    deductionRows.push({ label: 'Pension Contribution (Employee 8%)', amount: input.pensionEmployee ?? 0 });
  }
  if ((input.nhfDeduction ?? 0) > 0) {
    deductionRows.push({ label: 'National Housing Fund - NHF (2.5% Basic)', amount: input.nhfDeduction ?? 0 });
  }
  for (const a of input.adjustments.filter((x) => x.type === 'DEDUCTION')) {
    deductionRows.push({ label: trunc(a.label, 58), amount: a.amount });
  }

  y += 20;
  c.text(MARGIN_X, y, 'STATUTORY & OTHER DEDUCTIONS', { font: 'F2', size: 8.5, color: [0.62, 0.1, 0.2] });
  y += 8;
  c.fillRect(MARGIN_X, y, CONTENT_W, 19, 0.995, 0.95, 0.955);
  c.text(MARGIN_X + 12, y + 12.5, 'Description', { font: 'F2', size: 8, color: [0.55, 0.12, 0.22] });
  c.textRight(PAGE_W - MARGIN_X - 12, y + 12.5, 'Amount', {
    font: 'F2',
    size: 8,
    color: [0.55, 0.12, 0.22],
  });
  y += 19;

  if (deductionRows.length === 0) {
    y += 19;
    c.text(MARGIN_X + 12, y - 6, 'No deductions or penalties applied for this period', {
      font: 'F1',
      size: 8.5,
      color: [0.45, 0.5, 0.58],
    });
    c.textRight(PAGE_W - MARGIN_X - 12, y - 6, fmtPdfMoney(0, cur), {
      font: 'F1',
      size: 8.5,
      color: [0.45, 0.5, 0.58],
    });
    c.line(MARGIN_X, y, PAGE_W - MARGIN_X, 0.9, 0.92, 0.95);
  } else {
    for (const row of deductionRows.slice(0, 8)) {
      y += 18;
      c.text(MARGIN_X + 12, y - 5.5, trunc(row.label, 58), {
        font: 'F1',
        size: 8.8,
        color: [0.25, 0.15, 0.18],
      });
      c.textRight(PAGE_W - MARGIN_X - 12, y - 5.5, `-${fmtPdfMoney(row.amount, cur)}`, {
        font: 'F1',
        size: 8.8,
        color: [0.65, 0.1, 0.2],
      });
      c.line(MARGIN_X, y, PAGE_W - MARGIN_X, 0.9, 0.92, 0.95);
    }
  }

  y += 20;
  c.text(MARGIN_X + 12, y - 6.5, 'TOTAL DEDUCTIONS', {
    font: 'F2',
    size: 8.5,
    color: [0.55, 0.12, 0.22],
  });
  c.textRight(PAGE_W - MARGIN_X - 12, y - 6.5, `-${fmtPdfMoney(input.totalDeductions, cur)}`, {
    font: 'F2',
    size: 9,
    color: [0.55, 0.12, 0.22],
  });
  c.line(MARGIN_X, y, PAGE_W - MARGIN_X, 0.88, 0.72, 0.76, 0.9);

  // ── Employer Statutory Contributions (Info Only - Does Not Reduce Net Pay) ─
  const erPension = input.pensionEmployer ?? 0;
  const erNsitf = input.nsitfEmployer ?? 0;
  const erItf = input.itfEmployer ?? 0;
  if (erPension > 0 || erNsitf > 0 || erItf > 0 || input.pfaName || input.rsaPin) {
    y += 14;
    c.fillRect(MARGIN_X, y, CONTENT_W, 30, 0.945, 0.972, 0.996);
    c.strokeRect(MARGIN_X, y, CONTENT_W, 30, 0.72, 0.83, 0.94, 0.65);
    const parts: string[] = [];
    if (erPension > 0) parts.push(`Er Pension 10%: ${fmtPdfMoney(erPension, cur)}`);
    if (erNsitf > 0) parts.push(`NSITF 1%: ${fmtPdfMoney(erNsitf, cur)}`);
    if (erItf > 0) parts.push(`ITF 1%: ${fmtPdfMoney(erItf, cur)}`);
    c.text(MARGIN_X + 10, y + 12, 'EMPLOYER CONTRIBUTIONS (INFO ONLY - NOT DEDUCTED FROM NET PAY)', {
      font: 'F2',
      size: 6.7,
      color: [0.16, 0.36, 0.56],
    });
    const meta = [
      parts.join('  |  '),
      input.pfaName ? `PFA: ${trunc(input.pfaName, 20)}` : '',
      input.rsaPin ? `RSA: ${trunc(input.rsaPin, 18)}` : '',
    ]
      .filter(Boolean)
      .join('  |  ');
    c.text(MARGIN_X + 10, y + 23, trunc(meta, 98), {
      font: 'F1',
      size: 7.4,
      color: [0.22, 0.32, 0.44],
    });
    y += 30;
  }

  // ── Official Payment Receipt Box ──────────────────────────────────────
  const receiptY = Math.min(Math.max(y + 18, 610), PAGE_H - 190);
  c.fillRect(MARGIN_X, receiptY, CONTENT_W, 114, 0.98, 0.985, 0.992);
  c.strokeRect(MARGIN_X, receiptY, CONTENT_W, 114, 0.831, 0.659, 0.325, 1.0);
  c.fillRect(MARGIN_X, receiptY, CONTENT_W, 24, 0.047, 0.09, 0.149);
  c.text(MARGIN_X + 14, receiptY + 15.5, 'OFFICIAL PAYMENT RECEIPT', {
    font: 'F2',
    size: 9,
    color: [0.831, 0.659, 0.325],
  });
  c.textRight(PAGE_W - MARGIN_X - 14, receiptY + 15.5, 'CONFIRMED SETTLEMENT', {
    font: 'F2',
    size: 8,
    color: [0.43, 0.9, 0.72],
  });

  const receiptRows: Array<[string, string]> = [
    ['Payment Reference', input.paymentReference],
    ['Payment Method', input.paymentMethodLabel],
    [
      'Destination Account',
      input.accountLast4
        ? `${input.bankName || 'Bank'} ****${input.accountLast4}${
            input.accountName ? ` - ${input.accountName}` : ''
          }`
        : 'Recorded manually by payroll admin',
    ],
    ['Amount Settled', fmtPdfMoney(input.netPay, cur)],
    ['Payment Timestamp', paidDateStr],
  ];

  let ry = receiptY + 42;
  for (const [k, v] of receiptRows) {
    c.text(MARGIN_X + 14, ry, k, { font: 'F1', size: 8.5, color: [0.42, 0.48, 0.56] });
    c.textRight(PAGE_W - MARGIN_X - 14, ry, trunc(v, 54), {
      font: k === 'Amount Settled' ? 'F2' : 'F1',
      size: 8.5,
      color: k === 'Amount Settled' ? [0.02, 0.45, 0.32] : [0.08, 0.12, 0.18],
    });
    ry += 16;
  }

  // ── Footer ────────────────────────────────────────────────────────────
  c.line(MARGIN_X, PAGE_H - 64, PAGE_W - MARGIN_X, 0.86, 0.89, 0.92, 0.6);
  c.text(
    MARGIN_X,
    PAGE_H - 48,
    `This computer-generated payslip and payment receipt was issued by ${brand}.`,
    { font: 'F1', size: 8, color: [0.45, 0.5, 0.58] },
  );
  c.text(
    MARGIN_X,
    PAGE_H - 35,
    'Confidential: For the named recipient only. Retain this document for your personal and tax records.',
    { font: 'F1', size: 7.5, color: [0.55, 0.6, 0.66] },
  );
  c.textRight(PAGE_W - MARGIN_X, PAGE_H - 35, 'Powered by LodgeCore Payroll', {
    font: 'F2',
    size: 7.5,
    color: [0.45, 0.5, 0.58],
  });

  // ── Assemble PDF-1.4 Document ─────────────────────────────────────────
  const stream = c.toStream();
  const streamBytes = Buffer.byteLength(stream, 'utf8');
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    `3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >> endobj`,
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj',
    `6 0 obj << /Length ${streamBytes} >> stream\n${stream}\nendstream endobj`,
  ];

  let body = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, 'utf8'));
    body += `${obj}\n`;
  }
  const xrefPos = Buffer.byteLength(body, 'utf8');
  body += `xref\n0 ${objects.length + 1}\n`;
  body += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    body += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  body += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;

  return Buffer.from(body, 'utf8');
}
