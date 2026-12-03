import { NextRequest } from 'next/server';
import { successResponse, errorResponse } from '@/lib/api-response';
import { resolveUser } from '@/lib/resolve-user';
import { requireOrganizationContext } from '@/lib/organization-access';
import { hasPermission } from '@/lib/rbac';
import {
  bulkGenerateAndIssueEventInvoicesForDay,
  generateNightAuditEventInvoice,
  processNightAuditEventInvoiceAction,
  rejectNightAuditEventForDay,
} from '@/lib/events/night-audit-event-actions';

export const dynamic = 'force-dynamic';

const ALLOWED_ROLES = new Set([
  'NIGHT_AUDITOR',
  'ACCOUNTANT',
  'FINANCE_MANAGER',
  'GENERAL_CASHIER',
  'MANAGER',
  'HOTEL_MANAGER',
  'GENERAL_MANAGER',
  'DIRECTOR',
  'ADMIN',
  'SUPER_ADMIN',
  'CEO',
]);

function parseOptionalDate(raw: unknown): Date | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const isoDate = raw.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return undefined;
  const parsed = new Date(`${isoDate}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

export async function POST(req: NextRequest) {
  try {
    const user = await resolveUser(req);
    if (!user) return errorResponse('UNAUTHORIZED', 'Authentication required', 401);

    const role = String(user.role || '').toUpperCase();
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const propertyId = typeof body.propertyId === 'string' ? body.propertyId.trim() : '';
    const action = typeof body.action === 'string' ? body.action.trim().toLowerCase() : '';

    if (!propertyId) {
      return errorResponse('BAD_REQUEST', 'propertyId is required', 400);
    }

    const orgCtx = await requireOrganizationContext(user.id);
    if (!orgCtx.propertyIds.includes(propertyId)) {
      return errorResponse('FORBIDDEN', 'User not authorized for this property', 403);
    }

    const canExecuteAudit = await hasPermission(user.id, 'night_audit', 'execute', propertyId);
    if (!canExecuteAudit && !ALLOWED_ROLES.has(role)) {
      return errorResponse(
        'FORBIDDEN',
        'Insufficient permissions to manage event invoices during Night Audit',
        403,
      );
    }

    const actor = {
      propertyId,
      userId: user.id,
      userRole: role || 'NIGHT_AUDITOR',
    };
    const businessDate = parseOptionalDate(body.businessDate);

    if (action === 'bulk_generate_and_issue') {
      const result = await bulkGenerateAndIssueEventInvoicesForDay(actor, {
        businessDate,
      });
      return successResponse(result);
    }

    if (action === 'generate' || action === 'generate_and_issue') {
      const invoice = await generateNightAuditEventInvoice(actor, {
        scheduleId: typeof body.scheduleId === 'string' ? body.scheduleId : undefined,
        eventId: typeof body.eventId === 'string' ? body.eventId : undefined,
        businessDate,
        autoIssue: action === 'generate_and_issue',
      });
      return successResponse({
        invoiceId: invoice.id,
        status: invoice.status,
        workflowStatus: invoice.workflowStatus,
        totalAmount: Number(invoice.totalAmount),
      });
    }

    if (
      action === 'approve' ||
      action === 'issue' ||
      action === 'approve_and_issue' ||
      action === 'post_revenue'
    ) {
      const invoiceId = typeof body.invoiceId === 'string' ? body.invoiceId.trim() : '';
      if (!invoiceId) {
        return errorResponse('BAD_REQUEST', 'invoiceId is required', 400);
      }

      const rawLineDiscounts =
        body.lineDiscounts && typeof body.lineDiscounts === 'object' && !Array.isArray(body.lineDiscounts)
          ? Object.fromEntries(
              Object.entries(body.lineDiscounts as Record<string, unknown>).map(([k, v]) => [
                k,
                Number(v || 0),
              ]),
            )
          : undefined;
      const rawLineReasons =
        body.lineReasons && typeof body.lineReasons === 'object' && !Array.isArray(body.lineReasons)
          ? Object.fromEntries(
              Object.entries(body.lineReasons as Record<string, unknown>)
                .filter(([, v]) => typeof v === 'string')
                .map(([k, v]) => [k, v as string]),
            )
          : undefined;

      const result = await processNightAuditEventInvoiceAction(actor, {
        action,
        invoiceId,
        discountAmount:
          body.discountAmount == null || body.discountAmount === ''
            ? undefined
            : Number(body.discountAmount),
        discountReason:
          typeof body.discountReason === 'string' ? body.discountReason : undefined,
        lineDiscounts: rawLineDiscounts,
        lineReasons: rawLineReasons,
      });

      return successResponse({
        invoiceId: result.invoice.id,
        status: result.invoice.status,
        workflowStatus: result.invoice.workflowStatus,
        totalAmount: Number(result.invoice.totalAmount),
        revenuePosted: result.revenuePosted,
      });
    }

    if (action === 'reject') {
      const reason = typeof body.reason === 'string' ? body.reason : '';
      const result = await rejectNightAuditEventForDay(actor, {
        invoiceId: typeof body.invoiceId === 'string' ? body.invoiceId : undefined,
        scheduleId: typeof body.scheduleId === 'string' ? body.scheduleId : undefined,
        eventId: typeof body.eventId === 'string' ? body.eventId : undefined,
        businessDate,
        reason,
      });
      return successResponse(result);
    }

    return errorResponse('BAD_REQUEST', `Unsupported Night Audit event invoice action: ${action}`, 400);
  } catch (error) {
    console.error('[Night Audit Event Invoices POST]', error);
    const message =
      error instanceof Error ? error.message : 'Unable to process Night Audit event invoice action';
    return errorResponse('BAD_REQUEST', message, 400);
  }
}
