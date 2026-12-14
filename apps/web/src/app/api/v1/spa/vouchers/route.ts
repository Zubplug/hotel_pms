import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@hotel-pms/db';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import { evaluateSpaVoucher } from '@/lib/spa/pos-utils';

const CreateVoucherSchema = z.object({
  propertyId: z.string().uuid().optional().nullable(),
  spaLocationId: z.string().uuid().optional().nullable(),
  code: z.string().trim().min(2).max(40),
  name: z.string().trim().min(2).max(120),
  discountType: z.enum(['PERCENTAGE', 'FIXED_AMOUNT']).default('PERCENTAGE'),
  value: z.coerce.number().positive(),
  minSpend: z.coerce.number().min(0).optional().nullable(),
  maxUses: z.coerce.number().int().positive().optional().nullable(),
  expiresAt: z.string().datetime().optional().nullable(),
});

const ToggleVoucherSchema = z.object({
  id: z.string().uuid(),
  isActive: z.boolean(),
});

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const propertyId = searchParams.get('propertyId');
  const code = searchParams.get('code');
  const gross = Number(searchParams.get('grossAmount') || '0');

  const authRes = await authorizeSpaApi({ propertyId });
  if ('error' in authRes) return authRes.error;

  if (code) {
    const voucher = await prisma.spaVoucher.findFirst({
      where: { organizationId: authRes.ctx.organizationId, code: code.trim().toUpperCase() },
    });
    if (!voucher) {
      return NextResponse.json({ error: `Promo code "${code.toUpperCase()}" not found` }, { status: 404 });
    }
    try {
      const result = evaluateSpaVoucher({
        voucher: {
          code: voucher.code,
          name: voucher.name,
          discountType: voucher.discountType,
          value: Number(voucher.value),
          minSpend: voucher.minSpend != null ? Number(voucher.minSpend) : null,
          maxUses: voucher.maxUses,
          usedCount: voucher.usedCount,
          expiresAt: voucher.expiresAt,
          isActive: voucher.isActive,
        },
        grossAmount: gross,
      });
      return NextResponse.json({ voucher, evaluation: result });
    } catch (err) {
      return NextResponse.json({ error: err instanceof Error ? err.message : 'Voucher cannot be applied' }, { status: 400 });
    }
  }

  const vouchers = await prisma.spaVoucher.findMany({
    where: {
      organizationId: authRes.ctx.organizationId,
      ...(authRes.ctx.propertyId ? { propertyId: authRes.ctx.propertyId } : {}),
    },
    orderBy: [{ createdAt: 'desc' }],
  });

  return NextResponse.json({ vouchers });
}

export async function POST(req: NextRequest) {
  let body: z.infer<typeof CreateVoucherSchema>;
  try {
    body = CreateVoucherSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Invalid voucher payload' }, { status: 400 });
  }

  const authRes = await authorizeSpaApi({
    propertyId: body.propertyId,
    permission: { resource: 'spa.pos', action: 'operate' },
  });
  if ('error' in authRes) return authRes.error;
  if (!authRes.ctx.propertyId) return NextResponse.json({ error: 'Missing propertyId' }, { status: 400 });

  try {
    const voucher = await prisma.spaVoucher.create({
      data: {
        organizationId: authRes.ctx.organizationId,
        propertyId: authRes.ctx.propertyId,
        spaLocationId: body.spaLocationId || null,
        code: body.code.toUpperCase().replace(/\s+/g, ''),
        name: body.name,
        discountType: body.discountType,
        value: body.value,
        minSpend: body.minSpend ?? null,
        maxUses: body.maxUses ?? null,
        expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
        isActive: true,
      },
    });
    return NextResponse.json({ voucher }, { status: 201 });
  } catch (error) {
    return handleSpaApiError(error, 'Failed to create promo voucher');
  }
}

export async function PATCH(req: NextRequest) {
  let body: z.infer<typeof ToggleVoucherSchema>;
  try {
    body = ToggleVoucherSchema.parse(await req.json());
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Invalid update payload' }, { status: 400 });
  }

  const existing = await prisma.spaVoucher.findUnique({ where: { id: body.id } });
  if (!existing) return NextResponse.json({ error: 'Voucher not found' }, { status: 404 });

  const authRes = await authorizeSpaApi({
    propertyId: existing.propertyId,
    permission: { resource: 'spa.pos', action: 'operate' },
  });
  if ('error' in authRes) return authRes.error;
  if (existing.organizationId !== authRes.ctx.organizationId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const voucher = await prisma.spaVoucher.update({
    where: { id: existing.id },
    data: { isActive: body.isActive },
  });
  return NextResponse.json({ voucher });
}
