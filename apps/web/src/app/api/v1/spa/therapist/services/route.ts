import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeTherapistApi } from '@/lib/spa/therapist-auth';
import { handleSpaApiError } from '@/lib/spa/api-auth';

const UpdateServicesSchema = z.object({
  serviceIds: z.array(z.string().uuid()).max(300),
});

/**
 * GET /api/v1/spa/therapist/services
 * Returns all active services on the therapist's location grouped cleanly,
 * plus the therapist's currently selected qualified service IDs.
 */
export async function GET() {
  const authRes = await authorizeTherapistApi();
  if ('error' in authRes) return authRes.error;
  const therapistId = authRes.ctx.therapistId;
  if (!therapistId) {
    return NextResponse.json({ error: 'No therapist profile linked to this account.' }, { status: 403 });
  }

  try {
    const therapist = await prisma.spaTherapist.findUnique({
      where: { id: therapistId },
      select: {
        id: true,
        organizationId: true,
        propertyId: true,
        spaLocationId: true,
        qualifiedServices: { select: { serviceId: true } },
      },
    });
    if (!therapist) {
      return NextResponse.json({ error: 'Therapist profile not found.' }, { status: 404 });
    }

    const services = await prisma.spaService.findMany({
      where: {
        organizationId: therapist.organizationId,
        propertyId: therapist.propertyId,
        spaLocationId: therapist.spaLocationId,
        isActive: true,
      },
      select: {
        id: true,
        name: true,
        department: true,
        serviceType: true,
        durationMinutes: true,
        price: true,
        category: { select: { id: true, name: true } },
      },
      orderBy: [{ department: 'asc' }, { name: 'asc' }],
    });

    return NextResponse.json({
      services: services.map((s) => ({
        id: s.id,
        name: s.name,
        department: s.department || 'SPA',
        serviceType: s.serviceType || 'OTHER',
        categoryName: s.category?.name || s.department || 'Other',
        durationMinutes: s.durationMinutes,
        price: Number(s.price),
      })),
      selectedServiceIds: therapist.qualifiedServices.map((q) => q.serviceId),
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to load available services');
  }
}

/**
 * PUT /api/v1/spa/therapist/services
 * Updates the authenticated therapist's qualified services (`SpaTherapistService`),
 * ensuring booking & auto-assignment only routes selected services to this specialist.
 */
export async function PUT(req: NextRequest) {
  const authRes = await authorizeTherapistApi();
  if ('error' in authRes) return authRes.error;
  const therapistId = authRes.ctx.therapistId;
  if (!therapistId) {
    return NextResponse.json({ error: 'No therapist profile linked to this account.' }, { status: 403 });
  }

  let body: z.infer<typeof UpdateServicesSchema>;
  try {
    body = UpdateServicesSchema.parse(await req.json());
  } catch {
    return NextResponse.json({ error: 'Invalid service selection payload.' }, { status: 400 });
  }

  try {
    const therapist = await prisma.spaTherapist.findUnique({
      where: { id: therapistId },
      select: { id: true, organizationId: true, propertyId: true, spaLocationId: true },
    });
    if (!therapist) {
      return NextResponse.json({ error: 'Therapist profile not found.' }, { status: 404 });
    }

    const uniqueIds = Array.from(new Set(body.serviceIds));
    const validServices = uniqueIds.length
      ? await prisma.spaService.findMany({
          where: {
            id: { in: uniqueIds },
            organizationId: therapist.organizationId,
            propertyId: therapist.propertyId,
            spaLocationId: therapist.spaLocationId,
            isActive: true,
          },
          select: { id: true },
        })
      : [];
    const validIds = validServices.map((s) => s.id);

    await prisma.$transaction(async (tx) => {
      await tx.spaTherapistService.deleteMany({
        where: { therapistId: therapist.id },
      });
      if (validIds.length > 0) {
        await tx.spaTherapistService.createMany({
          data: validIds.map((serviceId) => ({
            therapistId: therapist.id,
            serviceId,
          })),
          skipDuplicates: true,
        });
      }
      await tx.auditLog.create({
        data: {
          requestId: randomUUID(),
          organizationId: therapist.organizationId,
          userId: authRes.ctx.userId,
          action: 'SPA_THERAPIST_SERVICES_UPDATED',
          resource: 'SpaTherapist',
          resourceId: therapist.id,
          newValue: { count: validIds.length, serviceIds: validIds },
        },
      });
    });

    return NextResponse.json({
      selectedServiceIds: validIds,
      message:
        validIds.length > 0
          ? `Saved ${validIds.length} service(s). Clients will only be assigned to you for these services.`
          : 'Selection cleared. Note: specialists with 0 services selected are treated as eligible for all services until you choose specific ones.',
    });
  } catch (error) {
    return handleSpaApiError(error, 'Unable to update selected services');
  }
}
