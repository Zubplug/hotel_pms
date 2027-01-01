import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import {
  getFlutterwaveSecretKeyForProperty,
  resolveBankAccountWithFlutterwave,
} from '@/lib/spa/mobile-payout-service';

const SaveBankSchema = z.object({
  propertyId: z.string().uuid().optional().nullable(),
  therapistId: z.string().uuid().optional().nullable(),
  staffId: z.string().uuid().optional().nullable(),
  bankCode: z.string().trim().min(2).max(16),
  bankName: z.string().trim().min(2).max(100),
  accountNumber: z.string().trim().regex(/^\d{10,16}$/, 'Enter a valid 10-digit account number'),
  accountName: z.string().trim().min(2).max(120).optional().nullable(),
  verifyOnly: z.boolean().optional(),
});

export async function POST(req: NextRequest) {
  let body: z.infer<typeof SaveBankSchema>;
  try {
    body = SaveBankSchema.parse(await req.json());
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Invalid bank account details' },
      { status: 400 },
    );
  }

  const authRes = await authorizeSpaApi({
    propertyId: body.propertyId,
    capability: 'MODULE_SPA_CORE',
    permission: { resource: 'spa.commissions', action: 'approve' },
  });
  if ('error' in authRes) return authRes.error;
  if (!authRes.ctx.propertyId) {
    return NextResponse.json({ error: 'Property context is required' }, { status: 400 });
  }
  if (!body.therapistId && !body.staffId && !body.verifyOnly) {
    return NextResponse.json({ error: 'Select a therapist or staff member' }, { status: 400 });
  }

  try {
    const flwKey = await getFlutterwaveSecretKeyForProperty(authRes.ctx.propertyId);
    let verified = false;
    let resolvedAccountName: string | null = null;
    let verifyError: string | null = null;

    if (flwKey) {
      const resolved = await resolveBankAccountWithFlutterwave({
        propertyId: authRes.ctx.propertyId,
        accountNumber: body.accountNumber,
        bankCode: body.bankCode,
      });
      if (resolved.ok && resolved.accountName) {
        verified = true;
        resolvedAccountName = resolved.accountName;
      } else {
        verifyError = resolved.error || 'Could not verify bank account with Flutterwave';
      }
    }

    if (body.verifyOnly) {
      if (!verified) {
        return NextResponse.json(
          { ok: false, flutterwaveConfigured: Boolean(flwKey), error: verifyError || 'Flutterwave is not configured for this property.' },
          { status: 400 },
        );
      }
      return NextResponse.json({ ok: true, verified: true, accountName: resolvedAccountName });
    }

    const finalAccountName = resolvedAccountName || body.accountName?.trim() || null;
    if (!finalAccountName) {
      return NextResponse.json(
        {
          error:
            verifyError ||
            'Account name is required when Flutterwave verification is unavailable.',
        },
        { status: 400 },
      );
    }

    const verifiedAt = verified ? new Date() : null;

    const updated = await prisma.$transaction(async (tx) => {
      let targetTherapistId = body.therapistId || null;
      let targetStaffId = body.staffId || null;

      if (targetTherapistId) {
        const th = await tx.spaTherapist.findFirst({
          where: {
            id: targetTherapistId,
            organizationId: authRes.ctx.organizationId,
            propertyId: authRes.ctx.propertyId!,
          },
          select: { id: true, staffId: true },
        });
        if (!th) throw new Error('Therapist not found in this property');
        if (!targetStaffId && th.staffId) targetStaffId = th.staffId;
        await tx.spaTherapist.update({
          where: { id: th.id },
          data: {
            bankCode: body.bankCode,
            bankName: body.bankName,
            bankAccountNumber: body.accountNumber,
            bankAccountName: finalAccountName,
            bankVerifiedAt: verifiedAt,
          },
        });
      }

      if (targetStaffId) {
        const staff = await tx.staff.findFirst({
          where: {
            id: targetStaffId,
            organizationId: authRes.ctx.organizationId,
            propertyAccess: { has: authRes.ctx.propertyId! },
          },
          select: { id: true, spaTherapist: { select: { id: true } } },
        });
        if (!staff) throw new Error('Staff member not found in this property');

        // Keep SalaryStructure bank details in sync for HR payroll runs
        await tx.salaryStructure.upsert({
          where: { staffId: staff.id },
          create: {
            organizationId: authRes.ctx.organizationId,
            propertyId: authRes.ctx.propertyId!,
            staffId: staff.id,
            basicSalary: 0,
            bankName: body.bankName,
            bankAccountNumber: body.accountNumber,
            bankSortCode: body.bankCode,
            bankAccountName: finalAccountName,
            bankVerifiedAt: verifiedAt,
            bankVerificationReference: verified ? `FLW_RESOLVE_${Date.now()}` : null,
            effectiveFrom: new Date(),
            isActive: true,
            createdBy: authRes.userId,
          },
          update: {
            bankName: body.bankName,
            bankAccountNumber: body.accountNumber,
            bankSortCode: body.bankCode,
            bankAccountName: finalAccountName,
            bankVerifiedAt: verifiedAt,
            bankVerificationReference: verified ? `FLW_RESOLVE_${Date.now()}` : null,
          },
        });

        // Mirror to linked SpaTherapist if admin updated via staffId
        if (!targetTherapistId && staff.spaTherapist?.id) {
          targetTherapistId = staff.spaTherapist.id;
          await tx.spaTherapist.update({
            where: { id: staff.spaTherapist.id },
            data: {
              bankCode: body.bankCode,
              bankName: body.bankName,
              bankAccountNumber: body.accountNumber,
              bankAccountName: finalAccountName,
              bankVerifiedAt: verifiedAt,
            },
          });
        }
      }

      await tx.auditLog.create({
        data: {
          organizationId: authRes.ctx.organizationId,
          propertyId: authRes.ctx.propertyId!,
          userId: authRes.userId,
          requestId: `spa_payroll_bank_${Date.now()}`,
          action: verified ? 'SPA_PAYROLL_BANK_VERIFIED' : 'SPA_PAYROLL_BANK_SAVED',
          resource: targetTherapistId ? 'SpaTherapist' : 'SalaryStructure',
          resourceId: targetTherapistId || targetStaffId || authRes.ctx.propertyId!,
          newValue: {
            therapistId: targetTherapistId,
            staffId: targetStaffId,
            bankCode: body.bankCode,
            bankName: body.bankName,
            accountLast4: body.accountNumber.slice(-4),
            bankAccountName: finalAccountName,
            verified,
          },
        },
      });

      return {
        therapistId: targetTherapistId,
        staffId: targetStaffId,
        bankCode: body.bankCode,
        bankName: body.bankName,
        accountLast4: body.accountNumber.slice(-4),
        accountName: finalAccountName,
        verified,
        bankVerifiedAt: verifiedAt,
      };
    });

    return NextResponse.json({ bank: updated });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to save bank details');
  }
}
