import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { isAuthorizedCronRequest } from '@/lib/spa/consultation-auth';

export async function POST(req: NextRequest) {
  const isCron = isAuthorizedCronRequest(req);
  let orgScope: { organizationId: string; propertyId?: string | null } | null = null;

  if (!isCron) {
    const authRes = await authorizeSpaApi({
      permission: { resource: 'spa.appointments', action: 'manage' },
    });
    if ('error' in authRes) return authRes.error;
    orgScope = {
      organizationId: authRes.ctx.organizationId,
      propertyId: authRes.ctx.propertyId,
    };
  }

  try {
    const locations = await prisma.spaLocation.findMany({
      where: {
        consultationTranscriptRetentionMonths: { gt: 0 },
        ...(orgScope ? { organizationId: orgScope.organizationId } : {}),
        ...(orgScope?.propertyId ? { propertyId: orgScope.propertyId } : {}),
      },
    });

    let purgedRooms = 0;
    for (const loc of locations) {
      const retentionMonths = loc.consultationTranscriptRetentionMonths || 12;
      const cutoff = new Date();
      cutoff.setMonth(cutoff.getMonth() - retentionMonths);

      const rooms = await prisma.spaConsultationRoom.findMany({
        where: {
          spaLocationId: loc.id,
          status: 'ENDED',
          endedAt: { lte: cutoff },
        },
      });

      for (const room of rooms) {
        const count = await prisma.spaConsultationMessage.count({ where: { roomId: room.id } });
        if (count === 0) continue;
        await prisma.spaConsultationMessage.deleteMany({ where: { roomId: room.id } });
        await prisma.spaConsultationPurgeAudit.create({
          data: {
            organizationId: room.organizationId,
            propertyId: room.propertyId,
            roomId: room.id,
            messageCount: count,
            retentionMonths,
          },
        });
        purgedRooms++;
      }
    }

    return NextResponse.json({ purgedRooms, scoped: Boolean(orgScope) });
  } catch (error) {
    return handleSpaApiError(error, 'Failed to run purge job');
  }
}