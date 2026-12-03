'use server';

import prisma from '@hotel-pms/db';
import { revalidatePath } from 'next/cache';
import { requireHQAdmin } from '@/lib/auth/hq';

export async function reviewCommercialServiceRequest(formData: FormData) {
  const admin = await requireHQAdmin();
  const requestId = String(formData.get('requestId') || '');
  const decision = String(formData.get('decision') || '').toUpperCase();
  const notes = String(formData.get('reviewNotes') || '').trim() || null;
  const requestedAmountNgn = Number(formData.get('approvedAmountNgn'));
  if (!requestId || !['APPROVED', 'REJECTED'].includes(decision)) throw new Error('Invalid service-request decision.');
  await prisma.$transaction(async (tx) => {
    const serviceRequest = await tx.commercialServiceRequest.findUnique({ where: { id: requestId }, include: { product: { select: { code: true, name: true } }, price: { select: { amount: true } } } });
    if (!serviceRequest || serviceRequest.status !== 'REQUESTED') throw new Error('Service request is no longer awaiting review.');
    const approvedAmount = decision === 'APPROVED'
      ? Number.isFinite(requestedAmountNgn) && requestedAmountNgn > 0
        ? Math.round(requestedAmountNgn * 100)
        : serviceRequest.price.amount * serviceRequest.quantity
      : null;
    await tx.commercialServiceRequest.update({ where: { id: requestId }, data: { status: decision, reviewedByUserId: admin.id, reviewedAt: new Date(), approvedAmount, reviewNotes: notes } });
    await tx.auditLog.create({ data: { organizationId: serviceRequest.organizationId, userId: admin.id, userEmail: admin.email || undefined, action: `COMMERCIAL_SERVICE_${decision}`, resource: 'CommercialServiceRequest', resourceId: requestId, requestId: `hq-service-request-${requestId}-${decision}`, newValue: { productCode: serviceRequest.product.code, decision, approvedAmount, notes } } });
  });
  revalidatePath('/hq/service-requests');
}

export async function completeCommercialServiceRequest(formData: FormData) {
  const admin = await requireHQAdmin();
  const requestId = String(formData.get('requestId') || '');
  await prisma.$transaction(async (tx) => {
    const request = await tx.commercialServiceRequest.findUnique({ where: { id: requestId } });
    if (!request || !['PAID', 'IN_PROGRESS'].includes(request.status)) throw new Error('Only paid service requests can be completed.');
    await tx.commercialServiceRequest.update({ where: { id: requestId }, data: { status: 'COMPLETED', completedAt: new Date() } });
    await tx.auditLog.create({ data: { organizationId: request.organizationId, userId: admin.id, userEmail: admin.email || undefined, action: 'COMMERCIAL_SERVICE_COMPLETED', resource: 'CommercialServiceRequest', resourceId: requestId, requestId: `hq-service-request-${requestId}-COMPLETED`, newValue: { status: 'COMPLETED' } } });
  });
  revalidatePath('/hq/service-requests');
}
