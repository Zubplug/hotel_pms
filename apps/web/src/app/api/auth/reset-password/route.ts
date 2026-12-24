import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit, getClientIp } from '@/lib/security/rate-limit';
import { createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { resolveSpaRoleMeta } from '@/lib/spa/staff-role-assignment';

const schema = z.object({
  token: z.string().min(32),
  password: z.string().min(12).max(200),
  posPin: z
    .string()
    .regex(/^\d{4}$/, 'POS PIN must be exactly 4 digits.')
    .optional()
    .nullable(),
});

const POS_PIN_ROLES = new Set([
  'SPA_RECEPTIONIST',
  'SPA_CASHIER',
  'SPA_FRONT_DESK',
  'SPA_MANAGER',
  'RECEPTIONIST',
  'FRONT_DESK',
  'CASHIER',
  'POS_CASHIER',
  'MANAGER',
  'HOTEL_MANAGER',
  'SUPERVISOR',
]);

async function loadTokenMeta(rawToken: string) {
  const tokenHash = createHash('sha256').update(rawToken).digest('hex');
  const resetToken = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
    select: { id: true, userId: true, expiresAt: true, usedAt: true },
  });
  if (!resetToken || resetToken.usedAt || resetToken.expiresAt <= new Date()) {
    return null;
  }
  const staff = await prisma.staff.findFirst({
    where: { userId: resetToken.userId, deletedAt: null },
    select: {
      id: true,
      position: true,
      posPinHash: true,
      organization: { select: { name: true } },
    },
  });
  const posUpper = String(staff?.position || '').trim().toUpperCase();
  const spaMeta = resolveSpaRoleMeta(posUpper);
  const supportsPosPin = Boolean(
    staff && (spaMeta ? spaMeta.supportsPosPin : POS_PIN_ROLES.has(posUpper)),
  );
  return {
    resetToken,
    staff,
    supportsPosPin,
    hasPosPin: Boolean(staff?.posPinHash),
    isSpa: Boolean(spaMeta),
    roleLabel: spaMeta?.label || null,
    organizationName: staff?.organization?.name || null,
  };
}

export async function GET(request: NextRequest) {
  const rl = checkRateLimit(`reset-pw-get:${getClientIp(request)}`, 30, 60000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'Too many attempts. Please wait and try again.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } },
    );
  }
  const token = request.nextUrl.searchParams.get('token')?.trim() || '';
  if (token.length < 32) {
    return NextResponse.json({ valid: false, error: 'Invalid or expired link.' }, { status: 400 });
  }
  const meta = await loadTokenMeta(token);
  if (!meta) {
    return NextResponse.json({ valid: false, error: 'This link is invalid or has expired.' }, { status: 400 });
  }
  return NextResponse.json({
    valid: true,
    supportsPosPin: meta.supportsPosPin,
    hasPosPin: meta.hasPosPin,
    isSpa: meta.isSpa,
    roleLabel: meta.roleLabel,
    organizationName: meta.organizationName,
  });
}

export async function POST(request: NextRequest) {
  const rl = checkRateLimit(`reset-pw-post:${getClientIp(request)}`, 10, 60000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'Too many attempts. Please wait and try again.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } },
    );
  }
  const rawBody = await request.json().catch(() => ({}));
  const cleanedPin =
    typeof rawBody?.posPin === 'string' && rawBody.posPin.trim().length > 0
      ? rawBody.posPin.trim()
      : null;

  const parsed = schema.safeParse({
    token: rawBody?.token,
    password: rawBody?.password,
    posPin: cleanedPin,
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const message =
      issue?.path[0] === 'posPin'
        ? 'POS PIN must be exactly 4 digits.'
        : 'Use a password with at least 12 characters.';
    return NextResponse.json({ error: message }, { status: 400 });
  }

  const meta = await loadTokenMeta(parsed.data.token);
  if (!meta) {
    return NextResponse.json({ error: 'This link is invalid or expired.' }, { status: 400 });
  }

  const passwordHash = await bcrypt.hash(parsed.data.password, 12);
  const posPinHash =
    parsed.data.posPin && meta.staff && meta.supportsPosPin
      ? await bcrypt.hash(parsed.data.posPin, 10)
      : null;

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const claimed = await tx.passwordResetToken.updateMany({
      where: { id: meta.resetToken.id, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (claimed.count !== 1) return false;
    await tx.user.update({
      where: { id: meta.resetToken.userId },
      data: { passwordHash, sessionVersion: { increment: 1 } },
    });
    if (posPinHash && meta.staff) {
      await tx.staff.update({
        where: { id: meta.staff.id },
        data: { posPinHash, posTokenVersion: { increment: 1 } },
      });
    }
    return true;
  });

  if (!updated) {
    return NextResponse.json({ error: 'This link is invalid or expired.' }, { status: 400 });
  }
  return NextResponse.json({ ok: true, pinUpdated: Boolean(posPinHash) });
}
