export interface SpaPayslipEmailLine {
  label: string;
  amount: number;
  type: 'EARNING' | 'DEDUCTION';
}

export interface SpaPayslipEmailInput {
  to: string;
  recipientName: string;
  roleLabel?: string | null;
  propertyName: string;
  periodLabel: string;
  currency?: string;
  baseSalary: number;
  housingAllowance?: number;
  transportAllowance?: number;
  otherAllowances?: number;
  approvedCommissions: number;
  adjustments: SpaPayslipEmailLine[];
  payeTax?: number;
  pensionEmployee?: number;
  pensionEmployer?: number;
  nhfDeduction?: number;
  nsitfEmployer?: number;
  itfEmployer?: number;
  taxRegime?: string | null;
  pfaName?: string | null;
  rsaPin?: string | null;
  totalEmployerCost?: number;
  totalGross: number;
  totalDeductions: number;
  netPay: number;
  paymentMethodLabel: string;
  paymentReference: string;
  paidAt: Date;
  bankName?: string | null;
  accountLast4?: string | null;
  accountName?: string | null;
}

function escapeHtml(value: string) {
  return value.replace(
    /[&<>'"]/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[ch] || ch,
  );
}

function fmtMoney(amount: number, currency = 'NGN') {
  const symbol = currency === 'NGN' ? '₦' : `${currency} `;
  return `${symbol}${Number(amount || 0).toLocaleString('en-NG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function buildSpaPayslipEmailHtml(input: SpaPayslipEmailInput): string {
  const cur = input.currency || 'NGN';
  const name = escapeHtml(input.recipientName.trim() || 'Team Member');
  const brand = escapeHtml(input.propertyName.trim() || 'Spa & Wellness');
  const period = escapeHtml(input.periodLabel);
  const role = input.roleLabel ? escapeHtml(input.roleLabel) : 'Team Member';
  const ref = escapeHtml(input.paymentReference);
  const method = escapeHtml(input.paymentMethodLabel);
  const paidDate = escapeHtml(
    input.paidAt.toLocaleString('en-NG', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }),
  );

  const earningsRows: string[] = [];
  const pushEarning = (label: string, amount: number, color = '#ffffff', prefix = '') => {
    earningsRows.push(`
      <tr>
        <td style="padding:8px 0;color:#d6e1e8;border-bottom:1px solid rgba(255,255,255,0.06);">${escapeHtml(label)}</td>
        <td align="right" style="padding:8px 0;color:${color};font-weight:600;border-bottom:1px solid rgba(255,255,255,0.06);">${prefix}${fmtMoney(amount, cur)}</td>
      </tr>`);
  };
  if (input.baseSalary > 0) pushEarning('Basic Salary', input.baseSalary);
  if ((input.housingAllowance ?? 0) > 0) pushEarning('Housing Allowance', input.housingAllowance ?? 0);
  if ((input.transportAllowance ?? 0) > 0) pushEarning('Transport Allowance', input.transportAllowance ?? 0);
  if ((input.otherAllowances ?? 0) > 0) pushEarning('Other Allowances', input.otherAllowances ?? 0);
  if (input.approvedCommissions > 0) pushEarning('Approved Commissions', input.approvedCommissions, '#7dd3fc');
  for (const line of input.adjustments.filter((a) => a.type === 'EARNING')) {
    pushEarning(line.label, line.amount, '#6ee7b7', '+');
  }

  const deductionLines: Array<{ label: string; amount: number }> = [];
  if ((input.payeTax ?? 0) > 0) {
    deductionLines.push({
      label: `PAYE Income Tax${input.taxRegime ? ` (${input.taxRegime.replace('_', ' ')})` : ''}`,
      amount: input.payeTax ?? 0,
    });
  }
  if ((input.pensionEmployee ?? 0) > 0) {
    deductionLines.push({ label: 'Pension (Employee 8%)', amount: input.pensionEmployee ?? 0 });
  }
  if ((input.nhfDeduction ?? 0) > 0) {
    deductionLines.push({ label: 'NHF (2.5% of Basic)', amount: input.nhfDeduction ?? 0 });
  }
  for (const a of input.adjustments.filter((x) => x.type === 'DEDUCTION')) {
    deductionLines.push({ label: a.label, amount: a.amount });
  }

  const deductionSection =
    deductionLines.length > 0
      ? `
        <div style="margin-top:20px;">
          <p style="margin:0 0 8px;font-size:11px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:#fda4af;">Statutory &amp; Other Deductions</p>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="font-size:13px;">
            ${deductionLines
              .map(
                (line) => `
              <tr>
                <td style="padding:8px 0;color:#d6e1e8;border-bottom:1px solid rgba(255,255,255,0.06);">${escapeHtml(line.label)}</td>
                <td align="right" style="padding:8px 0;color:#fda4af;font-weight:600;border-bottom:1px solid rgba(255,255,255,0.06);">-${fmtMoney(line.amount, cur)}</td>
              </tr>`,
              )
              .join('')}
            <tr>
              <td style="padding:9px 0 0;color:#cbd5e1;font-weight:700;">Total Deductions</td>
              <td align="right" style="padding:9px 0 0;color:#fda4af;font-weight:700;">-${fmtMoney(input.totalDeductions, cur)}</td>
            </tr>
          </table>
        </div>`
      : '';

  const bankLine = input.accountLast4
    ? `${escapeHtml(input.bankName || 'Bank')} ••••${escapeHtml(input.accountLast4)}${
        input.accountName ? ` (${escapeHtml(input.accountName)})` : ''
      }`
    : 'Recorded manually';

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;padding:0;background:#07111b;font-family:'Segoe UI',Inter,Arial,sans-serif;color:#eef2f6;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#07111b;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background:#0c1726;border:1px solid rgba(212,168,83,0.28);border-radius:20px;overflow:hidden;">
          <tr>
            <td style="padding:28px 32px 20px;border-bottom:1px solid rgba(255,255,255,0.08);">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td>
                    <div style="font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#d4a853;">${brand}</div>
                    <h1 style="margin:6px 0 4px;font-size:22px;color:#ffffff;font-weight:700;">Payslip &amp; Payment Confirmation</h1>
                    <p style="margin:0;font-size:13px;color:#94a3b8;">${period} &middot; ${name} (${role})</p>
                  </td>
                  <td align="right" valign="top">
                    <span style="display:inline-block;padding:6px 12px;border-radius:999px;background:rgba(16,185,129,0.16);border:1px solid rgba(16,185,129,0.4);color:#6ee7b7;font-size:11px;font-weight:700;letter-spacing:1px;">PAID</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:24px 32px;">
              <div style="padding:18px 20px;border-radius:14px;background:rgba(16,185,129,0.08);border:1px solid rgba(16,185,129,0.28);text-align:center;">
                <div style="font-size:11px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:#94a3b8;">Net Pay Received</div>
                <div style="margin-top:6px;font-size:30px;font-weight:800;color:#ffffff;letter-spacing:-0.5px;">${fmtMoney(input.netPay, cur)}</div>
              </div>

              <div style="margin-top:24px;">
                <p style="margin:0 0 8px;font-size:11px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:#6ee7b7;">Earnings</p>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="font-size:13px;">
                  ${earningsRows.join('') || '<tr><td style="padding:8px 0;color:#94a3b8;">No earnings lines</td></tr>'}
                  <tr>
                    <td style="padding:10px 0 0;color:#cbd5e1;font-weight:700;">Total Gross</td>
                    <td align="right" style="padding:10px 0 0;color:#ffffff;font-weight:700;">${fmtMoney(input.totalGross, cur)}</td>
                  </tr>
                </table>
              </div>

              ${deductionSection}

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:22px;padding:14px 16px;border-radius:12px;background:#08111e;border:1px solid rgba(255,255,255,0.07);font-size:12px;color:#cbd5e1;">
                <tr>
                  <td style="padding:4px 0;color:#94a3b8;">Payment Method</td>
                  <td align="right" style="padding:4px 0;color:#ffffff;font-weight:600;">${method}</td>
                </tr>
                <tr>
                  <td style="padding:4px 0;color:#94a3b8;">Paid To</td>
                  <td align="right" style="padding:4px 0;color:#ffffff;">${bankLine}</td>
                </tr>
                <tr>
                  <td style="padding:4px 0;color:#94a3b8;">Reference</td>
                  <td align="right" style="padding:4px 0;color:#7dd3fc;font-family:monospace;">${ref}</td>
                </tr>
                <tr>
                  <td style="padding:4px 0;color:#94a3b8;">Date Paid</td>
                  <td align="right" style="padding:4px 0;color:#ffffff;">${paidDate}</td>
                </tr>
              </table>

              <p style="margin:22px 0 0;font-size:11px;line-height:1.6;color:#7e93a4;text-align:center;">
                This is an automated confidential payslip issued by <strong>${brand}</strong>. Please keep it for your personal records.<br />
                If you notice any discrepancy, contact your manager or HR office.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Best-effort email sender for confirmed payroll payouts.
 * Never throws so an email delivery hiccup cannot roll back a succeeded bank transfer.
 */
export async function trySendSpaPayslipEmail(
  input: SpaPayslipEmailInput,
): Promise<{ sent: boolean; reason?: string }> {
  const recipient = (input.to || '').trim();
  if (!recipient || !recipient.includes('@')) {
    return { sent: false, reason: 'No valid email on file' };
  }
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.LODGECORE_FROM_EMAIL;
  if (!apiKey || !from) {
    return { sent: false, reason: 'Email provider not configured' };
  }
  try {
    const { buildSpaPayslipPdfBuffer } = await import('./spa-payslip-pdf');
    let attachments: Array<{ filename: string; content: string }> | undefined;
    try {
      const pdfBuf = buildSpaPayslipPdfBuffer(input);
      const safePeriod = input.periodLabel.replace(/[^a-zA-Z0-9_-]+/g, '-');
      const safeName = input.recipientName.replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 32);
      attachments = [
        {
          filename: `Payslip-Receipt-${safePeriod}-${safeName}.pdf`,
          content: pdfBuf.toString('base64'),
        },
      ];
    } catch {
      attachments = undefined;
    }

    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [recipient],
        subject: `Payslip & Payment Confirmation — ${input.periodLabel} (${input.propertyName})`,
        html: buildSpaPayslipEmailHtml(input),
        ...(attachments ? { attachments } : {}),
      }),
    });
    if (!response.ok) {
      return { sent: false, reason: `Email API HTTP ${response.status}` };
    }
    return { sent: true };
  } catch (err) {
    return { sent: false, reason: err instanceof Error ? err.message : 'Email send failed' };
  }
}
