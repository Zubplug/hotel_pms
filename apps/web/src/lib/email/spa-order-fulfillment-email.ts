export interface SpaFulfillmentNoticeInput {
  email?: string | null;
  phone?: string | null;
  customerName?: string | null;
  orderNumber: string;
  propertyName: string;
  propertyPhone?: string | null;
  status: string;
  deliveryAddress?: string | null;
  note?: string | null;
}

function escapeHtml(value: string) {
  return value.replace(/[&<>'"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[ch] || ch);
}

function describeStatus(status: string): { headline: string; badge: string; message: string } {
  switch (status.toUpperCase()) {
    case 'PREPARING':
      return {
        headline: 'Your order is being prepared',
        badge: 'Preparing',
        message: 'Our team is carefully packing your spa products now. We will notify you as soon as it is ready.',
      };
    case 'READY_FOR_PICKUP':
      return {
        headline: 'Your order is ready for pickup',
        badge: 'Ready for Pickup',
        message: 'Great news — your order is packed and waiting for you at our front desk. Please present your order number when you arrive.',
      };
    case 'DISPATCHED':
      return {
        headline: 'Your order is on the way',
        badge: 'Out for Delivery',
        message: 'Your order has been dispatched for delivery. Please keep your phone nearby so our rider can reach you easily.',
      };
    case 'PICKED_UP':
      return {
        headline: 'Order picked up — thank you!',
        badge: 'Picked Up',
        message: 'Your pickup order has been completed. We hope you love your products!',
      };
    case 'DELIVERED':
      return {
        headline: 'Your order has been delivered',
        badge: 'Delivered',
        message: 'Your order has been marked delivered. Thank you for shopping with us!',
      };
    default:
      return {
        headline: 'Order status updated',
        badge: status.replace(/_/g, ' '),
        message: 'Your order status has been updated by our team.',
      };
  }
}

export async function sendSpaFulfillmentNotifications(input: SpaFulfillmentNoticeInput): Promise<{
  emailSent: boolean;
  smsSent: boolean;
}> {
  const info = describeStatus(input.status);
  const first = (input.customerName || '').trim().split(/\s+/)[0] || 'Valued Guest';
  const brand = (input.propertyName || 'Spa & Wellness').trim();
  let emailSent = false;
  let smsSent = false;

  // Email via Resend
  if (input.email && process.env.RESEND_API_KEY && process.env.LODGECORE_FROM_EMAIL) {
    try {
      const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;padding:0;background:#07111b;font-family:'Segoe UI',Inter,Arial,sans-serif;color:#eef2f6;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#07111b;padding:28px 16px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:540px;background:#0d1a29;border:1px solid rgba(45,212,191,0.28);border-radius:20px;overflow:hidden;">
        <tr>
          <td style="padding:28px 28px 20px;border-bottom:1px solid rgba(255,255,255,0.08);">
            <div style="display:inline-block;padding:5px 12px;border-radius:999px;background:rgba(45,212,191,0.14);border:1px solid rgba(45,212,191,0.4);color:#99f6e4;font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;">
              ${escapeHtml(info.badge)}
            </div>
            <h1 style="margin:14px 0 4px;font-size:22px;color:#ffffff;">${escapeHtml(info.headline)}</h1>
            <p style="margin:0;font-size:12px;color:#94a3b8;">Order <strong style="color:#e5c176;font-family:monospace;">${escapeHtml(input.orderNumber)}</strong> &middot; ${escapeHtml(brand)}</p>
          </td>
        </tr>
        <tr>
          <td style="padding:24px 28px 28px;font-size:14px;line-height:1.65;color:#d6e1e8;">
            <p style="margin:0 0 12px;">Hi ${escapeHtml(first)},</p>
            <p style="margin:0 0 16px;">${escapeHtml(info.message)}</p>
            ${input.deliveryAddress ? `<div style="margin:0 0 14px;padding:12px 14px;border-radius:12px;background:#08111e;border:1px solid rgba(255,255,255,0.08);font-size:12px;color:#cbd5e1;"><strong style="color:#e2e8f0;">Delivery Address:</strong><br/>${escapeHtml(input.deliveryAddress)}</div>` : ''}
            ${input.note ? `<div style="margin:0 0 14px;padding:12px 14px;border-radius:12px;background:#08111e;border:1px solid rgba(255,255,255,0.08);font-size:12px;color:#cbd5e1;"><strong style="color:#e2e8f0;">Note from our team:</strong><br/>${escapeHtml(input.note)}</div>` : ''}
            <p style="margin:18px 0 0;font-size:12px;color:#7e93a4;">
              ${input.propertyPhone ? `Questions? Call us on <strong style="color:#d6e1e8;">${escapeHtml(input.propertyPhone)}</strong>.<br/>` : ''}
              &copy; ${new Date().getFullYear()} ${escapeHtml(brand)}
            </p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: process.env.LODGECORE_FROM_EMAIL,
          to: [input.email],
          subject: `${info.badge}: Order ${input.orderNumber} — ${brand}`,
          html,
        }),
      });
      emailSent = res.ok;
    } catch {
      emailSent = false;
    }
  }

  // SMS via Termii
  if (input.phone && process.env.TERMII_API_KEY) {
    try {
      const digits = input.phone.replace(/\D/g, '');
      const formatted = digits.startsWith('0') && digits.length === 11 ? `234${digits.slice(1)}` : digits;
      if (formatted.length >= 10) {
        const contact = input.propertyPhone ? ` Enquiries: ${input.propertyPhone}.` : '';
        const sms = `${brand}: Hi ${first}, ${info.headline.toLowerCase()} (Order ${input.orderNumber}).${contact}`;
        const res = await fetch('https://v3.api.termii.com/api/sms/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            to: formatted,
            from: 'LodgeCore',
            sms,
            type: 'plain',
            channel: 'generic',
            api_key: process.env.TERMII_API_KEY,
          }),
        });
        smsSent = res.ok;
      }
    } catch {
      smsSent = false;
    }
  }

  return { emailSent, smsSent };
}

export function extractOrderContactFromNotes(notes: string | null | undefined): {
  email: string | null;
  phone: string | null;
  deliveryAddress: string | null;
} {
  const raw = notes || '';
  const emailMatch = raw.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const phoneMatch = raw.match(/(?:Phone|Tel|Mobile):\s*([+\d\s()-]{7,20})/i);
  const addrMatch = raw.match(/Delivery Address:\s*([^\n|]+)/i);
  return {
    email: emailMatch ? emailMatch[0].trim() : null,
    phone: phoneMatch ? phoneMatch[1].trim() : null,
    deliveryAddress: addrMatch ? addrMatch[1].trim() : null,
  };
}
