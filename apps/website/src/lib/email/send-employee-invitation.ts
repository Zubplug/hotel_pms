import { escapeEmailHtml, resolveLodgeCoreEmailConfig } from '@/lib/email/lodgecore-sender';

type EmployeeInvitationEmail = {
  to: string;
  inviteUrl: string;
  expiresAt: Date;
  employeeName: string;
  organizationName: string;
  roleTitle?: string;
  productLabel?: string;
};

export async function sendEmployeeInvitationEmail(input: EmployeeInvitationEmail) {
  const { apiKey, from } = resolveLodgeCoreEmailConfig();
  const expires = input.expiresAt.toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Lagos' });
  const roleTitle = input.roleTitle || 'employee';
  const productLabel = input.productLabel || 'LodgeCore';
  const response = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to: [input.to], subject: `Activate your ${productLabel} ${roleTitle} account`, html: `<div style="font-family:Inter,Arial,sans-serif;line-height:1.6;color:#172033"><h2>Welcome to ${escapeEmailHtml(productLabel)}</h2><p>Hello <strong>${escapeEmailHtml(input.employeeName)}</strong>, your ${escapeEmailHtml(roleTitle)} account for <strong>${escapeEmailHtml(input.organizationName)}</strong> is ready.</p><p><a href="${escapeEmailHtml(input.inviteUrl)}" style="display:inline-block;background:#00d4e8;color:#06251d;padding:12px 18px;border-radius:8px;font-weight:700">Activate account</a></p><p>This secure link expires ${escapeEmailHtml(expires)} and can only be used once.</p></div>` }) });
  if (!response.ok) throw new Error(`Employee invitation email delivery failed (${response.status})`);
}
