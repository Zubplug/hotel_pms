import { randomUUID } from 'crypto';
import { prisma, AccountType, JournalEntryStatus, Prisma } from '@hotel-pms/db';
import { TenantContext } from '../organization-access';
import { AccountingPeriodService } from './accounting-period-service';

const isUuid = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

export class GeneralLedgerService {
  static async listAccounts(ctx: TenantContext, propertyId: string) {
    if (!ctx.propertyIds.includes(propertyId)) throw new Error('Unauthorized');
    return prisma.chartOfAccount.findMany({
      where: { propertyId },
      orderBy: { code: 'asc' }
    });
  }

  static async createAccount(
    ctx: TenantContext,
    input: { propertyId: string; code: string; name: string; type: AccountType; category: string; normalBalance: 'DEBIT' | 'CREDIT'; description?: string; parentAccountId?: string; isActive?: boolean }
  ) {
    if (!ctx.propertyIds.includes(input.propertyId)) throw new Error('Unauthorized');
    if (!input.code.trim() || !input.name.trim() || !input.category.trim()) throw new Error('Account code, name, and category are required');
    if (!['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'].includes(input.type)) throw new Error('Invalid account type');
    if (!['DEBIT', 'CREDIT'].includes(input.normalBalance)) throw new Error('Invalid normal balance');

    const existing = await prisma.chartOfAccount.findUnique({
      where: { propertyId_code: { propertyId: input.propertyId, code: input.code } }
    });

    if (existing) {
      throw new Error(`Account code ${input.code} already exists for this property`);
    }

    return prisma.chartOfAccount.create({
      data: {
        ...input,
        isActive: input.isActive ?? true
      }
    });
  }

  static async listJournals(ctx: TenantContext, propertyId: string, filters?: { status?: JournalEntryStatus; periodId?: string }) {
    if (!ctx.propertyIds.includes(propertyId)) throw new Error('Unauthorized');
    
    const where: Prisma.JournalEntryWhereInput = {
      propertyId,
      ...(filters?.status && { status: filters.status }),
      ...(filters?.status === 'POSTED' && { isReversed: false }),
      ...(filters?.periodId && { periodId: filters.periodId })
    };

    return prisma.journalEntry.findMany({
      where,
      include: { lines: { include: { account: true } } },
      orderBy: { entryDate: 'desc' }
    });
  }

  static async postJournal(
    ctx: TenantContext,
    input: {
      propertyId: string;
      entryDate: Date;
      description: string;
      reference?: string;
      sourceModule: string; // 'MANUAL', 'PAYROLL', 'AP', 'AR', etc.
      lines: Array<{
        accountId: string;
        debit: number;
        credit: number;
        description?: string;
        reference?: string;
        sourceType?: string;
        sourceId?: string;
        departmentId?: string;
        outletId?: string;
      }>;
    },
    parentTx?: any
  ) {
    if (!ctx.propertyIds.includes(input.propertyId)) throw new Error('Unauthorized');

    // 1. Validation
    await AccountingPeriodService.validatePeriodOpen(input.propertyId, input.entryDate);

    let totalDebit = 0;
    let totalCredit = 0;

    for (const line of input.lines) {
      if (line.debit < 0 || line.credit < 0) throw new Error('Debit and Credit must be positive numbers');
      if (line.debit > 0 && line.credit > 0) throw new Error('A line cannot have both debit and credit values');
      totalDebit += line.debit;
      totalCredit += line.credit;
    }

    if (Math.abs(totalDebit - totalCredit) > 0.01) {
      throw new Error(`Journal entry unbalanced. Debits: ${totalDebit}, Credits: ${totalCredit}`);
    }

    // 2. Fetch or auto-open the OPEN period covering entryDate (never reopens CLOSED/CLOSING).
    const period = await AccountingPeriodService.ensureOpenForDate(
      input.propertyId,
      input.entryDate,
      { organizationId: ctx.organizationId, userId: ctx.userId },
      parentTx,
    );

    const operation = async (tx: any) => {
      const entry = await tx.journalEntry.create({
        data: {
          propertyId: input.propertyId,
          periodId: period.id,
          entryNumber: `JE-${Date.now()}-${randomUUID().substring(0, 4)}`,
          entryDate: input.entryDate,
          description: input.description,
          reference: input.reference,
          source: input.sourceModule,
          status: 'POSTED',
          totalDebit,
          totalCredit,
          postedBy: ctx.userId,
          createdBy: ctx.userId,
          lines: {
            create: input.lines.map(line => ({
              accountId: line.accountId,
              debit: line.debit,
              credit: line.credit,
              description: line.description,
              reference: line.reference,
              sourceType: line.sourceType,
              // JournalLine.sourceId is a UUID column. Offline idempotency
              // keys and composite operation references are intentionally
              // not UUIDs; keep those in the journal/reference metadata but
              // do not send them to PostgreSQL as UUID values.
              sourceId: isUuid(line.sourceId) ? line.sourceId : undefined,
              departmentId: isUuid(line.departmentId) ? line.departmentId : undefined,
              outletId: isUuid(line.outletId) ? line.outletId : undefined,
            }))
          }
        },
        include: { lines: true }
      });

      // Update Account Balances
      for (const line of input.lines) {
        const account = await tx.chartOfAccount.findUnique({ where: { id: line.accountId } });
        if (!account) throw new Error(`Account ${line.accountId} not found`);

        let balanceChange = 0;
        // Normal balances: ASSET/EXPENSE are debit normal, LIABILITY/EQUITY/REVENUE are credit normal
        if (['ASSET', 'EXPENSE'].includes(account.type)) {
          balanceChange = line.debit - line.credit;
        } else {
          balanceChange = line.credit - line.debit;
        }

        await tx.chartOfAccount.update({
          where: { id: account.id },
          data: {} // currentBalance was removed, balances are calculated on the fly or via materialised views
        });
      }

      await tx.auditLog.create({
        data: {
          organizationId: ctx.organizationId,
          propertyId: input.propertyId,
          userId: ctx.userId,
          action: 'JOURNAL_ENTRY_POSTED',
          resource: 'JournalEntry',
          resourceId: entry.id,

          requestId: randomUUID(),
          newValue: { description: input.description, amount: totalDebit }
        }
      });

      return entry;
    };

    return parentTx ? operation(parentTx) : prisma.$transaction(operation);
  }

  static async reverseJournal(ctx: TenantContext, entryId: string, reversalDate: Date, reason: string, parentTx?: any) {
    const db = parentTx || prisma;
    const original = await db.journalEntry.findUnique({
      where: { id: entryId },
      include: { lines: true }
    });

    if (!original) throw new Error('Journal Entry not found');
    if (!ctx.propertyIds.includes(original.propertyId)) throw new Error('Unauthorized');
    if (original.status !== 'POSTED') throw new Error(`Cannot reverse entry with status ${original.status}`);

    // Create the reversing entry lines
    const reversalLines = original.lines.map((line: any) => ({
      accountId: line.accountId,
      debit: Number(line.credit), // Flip credit to debit
      credit: Number(line.debit), // Flip debit to credit
      description: `Reversal of ${original.reference || entryId}: ${line.description || ''}`,
    }));

    const operation = async (tx: any) => {
      // 1. Mark original as reversed
      const marked = await tx.journalEntry.updateMany({
        where: { id: entryId, status: 'POSTED' },
        data: { status: 'REVERSED', reference: `${original.reference || ''} [REVERSED]` }
      });
      if (marked.count !== 1) throw new Error('Journal entry was already reversed or changed');

      // 2. Post reversal entry
      const reversalEntry = await GeneralLedgerService.postJournal(ctx, {
        propertyId: original.propertyId,
        entryDate: reversalDate,
        description: `REVERSAL: ${reason}`,
        reference: `REV-${original.id.substring(0, 8)}`,
        sourceModule: 'MANUAL_REVERSAL',
        lines: reversalLines
      }, tx);

      await tx.auditLog.create({
        data: {
          organizationId: ctx.organizationId,
          propertyId: original.propertyId,
          userId: ctx.userId,
          action: 'JOURNAL_ENTRY_REVERSED',
          resource: 'JournalEntry',
          resourceId: original.id,

          requestId: randomUUID(),
          newValue: { reason, reversalEntryId: reversalEntry.id }
        }
      });

      return reversalEntry;
    };

    return parentTx ? operation(parentTx) : prisma.$transaction(operation);
  }
}
