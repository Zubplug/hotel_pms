type EmployeeInvitationEmail = {
  to: string;
  inviteUrl: string;
  expiresAt: Date;
  employeeName: string;
  organizationName: string;
  brand?: 'PMS' | 'SPA';
  employeeId?: string | null;
  roleLabel?: string | null;
  hasPosPin?: boolean;
  includePosPin?: boolean;
};

export async function sendEmployeeInvitationEmail(input: EmployeeInvitationEmail) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.LODGECORE_FROM_EMAIL;
  if (!apiKey || !from) {
    throw new Error('Transactional email is not configured. Set RESEND_API_KEY and LODGECORE_FROM_EMAIL before sending employee invitations.');
  }

  const productLabel = input.brand === 'SPA' ? 'LodgeCore Spa & Wellness' : 'LodgeCore';
  const expires = input.expiresAt.toLocaleString('en-NG', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Lagos',
  });

  const isSpa = input.brand === 'SPA';
  const includePosPin = input.includePosPin !== false;
  const detailRows = [
    input.roleLabel
      ? `<tr><td style="padding:6px 0;color:#64748b;font-size:13px">Role</td><td style="padding:6px 0;color:#0f172a;font-size:13px;font-weight:600;text-align:right">${escapeHtml(input.roleLabel)}</td></tr>`
      : '',
    `<tr><td style="padding:6px 0;color:#64748b;font-size:13px">Work Email</td><td style="padding:6px 0;color:#0f172a;font-size:13px;font-weight:600;text-align:right">${escapeHtml(input.to)}</td></tr>`,
    input.employeeId
      ? `<tr><td style="padding:6px 0;color:#64748b;font-size:13px">Employer ID</td><td style="padding:6px 0;color:#0f172a;font-size:13px;font-family:monospace;font-weight:700;text-align:right">${escapeHtml(input.employeeId)}</td></tr>`
      : '',
  ]
    .filter(Boolean)
    .join('');

  const html = isSpa
    ? `<div style="margin:0;padding:24px 12px;background:#f4f5f7;font-family:Inter,Arial,sans-serif;line-height:1.6;color:#172033">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden">
    <div style="background:#08111e;padding:24px 28px;border-bottom:2px solid #d894a3">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.18em;text-transform:uppercase;color:#d894a3">${escapeHtml(productLabel)}</div>
      <h1 style="margin:6px 0 0;font-size:20px;font-weight:700;color:#ffffff">Welcome to the team, ${escapeHtml(input.employeeName)}</h1>
    </div>
    <div style="padding:24px 28px">
      <p style="margin:0 0 16px;font-size:14px;color:#334155">Your staff account for <strong>${escapeHtml(input.organizationName)}</strong> is ready. For your security, your administrator did <strong>not</strong> set or see ${includePosPin ? 'your online password or your offline terminal PIN — please set them yourself' : 'your password — please set it yourself'} using the private link below.</p>
      <table style="width:100%;border-collapse:collapse;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:12px 16px;margin:0 0 20px">
        <tbody>${detailRows}</tbody>
      </table>
      <p style="margin:0 0 20px;text-align:center">
        <a href="${escapeHtml(input.inviteUrl)}" style="display:inline-block;background:#d894a3;color:#15080d;padding:13px 26px;border-radius:10px;text-decoration:none;font-size:14px;font-weight:700">${includePosPin ? 'Set My Password &amp; POS PIN' : 'Set My Password'}</a>
      </p>
      <p style="margin:0 0 10px;font-size:12px;color:#64748b">This secure link expires on <strong>${escapeHtml(expires)}</strong> (WAT) and can only be used once.</p>
      ${includePosPin ? '<p style="margin:0 0 10px;font-size:12px;color:#475569;background:#f1f5f9;border-radius:8px;padding:10px 12px"><strong>Offline Desktop Access:</strong> After you choose your 4-digit POS PIN on the setup screen, tap <strong>Sync</strong> once while online on your Spa Reception or POS terminal so your PIN works offline.</p>' : ''}
      <p style="margin:16px 0 0;font-size:12px;color:#94a3b8;border-top:1px solid #e2e8f0;padding-top:14px">If you were not expecting this invitation, you can safely ignore this email.</p>
    </div>
  </div>
</div>`
    : `<div style="font-family:Inter,Arial,sans-serif;line-height:1.6;color:#172033"><h2>Welcome to ${escapeHtml(productLabel)}</h2><p>Hello <strong>${escapeHtml(input.employeeName)}</strong>, your employee account for <strong>${escapeHtml(input.organizationName)}</strong> is ready.</p><p><a href="${escapeHtml(input.inviteUrl)}" style="display:inline-block;background:#00d4e8;color:#06251d;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:700">Activate account</a></p><p>Use this secure link to create your password. It expires ${escapeHtml(expires)} and can only be used once.</p><p>If you were not expecting this invitation, you can safely ignore this email.</p></div>`;

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from,
      to: [input.to],
      subject: isSpa
        ? `Welcome to ${input.organizationName} — Set your ${productLabel} password`
        : `Activate your ${productLabel} employee account`,
      html,
    }),
  });
  if (!response.ok) throw new Error(`Employee invitation email delivery failed (${response.status})`);
}

function escapeHtml(value: string) {
  return value.replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character] || character);
}
