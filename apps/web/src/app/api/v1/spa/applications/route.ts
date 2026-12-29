import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { signedDownloadUrl } from '@hotel-pms/storage';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { getMobileDispatchEntitlement } from '@/lib/spa/spa-access';
import { ensureSpaRolesAndPermissions } from '@/lib/spa/permissions';
import { issueSpaStaffSetPasswordInvite } from '@/lib/spa/staff-invite';
import {
  provisionStaffUserAccountAndRoleInTx,
  syncStaffOutletAccessInTx,
} from '@/lib/spa/staff-role-assignment';
import {
  extractApplicationKyc,
  extractTherapistDispatchZones,
  serializeTherapistPhotoMeta,
} from '@hotel-pms/types';

async function isMobileOnlyProperty(organizationId: string, propertyId: string | null) {
  const ent = await getMobileDispatchEntitlement(organizationId, propertyId);
  return ent.hasMobileDispatch;
}

async function sendRejectionEmailSafe(input: {
  to: string;
  applicantName: string;
  organizationName: string;
  reason?: string | null;
}): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.LODGECORE_FROM_EMAIL;
  if (!apiKey || !from) return false;
  const esc = (v: string) =>
    v.replace(/[&<>'"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[c] || c);
  const html = `<div style="margin:0;padding:24px 12px;background:#f4f5f7;font-family:Inter,Arial,sans-serif;line-height:1.6;color:#172033">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden">
    <div style="background:#08111e;padding:22px 26px;border-bottom:2px solid #d894a3">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.16em;text-transform:uppercase;color:#d894a3">${esc(input.organizationName)}</div>
      <h1 style="margin:6px 0 0;font-size:18px;font-weight:700;color:#ffffff">Application Update</h1>
    </div>
    <div style="padding:24px 26px;font-size:14px;color:#334155">
      <p style="margin:0 0 12px">Hello <strong>${esc(input.applicantName)}</strong>,</p>
      <p style="margin:0 0 12px">Thank you for applying to join <strong>${esc(input.organizationName)}</strong> as a mobile specialist. After carefully reviewing your application, we are unable to approve it at this time.</p>
      ${
        input.reason
          ? `<div style="margin:14px 0;padding:12px 14px;border-radius:10px;background:#fef2f2;border:1px solid #fecaca;color:#991b1b;font-size:13px"><strong>Reason:</strong> ${esc(input.reason)}</div>`
          : ''
      }
      <p style="margin:14px 0 0;font-size:12px;color:#64748b">You are welcome to update your details or documents and reapply in the future.</p>
    </div>
  </div>
</div>`;
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from,
        to: [input.to],
        subject: `Update on your specialist application — ${input.organizationName}`,
        html,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

const ReviewSchema = z.object({
  id: z.string().uuid(),
  decision: z.enum(['APPROVE', 'REJECT']),
  assignedZoneIds: z.array(z.string().trim().min(1).max(64)).max(50).optional(),
  defaultCommissionPercent: z.coerce.number().min(0).max(100).optional(),
  rejectionReason: z.string().trim().max(400).optional(),
});

export async function GET(req: NextRequest) {
  const authRes = await authorizeSpaApi({
    propertyId: req.nextUrl.searchParams.get('propertyId'),
    permission: { resource: 'spa.therapists', action: 'manage' },
  });
  if ('error' in authRes) return authRes.error;

  const statusFilter = req.nextUrl.searchParams.get('status')?.toUpperCase();
  try {
    const mobileOnly = await isMobileOnlyProperty(authRes.ctx.organizationId, authRes.ctx.propertyId);
    if (!mobileOnly) {
      return NextResponse.json({ isMobileOnly: false, applications: [], availableZones: [] });
    }

    const [applications, location] = await Promise.all([
      prisma.spaTherapistApplication.findMany({
        where: {
          organizationId: authRes.ctx.organizationId,
          ...(authRes.ctx.propertyId ? { propertyId: authRes.ctx.propertyId } : {}),
          ...(statusFilter && ['PENDING', 'APPROVED', 'REJECTED'].includes(statusFilter)
            ? { status: statusFilter }
            : {}),
        },
        orderBy: [{ createdAt: 'desc' }],
      }),
      authRes.ctx.propertyId
        ? prisma.spaLocation.findFirst({
            where: {
              organizationId: authRes.ctx.organizationId,
              propertyId: authRes.ctx.propertyId,
              isActive: true,
            },
            select: { deliveryFeeConfig: true },
          })
        : Promise.resolve(null),
    ]);

    const availableZones = extractTherapistDispatchZones(location?.deliveryFeeConfig)
      .filter((z) => z.isActive !== false)
      .map((z) => ({ id: z.id, name: z.name, country: z.country ?? null, city: z.city ?? null }));

    const enriched = await Promise.all(
      applications.map(async (app) => {
        const { cleanBio, kyc } = extractApplicationKyc(app.bio);
        let signedIdUrl: string | null = null;
        if (kyc?.idDocumentUrl) {
          try {
            signedIdUrl = await signedDownloadUrl(kyc.idDocumentUrl, 300);
          } catch {
            signedIdUrl = kyc.idDocumentUrl;
          }
        }
        return {
          ...app,
          bio: cleanBio || null,
          kyc: kyc
            ? {
                ...kyc,
                idDocumentUrl: signedIdUrl,
              }
            : null,
        };
      }),
    );

    return NextResponse.json({
      isMobileOnly: true,
      applications: enriched,
      availableZones,
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to load specialist applications');
  }
}

export async function PATCH(req: NextRequest) {
  let body: z.infer<typeof ReviewSchema>;
  try {
    body = ReviewSchema.parse(await req.json());
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Invalid application review payload' },
      { status: 400 },
    );
  }

  const authRes = await authorizeSpaApi({
    permission: { resource: 'spa.therapists', action: 'manage' },
  });
  if ('error' in authRes) return authRes.error;

  try {
    const mobileOnly = await isMobileOnlyProperty(authRes.ctx.organizationId, authRes.ctx.propertyId);
    if (!mobileOnly) {
      return NextResponse.json(
        { error: 'Specialist applications are only available for Mobile Spa properties.' },
        { status: 403 },
      );
    }
    const application = await prisma.spaTherapistApplication.findFirst({
      where: {
        id: body.id,
        organizationId: authRes.ctx.organizationId,
        ...(authRes.ctx.propertyId ? { propertyId: authRes.ctx.propertyId } : {}),
      },
    });
    if (!application) {
      return NextResponse.json({ error: 'Application not found' }, { status: 404 });
    }
    if (application.status !== 'PENDING') {
      return NextResponse.json({ error: `Application is already ${application.status}` }, { status: 409 });
    }

    const org = await prisma.organization.findUnique({
      where: { id: application.organizationId },
      select: { name: true },
    });
    const organizationName = org?.name || 'LodgeCore Spa';

    if (body.decision === 'REJECT') {
      const rejected = await prisma.$transaction(async (tx) => {
        const updated = await tx.spaTherapistApplication.update({
          where: { id: application.id },
          data: {
            status: 'REJECTED',
            reviewedBy: authRes.ctx.userId,
            reviewedAt: new Date(),
            rejectionReason: body.rejectionReason || null,
          },
        });
        await tx.auditLog.create({
          data: {
            requestId: randomUUID(),
            organizationId: authRes.ctx.organizationId,
            userId: authRes.ctx.userId,
            action: 'SPA_APPLICATION_REJECTED',
            resource: 'SpaTherapistApplication',
            resourceId: application.id,
            newValue: { email: application.email, reason: body.rejectionReason || null },
          },
        });
        return updated;
      });
      const emailSent = await sendRejectionEmailSafe({
        to: application.email,
        applicantName: application.fullName,
        organizationName,
        reason: body.rejectionReason || null,
      });
      return NextResponse.json({ application: rejected, emailSent });
    }

    await ensureSpaRolesAndPermissions(application.organizationId);

    const { cleanBio, kyc } = extractApplicationKyc(application.bio);
    const approvedPhotos = (kyc?.photos ?? []).slice(0, 5);
    const therapistBio =
      approvedPhotos.length > 0
        ? serializeTherapistPhotoMeta(cleanBio, {
            approved: approvedPhotos,
            pending: null,
            pendingSubmittedAt: null,
          })
        : cleanBio || null;

    const normalizedEmail = application.email.trim().toLowerCase();
    const actorUserId = authRes.ctx.userId;
    const actorRole = String(authRes.ctx.role || '').toUpperCase();
    const actorIsSuperAdmin = Boolean(authRes.ctx.isLodgeCoreAdmin);

    const location = await prisma.spaLocation.findUnique({
      where: { id: application.spaLocationId },
      select: { id: true, posOutletId: true },
    });

    const result = await prisma.$transaction(async (tx) => {
      // Auto-provision Staff + User + SPA_THERAPIST login linked to SpaTherapist.
      const existingStaff = await tx.staff.findFirst({
        where: { email: normalizedEmail },
      });
      if (existingStaff && existingStaff.organizationId !== application.organizationId) {
        return {
          conflictError:
            'This applicant email is already linked to a staff account in another organization. Ask the applicant to provide a unique email address before approving.',
        } as const;
      }

      const nameParts = application.fullName.trim().split(/\s+/);
      const firstName = kyc?.firstName || nameParts[0] || application.fullName;
      const lastName = kyc?.lastName || nameParts.slice(1).join(' ') || 'Specialist';

      let linkedStaffId: string;
      let provisionedUserId: string | null = null;
      let provisionedEmployeeId: string | null = null;

      if (existingStaff) {
        linkedStaffId = existingStaff.id;
        provisionedEmployeeId = existingStaff.employeeId;
        const nextAccess = Array.isArray(existingStaff.propertyAccess)
          ? Array.from(new Set([...existingStaff.propertyAccess, application.propertyId]))
          : [application.propertyId];
        await tx.staff.update({
          where: { id: existingStaff.id },
          data: { propertyAccess: nextAccess },
        });
        const provisioned = await provisionStaffUserAccountAndRoleInTx(tx, {
          staffId: existingStaff.id,
          organizationId: application.organizationId,
          propertyId: application.propertyId,
          email: normalizedEmail,
          existingStaffUserId: existingStaff.userId,
          existingEmployeeId: existingStaff.employeeId,
          password: null,
          roleName: 'SPA_THERAPIST',
          actorUserId,
          actorRole,
          actorIsSuperAdmin,
          replacePropertyRoles: false,
        });
        provisionedUserId = provisioned.userId;
      } else {
        const employeeId = `EMP-${randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`;
        const staff = await tx.staff.create({
          data: {
            organizationId: application.organizationId,
            employeeId,
            email: normalizedEmail,
            firstName,
            lastName,
            phone: application.phone || null,
            department: 'Spa Therapy',
            position: 'SPA_THERAPIST',
            posPinHash: null,
            propertyAccess: [application.propertyId],
          },
        });
        linkedStaffId = staff.id;
        provisionedEmployeeId = employeeId;
        const provisioned = await provisionStaffUserAccountAndRoleInTx(tx, {
          staffId: staff.id,
          organizationId: application.organizationId,
          propertyId: application.propertyId,
          email: normalizedEmail,
          existingEmployeeId: employeeId,
          password: null,
          roleName: 'SPA_THERAPIST',
          actorUserId,
          actorRole,
          actorIsSuperAdmin,
        });
        provisionedUserId = provisioned.userId;
      }

      if (location?.posOutletId && linkedStaffId) {
        await syncStaffOutletAccessInTx(tx, {
          staffId: linkedStaffId,
          outletIds: [location.posOutletId],
          assignedBy: actorUserId,
        });
      }

      const assignedZones = body.assignedZoneIds ?? application.requestedZoneIds;
      const commissionPercent = body.defaultCommissionPercent ?? 50;

      const therapist = await tx.spaTherapist.create({
        data: {
          organizationId: application.organizationId,
          propertyId: application.propertyId,
          spaLocationId: application.spaLocationId,
          staffId: linkedStaffId,
          displayName: application.fullName,
          email: normalizedEmail,
          phone: application.phone,
          bio: therapistBio,
          consultantPhotoUrl: approvedPhotos[0] ?? null,
          specialties: application.specialties,
          compensationType: 'COMMISSION_ONLY',
          defaultCommissionPercent: commissionPercent,
          acceptingWalkIns: false,
          isActive: true,
          assignedZoneIds: assignedZones,
          serviceCountry: application.country,
          serviceState: application.state,
          payoutSchedule: application.payoutSchedule,
        },
      });

      const approved = await tx.spaTherapistApplication.update({
        where: { id: application.id },
        data: {
          status: 'APPROVED',
          reviewedBy: authRes.ctx.userId,
          reviewedAt: new Date(),
          createdTherapistId: therapist.id,
        },
      });

      await tx.auditLog.create({
        data: {
          requestId: randomUUID(),
          organizationId: application.organizationId,
          userId: authRes.ctx.userId,
          action: 'SPA_APPLICATION_APPROVED',
          resource: 'SpaTherapistApplication',
          resourceId: application.id,
          newValue: {
            therapistId: therapist.id,
            staffId: linkedStaffId,
            assignedZones,
            defaultCommissionPercent: commissionPercent,
          },
        },
      });

      return {
        application: approved,
        therapist,
        provisionedUserId,
        provisionedEmployeeId,
      };
    });

    if ('conflictError' in result) {
      return NextResponse.json({ error: result.conflictError }, { status: 409 });
    }

    let inviteResult: { inviteSent: boolean; inviteWarning?: string; inviteExpiresAt?: string } = {
      inviteSent: false,
    };
    if (normalizedEmail && result.provisionedUserId) {
      inviteResult = await issueSpaStaffSetPasswordInvite(req, {
        userId: result.provisionedUserId,
        email: normalizedEmail,
        employeeName: result.therapist.displayName,
        employeeId: result.provisionedEmployeeId,
        roleLabel: 'Mobile Spa Specialist',
        organizationId: application.organizationId,
        hasPosPin: false,
        includePosPin: false,
      });
    }

    return NextResponse.json({
      application: result.application,
      therapist: result.therapist,
      inviteSent: inviteResult.inviteSent,
      inviteWarning: inviteResult.inviteWarning,
      inviteExpiresAt: inviteResult.inviteExpiresAt,
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to review application');
  }
}
