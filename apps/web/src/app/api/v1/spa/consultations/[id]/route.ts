import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { handleSpaApiError } from '@/lib/spa/api-auth';
import { authorizeConsultationRoom } from '@/lib/spa/consultation-auth';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;

  const room = await prisma.spaConsultationRoom.findUnique({
    where: { id },
    include: {
      appointment: {
        include: {
          guest: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
              phone: true,
              isVip: true,
              vipLevel: true,
              notes: true,
              preferences: true,
            },
          },
          items: {
            include: {
              service: { select: { id: true, name: true, durationMinutes: true, price: true } },
            },
          },
          intakes: { orderBy: { createdAt: 'asc' } },
        },
      },
      consultant: {
        select: {
          id: true,
          displayName: true,
          specialties: true,
          consultantPhotoUrl: true,
          consultantRatingAvg: true,
          consultantRatingCount: true,
        },
      },
      messages: { orderBy: { createdAt: 'asc' } },
      events: { orderBy: { createdAt: 'asc' } },
      rating: true,
      followUps: { orderBy: { createdAt: 'asc' } },
    },
  });
  if (!room) return NextResponse.json({ error: 'Consultation not found' }, { status: 404 });

  const authRes = await authorizeConsultationRoom(room, 'view');
  if ('error' in authRes) return authRes.error;

  try {
    const [services, products] = await Promise.all([
      prisma.spaService.findMany({
        where: {
          organizationId: room.organizationId,
          propertyId: room.propertyId,
          spaLocationId: room.spaLocationId,
          isActive: true,
          isConsultation: false,
        },
        select: {
          id: true,
          name: true,
          price: true,
          durationMinutes: true,
          department: true,
        },
        orderBy: [{ name: 'asc' }],
        take: 150,
      }),
      prisma.spaRetailProduct.findMany({
        where: {
          organizationId: room.organizationId,
          propertyId: room.propertyId,
          spaLocationId: room.spaLocationId,
          isActive: true,
        },
        select: {
          id: true,
          brand: true,
          variantLabel: true,
          retailPrice: true,
          posProduct: { select: { name: true } },
        },
        orderBy: [{ createdAt: 'desc' }],
        take: 150,
      }),
    ]);

    return NextResponse.json({
      room,
      appointment: room.appointment,
      messages: room.messages,
      events: room.events,
      rating: room.rating,
      followUps: room.followUps,
      isStaffManager: authRes.ctx.isStaffManager,
      catalogOptions: {
        services: services.map((s) => ({
          id: s.id,
          name: s.name,
          price: Number(s.price),
          durationMinutes: s.durationMinutes,
          department: s.department,
        })),
        products: products.map((p) => ({
          id: p.id,
          name: [p.posProduct?.name || 'Product', p.variantLabel].filter(Boolean).join(' — '),
          brand: p.brand,
          price: Number(p.retailPrice),
        })),
      },
    });
  } catch (error) {
    return handleSpaApiError(error, 'Failed to load consultation');
  }
}