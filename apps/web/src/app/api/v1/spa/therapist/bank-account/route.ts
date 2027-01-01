import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeTherapistApi } from '@/lib/spa/therapist-auth';
import { handleSpaApiError } from '@/lib/spa/api-auth';
import {
  getFlutterwaveSecretKeyForProperty,
  resolveBankAccountWithFlutterwave,
} from '@/lib/spa/mobile-payout-service';

const BankAccountSchema = z.object({
  bankCode: z.string().trim().min(2).max(16),
  bankName: z.string().trim().min(2).max(100).optional(),
  accountNumber: z.string().trim().regex(/^\d{10,16}$/, 'Enter a valid bank account number'),
  accountName: z.string().trim().min(2).max(120).optional().nullable(),
  verifyOnly: z.boolean().optional(),
});

export async function GET() {
  const authRes = await authorizeTherapistApi({
    permission: { resource: 'spa.therapist.profile', action: 'view' },
    legacyPermission: { resource: 'spa.sessions', action: 'execute' },
  });
  if ('error' in authRes) return authRes.error;
  if (!authRes.ctx.therapistId) {
    return NextResponse.json({ error: 'No therapist profile linked to this account' }, { status: 403 });
  }

  try {
    const therapist = await prisma.spaTherapist.findFirst({
      where: {
        id: authRes.ctx.therapistId,
        organizationId: authRes.ctx.organizationId,
      },
      select: {
        id: true,
        propertyId: true,
        bankCode: true,
        bankName: true,
        bankAccountNumber: true,
        bankAccountName: true,
        bankVerifiedAt: true,
      },
    });
    if (!therapist) {
      return NextResponse.json({ error: 'Therapist profile not found' }, { status: 404 });
    }
    const flwKey = await getFlutterwaveSecretKeyForProperty(therapist.propertyId);
    return NextResponse.json({
      flutterwaveConfigured: Boolean(flwKey),
      bank: {
        bankCode: therapist.bankCode,
        bankName: therapist.bankName,
        bankAccountNumber: therapist.bankAccountNumber
          ? `****${therapist.bankAccountNumber.slice(-4)}`
          : null,
        bankAccountName: therapist.bankAccountName,
        verified: Boolean(therapist.bankVerifiedAt),
        verifiedAt: therapist.bankVerifiedAt,
      },
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to load payout bank account');
  }
}

export async function POST(req: NextRequest) {
  let body: z.infer<typeof BankAccountSchema>;
  try {
    body = BankAccountSchema.parse(await req.json());
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Invalid bank account details' },
      { status: 400 },
    );
  }

  const authRes = await authorizeTherapistApi({
    permission: { resource: 'spa.therapist.profile', action: body.verifyOnly ? 'view' : 'update' },
    legacyPermission: { resource: 'spa.sessions', action: 'execute' },
  });
  if ('error' in authRes) return authRes.error;
  if (!authRes.ctx.therapistId) {
    return NextResponse.json({ error: 'No therapist profile linked to this account' }, { status: 403 });
  }

  try {
    const therapist = await prisma.spaTherapist.findFirst({
      where: { id: authRes.ctx.therapistId, organizationId: authRes.ctx.organizationId },
      select: { id: true, propertyId: true },
    });
    if (!therapist) {
      return NextResponse.json({ error: 'Therapist profile not found' }, { status: 404 });
    }
    const resolved = await resolveBankAccountWithFlutterwave({
      propertyId: therapist.propertyId,
      accountNumber: body.accountNumber,
      bankCode: body.bankCode,
    });
    const verified = Boolean(resolved.ok && resolved.accountName);
    const resolvedAccountName = verified ? resolved.accountName! : null;

    if (body.verifyOnly) {
      if (!verified) {
        return NextResponse.json(
          { ok: false, error: resolved.error || 'Could not verify bank account with Flutterwave.' },
          { status: 400 },
        );
      }
      return NextResponse.json({ ok: true, verified: true, accountName: resolvedAccountName });
    }

    if (!verified && !body.accountName?.trim()) {
      return NextResponse.json(
        { error: resolved.error || 'Could not verify bank account with Flutterwave. Provide the account name manually.' },
        { status: 400 },
      );
    }

    const finalAccountName = resolvedAccountName || body.accountName!.trim();
    const verifiedAt = verified ? new Date() : null;

    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.spaTherapist.update({
        where: { id: authRes.ctx.therapistId! },
        data: {
          bankCode: body.bankCode,
          bankName: body.bankName || null,
          bankAccountNumber: body.accountNumber,
          bankAccountName: finalAccountName,
          bankVerifiedAt: verifiedAt,
        },
        select: {
          id: true,
          bankCode: true,
          bankName: true,
          bankAccountNumber: true,
          bankAccountName: true,
          bankVerifiedAt: true,
        },
      });
      await tx.auditLog.create({
        data: {
          organizationId: authRes.ctx.organizationId,
          propertyId: authRes.ctx.propertyId,
          userId: authRes.ctx.userId,
          requestId: `spa_bank_${row.id}_${Date.now()}`,
          action: verified ? 'SPA_THERAPIST_BANK_VERIFIED' : 'SPA_THERAPIST_BANK_SAVED',
          resource: 'SpaTherapist',
          resourceId: row.id,
          newValue: {
            bankCode: body.bankCode,
            bankName: body.bankName || null,
            accountLast4: body.accountNumber.slice(-4),
            bankAccountName: finalAccountName,
            verified,
          },
        },
      });
      return row;
    });

    return NextResponse.json({
      payoutMethod: 'BANK_TRANSFER',
      autoPayoutEligible: verified,
      bank: {
        ...updated,
        bankAccountNumber: updated.bankAccountNumber
          ? `****${updated.bankAccountNumber.slice(-4)}`
          : null,
        verified: Boolean(updated.bankVerifiedAt),
      },
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to verify bank account');
  }
}
