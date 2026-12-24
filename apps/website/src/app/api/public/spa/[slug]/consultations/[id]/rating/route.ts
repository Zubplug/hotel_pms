import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeCustomerConsultationRequest } from '@/lib/spa-consultation-auth';

const RatingSchema = z.object({
  rating: z.number().int().min(1).max(5),
  review: z.string().trim().max(1000).optional().nullable(),
});

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string; id: string }> },
) {
  try {
    const { id: roomId } = await params;
    const body = RatingSchema.parse(await req.json());
    const room = await prisma.spaConsultationRoom.findUnique({ where: { id: roomId } });
    if (!room) return NextResponse.json({ error: 'Consultation not found' }, { status: 404 });

    const authCheck = await authorizeCustomerConsultationRequest(req, room);
    if (!authCheck.ok) {
      return NextResponse.json({ error: authCheck.error }, { status: authCheck.status });
    }

    if (room.status !== 'ENDED') {
      return NextResponse.json({ error: 'Consultation must be completed before rating' }, { status: 400 });
    }

    const existing = await prisma.spaConsultationRating.findUnique({ where: { roomId } });
    if (existing) return NextResponse.json({ error: 'Rating already submitted' }, { status: 400 });

    const appointment = await prisma.spaAppointment.findUnique({ where: { id: room.appointmentId } });
    if (!appointment) return NextResponse.json({ error: 'Appointment not found' }, { status: 404 });

    const rating = await prisma.spaConsultationRating.create({
      data: {
        organizationId: room.organizationId,
        propertyId: room.propertyId,
        appointmentId: room.appointmentId,
        roomId,
        rating: body.rating,
        review: body.review || null,
      },
    });

    // Update consultant aggregate
    const consultant = await prisma.spaTherapist.findUnique({ where: { id: room.consultantId } });
    if (consultant) {
      const newCount = (consultant.consultantRatingCount || 0) + 1;
      const newAvg =
        (Number(consultant.consultantRatingAvg || 0) * (consultant.consultantRatingCount || 0) +
          body.rating) /
        newCount;
      await prisma.spaTherapist.update({
        where: { id: room.consultantId },
        data: { consultantRatingAvg: newAvg, consultantRatingCount: newCount },
      });
    }

    return NextResponse.json({ rating });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.errors[0]?.message || 'Invalid input' }, { status: 400 });
    }
    console.error('Rating error:', error);
    return NextResponse.json({ error: 'Failed to submit rating' }, { status: 500 });
  }
}