export interface SpaBirthdayEmailInput {
  to: string;
  guestFirstName: string;
  propertyName: string;
  propertyPhone?: string | null;
  bookingUrl?: string | null;
}

function escapeHtml(value: string) {
  return value.replace(/[&<>'"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[ch] || ch);
}

export function buildSpaBirthdaySms(input: { guestFirstName: string; propertyName: string; propertyPhone?: string | null }) {
  const first = input.guestFirstName.trim() || 'Valued Guest';
  const contact = input.propertyPhone ? ` Call us on ${input.propertyPhone} to book.` : '';
  return `Happy Birthday, ${first}! Warm wishes from all of us at ${input.propertyName}. Celebrate yourself with a relaxing spa visit this week.${contact}`;
}

export function buildSpaBirthdayEmailHtml(input: SpaBirthdayEmailInput): string {
  const first = escapeHtml(input.guestFirstName.trim() || 'Valued Guest');
  const brand = escapeHtml(input.propertyName.trim() || 'Our Spa & Wellness Sanctuary');
  const phone = input.propertyPhone ? escapeHtml(input.propertyPhone) : '';
  const bookingBlock = input.bookingUrl
    ? `<div style="margin-top:28px;text-align:center;">
         <a href="${escapeHtml(input.bookingUrl)}" style="display:inline-block;background:linear-gradient(135deg,#d4a853,#b8892e);color:#0b1524;text-decoration:none;font-weight:700;font-size:14px;padding:13px 30px;border-radius:999px;letter-spacing:0.3px;">
           Treat Yourself Today &rarr;
         </a>
       </div>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;padding:0;background:#07111b;font-family:'Segoe UI',Inter,Arial,sans-serif;color:#eef2f6;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#07111b;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:linear-gradient(160deg,#0e2230 0%,#08141f 65%,#12251f 100%);border:1px solid rgba(212,168,83,0.35);border-radius:24px;overflow:hidden;">
          <tr>
            <td style="padding:36px 32px 20px;text-align:center;border-bottom:1px solid rgba(255,255,255,0.08);">
              <div style="display:inline-block;padding:6px 14px;border-radius:999px;background:rgba(212,168,83,0.14);border:1px solid rgba(212,168,83,0.4);color:#e8c77b;font-size:11px;font-weight:700;letter-spacing:1.6px;text-transform:uppercase;">
                Happy Birthday
              </div>
              <h1 style="margin:18px 0 8px;font-size:28px;line-height:1.2;color:#ffffff;font-weight:700;">
                Celebrating You, ${first} &#10024;
              </h1>
              <p style="margin:0;font-size:13px;color:#9eb3c2;letter-spacing:0.4px;">
                With warmest wishes from <strong style="color:#e8c77b;">${brand}</strong>
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 32px 34px;text-align:center;">
              <p style="margin:0 0 16px;font-size:15px;line-height:1.7;color:#d6e1e8;">
                Today is all about you. Thank you for trusting us with your wellness, glow, and self-care moments. We wish you a year filled with calm, radiance, good health, and joyful memories.
              </p>
              <div style="margin:22px auto;max-width:420px;padding:18px 20px;border-radius:16px;background:rgba(16,185,129,0.08);border:1px solid rgba(16,185,129,0.28);">
                <p style="margin:0;font-size:13px;line-height:1.6;color:#a7f3d0;">
                  <strong>Birthday Self-Care Reminder:</strong> Come unwind with a signature treatment, facial, or massage &mdash; you deserve it.
                </p>
              </div>
              ${bookingBlock}
              <p style="margin:26px 0 0;font-size:12px;color:#7e93a4;">
                ${phone ? `Reservations &amp; enquiries: <strong style="color:#d6e1e8;">${phone}</strong><br />` : ''}
                &copy; ${new Date().getFullYear()} ${brand}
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

export async function sendSpaBirthdayEmail(input: SpaBirthdayEmailInput): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.LODGECORE_FROM_EMAIL;
  if (!apiKey || !from) {
    throw new Error('Email provider not configured (RESEND_API_KEY / LODGECORE_FROM_EMAIL missing).');
  }
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [input.to],
      subject: `Happy Birthday, ${input.guestFirstName.trim() || 'Valued Guest'}! From ${input.propertyName}`,
      html: buildSpaBirthdayEmailHtml(input),
    }),
  });
  if (!response.ok) {
    throw new Error(`Birthday email delivery failed (${response.status})`);
  }
}

export async function sendSpaBirthdaySms(input: {
  to: string;
  guestFirstName: string;
  propertyName: string;
  propertyPhone?: string | null;
}): Promise<void> {
  const apiKey = process.env.TERMII_API_KEY;
  if (!apiKey) {
    throw new Error('SMS provider not configured (TERMII_API_KEY missing).');
  }
  const digits = input.to.replace(/\D/g, '');
  const formatted = digits.startsWith('0') && digits.length === 11 ? `234${digits.slice(1)}` : digits;
  if (formatted.length < 10) {
    throw new Error('Invalid phone number for birthday SMS.');
  }
  const res = await fetch('https://v3.api.termii.com/api/sms/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      to: formatted,
      from: 'LodgeCore',
      sms: buildSpaBirthdaySms(input),
      type: 'plain',
      channel: 'generic',
      api_key: apiKey,
    }),
  });
  if (!res.ok) {
    throw new Error(`Birthday SMS delivery failed (${res.status})`);
  }
}
