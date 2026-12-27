import { NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { requireSpaAccess } from '@/lib/spa/spa-access';
import { hasPermission } from '@/lib/rbac';

export type TherapistProfileSummary = {
  id: string;
  displayName: string;
  email: string | null;
  phone: string | null;
  bio: string | null;
  specialties: string[];
  spaLocationId: string;
  spaLocationName: string | null;
  isConsultant: boolean;
  consultationChannels: string[];
  languages: string[];
  acceptingWalkIns: boolean;
  isActive: boolean;
  consultantRatingAvg: number | null;
  consultantRatingCount: number;
};

export type TherapistAuthContext = {
  userId: string;
  organizationId: string;
  propertyId: string;
  isLodgeCoreAdmin: boolean;
  /** True only for explicit manager/admin override scopes (never ordinary therapists). */
  isManagerOverride: boolean;
  /** Linked SpaTherapist profile for the authenticated user in this property. */
  therapistId: string | null;
  therapist: TherapistProfileSummary | null;
  /** True strictly when the practitioner is opted-in as a consultant AND has permission. */
  canAccessConsultations: boolean;
};

const MANAGER_OVERRIDE_ROLES = new Set([
  'CEO',
  'SUPER_ADMIN',
  'GENERAL_MANAGER',
  'MANAGER',
  'ADMIN',
  'DIRECTOR',
  'SPA_MANAGER',
  'HOTEL_MANAGER',
]);

export function isTherapistRole(role?: string | null): boolean {
  return String(role || '').trim().toUpperCase() === 'SPA_THERAPIST';
}

export function isSpaManagerRole(role?: string | null): boolean {
  return MANAGER_OVERRIDE_ROLES.has(String(role || '').trim().toUpperCase());
}

/**
 * Resolves whether an account should be strictly isolated inside the
 * `/spa/therapist` workspace (blocked from Spa Admin, Reception Desk, and POS).
 */
export function isTherapistIsolatedUser(user?: {
  role?: string | null;
  capabilities?: readonly string[] | null;
  isLodgeCoreAdmin?: boolean;
  isSuperAdmin?: boolean;
} | null): boolean {
  if (!user) return false;
  if (user.isLodgeCoreAdmin || user.isSuperAdmin) return false;
  const role = String(user.role || '').trim().toUpperCase();
  if (MANAGER_OVERRIDE_ROLES.has(role)) return false;
  if (
    role === 'SPA_RECEPTIONIST' ||
    role === 'SPA_CASHIER' ||
    role === 'SPA_FRONT_DESK' ||
    role === 'SPA_SUPERVISOR' ||
    role === 'SPA_STOCK_KEEPER'
  ) {
    return false;
  }
  const caps = new Set(Array.isArray(user.capabilities) ? user.capabilities : []);
  if (
    caps.has('spa.dashboard.view') ||
    caps.has('spa.appointments.manage') ||
    caps.has('spa.pos.operate') ||
    caps.has('spa.pos.refund') ||
    caps.has('spa.services.manage') ||
    caps.has('spa.therapists.manage') ||
    caps.has('spa.rooms.manage') ||
    caps.has('spa.inventory.manage') ||
    caps.has('spa.settings.manage') ||
    caps.has('spa.reports.view')
  ) {
    return false;
  }
  if (role === 'SPA_THERAPIST') return true;
  return caps.has('spa.therapist.dashboard.view') || caps.has('spa.sessions.execute');
}

/**
 * Finds the active `SpaTherapist` profile linked to `userId` within the exact
 * organization and property boundary. Matches via `Staff.userId` first, then
 * falls back to case-insensitive user email (matching `consultation-auth.ts`).
 */
export async function findLinkedTherapistProfile(
  userId: string,
  organizationId: string,
  propertyId: string,
  db: typeof prisma = prisma,
): Promise<TherapistProfileSummary | null> {
  const select = {
    id: true,
    displayName: true,
    email: true,
    phone: true,
    bio: true,
    specialties: true,
    spaLocationId: true,
    spaLocation: { select: { name: true } },
    isConsultant: true,
    consultationChannels: true,
    languages: true,
    acceptingWalkIns: true,
    isActive: true,
    consultantRatingAvg: true,
    consultantRatingCount: true,
  } as const;

  const staff = await db.staff.findFirst({
    where: { userId, organizationId },
    select: { id: true },
  });

  let row = staff
    ? await db.spaTherapist.findFirst({
        where: { staffId: staff.id, organizationId, propertyId, isActive: true },
        select,
      })
    : null;

  if (!row) {
    const user = await db.user.findUnique({
      where: { id: userId },
      select: { email: true },
    });
    if (user?.email) {
      row = await db.spaTherapist.findFirst({
        where: {
          organizationId,
          propertyId,
          isActive: true,
          email: { equals: user.email, mode: 'insensitive' },
        },
        select,
      });
    }
  }

  if (!row) return null;
  return {
    id: row.id,
    displayName: row.displayName,
    email: row.email,
    phone: row.phone,
    bio: row.bio,
    specialties: row.specialties ?? [],
    spaLocationId: row.spaLocationId,
    spaLocationName: row.spaLocation?.name ?? null,
    isConsultant: Boolean(row.isConsultant),
    consultationChannels: row.consultationChannels ?? [],
    languages: row.languages ?? [],
    acceptingWalkIns: Boolean(row.acceptingWalkIns),
    isActive: Boolean(row.isActive),
    consultantRatingAvg:
      row.consultantRatingAvg != null ? Number(row.consultantRatingAvg) : null,
    consultantRatingCount: row.consultantRatingCount ?? 0,
  };
}

/**
 * Pure ownership check used by session and appointment APIs.
 * Returns true if the caller is an authorized manager override, OR if the
 * resource is directly owned by the authenticated therapist.
 */
export function isOwnedByTherapist(params: {
  resourceTherapistId?: string | null;
  assignedTherapistIds?: readonly string[] | null;
  callerTherapistId?: string | null;
  allowManagerOverride?: boolean;
  isManagerOverride?: boolean;
}): boolean {
  if (params.allowManagerOverride && params.isManagerOverride) return true;
  if (!params.callerTherapistId) return false;
  if (params.resourceTherapistId && params.resourceTherapistId === params.callerTherapistId) {
    return true;
  }
  if (
    Array.isArray(params.assignedTherapistIds) &&
    params.assignedTherapistIds.includes(params.callerTherapistId)
  ) {
    return true;
  }
  return false;
}

/**
 * Strict server-side guard for Therapist / Practitioner routes and APIs.
 * Enforces authentication, Spa entitlement, org/property isolation, linked
 * `SpaTherapist` resolution, optional granular permission, and optional
 * consultant opt-in separation.
 */
export async function authorizeTherapistApi(options?: {
  propertyId?: string | null;
  permission?: { resource: string; action: string };
  legacyPermission?: { resource: string; action: string };
  requireLinkedProfile?: boolean;
  requireConsultant?: boolean;
  allowManagerOverride?: boolean;
}): Promise<{ error: NextResponse } | { ctx: TherapistAuthContext }> {
  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  }

  const sessionPropertyId =
    (session?.user as { propertyId?: string | null } | undefined)?.propertyId ?? null;
  const userRole = String((session?.user as { role?: string | null } | undefined)?.role || '').toUpperCase();

  try {
    const baseCtx = await requireSpaAccess(userId, {
      propertyId: options?.propertyId ?? sessionPropertyId,
    });
    if (!baseCtx.propertyId) {
      return { error: NextResponse.json({ error: 'Property context is required' }, { status: 400 }) };
    }

    const isAdmin = Boolean((baseCtx as { isLodgeCoreAdmin?: boolean }).isLodgeCoreAdmin);
    const hasManagerPerm =
      isAdmin ||
      isSpaManagerRole(userRole) ||
      (await hasPermission(userId, 'spa.therapists', 'manage', baseCtx.propertyId));

    const isManagerOverride = Boolean(options?.allowManagerOverride && hasManagerPerm);

    // Check granular permission (with optional backward-compatible fallback, e.g. spa.sessions:execute).
    if (options?.permission && !isAdmin && !isManagerOverride) {
      const allowedPrimary = await hasPermission(
        userId,
        options.permission.resource,
        options.permission.action,
        baseCtx.propertyId,
      );
      const allowedLegacy =
        !allowedPrimary && options.legacyPermission
          ? await hasPermission(
              userId,
              options.legacyPermission.resource,
              options.legacyPermission.action,
              baseCtx.propertyId,
            )
          : false;
      if (!allowedPrimary && !allowedLegacy) {
        return {
          error: NextResponse.json(
            { error: `Forbidden: ${options.permission.resource}:${options.permission.action}` },
            { status: 403 },
          ),
        };
      }
    }

    const therapist = await findLinkedTherapistProfile(
      userId,
      baseCtx.organizationId,
      baseCtx.propertyId,
    );

    if (options?.requireLinkedProfile && !therapist && !isManagerOverride) {
      return {
        error: NextResponse.json(
          { error: 'No active practitioner profile is linked to this account for this property.' },
          { status: 403 },
        ),
      };
    }

    const hasConsultPerm =
      isAdmin ||
      (await hasPermission(userId, 'spa.therapist.consultations', 'access', baseCtx.propertyId));
    const canAccessConsultations = Boolean(
      therapist?.isConsultant && (hasConsultPerm || hasManagerPerm),
    );

    if (options?.requireConsultant && !canAccessConsultations && !isManagerOverride) {
      return {
        error: NextResponse.json(
          { error: 'Forbidden: practitioner is not authorized for virtual consultations.' },
          { status: 403 },
        ),
      };
    }

    return {
      ctx: {
        userId,
        organizationId: baseCtx.organizationId,
        propertyId: baseCtx.propertyId,
        isLodgeCoreAdmin: isAdmin,
        isManagerOverride,
        therapistId: therapist?.id ?? null,
        therapist,
        canAccessConsultations,
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Therapist workspace access denied';
    const status = message.startsWith('Payment Required')
      ? 402
      : message.startsWith('Forbidden')
        ? 403
        : 400;
    return { error: NextResponse.json({ error: message }, { status }) };
  }
}
