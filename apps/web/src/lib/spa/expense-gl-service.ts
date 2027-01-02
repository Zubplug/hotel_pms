import prisma from '@hotel-pms/db';
import { GeneralLedgerService } from '@/lib/services/general-ledger-service';
import type { TenantContext } from '@/lib/organization-access';

const SPA_OPEX_GL_CODE = '6190';
const SPA_OPEX_PAYABLE_GL_CODE = '2160';
const FALLBACK_CASH_GL_CODE = '1010';
const FALLBACK_BANK_GL_CODE = '1020';

async function ensureGlAccount(
  propertyId: string,
  def: {
    code: string;
    name: string;
    type: 'ASSET' | 'LIABILITY' | 'EXPENSE';
    category: string;
    normalBalance: 'DEBIT' | 'CREDIT';
  },
) {
  return prisma.chartOfAccount.upsert({
    where: { propertyId_code: { propertyId, code: def.code } },
    update: {},
    create: {
      propertyId,
      code: def.code,
      name: def.name,
      type: def.type,
      category: def.category,
      normalBalance: def.normalBalance,
      isActive: true,
    },
    select: { id: true, code: true, name: true },
  });
}

async function resolveExpenseDebitAccount(propertyId: string, category: string) {
  const configured = await prisma.expenseCategory.findFirst({
    where: {
      propertyId,
      isActive: true,
      OR: [{ code: category }, { name: category }],
    },
    select: { debitAccount: true },
  });
  if (configured?.debitAccount) {
    const mapped = await prisma.chartOfAccount.findFirst({
      where: { propertyId, code: configured.debitAccount, type: 'EXPENSE', isActive: true },
      select: { id: true, code: true, name: true },
    });
    if (mapped) return mapped;
  }
  return ensureGlAccount(propertyId, {
    code: SPA_OPEX_GL_CODE,
    name: 'Spa Operating Expenses',
    type: 'EXPENSE',
    category: 'Operating Expenses',
    normalBalance: 'DEBIT',
  });
}

async function resolvePayableAccount(propertyId: string) {
  const existing = await prisma.chartOfAccount.findFirst({
    where: {
      propertyId,
      type: 'LIABILITY',
      isActive: true,
      code: { in: [SPA_OPEX_PAYABLE_GL_CODE, '2150', '2100'] },
    },
    select: { id: true, code: true, name: true },
  });
  if (existing) return existing;
  return ensureGlAccount(propertyId, {
    code: SPA_OPEX_PAYABLE_GL_CODE,
    name: 'Accrued Spa Operating Expenses Payable',
    type: 'LIABILITY',
    category: 'Current Liabilities',
    normalBalance: 'CREDIT',
  });
}

async function resolveCashOrBankAccount(propertyId: string, method: 'CASH' | 'BANK_TRANSFER') {
  const cashAcc = await prisma.cashAccount.findFirst({
    where: {
      propertyId,
      isActive: true,
      glAccountId: { not: null },
      type: method === 'CASH' ? { in: ['SAFE', 'PETTY_CASH', 'CASH_DRAWER'] as any } : 'BANK_ACCOUNT',
    },
    select: { glAccountId: true, name: true },
    orderBy: { createdAt: 'asc' },
  });
  if (cashAcc?.glAccountId) {
    const gl = await prisma.chartOfAccount.findFirst({
      where: { id: cashAcc.glAccountId, isActive: true },
      select: { id: true, code: true, name: true },
    });
    if (gl) return gl;
  }

  const targetCode = method === 'CASH' ? FALLBACK_CASH_GL_CODE : FALLBACK_BANK_GL_CODE;
  const existing = await prisma.chartOfAccount.findFirst({
    where: { propertyId, type: 'ASSET', isActive: true, code: targetCode },
    select: { id: true, code: true, name: true },
  });
  if (existing) return existing;

  return ensureGlAccount(propertyId, {
    code: targetCode,
    name: method === 'CASH' ? 'Cash on Hand' : 'Bank Operating Account',
    type: 'ASSET',
    category: 'Current Assets',
    normalBalance: 'DEBIT',
  });
}

/**
 * Posts a balanced accrual Journal Entry when a Spa operating expense is APPROVED:
 *   Dr Expense GL (configured category or 6190) / Cr Accrued Operating Expenses Payable (2160)
 */
export async function postSpaExpenseApprovalJournal(params: {
  ctx: TenantContext;
  propertyId: string;
  expenseId: string;
  claimNumber: string;
  category: string;
  description: string;
  amount: number;
}): Promise<{ posted: boolean; journalEntryId?: string; note?: string }> {
  const amount = Math.round(Number(params.amount) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0) {
    return { posted: false, note: 'Invalid amount for GL posting' };
  }

  try {
    const [expenseAcc, payableAcc] = await Promise.all([
      resolveExpenseDebitAccount(params.propertyId, params.category),
      resolvePayableAccount(params.propertyId),
    ]);

    const journal = await GeneralLedgerService.postJournal(params.ctx, {
      propertyId: params.propertyId,
      entryDate: new Date(),
      reference: `${params.claimNumber}-ACC`,
      description: `Spa Operating Expense Approval (${params.claimNumber} • ${params.category})`,
      sourceModule: 'AUTO_EXPENSE',
      lines: [
        {
          accountId: expenseAcc.id,
          debit: amount,
          credit: 0,
          description: params.description.slice(0, 200),
          sourceType: 'SPA_EXPENSE',
          sourceId: params.expenseId,
        },
        {
          accountId: payableAcc.id,
          debit: 0,
          credit: amount,
          description: `Accrued payable for ${params.claimNumber}`,
          sourceType: 'SPA_EXPENSE',
          sourceId: params.expenseId,
        },
      ],
    });

    return { posted: true, journalEntryId: journal.id };
  } catch (err) {
    return {
      posted: false,
      note: err instanceof Error ? err.message : 'Unable to post approval GL entry',
    };
  }
}

/**
 * Posts a balanced settlement Journal Entry when an approved Spa operating expense is MARK_PAID:
 *   - If already accrued on approval: Dr Accrued Payable (2160) / Cr Cash or Bank GL
 *   - Otherwise (legacy/unposted):    Dr Expense GL (6190)     / Cr Cash or Bank GL
 */
export async function postSpaExpensePaymentJournal(params: {
  ctx: TenantContext;
  propertyId: string;
  expenseId: string;
  claimNumber: string;
  category: string;
  description: string;
  amount: number;
  method: 'CASH' | 'BANK_TRANSFER';
  alreadyAccrued: boolean;
  paymentReference?: string | null;
}): Promise<{ posted: boolean; journalEntryId?: string; note?: string }> {
  const amount = Math.round(Number(params.amount) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0) {
    return { posted: false, note: 'Invalid amount for GL posting' };
  }

  try {
    const [debitAcc, creditAcc] = await Promise.all([
      params.alreadyAccrued
        ? resolvePayableAccount(params.propertyId)
        : resolveExpenseDebitAccount(params.propertyId, params.category),
      resolveCashOrBankAccount(params.propertyId, params.method),
    ]);

    const refSuffix = params.paymentReference ? ` • ${params.paymentReference}` : '';
    const journal = await GeneralLedgerService.postJournal(params.ctx, {
      propertyId: params.propertyId,
      entryDate: new Date(),
      reference: `${params.claimNumber}-PAY`,
      description: `Spa Operating Expense Payment (${params.claimNumber} • ${params.method}${refSuffix})`,
      sourceModule: 'AUTO_EXPENSE',
      lines: [
        {
          accountId: debitAcc.id,
          debit: amount,
          credit: 0,
          description: params.alreadyAccrued
            ? `Settle accrued payable for ${params.claimNumber}`
            : params.description.slice(0, 200),
          sourceType: 'SPA_EXPENSE',
          sourceId: params.expenseId,
        },
        {
          accountId: creditAcc.id,
          debit: 0,
          credit: amount,
          description: `${params.method} payment for ${params.claimNumber}`,
          sourceType: 'SPA_EXPENSE',
          sourceId: params.expenseId,
        },
      ],
    });

    return { posted: true, journalEntryId: journal.id };
  } catch (err) {
    return {
      posted: false,
      note: err instanceof Error ? err.message : 'Unable to post payment GL entry',
    };
  }
}
