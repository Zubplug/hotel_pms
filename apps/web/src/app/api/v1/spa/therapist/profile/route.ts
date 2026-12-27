import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeTherapistApi } from '@/lib/spa/therapist-auth';
import { handleSpaApiError } from '@/lib/spa/api-auth';

// Strict allowlist: practitioners can NEVER edit compensation, commissions, role, isActive, or isConsultant
const UpdateProfileSchema = z.object({
  phone: z.string().trim().max(40).nullable().optional(),
  bio: z.string().trim().max(1000).nullable().optional(),
  languages: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
  acceptingWalkIns: z.boolean().optional(),
}).strict();

export async function GET(req: NextRequest) {
  const authRes = await authorizeTherapistApi({
    propertyId: req.nextUrl.searchParams.get('propertyId'),
    permission: { resource: 'spa.therapist.dashboard', action: 'view' },
    legacyPermission: { resource: 'spa.sessions', action: 'execute' },
  });
  if ('error' in authRes) return authRes.error;
  const { ctx } = authRes;

  if (!ctx.therapistId) {
    return NextResponse.json({
      linked: false,
      profile: null,
      qualifiedServices: [],
      workingHours: [],
    });
  }

  try {
    const [therapist, workingHours] = await Promise.all([
      prisma.spaTherapist.findFirst({
        where: {
          id: ctx.therapistId,
          organizationId: ctx.organizationId,
          propertyId: ctx.propertyId,
        },
        select: {
          id: true,
          displayName: true,
          email: true,
          phone: true,
          bio: true,
          specialties: true,
          languages: true,
          acceptingWalkIns: true,
          isConsultant: true,
          consultationChannels: true,
          consultantRatingAvg: true,
          consultantRatingCount: true,
          spaLocation: { select: { id: true, name: true } },
          qualifiedServices: {
            select: {
              service: {
                select: {
                  id: true,
                  name: true,
                  durationMinutes: true,
                  category: { select: { name: true } },
                },
              },
            },
          },
        },
      }),
      prisma.spaTherapistSchedule.findMany({
        where: {
          therapistId: ctx.therapistId,
          organizationId: ctx.organizationId,
          propertyId: ctx.propertyId,
        },
        orderBy: { dayOfWeek: 'asc' },
        select: { id: true, dayOfWeek: true, startTime: true, endTime: true, isWorking: true },
      }),
    ]);

    if (!therapist) {
      return NextResponse.json({ linked: false, profile: null, qualifiedServices: [], workingHours: [] });
    }

    return NextResponse.json({
      linked: true,
      canAccessConsultations: ctx.canAccessConsultations,
      profile: {
        id: therapist.id,
        displayName: therapist.displayName,
        email: therapist.email,
        phone: therapist.phone,
        bio: therapist.bio,
        specialties: therapist.specialties,
        languages: therapist.languages,
        acceptingWalkIns: therapist.acceptingWalkIns,
        isConsultant: therapist.isConsultant,
        consultationChannels: therapist.consultationChannels,
        consultantRatingAvg: therapist.consultantRatingAvg != null ? Number(therapist.consultantRatingAvg) : null,
        consultantRatingCount: therapist.consultantRatingCount,
        locationName: therapist.spaLocation?.name ?? null,
      },
      qualifiedServices: therapist.qualifiedServices.map((q) => ({
        id: q.service.id,
        name: q.service.name,
        durationMinutes: q.service.durationMinutes,
        category: q.service.category?.name ?? null,
      })),
      workingHours,
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to load practitioner profile');
  }
}

export async function PATCH(req: NextRequest) {
  let body: z.infer<typeof UpdateProfileSchema>;
  try {
    body = UpdateProfileSchema.parse(await req.json());
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Invalid profile update payload' },
      { status: 400 },
    );
  }

  const authRes = await authorizeTherapistApi({
    permission: { resource: 'spa.therapist.dashboard', action: 'view' },
    legacyPermission: { resource: 'spa.sessions', action: 'execute' },
    requireLinkedProfile: true,
  });
  if ('error' in authRes) return authRes.error;
  const { ctx } = authRes;

  try {
    const updated = await prisma.spaTherapist.update({
      where: { id: ctx.therapistId! },
      data: {
        ...(body.phone !== undefined ? { phone: body.phone } : {}),
        ...(body.bio !== undefined ? { bio: body.bio } : {}),
        ...(body.languages !== undefined ? { languages: body.languages } : {}),
        ...(body.acceptingWalkIns !== undefined ? { acceptingWalkIns: body.acceptingWalkIns } : {}),
      },
      select: {
        id: true,
        phone: true,
        bio: true,
        languages: true,
        acceptingWalkIns: true,
      },
    });
    return NextResponse.json({ ok: true, profile: updated });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to update profile');
  }
}
