import { NextRequest, NextResponse } from 'next/server';
import { createHash, randomBytes } from 'node:crypto';
import prisma from '@hotel-pms/db';
import { checkRateLimit, getClientIp } from '@/lib/security/rate-limit';
import { sendPasswordResetEmail } from '@/lib/email/send-password-reset';
import { getAppSurfaceBrand, resolveTrustedRequestOrigin } from '@/lib/domain-brand';

const genericResponse = { ok: true, message: 'If an account exists for that email, a password reset link has been sent.' };

export async function POST(request: NextRequest) {
  const rl = checkRateLimit(`forgot-pw:${getClientIp(request)}`, 5, 900000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'Too many attempts. Please wait and try again.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } },
    );
  }
  const body = await request.json().catch(() => ({}));
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!email || !email.includes('@') || email.length > 254) return NextResponse.json(genericResponse);

  let user = await prisma.user.findUnique({ where: { email }, select: { id: true, email: true } });
  if (!user) {
    const staff = await prisma.staff.findUnique({ where: { email }, select: { userId: true } });
    user = staff?.userId
      ? await prisma.user.findUnique({ where: { id: staff.userId }, select: { id: true, email: true } })
      : null;
  }
  if (!user) return NextResponse.json(genericResponse);

  const rawToken = randomBytes(32).toString('hex');
  const tokenHash = createHash('sha256').update(rawToken).digest('hex');
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  await prisma.$transaction(async (tx) => {
    await tx.passwordResetToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } });
    await tx.passwordResetToken.create({ data: { userId: user.id, tokenHash, expiresAt } });
  });

  const origin = resolveTrustedRequestOrigin(request);
  const brand = getAppSurfaceBrand(request);
  try {
    await sendPasswordResetEmail({ to: user.email, resetUrl: `${origin}/reset-password/${rawToken}`, expiresAt, brand });
  } catch (error) {
    console.error('[pms.forgot-password] email delivery failed', error);
  }
  return NextResponse.json(genericResponse);
}
