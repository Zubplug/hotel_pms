import { NextRequest } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { successResponse, errorResponse } from '@/lib/api-response';
import { requireOrganizationContext } from '@/lib/organization-access';

const CATEGORIES = [
  'ELECTRONICS',
  'JEWELRY',
  'CLOTHING',
  'DOCUMENTS',
  'LUGGAGE',
  'KEYS',
  'COSMETICS',
  'OTHER',
] as const;

const createSchema = z.object({
  propertyId: z.string().uuid(),
  itemName: z.string().min(2).max(140),
  category: z.enum(CATEGORIES).optional().default('OTHER'),
  description: z.string().max(600).optional().nullable(),
  photoUrl: z.string().max(2_000_000).optional().nullable(),
  foundLocation: z.string().min(2).max(160),
  roomNumber: z.string().max(40).optional().nullable(),
  storageLocation: z.string().max(160).optional().nullable(),
  guestName: z.string().max(140).optional().nullable(),
  guestPhone: z.string().max(60).optional().nullable(),
  reservationId: z.string().uuid().optional().nullable(),
  operationId: z.string().max(120).optional(),
});

function makeRefCode(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `LF-${datePart}-${rand}`;
}

export async function GET(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Unauthorized', 401);
    const user = session.user as { id: string; isSuperAdmin?: boolean };
    const ctx = await requireOrganizationContext(user.id);

    const url = new URL(req.url);
    const propertyId = url.searchParams.get('propertyId');
    if (!propertyId) return errorResponse('BAD_REQUEST', 'propertyId is required', 400);
    if (!ctx.propertyIds.includes(propertyId) && !user.isSuperAdmin) {
      return errorResponse('FORBIDDEN', 'No access to this property', 403);
    }

    const status = url.searchParams.get('status');
    const category = url.searchParams.get('category');

    const items = await prisma.lostAndFoundItem.findMany({
      where: {
        propertyId,
        ...(status && status !== 'ALL' ? { status } : {}),
        ...(category && category !== 'ALL' ? { category } : {}),
      },
      orderBy: [{ foundAt: 'desc' }],
      take: 250,
    });

    return successResponse(
      items.map((item) => ({
        ...item,
        foundAt: item.foundAt.toISOString(),
        returnedAt: item.returnedAt ? item.returnedAt.toISOString() : null,
        disposedAt: item.disposedAt ? item.disposedAt.toISOString() : null,
        createdAt: item.createdAt.toISOString(),
        updatedAt: item.updatedAt.toISOString(),
      })),
    );
  } catch (err) {
    console.error('[Lost & Found GET]', err);
    return errorResponse('INTERNAL_ERROR', 'Failed to load lost and found items', 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Unauthorized', 401);
    const user = session.user as { id: string; name?: string | null; isSuperAdmin?: boolean };
    const ctx = await requireOrganizationContext(user.id);

    const body = await req.json();
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse('VALIDATION_ERROR', parsed.error.issues[0]?.message || 'Invalid lost & found payload', 400);
    }
    const data = parsed.data;

    if (!ctx.propertyIds.includes(data.propertyId) && !user.isSuperAdmin) {
      return errorResponse('FORBIDDEN', 'No access to this property', 403);
    }

    const prop = await prisma.property.findUnique({
      where: { id: data.propertyId },
      select: { id: true, organizationId: true },
    });
    if (!prop) return errorResponse('NOT_FOUND', 'Property not found', 404);

    if (data.operationId) {
      const existing = await prisma.lostAndFoundItem.findUnique({
        where: { operationId: data.operationId },
      });
      if (existing) return successResponse(existing);
    }

    const created = await prisma.lostAndFoundItem.create({
      data: {
        organizationId: prop.organizationId,
        propertyId: prop.id,
        referenceCode: makeRefCode(),
        itemName: data.itemName.trim(),
        category: data.category,
        description: data.description?.trim() || null,
        photoUrl: data.photoUrl || null,
        foundLocation: data.foundLocation.trim(),
        roomNumber: data.roomNumber?.trim() || null,
        foundByStaffId: user.id,
        foundByName: user.name || 'Front Desk Staff',
        storageLocation: data.storageLocation?.trim() || null,
        status: data.storageLocation?.trim() ? 'STORED' : 'FOUND',
        guestName: data.guestName?.trim() || null,
        guestPhone: data.guestPhone?.trim() || null,
        reservationId: data.reservationId || null,
        operationId: data.operationId || null,
      },
    });

    return successResponse(created, 201);
  } catch (err) {
    console.error('[Lost & Found POST]', err);
    return errorResponse('INTERNAL_ERROR', 'Failed to log lost & found item', 500);
  }
}
