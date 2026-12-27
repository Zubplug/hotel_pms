import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { signPublicCatalogUrl } from '@hotel-pms/storage';
import { authorizeCustomerConsultationRequest } from '@/lib/spa-consultation-auth';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string; id: string }> },
) {
  try {
    const { id: roomId } = await params;
    const room = await prisma.spaConsultationRoom.findUnique({
      where: { id: roomId },
      include: {
        appointment: {
          select: {
            id: true,
            appointmentNumber: true,
            customerName: true,
            status: true,
            items: {
              select: {
                serviceNameSnapshot: true,
                service: { select: { id: true, name: true, durationMinutes: true } },
              },
              take: 1,
            },
          },
        },
        consultant: {
          select: {
            id: true,
            displayName: true,
            specialties: true,
            consultantBio: true,
            consultantPhotoUrl: true,
            consultantRatingAvg: true,
            consultantRatingCount: true,
          },
        },
        rating: {
          select: { id: true, rating: true, review: true, createdAt: true },
        },
        followUps: {
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!room) return NextResponse.json({ error: 'Consultation not found' }, { status: 404 });

    const authCheck = await authorizeCustomerConsultationRequest(req, room);
    if (!authCheck.ok) {
      return NextResponse.json({ error: authCheck.error }, { status: authCheck.status });
    }

    // Enrich follow-up treatment/product references so the customer can book/buy in one tap.
    const serviceIds = room.followUps
      .filter((f) => f.type === 'TREATMENT' && f.referenceId)
      .map((f) => f.referenceId as string);
    const productIds = room.followUps
      .filter((f) => f.type === 'PRODUCT' && f.referenceId)
      .map((f) => f.referenceId as string);

    const [services, products] = await Promise.all([
      serviceIds.length > 0
        ? prisma.spaService.findMany({
            where: { id: { in: serviceIds }, propertyId: room.propertyId, isActive: true },
            select: { id: true, name: true, price: true, durationMinutes: true, department: true, serviceType: true },
          })
        : Promise.resolve([]),
      productIds.length > 0
        ? prisma.spaRetailProduct.findMany({
            where: { id: { in: productIds }, propertyId: room.propertyId, isActive: true, isSellableOnline: true },
            include: { posProduct: { select: { name: true } }, stockItem: { select: { quantityOnHand: true } } },
          })
        : Promise.resolve([]),
    ]);

    const serviceMap = new Map(services.map((s) => [s.id, s]));
    const productMap = new Map(products.map((p) => [p.id, p]));

    return NextResponse.json({
      room: {
        id: room.id,
        status: room.status,
        channel: room.channel,
        consultationTier: room.consultationTier,
        scheduledStart: room.scheduledStart.toISOString(),
        scheduledEnd: room.scheduledEnd.toISOString(),
        startedAt: room.startedAt?.toISOString() ?? null,
        endedAt: room.endedAt?.toISOString() ?? null,
        durationSeconds: room.durationSeconds ?? null,
        consultantJoinedAt: room.consultantJoinedAt?.toISOString() ?? null,
        customerJoinedAt: room.customerJoinedAt?.toISOString() ?? null,
        professionalSummary: room.professionalSummary ?? null,
      },
      appointment: {
        appointmentNumber: room.appointment.appointmentNumber,
        customerName: room.appointment.customerName,
        status: room.appointment.status,
        serviceName:
          room.appointment.items[0]?.serviceNameSnapshot ||
          room.appointment.items[0]?.service?.name ||
          'Wellness Consultation',
      },
      consultant: {
        ...room.consultant,
        consultantPhotoUrl: await signPublicCatalogUrl(room.consultant.consultantPhotoUrl),
        consultantRatingAvg:
          room.consultant.consultantRatingAvg != null
            ? Number(room.consultant.consultantRatingAvg)
            : null,
      },
      rating: room.rating,
      followUps: room.followUps.map((f) => {
        const svc = f.type === 'TREATMENT' && f.referenceId ? serviceMap.get(f.referenceId) : undefined;
        const prod = f.type === 'PRODUCT' && f.referenceId ? productMap.get(f.referenceId) : undefined;
        return {
          id: f.id,
          type: f.type,
          referenceId: f.referenceId,
          note: f.note,
          treatment: svc
            ? {
                id: svc.id,
                name: svc.name,
                price: Number(svc.price),
                durationMinutes: svc.durationMinutes,
                department: svc.department,
                serviceType: svc.serviceType,
              }
            : null,
          product: prod
            ? {
                id: prod.id,
                name: prod.posProduct?.name || 'Spa Product',
                price: Number(prod.retailPrice),
                inStock: !prod.stockItem || Number(prod.stockItem.quantityOnHand) > 0,
              }
            : null,
        };
      }),
    });
  } catch (error) {
    console.error('Customer consultation GET error:', error);
    return NextResponse.json({ error: 'Failed to load consultation' }, { status: 500 });
  }
}
