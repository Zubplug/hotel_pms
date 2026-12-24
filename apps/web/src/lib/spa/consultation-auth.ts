import { NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { requireSpaAccess } from '@/lib/spa/spa-access';
import { hasPermission } from '@/lib/rbac';
import crypto from 'node:crypto';

export type ConsultationAuthContext = {
  userId: string;
  organizationId: string;
  propertyId: string;
  /** True when caller has broad appointments view/manage permission or is admin. */
  isStaffManager: boolean;
  /** Linked SpaTherapist id when the user is a therapist/consultant. */
  therapistId: string | null;
};

async function findLinkedTherapistId(
  userId: string,
  organizationId: string,
  propertyId: string,
): Promise<string | null> {
  const staff = await prisma.staff.findFirst({
    where: { userId, organizationId },
    select: { id: true },
  });
  if (staff) {
    const byStaff = await prisma.spaTherapist.findFirst({
      where: { staffId: staff.id, organizationId, propertyId, isActive: true },
      select: { id: true },
    });
    if (byStaff) return byStaff.id;
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true },
  });
  if (user?.email) {
    const byEmail = await prisma.spaTherapist.findFirst({
      where: {
        organizationId,
        propertyId,
        isActive: true,
        email: { equals: user.email, mode: 'insensitive' },
      },
      select: { id: true },
    });
    if (byEmail) return byEmail.id;
  }
  return null;
}

/**
 * Authorizes access to the consultations list endpoint.
 * Managers / Receptionists see all consultations in the property.
 * Therapists / Consultants (spa.sessions.execute) see strictly their own rooms.
 */
export async function authorizeConsultationList(propertyId?: string | null): Promise<
  | { error: NextResponse }
  | { ctx: ConsultationAuthContext }
> {
  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  }

  const sessionPropertyId = (session?.user as { propertyId?: string | null } | undefined)?.propertyId ?? null;
  try {
    const baseCtx = await requireSpaAccess(userId, {
      propertyId: propertyId ?? sessionPropertyId,
    });
    if (!baseCtx.propertyId) {
      return { error: NextResponse.json({ error: 'Property context required' }, { status: 400 }) };
    }

    const isAdmin = Boolean((baseCtx as { isLodgeCoreAdmin?: boolean }).isLodgeCoreAdmin);
    const canViewAll =
      isAdmin || (await hasPermission(userId, 'spa.appointments', 'view', baseCtx.propertyId));
    const therapistId = await findLinkedTherapistId(userId, baseCtx.organizationId, baseCtx.propertyId);

    if (!canViewAll && !therapistId) {
      const canExec = await hasPermission(userId, 'spa.sessions', 'execute', baseCtx.propertyId);
      if (!canExec) {
        return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
      }
      // Therapist user without linked SpaTherapist profile gets empty safe scope rather than 403.
      return {
        ctx: {
          userId,
          organizationId: baseCtx.organizationId,
          propertyId: baseCtx.propertyId,
          isStaffManager: false,
          therapistId: null,
        },
      };
    }

    return {
      ctx: {
        userId,
        organizationId: baseCtx.organizationId,
        propertyId: baseCtx.propertyId,
        isStaffManager: canViewAll,
        therapistId,
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Spa access denied';
    const status = message.startsWith('Payment Required')
      ? 402
      : message.startsWith('Forbidden')
        ? 403
        : 400;
    return { error: NextResponse.json({ error: message }, { status }) };
  }
}

/**
 * Authorizes access to a specific consultation room.
 * - `mode: 'view'`: requires `spa.appointments.view` OR assigned `consultantId`.
 * - `mode: 'manage'`: requires `spa.appointments.manage` OR assigned `consultantId`.
 */
export async function authorizeConsultationRoom(
  room: { organizationId: string; propertyId: string; consultantId: string },
  mode: 'view' | 'manage',
): Promise<
  | { error: NextResponse }
  | { ctx: ConsultationAuthContext }
> {
  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  }

  try {
    const baseCtx = await requireSpaAccess(userId, {
      propertyId: room.propertyId,
    });
    if (baseCtx.organizationId !== room.organizationId) {
      return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
    }

    const isAdmin = Boolean((baseCtx as { isLodgeCoreAdmin?: boolean }).isLodgeCoreAdmin);
    const hasPerm =
      isAdmin ||
      (await hasPermission(
        userId,
        'spa.appointments',
        mode === 'manage' ? 'manage' : 'view',
        room.propertyId,
      )) ||
      (mode === 'view' &&
        (await hasPermission(userId, 'spa.appointments', 'manage', room.propertyId)));

    const therapistId = await findLinkedTherapistId(userId, room.organizationId, room.propertyId);
    const isAssignedConsultant = Boolean(therapistId && therapistId === room.consultantId);

    if (!hasPerm && !isAssignedConsultant) {
      return {
        error: NextResponse.json(
          { error: 'Forbidden: you are not assigned to this consultation' },
          { status: 403 },
        ),
      };
    }

    return {
      ctx: {
        userId,
        organizationId: baseCtx.organizationId,
        propertyId: room.propertyId,
        isStaffManager: hasPerm,
        therapistId,
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Spa access denied';
    const status = message.startsWith('Payment Required')
      ? 402
      : message.startsWith('Forbidden')
        ? 403
        : 400;
    return { error: NextResponse.json({ error: message }, { status }) };
  }
}

/**
 * Checks whether an incoming request bears a valid CRON_SECRET bearer token.
 */
export function isAuthorizedCronRequest(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const authHeader = req.headers.get('authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  const a = Buffer.from(match[1].trim());
  const b = Buffer.from(secret);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Derives a signed customer room-access token compatible with apps/website.
 */
export function signCustomerConsultationAccessToken(roomId: string): string | null {
  const secret = process.env.CONSULTATION_TOKEN_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === 'production') return null;
  }
  const key = secret || 'lodgecore-local-consultation-secret';
  const payload = `room:${roomId}`;
  const sig = crypto.createHmac('sha256', key).update(payload).digest('hex');
  return `${Buffer.from(payload).toString('base64url')}.${sig}`;
}
