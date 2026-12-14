import { NextRequest, NextResponse } from 'next/server';
import { hash } from 'bcryptjs';
import { randomBytes } from 'crypto';
import prisma from '@hotel-pms/db';
import { assertTerminalCapacity, requirePropertyOperationsLicense, requireSpaOutletLicense, verifyPropertyEnrollmentKey } from '@/lib/pos/property-licensing';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const enrollmentKey = typeof body?.enrollmentKey === 'string' ? body.enrollmentKey.trim() : '';
    const outletId = typeof body?.outletId === 'string' ? body.outletId.trim() : '';
    const terminalName = typeof body?.terminalName === 'string' ? body.terminalName.trim() : '';
    const requestedTerminalType = typeof body?.terminalType === 'string' ? body.terminalType.trim() : '';
    if (!enrollmentKey || !outletId || !terminalName) return NextResponse.json({ error: 'enrollmentKey, outletId and terminalName are required' }, { status: 400 });

    const deviceCredential = randomBytes(32).toString('hex');
    const deviceCredentialHash = await hash(deviceCredential, 10);
    const result = await prisma.$transaction(async (tx) => {
      const verified = await verifyPropertyEnrollmentKey(tx, enrollmentKey);
      await tx.$queryRaw`SELECT id FROM "Property" WHERE id = ${verified.property.id}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "Organization" WHERE id = ${verified.property.organizationId}::uuid FOR UPDATE`;

      const outlet = await tx.posOutlet.findFirst({ where: { id: outletId, propertyId: verified.property.id, isActive: true, desktopTerminalEnabled: true }, select: { id: true, name: true, type: true, posType: true, desktopTerminalEnabled: true } });
      if (!outlet) throw new Error('Outlet is inactive or does not belong to this property');
      const isSpaOutlet = outlet.type === 'SPA' || outlet.posType === 'SPA_POS' || outlet.posType === 'SPA_RECEPTION';
      if (isSpaOutlet) {
        await requireSpaOutletLicense(tx, verified.property.id, verified.property.organizationId);
      } else if (outlet.posType !== 'FRONT_DESK') {
        await requirePropertyOperationsLicense(tx, verified.property.id, verified.property.organizationId);
      }
      const resolvedTerminalType = isSpaOutlet && (requestedTerminalType === 'SPA_RECEPTION' || requestedTerminalType === 'SPA_POS')
        ? requestedTerminalType
        : outlet.posType;
      const duplicate = await tx.posTerminal.findFirst({
        where: {
          organisationId: verified.property.organizationId,
          propertyId: verified.property.id,
          outletId,
          name: terminalName,
          registrationState: { not: 'REVOKED' },
        },
      });
      const retryWindowMs = 15 * 60 * 1000;
      const retryableDuplicate = duplicate &&
        Date.now() - duplicate.registeredAt.getTime() <= retryWindowMs &&
        !duplicate.lastSeenAt &&
        !duplicate.lastSyncAt
        ? duplicate
        : null;
      if (duplicate && !retryableDuplicate) {
        throw new Error('An active terminal with this name already exists for this outlet');
      }

      // Activation is intentionally retry-safe. The first request may commit
      // the terminal and lose its response during a network interruption. A
      // recent retry with the same authorized property/outlet/name reuses that
      // terminal and rotates its credential, rather than creating a second
      // terminal or returning a misleading duplicate-name error. Once the
      // terminal has been seen or synced, it is treated as a valid completed
      // provisioning and cannot be changed by another provisioning attempt.
      const terminal = retryableDuplicate
        ? await tx.posTerminal.update({
            where: { id: retryableDuplicate.id },
            data: {
              deviceCredentialHash,
              registrationState: 'REGISTERED',
              licenseState: 'VALID',
              licenseExpiresAt: verified.expiresAt,
              revokedAt: null,
            },
          })
        : await (async () => {
            await assertTerminalCapacity(tx, verified.property.organizationId);
            return tx.posTerminal.create({
              data: {
                terminalCode: `TERM-${Math.floor(1000 + Math.random() * 9000)}`,
                name: terminalName,
                terminalType: resolvedTerminalType,
                organisationId: verified.property.organizationId,
                propertyId: verified.property.id,
                outletId,
                deviceCredentialHash,
                registrationState: 'REGISTERED',
                licenseState: 'VALID',
                licenseExpiresAt: verified.expiresAt,
              },
            });
          })();
      await tx.propertyLicenseEnrollment.update({
        where: { id: verified.enrollment.id },
        data: {
          activatedAt: verified.enrollment.activatedAt ?? new Date(),
          lastUsedAt: new Date(),
          ...(retryableDuplicate ? {} : { activationCount: { increment: 1 } }),
        },
      });
      const entitlements = await tx.entitlement.findMany({ where: { organizationId: verified.property.organizationId, OR: [{ propertyId: verified.property.id }, { propertyId: null }] }, select: { productCode: true, status: true, startsAt: true, expiresAt: true, quantity: true } });
      return { terminal, outlet, entitlements };
    });

    return NextResponse.json({
      success: true,
      data: {
        // Keep the bootstrap response compatible with the desktop identity
        // contract while changing only the authorization mechanism.
        terminalIdentity: {
          id: result.terminal.id,
          terminalCode: result.terminal.terminalCode,
          name: result.terminal.name,
          terminalType: result.terminal.terminalType,
          organisationId: result.terminal.organisationId,
          propertyId: result.terminal.propertyId,
          outletId: result.terminal.outletId,
          registrationState: result.terminal.registrationState,
          licenseState: result.terminal.licenseState,
          licenseExpiresAt: result.terminal.licenseExpiresAt,
          enabledModules: result.entitlements
            .filter((item) => item.status === 'ACTIVE' && item.startsAt <= new Date() && (item.expiresAt === null || item.expiresAt > new Date()))
            .map((item) => item.productCode)
            .filter((code) => ['MODULE_PMS', 'MODULE_OPERATIONS', 'MODULE_ENTERPRISE', 'MODULE_ADVANCED_INVENTORY', 'MODULE_CORPORATE', 'MODULE_ADVANCED_FNB', 'MODULE_SPA_CORE', 'MODULE_SPA_PACKAGES', 'MODULE_SPA_COMMISSIONS', 'MODULE_SPA_CONSUMABLES', 'MODULE_SPA_ONLINE_BOOKING', 'MODULE_SPA_MULTI_BRANCH'].includes(code)),
          entitlements: result.entitlements,
          entitlementsCapturedAt: new Date(),
          onlineOrdersEnabled: false,
          configurationVersion: result.terminal.configurationVersion,
          staffVersion: result.terminal.staffVersion,
          menuVersion: result.terminal.menuVersion,
        },
        deviceCredential,
        snapshot: { outlet: result.outlet },
      },
    }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to activate terminal';
    return NextResponse.json({ error: message }, { status: message.includes('required') || message.includes('entitled') ? 402 : 400 });
  }
}
