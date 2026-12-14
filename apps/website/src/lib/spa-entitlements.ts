import prisma, { hasEntitlement } from "@hotel-pms/db";

export async function checkPackageEntitlement(organizationId: string, propertyId: string): Promise<boolean> {
  const codes = [
    "MODULE_SPA_PACKAGES",
    "ADDON_HOTEL_SPA_PRO",
    "ADDON_HOTEL_SPA_BUSINESS",
    "ADDON_HOTEL_SPA_ENTERPRISE",
  ];
  for (const productCode of codes) {
    if (await hasEntitlement(prisma, { organizationId, productCode, propertyId })) {
      return true;
    }
  }
  return false;
}
