import { randomUUID } from 'crypto';
import { prisma, AccountingPeriodStatus } from '@hotel-pms/db';
import { TenantContext } from '../organization-access';
import { FixedAssetService } from './fixed-asset-service';

export class AccountingPeriodService {
  static async list(ctx: TenantContext, propertyId: string) {
    if (!ctx.propertyIds.includes(propertyId)) throw new Error('Unauthorized');
    return prisma.accountingPeriod.findMany({
      where: { propertyId },
      orderBy: { periodStart: 'desc' }
    });
  }

  static async getActive(propertyId: string) {
    return prisma.accountingPeriod.findFirst({
      where: { propertyId, status: 'OPEN' },
      orderBy: { periodStart: 'desc' }
    });
  }

  static async validatePeriodOpen(propertyId: string, date: Date) {
    const period = await prisma.accountingPeriod.findFirst({
      where: {
        propertyId,
        periodStart: { lte: date },
        periodEnd: { gte: date },
        status: { in: ['CLOSING', 'CLOSED'] }
      }
    });

    if (period) {
      throw new Error(`The accounting period for ${date.toISOString().split('T')[0]} is CLOSED.`);
    }
  }

  /**
   * Returns an OPEN accounting period covering `date`. If the date falls in a
   * `CLOSING` or `CLOSED` period, throws — closed periods are never reopened
   * automatically. If no period exists yet for the property/month, opens the
   * calendar-month period automatically with an audit trail.
   */
  static async ensureOpenForDate(
    propertyId: string,
    date: Date,
    options?: { organizationId?: string; userId?: string | null },
    tx?: any,
  ) {
    const db = tx || prisma;
    const validDate = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
    const year = validDate.getUTCFullYear();
    const month = validDate.getUTCMonth();
    const dateOnly = new Date(Date.UTC(year, month, validDate.getUTCDate()));

    // 1. Refuse to post into a CLOSING or CLOSED period (audit control).
    const closed = await db.accountingPeriod.findFirst({
      where: {
        propertyId,
        periodStart: { lte: dateOnly },
        periodEnd: { gte: dateOnly },
        status: { in: ['CLOSING', 'CLOSED'] },
      },
    });
    if (closed) {
      throw new Error(`The accounting period for ${dateOnly.toISOString().split('T')[0]} is ${closed.status}.`);
    }

    // 2. Reuse an existing OPEN period covering this date.
    const coveringOpen = await db.accountingPeriod.findFirst({
      where: {
        propertyId,
        periodStart: { lte: dateOnly },
        periodEnd: { gte: dateOnly },
        status: 'OPEN',
      },
      orderBy: { periodStart: 'desc' },
    });
    if (coveringOpen) return coveringOpen;

    // 3. Auto-open the calendar month period (idempotent via unique [propertyId, periodStart]).
    const periodStart = new Date(Date.UTC(year, month, 1));
    const periodEnd = new Date(Date.UTC(year, month + 1, 0));
    const monthLabel = periodStart.toLocaleString('en-US', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });

    const existingSameStart = await db.accountingPeriod.findUnique({
      where: { propertyId_periodStart: { propertyId, periodStart } },
    });
    if (existingSameStart) {
      if (existingSameStart.status !== 'OPEN') {
        throw new Error(`The accounting period "${existingSameStart.name}" is ${existingSameStart.status}.`);
      }
      return existingSameStart;
    }

    const safeUserId =
      options?.userId &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(options.userId)
        ? options.userId
        : null;

    try {
      const created = await db.accountingPeriod.create({
        data: {
          propertyId,
          name: monthLabel,
          periodStart,
          periodEnd,
          status: 'OPEN',
          openedBy: safeUserId,
          notes: 'Automatically opened on first posting',
        },
      });

      if (options?.organizationId && safeUserId) {
        await db.auditLog.create({
          data: {
            organizationId: options.organizationId,
            propertyId,
            userId: safeUserId,
            action: 'ACCOUNTING_PERIOD_AUTO_OPENED',
            resource: 'AccountingPeriod',
            resourceId: created.id,
            requestId: randomUUID(),
            newValue: {
              name: monthLabel,
              periodStart: periodStart.toISOString().split('T')[0],
              periodEnd: periodEnd.toISOString().split('T')[0],
            },
          },
        });
      }

      return created;
    } catch (err: any) {
      // Handle concurrent first-posting race on @@unique([propertyId, periodStart]).
      if (err?.code === 'P2002') {
        const raced = await db.accountingPeriod.findUnique({
          where: { propertyId_periodStart: { propertyId, periodStart } },
        });
        if (raced && raced.status === 'OPEN') return raced;
      }
      throw err;
    }
  }

  static async create(ctx: TenantContext, input: { propertyId: string; name: string; periodStart: Date; periodEnd: Date; notes?: string }) {
    if (!ctx.propertyIds.includes(input.propertyId)) throw new Error('Unauthorized');
    if (!input.name.trim()) throw new Error('Period name is required');
    if (!(input.periodStart instanceof Date) || Number.isNaN(input.periodStart.getTime()) || !(input.periodEnd instanceof Date) || Number.isNaN(input.periodEnd.getTime())) throw new Error('Period dates are invalid');
    if (input.periodStart > input.periodEnd) throw new Error('Period start must be before its end');

    // Check for overlapping periods
    const overlap = await prisma.accountingPeriod.findFirst({
      where: {
        propertyId: input.propertyId,
        OR: [
          { periodStart: { lte: input.periodEnd }, periodEnd: { gte: input.periodStart } }
        ]
      }
    });

    if (overlap) {
      throw new Error(`Period overlaps with existing period ${overlap.name}`);
    }

    return prisma.$transaction(async (tx) => {
      const period = await tx.accountingPeriod.create({
        data: {
          ...input,
          status: 'OPEN',
          openedBy: ctx.userId
        }
      });

      await tx.auditLog.create({
        data: {
          organizationId: ctx.organizationId,
          propertyId: input.propertyId,
          userId: ctx.userId,
          action: 'ACCOUNTING_PERIOD_OPENED',
          resource: 'AccountingPeriod',
          resourceId: period.id,

          requestId: randomUUID(),
          newValue: { name: input.name }
        }
      });

      return period;
    });
  }

  static async close(ctx: TenantContext, periodId: string) {
    const period = await prisma.accountingPeriod.findUnique({ where: { id: periodId } });
    if (!period) throw new Error('Period not found');
    if (!ctx.propertyIds.includes(period.propertyId)) throw new Error('Unauthorized');

    if (period.status !== 'OPEN') {
      throw new Error(`Cannot close period with status ${period.status}`);
    }

    return prisma.$transaction(async (tx) => {
      // 1. Mark as CLOSING to prevent new entries
      await tx.accountingPeriod.update({
        where: { id: periodId },
        data: { status: 'CLOSING' }
      });

      // 2. Run depreciation
      await FixedAssetService.runDepreciationForPeriod(ctx, tx, period.propertyId, period.id, period.periodEnd);

      // 3. Close period
      const closed = await tx.accountingPeriod.update({
        where: { id: periodId },
        data: {
          status: 'CLOSED',
          closedBy: ctx.userId,
          closedAt: new Date()
        }
      });

      // 4. Audit Log
      await tx.auditLog.create({
        data: {
          organizationId: ctx.organizationId,
          propertyId: period.propertyId,
          userId: ctx.userId,
          action: 'ACCOUNTING_PERIOD_CLOSED',
          resource: 'AccountingPeriod',
          resourceId: period.id,

          requestId: randomUUID(),
          newValue: { name: period.name }
        }
      });

      return closed;
    });
  }
}
