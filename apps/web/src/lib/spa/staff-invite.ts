import { createHash, randomBytes } from 'node:crypto';
import type { NextRequest } from 'next/server';
import prisma from '@hotel-pms/db';
import { resolveTrustedRequestOrigin } from '@/lib/domain-brand';
import { sendEmployeeInvitationEmail } from '@/lib/email/send-employee-invitation';

export async function issueSpaStaffSetPasswordInvite(
  request: NextRequest,
  params: {
    userId: string;
    email: string;
    employeeName: string;
    employeeId?: string | null;
    roleLabel?: string | null;
    organizationId: string;
    hasPosPin?: boolean;
    includePosPin?: boolean;
  },
): Promise<{ inviteSent: boolean; inviteWarning?: string; inviteExpiresAt: string }> {
  const rawToken = randomBytes(32).toString('hex');
  const tokenHash = createHash('sha256').update(rawToken).digest('hex');
  const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000);

  await prisma.$transaction(async (tx) => {
    await tx.passwordResetToken.updateMany({
      where: { userId: params.userId, usedAt: null },
      data: { usedAt: new Date() },
    });
    await tx.passwordResetToken.create({
      data: { userId: params.userId, tokenHash, expiresAt },
    });
  });

  const org = await prisma.organization.findUnique({
    where: { id: params.organizationId },
    select: { name: true },
  });
  const origin = resolveTrustedRequestOrigin(request);
  const inviteUrl = `${origin}/reset-password/${rawToken}`;

  try {
    await sendEmployeeInvitationEmail({
      to: params.email,
      inviteUrl,
      expiresAt,
      employeeName: params.employeeName,
      organizationName: org?.name || 'LodgeCore Spa',
      brand: 'SPA',
      employeeId: params.employeeId,
      roleLabel: params.roleLabel,
      hasPosPin: params.hasPosPin,
      includePosPin: params.includePosPin,
    });
    return { inviteSent: true, inviteExpiresAt: expiresAt.toISOString() };
  } catch (err) {
    console.error('[spa.invite] welcome/set-password email failed:', err);
    return {
      inviteSent: false,
      inviteWarning: err instanceof Error ? err.message : 'Unable to send welcome email',
      inviteExpiresAt: expiresAt.toISOString(),
    };
  }
}
