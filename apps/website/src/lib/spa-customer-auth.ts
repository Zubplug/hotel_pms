import crypto from 'node:crypto';
import type { NextRequest } from 'next/server';

export const CUSTOMER_SESSION_COOKIE = 'lodgecore_spa_customer';
export const CUSTOMER_OTP_COOKIE = 'lodgecore_spa_otp';
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
const OTP_TTL_SECONDS = 10 * 60; // 10 minutes

function signingSecret(): string {
  return (
    process.env.AUTH_SECRET ||
    process.env.NEXTAUTH_SECRET ||
    process.env.PAYMENT_CREDENTIALS_ENCRYPTION_KEY ||
    'lodgecore-spa-customer-dev-secret'
  );
}

function hmacSign(payloadB64: string): string {
  return crypto.createHmac('sha256', signingSecret()).update(payloadB64).digest('base64url');
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function hashOtpCode(email: string, code: string): string {
  return crypto
    .createHmac('sha256', signingSecret())
    .update(`${email.trim().toLowerCase()}::${code.trim()}`)
    .digest('hex');
}

export function createOtpChallengeToken(params: {
  email: string;
  organizationId: string;
  propertyId: string;
  code: string;
  nowMs?: number;
}): { token: string; maxAge: number } {
  const now = params.nowMs ?? Date.now();
  const payload = {
    email: params.email.trim().toLowerCase(),
    orgId: params.organizationId,
    propId: params.propertyId,
    codeHash: hashOtpCode(params.email, params.code),
    exp: now + OTP_TTL_SECONDS * 1000,
  };
  const b64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return { token: `${b64}.${hmacSign(b64)}`, maxAge: OTP_TTL_SECONDS };
}

export function verifyOtpChallengeToken(params: {
  token: string;
  email: string;
  organizationId: string;
  propertyId: string;
  code: string;
  nowMs?: number;
}): boolean {
  const parts = params.token.split('.');
  if (parts.length !== 2) return false;
  const [b64, sig] = parts;
  if (!timingSafeEqualStr(sig, hmacSign(b64))) return false;
  try {
    const parsed = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8')) as {
      email?: string;
      orgId?: string;
      propId?: string;
      codeHash?: string;
      exp?: number;
    };
    const now = params.nowMs ?? Date.now();
    if (!parsed.exp || parsed.exp < now) return false;
    if (parsed.email !== params.email.trim().toLowerCase()) return false;
    if (parsed.orgId !== params.organizationId || parsed.propId !== params.propertyId) return false;
    const expectedHash = hashOtpCode(params.email, params.code);
    return timingSafeEqualStr(parsed.codeHash || '', expectedHash);
  } catch {
    return false;
  }
}

export type SpaCustomerSession = {
  email: string;
  organizationId: string;
  propertyId: string;
  exp: number;
};

export function createCustomerSessionToken(params: {
  email: string;
  organizationId: string;
  propertyId: string;
  nowMs?: number;
}): { token: string; maxAge: number } {
  const now = params.nowMs ?? Date.now();
  const payload: SpaCustomerSession = {
    email: params.email.trim().toLowerCase(),
    organizationId: params.organizationId,
    propertyId: params.propertyId,
    exp: now + SESSION_TTL_SECONDS * 1000,
  };
  const b64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return { token: `${b64}.${hmacSign(b64)}`, maxAge: SESSION_TTL_SECONDS };
}

export function verifyCustomerSessionToken(
  token: string | undefined | null,
  organizationId: string,
  propertyId: string,
  nowMs = Date.now(),
): SpaCustomerSession | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [b64, sig] = parts;
  if (!timingSafeEqualStr(sig, hmacSign(b64))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8')) as SpaCustomerSession;
    if (!parsed.exp || parsed.exp < nowMs) return null;
    if (parsed.organizationId !== organizationId || parsed.propertyId !== propertyId) return null;
    if (!parsed.email) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function readCustomerSessionFromRequest(
  req: NextRequest,
  organizationId: string,
  propertyId: string,
): SpaCustomerSession | null {
  const token = req.cookies.get(CUSTOMER_SESSION_COOKIE)?.value;
  return verifyCustomerSessionToken(token, organizationId, propertyId);
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>'"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[ch] || ch));
}

export async function dispatchCustomerOtpEmail(params: {
  to: string;
  spaName: string;
  code: string;
}): Promise<{ delivered: boolean }> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.LODGECORE_FROM_EMAIL?.trim() || process.env.RESEND_FROM_EMAIL?.trim();
  if (!apiKey || !from) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('Transactional email delivery is not configured yet for customer OTP sign-in.');
    }
    return { delivered: false };
  }

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from,
      to: [params.to],
      subject: `Your ${params.spaName} sign-in code: ${params.code}`,
      html: `<div style="font-family:Inter,Arial,sans-serif;line-height:1.6;color:#172033"><h2>${escapeHtml(params.spaName)} — Guest Portal</h2><p>Use this one-time 6-digit verification code to sign in to your Spa bookings, credits, and receipts dashboard:</p><p style="font-size:28px;font-weight:800;letter-spacing:6px;color:#0f766e;margin:16px 0">${escapeHtml(params.code)}</p><p>This code expires in 10 minutes.</p></div>`,
    }),
  });
  if (!response.ok) {
    throw new Error(`Unable to send verification code email (${response.status})`);
  }
  return { delivered: true };
}
