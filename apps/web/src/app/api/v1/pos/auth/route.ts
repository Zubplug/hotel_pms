import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { compare } from 'bcryptjs';
import { auth } from '@/lib/auth';
import { SignJWT } from 'jose';
import { assertCanOpenShift } from '@/lib/night-audit-guard';
import { getPropertyBusinessDate } from '@/lib/date-utils';
import { requireOrganizationContext } from "@/lib/organization-access";

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const ctx = await requireOrganizationContext((session.user as any).id || (session as any).user.id);

    const body = await req.json();
        let reqPropertyId = body?.propertyId;
        if (reqPropertyId && !ctx.propertyIds.includes(reqPropertyId)) return NextResponse.json({ error: 'Forbidden property' }, { status: 403 });
        let reqOutletId = body?.outletId;
        if (reqOutletId && !ctx.outletIds.includes(reqOutletId)) return NextResponse.json({ error: 'Forbidden outlet' }, { status: 403 });
    const { staffId, pin, propertyId } = body;
    const sessionId = body.sessionId || undefined;
    let outletId = body.outletId || undefined;
    const clientDeviceIdentifier = body.deviceId || undefined;
    let dbDeviceId: string | undefined = undefined;

    if (clientDeviceIdentifier) {
      // The frontend passes the device identifier string (e.g. dev_123). We must resolve it to the true UUID.
      const device = await prisma.posDevice.findUnique({
        where: { identifier: clientDeviceIdentifier }
      });
      if (device) {
        dbDeviceId = device.id;
        if (!outletId && device.outletId) {
          outletId = device.outletId;
        }
      }
    }

    // A pool/restaurant terminal can already have an open POS session before
    // the operator PIN screen is shown. Use that session as the authoritative
    // outlet source when the browser did not send an outlet or device id.
    if (sessionId) {
      const existingSession = await prisma.posSession.findFirst({
        where: { id: sessionId, propertyId: propertyId || undefined },
        select: { outletId: true },
      });
      if (existingSession?.outletId) {
        if (outletId && outletId !== existingSession.outletId) {
          return NextResponse.json({ error: 'POS session does not match the requested outlet' }, { status: 403 });
        }
        outletId = existingSession.outletId;
      }
    }

    if (!staffId || !pin) {
      return NextResponse.json({ error: 'Missing required fields: staffId, pin' }, { status: 400 });
    }

    const staff = await prisma.staff.findUnique({
      where: { id: staffId }
    });

    if (!staff || !staff.isActive) {
      return NextResponse.json({ error: 'Staff member not found or inactive' }, { status: 404 });
    }

    if (!staff.posPinHash) {
      return NextResponse.json({ error: 'Staff member does not have a POS PIN configured' }, { status: 403 });
    }

    const isValid = await compare(pin, staff.posPinHash);
    if (!isValid) {
      return NextResponse.json({ error: 'Invalid PIN' }, { status: 401 });
    }

    // Generate operator JWT
    const jwtSecret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
    if (!jwtSecret) throw new Error('NEXTAUTH_SECRET missing');
    const secret = new TextEncoder().encode(jwtSecret);

    const property = await prisma.property.findUnique({
      where: { id: propertyId }
    });
    if (!property || !property.isActive) {
      return NextResponse.json({ error: 'Property not found or inactive' }, { status: 400 });
    }
    const outlet = outletId
      ? await prisma.posOutlet.findUnique({ where: { id: outletId }, select: { propertyId: true, bankingModel: true } })
      : null;
    const bankingModel = String(outlet?.bankingModel || (property?.settings as any)?.pos?.bankingModel || 'CENTRAL_CASHIER').toUpperCase();
    const bankType = bankingModel === 'SERVER_BANKING' ? 'SERVER' : bankingModel === 'STATION_BANKING' ? 'STATION' : 'CENTRAL';

    let activeSessionId = sessionId || null;
    let requiresBank = false;
    let bankOwner = null;

    if (bankingModel === 'SERVER_BANKING') {
      const openSession = await prisma.posSession.findFirst({
        where: { propertyId, outletId, primaryOperatorId: staff.id, status: 'OPEN', controlStatus: 'OPEN', bankType: 'SERVER' },
        orderBy: { openedAt: 'desc' }
      });
      if (openSession) {
        activeSessionId = openSession.id;
      } else if (dbDeviceId && outletId) {
        await assertCanOpenShift(propertyId);
        const newSession = await prisma.posSession.create({
          data: { propertyId,
            outletId,
            deviceId: dbDeviceId, // Satisfy DB NOT NULL constraint; servers can still roam
            businessDate: property.businessDate || getPropertyBusinessDate(property.timezone),
            status: 'OPEN',
            bankType,
            bankingModel,
            primaryOperatorId: staff.id,
            openedBy: session?.user?.id || staff.id,
            expectedCash: 0,
            openingCash: 0
          }
        });
        activeSessionId = newSession.id;
      } else {
        return NextResponse.json({ error: 'This browser/device is not registered as a POS terminal. Please register it in settings first.' }, { status: 400 });
      }
    } else if (bankingModel === 'STATION_BANKING') {
      if (!dbDeviceId || !outletId) {
        return NextResponse.json({ error: 'This browser/device is not registered as a POS terminal. Please register it in settings first.' }, { status: 400 });
      }
      const openSession = await prisma.posSession.findFirst({
        where: { propertyId, outletId, deviceId: dbDeviceId, status: 'OPEN', controlStatus: 'OPEN', bankType: 'STATION', bankingModel: 'STATION_BANKING' },
        orderBy: { openedAt: 'desc' },
      });
      if (openSession) activeSessionId = openSession.id;
      else { requiresBank = true; activeSessionId = null; bankOwner = 'POS_CASHIER'; }
    } else {
      // CENTRAL_CASHIER
      if (!dbDeviceId || !outletId) {
        return NextResponse.json({ error: 'This browser/device is not registered as a POS terminal. Please register it in settings first.' }, { status: 400 });
      }
      
      const openSession = await prisma.posSession.findFirst({
        // CENTRAL_CASHIER is one shared bank for the property/outlet. It is
        // intentionally not scoped to the terminal: servers may move between
        // terminals while the cashier identity remains on each order.
        where: {
          propertyId,
          outletId,
          status: 'OPEN',
          controlStatus: 'OPEN',
          bankType: 'CENTRAL',
          bankingModel: 'CENTRAL_CASHIER'
        },
        orderBy: { openedAt: 'desc' }
      });
      if (openSession) {
        activeSessionId = openSession.id;
      } else {
        requiresBank = true;
        activeSessionId = null;
        // The missing bank must be opened by the designated POS cashier (or
        // an authorized manager), never by General Cashier through this POS
        // operator login flow.
        bankOwner = "POS_CASHIER";
      }
    }

    const operatorToken = await new SignJWT({ 
      staffId: staff.id, 
      propertyId, 
      sessionId: activeSessionId,
      outletId,
      deviceId: dbDeviceId,
      tokenVersion: staff.posTokenVersion
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setJti(crypto.randomUUID())
      .setIssuedAt()
      .setExpirationTime('12h') // Valid for a 12 hour shift
      .sign(secret);

    // In a real app we'd also record this in PosAuthorizationAudit or similar
    // For now we just return success

    return NextResponse.json({ 
      data: {
        success: true,
        authenticated: true,
        operatorToken,
        bankingModel,
        sessionId: activeSessionId,
        requiresBank,
        bankOwner,
        staff: {
          id: staff.id,
          firstName: staff.firstName,
          lastName: staff.lastName,
          position: staff.position
        }
      } 
    });
  } catch (error: any) {
    console.error('POS Auth Error:', error);
    if (error?.message?.startsWith('NIGHT_AUDIT_REQUIRED:') || error?.message?.startsWith('NIGHT_AUDIT_IN_PROGRESS:')) {
      const [code, ...messageParts] = error.message.split(':');
      return NextResponse.json({ error: messageParts.join(':'), code }, { status: 409 });
    }
    return NextResponse.json({ error: error?.message || 'Internal Server Error', detail: error?.code }, { status: 500 });
  }
}
