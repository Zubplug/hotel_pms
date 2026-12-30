function esc(value: unknown): string {
  return String(value ?? '').replace(/[&<>'"]/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c] ?? c
  ));
}

function formatMoney(amount: number, currency: string): string {
  const code = (currency || 'NGN').toUpperCase();
  const num = Number(amount || 0);
  if (code === 'NGN') return `₦${num.toLocaleString('en-NG')}`;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: code,
      maximumFractionDigits: 2,
    }).format(num);
  } catch {
    return `${code} ${num.toLocaleString('en-US')}`;
  }
}

function wrapTextLines(text: string, maxChars: number, maxLines: number): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const words = cleaned.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length <= maxChars) {
      current = next;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (lines.length < maxLines && current) lines.push(current);
  if (lines.length === maxLines && cleaned.length > lines.join(' ').length) {
    lines[maxLines - 1] = `${lines[maxLines - 1].slice(0, Math.max(0, maxChars - 3)).trim()}...`;
  }
  return lines;
}

export type GiftCardEmailPayload = {
  spaName: string;
  code: string;
  amount: number;
  currency: string;
  recipientName: string;
  recipientEmail: string;
  senderName: string;
  senderEmail: string;
  message?: string | null;
  redeemUrl: string;
};

/**
 * Generates a crisp, print- and share-ready 1200×720 obsidian & champagne-gold
 * SVG E-Gift Card attachment with zero native binary dependencies.
 */
export function buildGiftCardSvg(input: GiftCardEmailPayload): string {
  const spaName = esc(input.spaName.toUpperCase());
  const spaNameLines = wrapTextLines(input.spaName.toUpperCase(), 44, 2);
  const spaNameSvg = spaNameLines
    .map((line, idx) => {
      const y = spaNameLines.length === 1 ? 122 : 108 + idx * 24;
      const fontSize = spaNameLines.length === 1 ? 16 : 14;
      return `<text x="600" y="${y}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="${fontSize}" letter-spacing="6" fill="#dfc38a">${esc(line)}</text>`;
    })
    .join('\n  ');
  const amountLabel = esc(formatMoney(input.amount, input.currency));
  const code = esc(input.code.toUpperCase());
  const recipient = esc(input.recipientName.slice(0, 38));
  const sender = esc(input.senderName.slice(0, 38));
  const noteRaw = (input.message || 'Wishing you a calm, restorative wellness ritual.').trim();
  const noteLines = wrapTextLines(`"${noteRaw}"`, 62, 2);
  const redeemDisplay = esc(input.redeemUrl.replace(/^https?:\/\//i, '').slice(0, 68));

  const noteSvg = noteLines
    .map(
      (line, idx) =>
        `<text x="600" y="${418 + idx * 32}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-style="italic" font-size="22" fill="#e8dfc9" opacity="0.92">${esc(line)}</text>`,
    )
    .join('\n  ');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="720" viewBox="0 0 1200 720" role="img" aria-label="${spaName} E-Gift Card">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#191e1c"/>
      <stop offset="52%" stop-color="#0f1311"/>
      <stop offset="100%" stop-color="#1b160f"/>
    </linearGradient>
    <linearGradient id="gold" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#c9a562"/>
      <stop offset="50%" stop-color="#f2ddb0"/>
      <stop offset="100%" stop-color="#c49d56"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="28%" r="55%">
      <stop offset="0%" stop-color="#d8b97c" stop-opacity="0.16"/>
      <stop offset="100%" stop-color="#0f1311" stop-opacity="0"/>
    </radialGradient>
  </defs>

  <!-- Outer Card Canvas -->
  <rect width="1200" height="720" rx="34" fill="url(#bg)"/>
  <rect width="1200" height="720" rx="34" fill="url(#glow)"/>

  <!-- Double Champagne Gold Art-Deco Borders -->
  <rect x="28" y="28" width="1144" height="664" rx="24" fill="none" stroke="url(#gold)" stroke-width="2" opacity="0.72"/>
  <rect x="44" y="44" width="1112" height="632" rx="18" fill="none" stroke="#d9bc82" stroke-width="1" opacity="0.35"/>

  <!-- Corner Diamond Ornaments -->
  <polygon points="600,32 612,44 600,56 588,44" fill="#e6cfa0"/>
  <polygon points="600,664 612,676 600,688 588,676" fill="#e6cfa0"/>

  <!-- Top Branding -->
  ${spaNameSvg}
  <line x1="470" y1="146" x2="730" y2="146" stroke="url(#gold)" stroke-width="1" opacity="0.6"/>
  <text x="600" y="182" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="24" letter-spacing="6" fill="#ffffff" opacity="0.9">DIGITAL E-GIFT CARD</text>

  <!-- Gift Value -->
  <text x="600" y="318" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-weight="700" font-size="108" fill="url(#gold)">${amountLabel}</text>

  <!-- Occasion / Personal Message -->
  ${noteSvg}

  <!-- Redemption Code Pill -->
  <rect x="330" y="492" width="540" height="72" rx="16" fill="#ffffff" fill-opacity="0.05" stroke="#d8bc82" stroke-width="1.5" stroke-dasharray="6,5"/>
  <text x="600" y="518" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="600" font-size="11" letter-spacing="4" fill="#d8bc82">REDEMPTION CODE</text>
  <text x="600" y="549" text-anchor="middle" font-family="'Courier New', Courier, monospace" font-weight="700" font-size="26" letter-spacing="3" fill="#ffffff">${code}</text>

  <!-- Recipient & Sender Footer -->
  <line x1="90" y1="598" x2="1110" y2="598" stroke="#ffffff" stroke-opacity="0.12" stroke-width="1"/>
  <text x="108" y="628" font-family="Arial, Helvetica, sans-serif" font-weight="600" font-size="11" letter-spacing="3" fill="#d8bc82">FOR</text>
  <text x="108" y="654" font-family="Georgia, 'Times New Roman', serif" font-size="21" fill="#ffffff">${recipient}</text>

  <text x="600" y="646" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="12" fill="#b8b2a6">${redeemDisplay}</text>

  <text x="1092" y="628" text-anchor="end" font-family="Arial, Helvetica, sans-serif" font-weight="600" font-size="11" letter-spacing="3" fill="#d8bc82">FROM</text>
  <text x="1092" y="654" text-anchor="end" font-family="Georgia, 'Times New Roman', serif" font-size="21" fill="#ffffff">${sender}</text>
</svg>`;
}

function buildInlineCardHtml(input: GiftCardEmailPayload, headline: string, introHtml: string, ctaLabel: string): string {
  const spaName = esc(input.spaName);
  const amountLabel = esc(formatMoney(input.amount, input.currency));
  const code = esc(input.code.toUpperCase());
  const recipient = esc(input.recipientName);
  const sender = esc(input.senderName);
  const note = esc((input.message || 'Wishing you a calm, restorative wellness ritual.').trim());
  const redeemUrl = esc(input.redeemUrl);

  return `<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:0;background:#f4efe6;font-family:Arial,Helvetica,sans-serif;color:#1b1f1d;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4efe6;padding:28px 14px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #e4d7be;">
          <tr>
            <td style="padding:28px 28px 12px;text-align:center;">
              <p style="margin:0;font-size:11px;font-weight:700;letter-spacing:3px;text-transform:uppercase;color:#a58240;">${spaName} · E-Gift Card</p>
              <h1 style="margin:10px 0 0;font-family:Georgia,'Times New Roman',serif;font-size:26px;line-height:1.25;color:#141a17;">${esc(headline)}</h1>
              <p style="margin:12px 0 0;font-size:14px;line-height:1.6;color:#525855;">${introHtml}</p>
            </td>
          </tr>
          <tr>
            <td style="padding:12px 24px 24px;">
              <!-- Inline Obsidian & Gold Digital Card -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#111613;background-image:linear-gradient(135deg,#1d2320 0%,#0f1311 60%,#1c160e 100%);border-radius:18px;border:1.5px solid #d4b679;color:#f7f0e1;">
                <tr>
                  <td style="padding:26px 24px;text-align:center;">
                    <p style="margin:0;font-size:10px;font-weight:700;letter-spacing:4px;text-transform:uppercase;color:#dfc48b;">${spaName}</p>
                    <p style="margin:4px 0 0;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#d6d0c4;">Digital E-Gift Card</p>
                    <p style="margin:18px 0 8px;font-family:Georgia,'Times New Roman',serif;font-size:44px;font-weight:700;color:#f3deb0;line-height:1;">${amountLabel}</p>
                    <p style="margin:0 auto 20px;max-width:420px;font-family:Georgia,'Times New Roman',serif;font-style:italic;font-size:14px;line-height:1.5;color:#e7deca;">&ldquo;${note}&rdquo;</p>
                    <table role="presentation" align="center" cellspacing="0" cellpadding="0" style="margin:0 auto;background:rgba(255,255,255,0.06);border:1px dashed #d8bc82;border-radius:12px;">
                      <tr>
                        <td style="padding:10px 24px;text-align:center;">
                          <span style="display:block;font-size:9px;font-weight:700;letter-spacing:3px;color:#d8bc82;text-transform:uppercase;">Redemption Code</span>
                          <span style="display:block;margin-top:4px;font-family:'Courier New',Courier,monospace;font-size:19px;font-weight:700;letter-spacing:2px;color:#ffffff;">${code}</span>
                        </td>
                      </tr>
                    </table>
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:20px;border-top:1px solid rgba(255,255,255,0.12);padding-top:12px;">
                      <tr>
                        <td align="left" style="padding-top:10px;font-size:12px;color:#e9e3d5;">
                          <span style="display:block;font-size:9px;letter-spacing:2px;text-transform:uppercase;color:#d8bc82;">For</span>
                          ${recipient}
                        </td>
                        <td align="right" style="padding-top:10px;font-size:12px;color:#e9e3d5;">
                          <span style="display:block;font-size:9px;letter-spacing:2px;text-transform:uppercase;color:#d8bc82;">From</span>
                          ${sender}
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:0 28px 28px;text-align:center;">
              <a href="${redeemUrl}" style="display:inline-block;background:#141a17;color:#ffffff;text-decoration:none;font-size:13px;font-weight:700;letter-spacing:0.4px;padding:13px 28px;border-radius:999px;">${esc(ctaLabel)}</a>
              <p style="margin:14px 0 0;font-size:12px;color:#6e7470;line-height:1.5;">
                Your printable, shareable E-Gift Card design is attached to this email as <strong>spa-gift-card-${code}.svg</strong>. Save it or forward it to your loved one anytime.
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

async function sendResendEmail(params: {
  to: string;
  subject: string;
  html: string;
  attachmentFilename: string;
  attachmentContentBase64: string;
}) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  if (!key || !from) {
    console.warn('[SPA Gift Card Email] RESEND_API_KEY or RESEND_FROM_EMAIL not configured; skipping email delivery.');
    return false;
  }

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from,
      to: [params.to],
      subject: params.subject,
      html: params.html,
      attachments: [
        {
          filename: params.attachmentFilename,
          content: params.attachmentContentBase64,
        },
      ],
    }),
  });

  if (!response.ok) {
    const details = await response.text().catch(() => '');
    console.error(`[SPA Gift Card Email] Resend failed (${response.status}): ${details.slice(0, 400)}`);
    return false;
  }
  return true;
}

/**
 * Sends the bespoke obsidian-and-gold E-Gift Card design (inline HTML + attached SVG)
 * to both the recipient and the sender/buyer after payment is confirmed.
 */
export async function sendGiftCardEmails(input: GiftCardEmailPayload): Promise<{
  recipientSent: boolean;
  senderSent: boolean;
}> {
  const svgContent = buildGiftCardSvg(input);
  const svgBase64 = Buffer.from(svgContent, 'utf-8').toString('base64');
  const filename = `spa-gift-card-${input.code.toUpperCase()}.svg`;
  const amountLabel = formatMoney(input.amount, input.currency);

  const recipientHtml = buildInlineCardHtml(
    input,
    `A gift of calm awaits you`,
    `<strong>${esc(input.senderName)}</strong> just sent you a <strong>${esc(amountLabel)}</strong> E-Gift Card for <strong>${esc(input.spaName)}</strong>. Use the code below during online checkout.`,
    'Redeem Your Gift Card',
  );

  const senderHtml = buildInlineCardHtml(
    input,
    `Payment confirmed — Your gift is ready!`,
    `Thank you, <strong>${esc(input.senderName)}</strong>! Your <strong>${esc(amountLabel)}</strong> E-Gift Card for <strong>${esc(input.recipientName)}</strong> (${esc(input.recipientEmail)}) is active and ready to use.`,
    'Open & Share Gift Card',
  );

  const [recipientSent, senderSent] = await Promise.all([
    sendResendEmail({
      to: input.recipientEmail,
      subject: `You received a ${amountLabel} E-Gift Card for ${input.spaName}`,
      html: recipientHtml,
      attachmentFilename: filename,
      attachmentContentBase64: svgBase64,
    }),
    input.senderEmail.toLowerCase() !== input.recipientEmail.toLowerCase()
      ? sendResendEmail({
          to: input.senderEmail,
          subject: `Your ${input.spaName} E-Gift Card for ${input.recipientName} (${input.code})`,
          html: senderHtml,
          attachmentFilename: filename,
          attachmentContentBase64: svgBase64,
        })
      : Promise.resolve(true),
  ]);

  return { recipientSent, senderSent };
}
