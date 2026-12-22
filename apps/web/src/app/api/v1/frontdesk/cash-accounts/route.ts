import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import prisma from '@hotel-pms/db';
import { requireOrganizationContext } from "@/lib/organization-access";
import { FRONTDESK_RECOVERY_TILL_NAME } from "@/lib/frontdesk-recovery";

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const ctx = await requireOrganizationContext((session.user as any).id || (session as any).user.id);
  const propertyId = new URL(req.url).searchParams.get('propertyId') || (session.user as any).propertyId;
  if (!propertyId) return NextResponse.json({ error: 'Property ID is required' }, { status: 400 });
  const accounts = await prisma.cashAccount.findMany({ 
    where: { 
      propertyId: { in: ctx.propertyIds as string[] }, 
      isActive: true,
      type: 'FRONTDESK_TILL',
      // The recovery till is a system-only posting container, not a cashier drawer.
      name: { not: FRONTDESK_RECOVERY_TILL_NAME }
    }, 
    orderBy: { name: 'asc' }, 
    select: { id: true, name: true, type: true, balance: true } 
  });
  return NextResponse.json({ data: accounts.map(account => ({ ...account, balance: Number(account.balance) })) });
}
