import { sendSms, type SmsSendResult } from './sms-provider';

export interface ArrivalPinNotificationInput {
  spaName: string;
  appointmentNumber: string;
  serviceName: string;
  scheduledStartIso: string;
  deliveryAddress?: string | null;
  customerName: string;
  customerPhone?: string | null;
  customerEmail?: string | null;
  arrivalPin: string;
  senderId?: string | null;
}

export interface EmailSendResult {
  sent: boolean;
  messageId?: string | null;
  error?: string | null;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function sendArrivalPinEmail(input: ArrivalPinNotificationInput): Promise<EmailSendResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || !input.customerEmail?.trim()) {
    return {
      sent: false,
      error: !apiKey ? 'RESEND_API_KEY not configured' : 'Customer email not provided',
    };
  }
  const from =
    process.env.RESEND_FROM_EMAIL ||
    process.env.EMAIL_FROM ||
    `${input.spaName} <no-reply@lodgecore.zubplug.com.ng>`;
  const formattedTime = new Date(input.scheduledStartIso).toLocaleString('en-NG', {
    dateStyle: 'full',
    timeStyle: 'short',
    timeZone: 'Africa/Lagos',
  });

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [input.customerEmail.trim()],
        subject: `Your Arrival PIN for ${input.spaName} (${input.appointmentNumber})`,
        html: `
          <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;color:#172033;line-height:1.6">
            <h2 style="margin-bottom:4px">${escapeHtml(input.spaName)}</h2>
            <p style="margin-top:0;color:#475569">Hello <strong>${escapeHtml(input.customerName)}</strong>, your mobile spa booking is confirmed.</p>
            <div style="margin:20px 0;padding:18px;border-radius:12px;background:#0b1628;color:#fff;text-align:center">
              <div style="font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:#e5cfa4">Therapist Arrival PIN</div>
              <div style="margin-top:6px;font-family:monospace;font-size:32px;font-weight:700;letter-spacing:0.28em">${escapeHtml(input.arrivalPin)}</div>
              <div style="margin-top:8px;font-size:12px;color:#cbd5e1">Share this 6-digit PIN only after your therapist arrives at your location.</div>
            </div>
            <p style="font-size:13px;margin:6px 0"><strong>Booking Ref:</strong> ${escapeHtml(input.appointmentNumber)}</p>
            <p style="font-size:13px;margin:6px 0"><strong>Service:</strong> ${escapeHtml(input.serviceName)}</p>
            <p style="font-size:13px;margin:6px 0"><strong>Date &amp; Time:</strong> ${escapeHtml(formattedTime)}</p>
            ${input.deliveryAddress ? `<p style="font-size:13px;margin:6px 0"><strong>Address:</strong> ${escapeHtml(input.deliveryAddress)}</p>` : ''}
            <p style="margin-top:20px;font-size:12px;color:#64748b">Do not share this code over chat before arrival. It is used to confirm your therapist safely before treatment starts.</p>
          </div>
        `,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    return {
      sent: res.ok && Boolean(data.id),
      messageId: data.id ?? null,
      error: res.ok ? null : data.message || `Resend HTTP ${res.status}`,
    };
  } catch (err) {
    return {
      sent: false,
      error: err instanceof Error ? err.message : 'Email send failed',
    };
  }
}

/**
 * Delivers a Mobile Spa Therapist Arrival PIN via both SMS (pluggable provider)
 * and Email (Resend) in parallel. Best-effort: never throws so booking confirmation
 * always succeeds.
 */
export async function sendMobileArrivalPinNotifications(
  input: ArrivalPinNotificationInput,
): Promise<{ sms: SmsSendResult; email: EmailSendResult }> {
  const smsText = `${input.spaName} booking ${input.appointmentNumber}: Your Therapist Arrival PIN is ${input.arrivalPin}. Share this code ONLY after your therapist arrives.`;
  const [sms, email] = await Promise.all([
    input.customerPhone?.trim()
      ? sendSms({ to: input.customerPhone.trim(), message: smsText, senderId: input.senderId })
      : Promise.resolve<SmsSendResult>({ sent: false, provider: 'none', error: 'Customer phone not provided' }),
    sendArrivalPinEmail(input),
  ]);
  return { sms, email };
}
