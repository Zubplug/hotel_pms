import prisma from '@hotel-pms/db';
import { formatDefaultSpaLocationName, formatDefaultSpaStoreName } from '@hotel-pms/types';
import { hasSpaCapability } from '@/lib/spa/spa-access';

const DEFAULT_CATEGORIES = ['Massages', 'Facials', 'Body Treatments'] as const;

const DEFAULT_OPERATING_HOURS = {
  monday: { open: '09:00', close: '21:00', closed: false },
  tuesday: { open: '09:00', close: '21:00', closed: false },
  wednesday: { open: '09:00', close: '21:00', closed: false },
  thursday: { open: '09:00', close: '21:00', closed: false },
  friday: { open: '09:00', close: '21:00', closed: false },
  saturday: { open: '09:00', close: '22:00', closed: false },
  sunday: { open: '11:00', close: '20:00', closed: false },
};

/**
 * Guarantees a Spa-enabled property has at least one SpaLocation paired 1:1
 * with a SPA PosOutlet (desktop-enabled) and a dedicated Spa Warehouse.
 */
export async function ensureDefaultSpaLocation(organizationId: string, propertyId: string) {
  const existing = await prisma.spaLocation.findFirst({
    where: { organizationId, propertyId },
    include: {
      posOutlet: { select: { id: true, name: true, type: true, posType: true, desktopTerminalEnabled: true } },
      warehouse: { select: { id: true, name: true, isActive: true } },
    },
    orderBy: { createdAt: 'asc' },
  });
  if (existing) return existing;

  const property = await prisma.property.findUniqueOrThrow({
    where: { id: propertyId },
    select: { id: true, name: true, timezone: true, settings: true },
  });

  return prisma.$transaction(async (tx) => {
    const again = await tx.spaLocation.findFirst({
      where: { organizationId, propertyId },
      include: {
        posOutlet: { select: { id: true, name: true, type: true, posType: true, desktopTerminalEnabled: true } },
        warehouse: { select: { id: true, name: true, isActive: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    if (again) return again;

    const outletName = formatDefaultSpaLocationName(property.name);
    const posOutlet = await tx.posOutlet.create({
      data: {
        propertyId,
        name: outletName,
        type: 'SPA',
        posType: 'SPA_RECEPTION',
        taxMode: 'INCLUSIVE',
        desktopTerminalEnabled: true,
        isActive: true,
      },
      select: { id: true, name: true, type: true, posType: true, desktopTerminalEnabled: true },
    });

    const warehouse = await tx.warehouse.create({
      data: {
        propertyId,
        name: formatDefaultSpaStoreName(property.name),
        location: outletName,
        posOutletId: posOutlet.id,
        isActive: true,
      },
      select: { id: true, name: true, isActive: true },
    });

    const isMobileOnlyPlan = await hasSpaCapability(organizationId, 'MODULE_SPA_MOBILE_ONLY', propertyId);
    const onboardingSettings =
      property && typeof (property as any).settings?.onboarding === 'object'
        ? (property as any).settings.onboarding
        : null;
    const defaultCoverageMode =
      onboardingSettings?.mobileCoverageMode === 'NATIONWIDE' ||
      onboardingSettings?.mobileCoverageMode === 'INTERNATIONAL'
        ? onboardingSettings.mobileCoverageMode
        : 'ZONES';

    const location = await tx.spaLocation.create({
      data: {
        organizationId,
        propertyId,
        posOutletId: posOutlet.id,
        warehouseId: warehouse.id,
        name: outletName,
        code: 'SPA-MAIN',
        timezone: property.timezone || 'Africa/Lagos',
        operatingHours: DEFAULT_OPERATING_HOURS,
        deliveryFeeConfig: isMobileOnlyPlan
          ? {
              IN_SPA: 0,
              HOTEL_ROOM: 0,
              HOME_SERVICE: 0,
              OFFICE_SERVICE: 0,
              operatingMode: 'MOBILE_ONLY',
              onlinePaymentMode: 'PAY_ONLINE',
              mobileDispatch: {
                defaultTravelBufferMinutes: 45,
                requireArrivalPin: false,
                emergencyDispatchContact: null,
                coverageMode: defaultCoverageMode,
                travelFeeMode: 'ALL_INCLUSIVE',
                flatCalloutFee: 0,
              },
            }
          : {
              IN_SPA: 0,
              HOTEL_ROOM: 0,
              HOME_SERVICE: 0,
              OFFICE_SERVICE: 0,
            },
        defaultTurnaroundMinutes: isMobileOnlyPlan ? 45 : 15,
        isActive: true,
      },
      include: {
        posOutlet: { select: { id: true, name: true, type: true, posType: true, desktopTerminalEnabled: true } },
        warehouse: { select: { id: true, name: true, isActive: true } },
      },
    });

    for (let i = 0; i < DEFAULT_CATEGORIES.length; i += 1) {
      await tx.spaServiceCategory.create({
        data: {
          organizationId,
          propertyId,
          spaLocationId: location.id,
          name: DEFAULT_CATEGORIES[i],
          sortOrder: i + 1,
        },
      });
    }

    return location;
  });
}
