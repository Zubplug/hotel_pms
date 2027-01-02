import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { z } from 'zod';
import { authorizeSpaApi, handleSpaApiError } from '@/lib/spa/api-auth';
import {
  SPA_EXPENSE_APPROVER_ROLES,
  SPA_EXPENSE_CATEGORIES,
  isSpaExpensePendingStatus,
} from '@/lib/spa/expense-constants';
import { recordCashExpenseOnOpenShift } from '@/lib/spa/expense-shift-sync';
import {
  postSpaExpenseApprovalJournal,
  postSpaExpensePaymentJournal,
} from '@/lib/spa/expense-gl-service';

const VALID_CATEGORIES = SPA_EXPENSE_CATEGORIES.map((c) => c.value) as [string, ...string[]];

const createExpenseSchema = z.object({
  propertyId: z.string().uuid().optional().nullable(),
  category: z.enum(VALID_CATEGORIES),
  amount: z.number().finite().positive().max(1_000_000_000),
  description: z.string().trim().min(3, 'Description is required').max(500),
  requestedPaymentMethod: z.enum(['CASH', 'BANK_TRANSFER']).default('CASH'),
  receiptUrl: z.string().trim().max(1000).optional().nullable(),
  claimNumber: z.string().trim().max(80).optional().nullable(),
});

const patchExpenseSchema = z.object({
  id: z.string().uuid(),
  propertyId: z.string().uuid().optional().nullable(),
  action: z.enum(['APPROVE', 'REJECT', 'MARK_PAID', 'ATTACH_RECEIPT']),
  rejectionReason: z.string().trim().max(500).optional().nullable(),
  paymentReference: z.string().trim().max(120).optional().nullable(),
  paymentMethod: z.enum(['CASH', 'BANK_TRANSFER']).optional().nullable(),
  receiptUrl: z.string().trim().max(1000).optional().nullable(),
});

function canApproveExpenses(role?: string | null, permissions?: readonly string[]): boolean {
  const upper = (role || '').toUpperCase();
  if (SPA_EXPENSE_APPROVER_ROLES.has(upper)) return true;
  if (
    permissions?.includes('spa.commissions.approve') ||
    permissions?.includes('spa.settings.manage') ||
    permissions?.includes('ACCESS_ACCOUNTING')
  ) {
    return true;
  }
  return false;
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const propertyId = searchParams.get('propertyId');
  const statusFilter = (searchParams.get('status') || '').trim().toUpperCase();
  const categoryFilter = (searchParams.get('category') || '').trim().toUpperCase();
  const from = searchParams.get('from');
  const to = searchParams.get('to');

  const authRes = await authorizeSpaApi({
    propertyId,
    capability: 'MODULE_SPA_CORE',
  });
  if ('error' in authRes) return authRes.error;
  const ctx = authRes.ctx;
  if (!ctx.propertyId) {
    return NextResponse.json({ error: 'Property context is required' }, { status: 400 });
  }

  const isApprover = canApproveExpenses(ctx.role, ctx.permissions);

  try {
    const createdAtFilter: { gte?: Date; lte?: Date } = {};
    if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
      createdAtFilter.gte = new Date(`${from}T00:00:00.000+01:00`);
    }
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
      createdAtFilter.lte = new Date(`${to}T23:59:59.999+01:00`);
    }

    const where: any = {
      propertyId: ctx.propertyId,
      ...(Object.keys(createdAtFilter).length > 0 ? { createdAt: createdAtFilter } : {}),
    };

    // Receptionists/cashiers only see their own submitted expenses unless they have approver access
    if (!isApprover && ctx.userId) {
      where.staffId = ctx.userId;
    }

    if (categoryFilter && categoryFilter !== 'ALL') {
      where.category = categoryFilter;
    }

    if (statusFilter && statusFilter !== 'ALL') {
      if (statusFilter === 'PENDING_APPROVAL') {
        where.status = { in: ['PENDING_APPROVAL', 'SUBMITTED', 'HR_REVIEW', 'ACCOUNTANT_REVIEW', 'GENERAL_MANAGER_REVIEW'] };
      } else {
        where.status = statusFilter;
      }
    }

    const [expenses, summaryRows] = await Promise.all([
      prisma.expenseClaim.findMany({
        where,
        include: {
          staff: {
            select: { id: true, firstName: true, lastName: true, employeeId: true, email: true },
          },
        },
        orderBy: [{ createdAt: 'desc' }],
        take: 200,
      }),
      prisma.expenseClaim.findMany({
        where: {
          propertyId: ctx.propertyId,
          ...(!isApprover && ctx.userId ? { staffId: ctx.userId } : {}),
          ...(Object.keys(createdAtFilter).length > 0 ? { createdAt: createdAtFilter } : {}),
        },
        select: { status: true, amount: true },
      }),
    ]);

    let pendingCount = 0;
    let pendingAmount = 0;
    let approvedAmount = 0;
    let paidAmount = 0;
    let rejectedCount = 0;
    let totalOpex = 0;

    for (const row of summaryRows) {
      const amt = Number(row.amount || 0);
      if (isSpaExpensePendingStatus(row.status)) {
        pendingCount += 1;
        pendingAmount += amt;
      } else if (row.status === 'APPROVED_FOR_PAYMENT') {
        approvedAmount += amt;
        totalOpex += amt;
      } else if (row.status === 'REIMBURSED') {
        paidAmount += amt;
        totalOpex += amt;
      } else if (row.status === 'REJECTED') {
        rejectedCount += 1;
      }
    }

    return NextResponse.json({
      canApprove: isApprover,
      summary: {
        pendingCount,
        pendingAmount: Number(pendingAmount.toFixed(2)),
        approvedAmount: Number(approvedAmount.toFixed(2)),
        paidAmount: Number(paidAmount.toFixed(2)),
        rejectedCount,
        totalOpex: Number(totalOpex.toFixed(2)),
      },
      expenses: expenses.map((e) => ({
        id: e.id,
        claimNumber: e.claimNumber,
        category: e.category,
        amount: Number(e.amount),
        currency: e.currency,
        receiptUrl: e.receiptUrl,
        description: e.description,
        status: e.status,
        requestedPaymentMethod: e.requestedPaymentMethod,
        paymentMethod: e.paymentMethod,
        paymentReference: e.paymentReference,
        rejectionReason: e.rejectionReason,
        approvedAt: e.approvedAt?.toISOString() ?? null,
        paidAt: e.paidAt?.toISOString() ?? null,
        accountingJournalEntryId: e.accountingJournalEntryId ?? null,
        createdAt: e.createdAt.toISOString(),
        updatedAt: e.updatedAt.toISOString(),
        submittedBy: e.staff
          ? `${e.staff.firstName} ${e.staff.lastName}`.trim() || e.staff.email
          : 'Staff',
        submittedById: e.staffId,
        syncStatus: 'SYNCED',
      })),
    });
  } catch (error) {
    return handleSpaApiError(error, 'Failed to load Spa expenses');
  }
}

export async function POST(req: NextRequest) {
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = createExpenseSchema.safeParse({
    ...body,
    amount: Number(body?.amount),
  });
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid expense payload' },
      { status: 400 },
    );
  }

  const authRes = await authorizeSpaApi({
    propertyId: parsed.data.propertyId,
    capability: 'MODULE_SPA_CORE',
  });
  if ('error' in authRes) return authRes.error;
  const ctx = authRes.ctx;
  if (!ctx.propertyId || !ctx.userId) {
    return NextResponse.json({ error: 'Property and staff context are required' }, { status: 400 });
  }

  try {
    const claimNumber =
      parsed.data.claimNumber && parsed.data.claimNumber.length >= 4
        ? parsed.data.claimNumber
        : `SPA-EXP-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const created = await prisma.expenseClaim.create({
      data: {
        propertyId: ctx.propertyId,
        staffId: ctx.userId,
        claimNumber,
        category: parsed.data.category,
        amount: parsed.data.amount,
        currency: 'NGN',
        description: parsed.data.description,
        receiptUrl: parsed.data.receiptUrl || null,
        requestedPaymentMethod: parsed.data.requestedPaymentMethod,
        status: 'PENDING_APPROVAL',
      },
      include: {
        staff: { select: { firstName: true, lastName: true, email: true } },
      },
    });

    await prisma.auditLog.create({
      data: {
        organizationId: ctx.organizationId,
        propertyId: ctx.propertyId,
        userId: ctx.userId,
        requestId: created.claimNumber,
        action: 'SPA_EXPENSE_RECORDED',
        resource: 'EXPENSE_CLAIM',
        resourceId: created.id,
        newValue: {
          claimNumber: created.claimNumber,
          category: created.category,
          amount: Number(created.amount),
          requestedPaymentMethod: created.requestedPaymentMethod,
          status: created.status,
        },
      },
    }).catch(() => {});

    let linkedShift = false;
    if (created.requestedPaymentMethod === 'CASH') {
      const shiftRes = await recordCashExpenseOnOpenShift({
        propertyId: ctx.propertyId,
        actorId: ctx.userId,
        claimNumber: created.claimNumber,
        amount: Number(created.amount),
        description: created.description,
        category: created.category,
      }).catch(() => ({ linked: false }));
      linkedShift = shiftRes.linked;
    }

    return NextResponse.json(
      {
        linkedShift,
        expense: {
          id: created.id,
          claimNumber: created.claimNumber,
          category: created.category,
          amount: Number(created.amount),
          currency: created.currency,
          receiptUrl: created.receiptUrl,
          description: created.description,
          status: created.status,
          requestedPaymentMethod: created.requestedPaymentMethod,
          paymentMethod: created.paymentMethod,
          paymentReference: created.paymentReference,
          rejectionReason: created.rejectionReason,
          approvedAt: null,
          paidAt: null,
          createdAt: created.createdAt.toISOString(),
          updatedAt: created.updatedAt.toISOString(),
          submittedBy: created.staff
            ? `${created.staff.firstName} ${created.staff.lastName}`.trim() || created.staff.email
            : 'Staff',
          submittedById: created.staffId,
          syncStatus: 'SYNCED',
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return handleSpaApiError(error, 'Failed to record Spa expense');
  }
}

export async function PATCH(req: NextRequest) {
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = patchExpenseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid expense action payload' },
      { status: 400 },
    );
  }

  const authRes = await authorizeSpaApi({
    propertyId: parsed.data.propertyId,
    capability: 'MODULE_SPA_CORE',
  });
  if ('error' in authRes) return authRes.error;
  const ctx = authRes.ctx;
  if (!ctx.propertyId || !ctx.userId) {
    return NextResponse.json({ error: 'Property and staff context are required' }, { status: 400 });
  }

  const isApprover = canApproveExpenses(ctx.role, ctx.permissions);
  if (!isApprover && parsed.data.action !== 'ATTACH_RECEIPT') {
    return NextResponse.json(
      { error: 'Only Spa Admins, Managers, or Accountants can approve, reject, or pay expenses.' },
      { status: 403 },
    );
  }

  try {
    const existing = await prisma.expenseClaim.findFirst({
      where: { id: parsed.data.id, propertyId: ctx.propertyId },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Expense claim not found' }, { status: 404 });
    }

    if (parsed.data.action === 'ATTACH_RECEIPT' && !isApprover && existing.staffId !== ctx.userId) {
      return NextResponse.json({ error: 'You can only attach a receipt to your own expense claim.' }, { status: 403 });
    }

    const now = new Date();
    let updateData: any = {};

    if (parsed.data.action === 'ATTACH_RECEIPT') {
      if (!isSpaExpensePendingStatus(existing.status)) {
        return NextResponse.json({ error: 'Receipts can only be attached while an expense is pending approval.' }, { status: 409 });
      }
      const nextUrl = (parsed.data.receiptUrl || '').trim();
      if (!nextUrl) {
        return NextResponse.json({ error: 'A valid receipt URL is required.' }, { status: 400 });
      }
      updateData = { receiptUrl: nextUrl };
    } else if (parsed.data.action === 'APPROVE') {
      if (!isSpaExpensePendingStatus(existing.status)) {
        return NextResponse.json({ error: `Expense cannot be approved from status ${existing.status}` }, { status: 409 });
      }
      updateData = {
        status: 'APPROVED_FOR_PAYMENT',
        approvedBy: ctx.userId,
        approvedAt: now,
        managerApprovedBy: ctx.userId,
        managerApprovedAt: now,
        rejectionReason: null,
      };
    } else if (parsed.data.action === 'REJECT') {
      if (!isSpaExpensePendingStatus(existing.status)) {
        return NextResponse.json({ error: `Expense cannot be rejected from status ${existing.status}` }, { status: 409 });
      }
      const reason = (parsed.data.rejectionReason || '').trim();
      if (reason.length < 3) {
        return NextResponse.json({ error: 'A rejection reason is required.' }, { status: 400 });
      }
      updateData = {
        status: 'REJECTED',
        rejectionReason: reason,
        managerApprovedBy: ctx.userId,
        managerApprovedAt: now,
      };
    } else if (parsed.data.action === 'MARK_PAID') {
      if (existing.status !== 'APPROVED_FOR_PAYMENT') {
        return NextResponse.json(
          { error: 'Only approved expenses can be marked as paid.' },
          { status: 409 },
        );
      }
      updateData = {
        status: 'REIMBURSED',
        paidBy: ctx.userId,
        paidAt: now,
        paymentMethod: parsed.data.paymentMethod || existing.requestedPaymentMethod || 'CASH',
        paymentReference: (parsed.data.paymentReference || '').trim() || null,
      };
    }

    const updated = await prisma.expenseClaim.update({
      where: { id: existing.id },
      data: updateData,
      include: {
        staff: { select: { firstName: true, lastName: true, email: true } },
      },
    });

    let glPosted = Boolean(updated.accountingJournalEntryId);
    let glNote: string | undefined;
    let finalJournalEntryId: string | null = updated.accountingJournalEntryId ?? null;

    const tenantCtx = {
      userId: ctx.userId,
      organizationId: ctx.organizationId,
      propertyIds: [ctx.propertyId],
      outletIds: [...ctx.outletIds],
      role: ctx.role,
      permissions: [...ctx.permissions],
    } as any;

    if (parsed.data.action === 'APPROVE' && !existing.accountingJournalEntryId) {
      const glRes = await postSpaExpenseApprovalJournal({
        ctx: tenantCtx,
        propertyId: ctx.propertyId,
        expenseId: updated.id,
        claimNumber: updated.claimNumber,
        category: updated.category,
        description: updated.description,
        amount: Number(updated.amount),
      });
      if (glRes.posted && glRes.journalEntryId) {
        finalJournalEntryId = glRes.journalEntryId;
        glPosted = true;
        await prisma.expenseClaim.update({
          where: { id: updated.id },
          data: { accountingJournalEntryId: glRes.journalEntryId },
        });
      } else {
        glNote = glRes.note;
      }
    } else if (parsed.data.action === 'MARK_PAID') {
      const glRes = await postSpaExpensePaymentJournal({
        ctx: tenantCtx,
        propertyId: ctx.propertyId,
        expenseId: updated.id,
        claimNumber: updated.claimNumber,
        category: updated.category,
        description: updated.description,
        amount: Number(updated.amount),
        method: (updated.paymentMethod || existing.requestedPaymentMethod || 'CASH') === 'BANK_TRANSFER' ? 'BANK_TRANSFER' : 'CASH',
        alreadyAccrued: Boolean(existing.accountingJournalEntryId),
        paymentReference: updated.paymentReference,
      });
      if (glRes.posted && glRes.journalEntryId) {
        glPosted = true;
        if (!finalJournalEntryId) {
          finalJournalEntryId = glRes.journalEntryId;
          await prisma.expenseClaim.update({
            where: { id: updated.id },
            data: { accountingJournalEntryId: glRes.journalEntryId },
          });
        }
      } else {
        glNote = glRes.note;
      }
    }

    await prisma.auditLog.create({
      data: {
        organizationId: ctx.organizationId,
        propertyId: ctx.propertyId,
        userId: ctx.userId,
        requestId: `${updated.claimNumber}-${parsed.data.action}-${Date.now()}`,
        action: `SPA_EXPENSE_${parsed.data.action}`,
        resource: 'EXPENSE_CLAIM',
        resourceId: updated.id,
        newValue: {
          previousStatus: existing.status,
          status: updated.status,
          rejectionReason: updated.rejectionReason,
          paymentReference: updated.paymentReference,
          paymentMethod: updated.paymentMethod,
          accountingJournalEntryId: finalJournalEntryId,
          glPosted,
        },
      },
    }).catch(() => {});

    return NextResponse.json({
      glPosted,
      ...(glNote ? { glNote } : {}),
      expense: {
        id: updated.id,
        claimNumber: updated.claimNumber,
        category: updated.category,
        amount: Number(updated.amount),
        currency: updated.currency,
        receiptUrl: updated.receiptUrl,
        description: updated.description,
        status: updated.status,
        requestedPaymentMethod: updated.requestedPaymentMethod,
        paymentMethod: updated.paymentMethod,
        paymentReference: updated.paymentReference,
        rejectionReason: updated.rejectionReason,
        approvedAt: updated.approvedAt?.toISOString() ?? null,
        paidAt: updated.paidAt?.toISOString() ?? null,
        accountingJournalEntryId: finalJournalEntryId,
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
        submittedBy: updated.staff
          ? `${updated.staff.firstName} ${updated.staff.lastName}`.trim() || updated.staff.email
          : 'Staff',
        submittedById: updated.staffId,
        syncStatus: 'SYNCED',
      },
    });
  } catch (error) {
    return handleSpaApiError(error, 'Failed to update Spa expense');
  }
}
