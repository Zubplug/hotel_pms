import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import prisma from '@hotel-pms/db';
import { requireOrganizationContext } from '@/lib/organization-access';
import { HotelBookingPromotions } from '@/components/management/HotelBookingPromotions';

export const dynamic = 'force-dynamic';

export default async function ManagementPromotionsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect('/login');
  const ctx = await requireOrganizationContext(session.user.id);
  const user = session.user as any;
  const propertyId = user.propertyId && ctx.propertyIds.includes(user.propertyId) ? user.propertyId : ctx.propertyIds[0];
  if (!propertyId) redirect('/management');
  const [property, roomTypes, promotions] = await Promise.all([
    prisma.property.findFirst({ where: { id: propertyId, organizationId: ctx.organizationId, isActive: true }, select: { id: true, name: true } }),
    prisma.roomType.findMany({ where: { propertyId, isActive: true, deletedAt: null }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    (prisma as any).hotelBookingPromotion.findMany({ where: { propertyId }, orderBy: { createdAt: 'desc' } }),
  ]);
  if (!property) redirect('/management');
  const promotionRows = promotions.map((promotion: any) => ({ ...promotion, validFrom: promotion.validFrom.toISOString(), validTo: promotion.validTo.toISOString() }));
  return <div className="mx-auto max-w-[1400px] space-y-5"><div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-emerald-300">General Manager / Direct revenue</p><h1 className="mt-2 text-3xl font-semibold text-white">Booking promotions</h1><p className="mt-2 text-sm text-slate-400">Control percentage offers published on your standalone hotel website.</p></div><HotelBookingPromotions propertyId={property.id} propertyName={property.name} roomTypes={roomTypes} initialPromotions={promotionRows} /></div>;
}
