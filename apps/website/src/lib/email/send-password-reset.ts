import { escapeEmailHtml, resolveLodgeCoreEmailConfig } from '@/lib/email/lodgecore-sender';

type PasswordResetEmail = { to: string; resetUrl: string; expiresAt: Date };

export async function sendPasswordResetEmail(input: PasswordResetEmail) {
  const { apiKey, from } = resolveLodgeCoreEmailConfig();
  const expires = input.expiresAt.toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Lagos' });
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from,
      to: [input.to],
      subject: 'Reset your LodgeCore password',
      html: `<div style="font-family:Inter,Arial,sans-serif;line-height:1.6;color:#172033"><h2>Password reset</h2><p>We received a request to update your LodgeCore password.</p><p><a href="${escapeEmailHtml(input.resetUrl)}" style="display:inline-block;background:#00d4e8;color:#06251d;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:700">Update password</a></p><p>This secure link expires ${escapeEmailHtml(expires)} and can only be used once.</p><p>If you did not request this, you can safely ignore this email.</p></div>`,
    }),
  });
  if (!response.ok) throw new Error(`Password reset email delivery failed (${response.status})`);
}
