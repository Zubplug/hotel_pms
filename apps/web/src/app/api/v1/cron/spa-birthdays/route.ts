import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import prisma from '@hotel-pms/db';
import { sendSpaBirthdayEmail, sendSpaBirthdaySms } from '@/lib/email/spa-birthday-email';

async function runBirthdayJob() {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1;
  const day = now.getUTCDate();
  const yearStart = new Date(Date.UTC(year, 0, 1));

  // Query all active guests with a stored dateOfBirth whose month/day match today.
  const candidates = await prisma.$queryRaw<
    Array<{
      id: string;
      firstName: string;
      email: string | null;
      phone: string | null;
      propertyId: string;
      organizationId: string;
      propertyName: string;
      propertyPhone: string | null;
    }>
  >`
    SELECT g.id, g."firstName", g.email, g.phone, g."propertyId", g."organizationId",
           p.name AS "propertyName", p.phone AS "propertyPhone"
    FROM "Guest" g
    JOIN "Property" p ON p.id = g."propertyId"
    WHERE g."deletedAt" IS NULL
      AND g."dateOfBirth" IS NOT NULL
      AND EXTRACT(MONTH FROM g."dateOfBirth") = ${month}
      AND EXTRACT(DAY FROM g."dateOfBirth") = ${day}
      AND (g.email IS NOT NULL OR g.phone IS NOT NULL)
    LIMIT 200
  `;

  let emailsSent = 0;
  let smsSent = 0;
  let skipped = 0;
  const errors: string[] = [];

  for (const guest of candidates) {
    const alreadySent = await prisma.auditLog.findFirst({
      where: {
        propertyId: guest.propertyId,
        action: 'SPA_BIRTHDAY_GREETING_SENT',
        resource: 'GUEST',
        resourceId: guest.id,
        createdAt: { gte: yearStart },
      },
      select: { id: true },
    });
    if (alreadySent) {
      skipped++;
      continue;
    }

    let sentEmail = false;
    let sentSms = false;

    if (guest.email && process.env.RESEND_API_KEY && process.env.LODGECORE_FROM_EMAIL) {
      try {
        await sendSpaBirthdayEmail({
          to: guest.email,
          guestFirstName: guest.firstName,
          propertyName: guest.propertyName,
          propertyPhone: guest.propertyPhone,
        });
        sentEmail = true;
        emailsSent++;
      } catch (err: any) {
        errors.push(`Email ${guest.id}: ${err?.message || 'failed'}`);
      }
    }

    if (guest.phone && process.env.TERMII_API_KEY) {
      try {
        await sendSpaBirthdaySms({
          to: guest.phone,
          guestFirstName: guest.firstName,
          propertyName: guest.propertyName,
          propertyPhone: guest.propertyPhone,
        });
        sentSms = true;
        smsSent++;
      } catch (err: any) {
        errors.push(`SMS ${guest.id}: ${err?.message || 'failed'}`);
      }
    }

    if (sentEmail || sentSms) {
      await prisma.auditLog.create({
        data: {
          organizationId: guest.organizationId,
          propertyId: guest.propertyId,
          action: 'SPA_BIRTHDAY_GREETING_SENT',
          resource: 'GUEST',
          resourceId: guest.id,
          requestId: crypto.randomUUID(),
          newValue: { year, month, day, sentEmail, sentSms },
        },
      });
    }
  }

  return NextResponse.json({
    success: true,
    date: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    matchedGuests: candidates.length,
    emailsSent,
    smsSent,
    skipped,
    errors,
  });
}

export async function POST(req: NextRequest) {
  const expected = process.env.CRON_SECRET;
  const supplied = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!expected || supplied !== expected) {
    return new NextResponse('Unauthorized', { status: 401 });
  }
  try {
    return await runBirthdayJob();
  } catch (err: any) {
    console.error('[cron/spa-birthdays] Error:', err);
    return NextResponse.json({ error: err?.message || 'Birthday job failed' }, { status: 500 });
  }
}
