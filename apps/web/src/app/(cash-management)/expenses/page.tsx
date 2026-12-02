import prisma from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { requireOrganizationContext } from '@/lib/organization-access';
import { ExpenseWorkspace } from './expense-workspace';
import { EmployeeReimbursementQueue } from './employee-reimbursement-queue';
import {
  CashHeroHeader,
  CashStatusBadge,
} from '@/components/cash-management/cash-treasury-ui';

export default async function CashExpensesPage() {
  const session = await auth();
  if (!session?.user) redirect('/login');
  const propertyIds = (await requireOrganizationContext(session.user.id)).propertyIds;
  const propertyId = session.user.propertyId;
  if (!propertyId || !propertyIds.includes(propertyId)) redirect('/accountant');

  const [expenses, categories, costCenters, bankAccounts] = await Promise.all([
    prisma.cashExpense.findMany({
      where: { propertyId },
      include: { lineItems: { orderBy: { createdAt: 'asc' } } },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.expenseCategory.findMany({
      where: { propertyId, isActive: true },
      orderBy: { name: 'asc' },
    }),
    prisma.costCenter.findMany({
      where: { propertyId, isActive: true },
      orderBy: { name: 'asc' },
    }),
    prisma.cashAccount.findMany({
      where: { propertyId, type: 'BANK_ACCOUNT', isActive: true },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      select: { id: true, name: true, bankName: true, accountNumber: true, balance: true },
    }),
  ]);

  const userRecord = session.user as { role?: string | null };
  const role = String(userRecord.role || '').toUpperCase();

  const serialized = expenses.map((expense) => ({
    id: expense.id,
    expenseReference: expense.expenseReference,
    status: expense.status,
    amount: Number(expense.amount),
    currency: expense.currency,
    category: expense.category,
    description: expense.description,
    payee: expense.payee,
    receiptUrl: expense.receiptUrl,
    costCenter: expense.costCenter,
    createdAt: expense.createdAt.toISOString(),
    lineItems: expense.lineItems.map((item) => ({
      description: item.description,
      unit: item.unit,
      quantity: Number(item.quantity),
      unitPrice: Number(item.unitPrice),
      total: Number(item.total),
    })),
  }));

  const pendingCount = expenses.filter((e) => e.status === 'PENDING_APPROVAL').length;
  const approvedCount = expenses.filter((e) => e.status === 'APPROVED').length;

  return (
    <div className="min-h-full bg-[#09090B] text-[#F8F6F0]">
      <CashHeroHeader
        eyebrow="Cash Disbursement Control"
        title="Cash Expenses & Reimbursements"
        description="Authorize, audit, and release operational disbursements and staff reimbursements from controlled safe & bank accounts."
        pulseTone={pendingCount > 0 ? 'amber' : 'emerald'}
        statusBadge={
          <CashStatusBadge
            status={pendingCount > 0 ? 'PENDING' : approvedCount > 0 ? 'SUBMITTED' : 'APPROVED'}
            label={
              pendingCount > 0
                ? `${pendingCount} Pending Decision`
                : approvedCount > 0
                ? `${approvedCount} Ready for Release`
                : 'Disbursements Clear'
            }
          />
        }
      />
      <div className="mx-auto max-w-[1520px] space-y-6 px-4 py-6 sm:px-8 sm:py-8">
        <ExpenseWorkspace
          propertyId={propertyId}
          expenses={serialized}
          categories={categories.map((item) => ({
            id: item.id,
            code: item.code,
            name: item.name,
          }))}
          costCenters={costCenters.map((item) => ({
            id: item.id,
            code: item.code,
            name: item.name,
          }))}
          bankAccounts={bankAccounts.map((item) => ({
            id: item.id,
            name: item.name,
            bankName: item.bankName,
            accountNumber: item.accountNumber,
            balance: Number(item.balance),
          }))}
          role={role}
        />
        <EmployeeReimbursementQueue />
      </div>
    </div>
  );
}
