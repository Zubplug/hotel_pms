import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { PropertyLicenseError, requireExistingTerminalLicense } from '@/lib/pos/property-licensing';
import { verifyDeviceCredential } from '@/lib/pos/device-credential';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authHeader = req.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Missing or invalid authorization header' }, { status: 401 });
    }

    const deviceToken = authHeader.split(' ')[1];

    const terminal = await prisma.posTerminal.findUnique({
      where: { id: (await params).id }
    });

    if (!terminal) {
      return NextResponse.json({ error: 'Terminal not found' }, { status: 404 });
    }

    const isTokenValid = await verifyDeviceCredential(deviceToken, terminal.deviceCredentialHash);
    if (!isTokenValid) {
      return NextResponse.json({ error: 'Invalid device token' }, { status: 401 });
    }

    const now = new Date();
    let billingValid = false;
    let licenseError: PropertyLicenseError | null = null;
    let effectiveExpiry: Date | null = null;
    try {
      const propertyLicense = await requireExistingTerminalLicense(
        prisma,
        terminal.propertyId,
        terminal.organisationId,
        now,
      );
      billingValid = true;
      effectiveExpiry = propertyLicense.expiresAt;
    } catch (error) {
      if (error instanceof PropertyLicenseError) {
        licenseError = error;
      } else {
        return NextResponse.json({ error: 'License validation is temporarily unavailable', code: 'LICENSE_VALIDATION_UNAVAILABLE' }, { status: 503 });
      }
    }
    const effectiveLicenseState = terminal.revokedAt
      ? 'RESTRICTED'
      : billingValid && terminal.licenseState !== 'RESTRICTED'
        ? 'VALID'
        : 'EXPIRED';

    if (terminal.revokedAt) {
      await prisma.posTerminal.update({ where: { id: terminal.id }, data: { lastSeenAt: now, licenseState: 'RESTRICTED' } });
      return NextResponse.json({ error: 'This terminal has been revoked', code: 'TERMINAL_REVOKED' }, { status: 403 });
    }

    if (licenseError || !billingValid) {
      await prisma.posTerminal.update({
        where: { id: terminal.id },
        data: { lastSeenAt: now, licenseState: 'EXPIRED' },
      });
      return NextResponse.json({ error: licenseError?.message ?? 'Property license is not valid', code: licenseError?.code ?? 'PROPERTY_LICENSE_INVALID' }, { status: 402 });
    }

    // Update last seen
    await prisma.posTerminal.update({
      where: { id: (await params).id },
      data: {
        lastSeenAt: now,
        licenseState: effectiveLicenseState,
        licenseExpiresAt: effectiveExpiry,
      }
    });

    return NextResponse.json({
      data: {
        isValid: terminal.registrationState === 'REGISTERED'
          && effectiveLicenseState === 'VALID'
          && !terminal.revokedAt,
        terminal: {
          status: terminal.registrationState,
          licenseState: effectiveLicenseState,
          licenseExpiresAt: effectiveExpiry,
          revokedAt: terminal.revokedAt,
        }
      }
    }, { status: 200 });
  } catch (error: unknown) {
    console.error('Terminal Validate Error:', error);
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Internal Server Error' }, { status: 500 });
  }
}
