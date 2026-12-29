import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { extractSpaOperatingMode } from '@hotel-pms/types';
import { authorizeTherapistApi } from '@/lib/spa/therapist-auth';
import { handleSpaApiError } from '@/lib/spa/api-auth';
import { resolveBankAccountWithFlutterwave } from '@/lib/spa/mobile-payout-service';

const BankAccountSchema = z.object({
  bankCode: z.string().trim().min(2).max(16),
  bankName: z.string().trim().min(2).max(100).optional(),
  accountNumber: z.string().trim().regex(/^\d{10,16}$/, 'Enter a valid bank account number'),
});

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
    permission: { resource: 'spa.therapist.profile', action: 'update' },
    legacyPermission: { resource: 'spa.sessions', action: 'execute' },
  });
  if ('error' in authRes) return authRes.error;
  if (!authRes.ctx.therapistId) {
    return NextResponse.json({ error: 'No therapist profile linked to this account' }, { status: 403 });
  }

  try {
    const therapist = await prisma.spaTherapist.findFirst({
      where: { id: authRes.ctx.therapistId, organizationId: authRes.ctx.organizationId },
      select: { id: true, spaLocation: { select: { deliveryFeeConfig: true } } },
    });
    if (!therapist) {
      return NextResponse.json({ error: 'Therapist profile not found' }, { status: 404 });
    }
    if (extractSpaOperatingMode(therapist.spaLocation?.deliveryFeeConfig) !== 'MOBILE_ONLY') {
      return NextResponse.json(
        { error: 'Bank payout verification is only available for Mobile Spa properties.' },
        { status: 403 },
      );
    }
    const resolved = await resolveBankAccountWithFlutterwave({
      propertyId: authRes.ctx.propertyId,
      accountNumber: body.accountNumber,
      bankCode: body.bankCode,
    });
    if (!resolved.ok || !resolved.accountName) {
      return NextResponse.json(
        { error: resolved.error || 'Could not verify bank account with Flutterwave' },
        { status: 400 },
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.spaTherapist.update({
        where: { id: authRes.ctx.therapistId! },
        data: {
          bankCode: body.bankCode,
          bankName: body.bankName || null,
          bankAccountNumber: body.accountNumber,
          bankAccountName: resolved.accountName,
          bankVerifiedAt: new Date(),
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
          action: 'SPA_THERAPIST_BANK_VERIFIED',
          resource: 'SpaTherapist',
          resourceId: row.id,
          newValue: {
            bankCode: body.bankCode,
            bankName: body.bankName || null,
            accountLast4: body.accountNumber.slice(-4),
            bankAccountName: resolved.accountName,
          },
        },
      });
      return row;
    });

    return NextResponse.json({
      payoutMethod: 'BANK_TRANSFER',
      autoPayoutEligible: true,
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
