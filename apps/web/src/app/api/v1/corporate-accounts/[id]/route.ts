import { NextRequest } from 'next/server';
import crypto from 'crypto';
import { auth } from '@/lib/auth';
import prisma from '@hotel-pms/db';
import { successResponse, errorResponse } from '@/lib/api-response';
import { requireOrganizationContext } from '@/lib/organization-access';
import { hasPermission } from '@/lib/permissions';
import { hasCommercialModuleAccess } from '@/lib/auth/module-access';

function parseBoolean(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  return fallback;
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);

    const { propertyIds, organizationId } = await requireOrganizationContext((session.user as any).id);
    const { id } = await params;

    const account = await prisma.corporateAccount.findFirst({
        where: { id, organizationId, propertyId: { in: [...propertyIds] } }
    });

    if (!account || !propertyIds.includes(account.propertyId)) {
        return errorResponse('NOT_FOUND', 'Corporate account not found or access denied', 404);
    }
    if (!(await hasCommercialModuleAccess(organizationId, 'MODULE_CORPORATE', account.propertyId))) {
        return errorResponse('PAYMENT_REQUIRED', 'Corporate Accounts and City Ledger are available on the Professional plan and above.', 402);
    }
    const body = await req.json();

    const canEdit = await hasPermission(session.user.id, account.propertyId, 'corporate_account:edit');
    if (!canEdit) {
        return errorResponse('FORBIDDEN', 'Missing required permission: corporate_account:edit', 403);
    }
    
    const [openSharedFolios, checkedInGuests] = await Promise.all([
      prisma.folio.count({ where: { corporateAccountId: id, status: 'OPEN', type: 'CITY_LEDGER' } }),
      prisma.reservation.count({ where: { corporateAccountId: id, status: 'CHECKED_IN' } }),
    ]);
    const ratePlanLocked = openSharedFolios > 0 || checkedInGuests > 0;
    if ('name' in body && String(body.name).trim() !== account.name) {
      return errorResponse('CONFLICT', 'Corporate name is immutable after creation', 409);
    }
    if ('code' in body && String(body.code).trim().toUpperCase() !== account.code) {
      return errorResponse('CONFLICT', 'Corporate code is immutable after creation', 409);
    }
    if ('ratePlanId' in body) {
      const requestedRatePlanId = body.ratePlanId === 'none' || !body.ratePlanId ? null : String(body.ratePlanId);
      if (ratePlanLocked && requestedRatePlanId !== account.ratePlanId) {
        return errorResponse('CONFLICT', 'Negotiated rate plan is locked while the account has an open shared folio or checked-in guest', 409);
      }
      if (requestedRatePlanId) {
        const ratePlan = await prisma.ratePlan.findFirst({
          where: { id: requestedRatePlanId, propertyId: account.propertyId, isActive: true, deletedAt: null, property: { organizationId } },
          select: { id: true },
        });
        if (!ratePlan) return errorResponse('BAD_REQUEST', 'Rate plan is not active for this property', 400);
      }
    }

    const allowedProfileFields = ['contactPerson', 'contactEmail', 'contactPhone', 'ratePlanId'];
    const allowedFinancialFields = ['creditLimit', 'depositPolicy', 'exemptFromHighBalance'];
    const immutableIdentityFields = ['name', 'code'];
    const unknownFields = Object.keys(body).filter(key => ![...allowedProfileFields, ...allowedFinancialFields, ...immutableIdentityFields, 'reason'].includes(key));
    if (unknownFields.length) return errorResponse('BAD_REQUEST', `Unsupported field: ${unknownFields[0]}`, 400);

    const data: Record<string, unknown> = {};
    for (const field of allowedProfileFields) {
      if (field in body) {
        if (field === 'ratePlanId') data[field] = body[field] === 'none' || !body[field] ? null : String(body[field]);
        else data[field] = typeof body[field] === 'string' ? body[field].trim() || null : body[field];
      }
    }

    const financialChange = ('creditLimit' in body && Number(body.creditLimit) !== Number(account.creditLimit))
      || ('depositPolicy' in body && body.depositPolicy !== account.depositPolicy)
      || ('exemptFromHighBalance' in body && parseBoolean(body.exemptFromHighBalance, account.exemptFromHighBalance) !== account.exemptFromHighBalance);
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (financialChange && reason.length < 5) {
      return errorResponse('BAD_REQUEST', 'A reason of at least 5 characters is required for financial-control changes', 400);
    }

    if ('creditLimit' in body) {
      const value = Number(body.creditLimit);
      if (!Number.isFinite(value) || value < 0) return errorResponse('BAD_REQUEST', 'Credit limit must be a non-negative number', 400);
      data.creditLimit = value;
    }
    if ('depositPolicy' in body) {
      if (!['WAIVED', 'STANDARD'].includes(body.depositPolicy)) return errorResponse('BAD_REQUEST', 'Invalid deposit policy', 400);
      data.depositPolicy = body.depositPolicy;
    }
    if ('exemptFromHighBalance' in body) data.exemptFromHighBalance = parseBoolean(body.exemptFromHighBalance, account.exemptFromHighBalance);

    // Check specific capabilities for financial fields
    if (('creditLimit' in body && Number(body.creditLimit) !== Number(account.creditLimit)) || ('exemptFromHighBalance' in body && parseBoolean(body.exemptFromHighBalance, account.exemptFromHighBalance) !== account.exemptFromHighBalance)) {
        const canChangeCreditLimit = await hasPermission(session.user.id, account.propertyId, 'corporate_account:change_credit_limit');
        if (!canChangeCreditLimit) {
            return errorResponse('FORBIDDEN', 'Missing required permission: corporate_account:change_credit_limit', 403);
        }
    }

    if ('depositPolicy' in body && body.depositPolicy !== account.depositPolicy) {
        const canChangeDepositPolicy = await hasPermission(session.user.id, account.propertyId, 'corporate_account:change_deposit_policy');
        if (!canChangeDepositPolicy) {
            return errorResponse('FORBIDDEN', 'Missing required permission: corporate_account:change_deposit_policy', 403);
        }
    }

    const updatedAccount = await prisma.$transaction(async tx => {
      const updated = await tx.corporateAccount.update({ where: { id }, data });
      await tx.auditLog.create({ data: {
        organizationId, propertyId: account.propertyId, userId: session.user.id,
        action: financialChange ? 'FINANCIAL_OVERRIDE' : 'UPDATE', resource: 'corporate_account', resourceId: account.id,
        previousValue: JSON.parse(JSON.stringify(account)),
        newValue: JSON.parse(JSON.stringify({ account: updated, reason: financialChange ? reason : undefined })),
        requestId: crypto.randomUUID(),
      } });
      return updated;
    });
    
    return successResponse(updatedAccount);
  } catch (err: any) {
    if (err.code === 'P2002') {
        return errorResponse('CONFLICT', 'A corporate account with this code already exists for this property.', 409);
    }
    return errorResponse('INTERNAL_ERROR', 'An unexpected error occurred', 500);
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth();
    if (!session?.user) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);
    
    const { propertyIds, organizationId } = await requireOrganizationContext((session.user as any).id);
    const { id } = await params;
    
    const account = await prisma.corporateAccount.findFirst({
        where: { id, organizationId, propertyId: { in: [...propertyIds] } }
    });

    if (!account || !propertyIds.includes(account.propertyId)) {
        return errorResponse('NOT_FOUND', 'Corporate account not found or access denied', 404);
    }
    if (!(await hasPropertyModuleEntitlement(session.user.id, account.propertyId, 'MODULE_OPERATIONS'))) {
        return errorResponse('PAYMENT_REQUIRED', 'An active Operations entitlement is required for Corporate Accounts.', 402);
    }
    if (!account.isActive) return errorResponse('CONFLICT', 'Corporate account is already inactive', 409);

    const canDeactivate = await hasPermission(session.user.id, account.propertyId, 'corporate_account:deactivate');
    if (!canDeactivate) {
        return errorResponse('FORBIDDEN', 'Missing required permission: corporate_account:deactivate', 403);
    }

    const body = await req.json().catch(() => ({}));
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (reason.length < 5) return errorResponse('BAD_REQUEST', 'A reason of at least 5 characters is required for deactivation', 400);

    await prisma.$transaction(async tx => {
      await tx.corporateAccount.update({ where: { id }, data: { isActive: false } });
      await tx.auditLog.create({ data: {
        organizationId, propertyId: account.propertyId, userId: session.user.id,
        action: 'DEACTIVATE', resource: 'corporate_account', resourceId: account.id,
        previousValue: JSON.parse(JSON.stringify({ isActive: account.isActive })),
        newValue: JSON.parse(JSON.stringify({ isActive: false, reason })), requestId: crypto.randomUUID(),
      } });
    });
    
    return successResponse({ success: true });
  } catch (err) {
    return errorResponse('INTERNAL_ERROR', 'An unexpected error occurred', 500);
  }
}

/** @deprecated Use POST /:id with a reason. Kept unavailable intentionally. */
export async function DELETE() {
  return errorResponse('METHOD_NOT_ALLOWED', 'Use POST to deactivate a corporate account and provide a reason', 405);
}
