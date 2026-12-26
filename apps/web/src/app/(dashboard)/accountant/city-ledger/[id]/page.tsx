import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import prisma from '@hotel-pms/db';
import { requireOrganizationContext } from '@/lib/organization-access';
import { CityLedgerDetailClient } from './client';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function CityLedgerDetailPage(props: { params: Promise<{ id: string }>; allowNightAudit?: boolean }) {
  const params = await props.params;
  const light = Boolean(props.allowNightAudit);
  const workspaceBasePath = props.allowNightAudit ? '/night-audit/city-ledger' : '/accountant/city-ledger';
  const session = await auth();
  if (!session?.user) redirect('/login');
  if (session.user.role === 'NIGHT_AUDITOR' && !props.allowNightAudit) redirect(`/night-audit/city-ledger/${params.id}`);

  const ctx = await requireOrganizationContext(session.user.id);
  const asAtDate = new Date();

  const account = await prisma.cityLedgerAccount.findUnique({
    where: { id: params.id },
    include: {
      CorporateAccount: true,
      invoices: {
        where: {
          issueDate: { lte: asAtDate },
          status: { in: ['OPEN', 'PARTIALLY_PAID'] },
        },
        orderBy: { dueDate: 'asc' }
      },
      entries: {
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: { allocations: { select: { amount: true } } },
      }
    }
  });

  if (!account || !ctx.propertyIds.includes(account.propertyId)) {
    redirect(workspaceBasePath);
  }

  const paymentReferences = account.entries.filter(entry => entry.type === 'PAYMENT' && entry.reference).map(entry => entry.reference as string);
  const paymentAudit = paymentReferences.length ? await prisma.payment.findMany({
    where: { propertyId: account.propertyId, collectionSource: 'RECEIVABLES', reference: { in: paymentReferences } },
    select: { reference: true, receiptNumber: true, receivedBy: true, createdAt: true, frontdeskSession: { select: { shiftReference: true, staff: { select: { firstName: true, lastName: true } } } } },
  }) : [];
  const auditByReference = new Map(paymentAudit.flatMap(payment => [payment.reference, payment.receiptNumber].filter(Boolean).map(reference => [reference as string, { settledBy: payment.frontdeskSession?.staff ? `${payment.frontdeskSession.staff.firstName} ${payment.frontdeskSession.staff.lastName}`.trim() : payment.receivedBy, shiftReference: payment.frontdeskSession?.shiftReference || null, settledAt: payment.createdAt }] as const)));
  const auditedEntries = account.entries.map(entry => ({ ...entry, audit: entry.type === 'PAYMENT' && entry.reference ? auditByReference.get(entry.reference) || null : null }));

  // Calculate some summaries
  const totalOutstanding = account.invoices.reduce((sum, inv) => sum + Number(inv.outstandingAmount), 0);
  const asAt = asAtDate.getTime();

  let trueBalance = Number(account.balance);
  if (account.type === 'REFUND_PAYABLE') {
    const allRefundEntries = await prisma.cityLedgerEntry.findMany({
      where: { accountId: account.id, type: 'REFUND_OWED', status: 'OPEN' },
      include: { allocations: { select: { amount: true } } }
    });
    trueBalance = -allRefundEntries.reduce((sum, entry) => sum + Math.max(0, Number(entry.amount) - entry.allocations.reduce((allocated, allocation) => allocated + Number(allocation.amount), 0)), 0);
  } else {
    const allUnappliedPayments = await prisma.cityLedgerEntry.findMany({
      where: { accountId: account.id, type: 'PAYMENT', status: { not: 'REVERSED' } },
      include: { allocations: { select: { amount: true } } }
    });
    const unappliedAdvance = allUnappliedPayments.reduce((sum, entry) => sum + Math.max(0, Number(entry.amount) - entry.allocations.reduce((allocated, allocation) => allocated + Number(allocation.amount), 0)), 0);
    trueBalance = Math.max(0, trueBalance) - unappliedAdvance;
  }

  account.balance = trueBalance as any;

  return (
    <div className={light ? 'min-h-screen bg-[#f6f7f9] p-6 text-slate-900 md:p-8' : 'min-h-screen bg-slate-950 p-6 text-slate-50 md:p-8'}>
      <div className="mx-auto max-w-7xl">
        <CityLedgerDetailClient
          account={account as any}
          openInvoices={account.invoices as any}
          recentEntries={auditedEntries as any}
          totalOutstanding={totalOutstanding}
          asAt={asAt}
          workspaceBasePath={workspaceBasePath}
          light={light}
        />
      </div>
    </div>
  );
}
