import { NextRequest, NextResponse } from 'next/server';
import { createHash, randomBytes } from 'node:crypto';
import prisma from '@hotel-pms/db';
import { requirePortalAdmin } from '@/lib/portal-authorization';
import { sendEmployeeInvitationEmail } from '@/lib/email/send-employee-invitation';
import { resolveOrganizationAppTarget } from '@/lib/app-origins';

export async function POST(request: NextRequest, context: { params: Promise<{ staffId: string }> }) {
  try {
    const { userId, organizationId } = await requirePortalAdmin();
    const { staffId } = await context.params;
    const token = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);
    const result = await prisma.$transaction(async tx => {
      const staff = await tx.staff.findFirst({ where: { id: staffId, organizationId, position: { in: ['Property Administrator', 'General Manager'] }, isActive: true, deletedAt: null } });
      if (!staff?.userId) throw new Error('Property administrator account not found.');
      await tx.employeeInvitation.updateMany({ where: { staffId: staff.id, acceptedAt: null, expiresAt: { gt: new Date() } }, data: { expiresAt: new Date() } });
      await tx.employeeInvitation.create({ data: { staffId: staff.id, userId: staff.userId, organizationId, tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt, invitedById: userId } });
      const organization = await tx.organization.findUnique({ where: { id: organizationId }, select: { name: true } });
      return { email: staff.email, employeeName: `${staff.firstName} ${staff.lastName}`, organizationName: organization?.name || 'LodgeCore', propertyAccess: staff.propertyAccess };
    });
    const appTarget = await resolveOrganizationAppTarget(prisma, { organizationId, propertyIds: result.propertyAccess });
    try {
      await sendEmployeeInvitationEmail({ to: result.email, inviteUrl: `${appTarget.origin}/employee/invite/${token}`, expiresAt, employeeName: result.employeeName, organizationName: result.organizationName, roleTitle: appTarget.brand === 'SPA' ? 'Spa Administrator' : 'Property Administrator', productLabel: appTarget.productLabel });
      return NextResponse.json({ ok: true, invitationSent: true, invitationExpiresAt: expiresAt });
    } catch (emailError) {
      console.error('[portal.general-manager.resend.email]', emailError);
      return NextResponse.json({ ok: true, invitationSent: false, invitationExpiresAt: expiresAt, invitationWarning: emailError instanceof Error ? emailError.message : 'Unable to send the activation email.' });
    }
  } catch (error) {
    console.error('[portal.general-manager.resend]', error);
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unable to resend invitation.' }, { status: 400 });
  }
}
