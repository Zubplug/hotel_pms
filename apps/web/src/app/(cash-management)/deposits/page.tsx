import prisma from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { requireOrganizationContext } from '@/lib/organization-access';
import { SubmitAvailableCashButton } from './submit-available-cash-button';
import { ensureCashierControlAccounts } from '@/lib/services/cash-account-service';
import {
  DepositsRegisterClient,
  type DepositRowItem,
} from './deposits-register-client';
import {
  CashHeroHeader,
  CashMetricTile,
  CashPanel,
  CashStatusBadge,
  formatTreasuryMoney,
} from '@/components/cash-management/cash-treasury-ui';
import {
  Activity,
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Clock3,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';

export default async function DepositsPage() {
  const actor = await auth();
  if (!actor?.user) redirect('/login');

  const ctx = await requireOrganizationContext(actor.user.id);
  const allowedProperties = ctx.propertyIds;
  const deposits = await prisma.bankDeposit.findMany({
    where: { propertyId: { in: [...allowedProperties] } },
    orderBy: { createdAt: 'desc' },
    include: {
      property: { select: { name: true } },
      allocations: {
        include: {
          posSession: { select: { controlStatus: true } },
          frontdeskSession: { select: { status: true } },
        },
      },
    },
  });
  const controlAccounts = await Promise.all(
    allowedProperties.map((propertyId) => ensureCashierControlAccounts(ctx, propertyId))
  );

  const selectedControlAccounts = allowedProperties.length === 1 ? controlAccounts[0] : [];
  const generalCashierSafe = selectedControlAccounts?.find((account) => account.type === 'SAFE');
  const cashInTransit = selectedControlAccounts?.find(
    (account) => account.type === 'CASH_IN_TRANSIT'
  );
  const availableCash =
    Number(generalCashierSafe?.balance || 0) + Number(cashInTransit?.balance || 0);
  const pendingDeposits = deposits.filter((deposit) => deposit.status === 'PENDING_HANDOVER');
  const deposited = deposits.filter((deposit) => deposit.status === 'DEPOSITED');
  const reconciled = deposits.filter((deposit) => deposit.status === 'RECONCILED');
  const exceptions = deposits.filter((deposit) => deposit.status === 'EXCEPTION');
  const openDepositStatuses = [
    'PENDING_HANDOVER',
    'HANDED_OVER',
    'UNDER_RECONCILIATION',
    'EXCEPTION',
  ];
  const pipelineAmount = deposits
    .filter((deposit) => openDepositStatuses.includes(deposit.status))
    .reduce((sum, deposit) => sum + Number(deposit.expectedAmount || 0), 0);
  const reconciledAmount = reconciled.reduce(
    (sum, deposit) => sum + Number(deposit.expectedAmount || 0),
    0
  );
  const exceptionAmount = exceptions.reduce(
    (sum, deposit) => sum + Number(deposit.difference || 0),
    0
  );

  const trendStart = new Date();
  trendStart.setDate(trendStart.getDate() - 6);
  const depositTrend = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(trendStart);
    date.setDate(trendStart.getDate() + index);
    const key = date.toISOString().slice(0, 10);
    const dayDeposits = deposits.filter(
      (deposit) => new Date(deposit.createdAt).toISOString().slice(0, 10) === key
    );
    return {
      date,
      count: dayDeposits.length,
      amount: dayDeposits.reduce((sum, deposit) => sum + Number(deposit.expectedAmount || 0), 0),
    };
  });
  const depositTrendMax = Math.max(...depositTrend.map((day) => day.amount), 1);

  const registerRows: DepositRowItem[] = deposits.map((d) => ({
    id: d.id,
    depositReference: d.depositReference,
    propertyId: d.propertyId,
    propertyName: d.property.name,
    bankName: d.bankName,
    bankAccount: d.bankAccount,
    expectedAmount: Number(d.expectedAmount || 0),
    difference: d.difference !== null ? Number(d.difference) : null,
    status: d.status,
    allocationCount: d.allocations.length,
    createdAt: new Date(d.createdAt).toISOString(),
  }));

  return (
    <div className="min-h-full bg-[#09090B] text-[#F8F6F0]">
      <CashHeroHeader
        eyebrow="Banking Control"
        title="Bank Deposits"
        description="Move received cash from custody into verified bank accounts with full slip evidence and variance reconciliation."
        pulseTone={exceptions.length > 0 ? 'rose' : pendingDeposits.length > 0 ? 'amber' : 'emerald'}
        statusBadge={
          <CashStatusBadge
            status={exceptions.length > 0 ? 'EXCEPTION' : pendingDeposits.length > 0 ? 'PENDING' : 'RECONCILED'}
            label={
              exceptions.length > 0
                ? `${exceptions.length} Exception${exceptions.length === 1 ? '' : 's'}`
                : pendingDeposits.length > 0
                ? `${pendingDeposits.length} Awaiting Bank`
                : 'Pipeline Clear'
            }
          />
        }
        actions={
          <div className="flex flex-wrap items-center gap-3">
            {allowedProperties.length === 1 &&
              pendingDeposits.length === 0 &&
              availableCash > 0 && (
                <SubmitAvailableCashButton
                  propertyId={allowedProperties[0]}
                  availableAmount={availableCash}
                />
              )}
          </div>
        }
      />

      <div className="mx-auto max-w-[1520px] space-y-6 px-4 py-6 sm:px-8 sm:py-8">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <CashMetricTile
            label="Open Bank Pipeline"
            value={formatTreasuryMoney(pipelineAmount)}
            helper={`${pendingDeposits.length} batch${pendingDeposits.length === 1 ? '' : 'es'} awaiting submission`}
            icon={<Banknote className="h-5 w-5" />}
            tone="amber"
          />
          <CashMetricTile
            label="Reconciled Value"
            value={formatTreasuryMoney(reconciledAmount)}
            helper={`${reconciled.length} verified deposit${reconciled.length === 1 ? '' : 's'}`}
            icon={<CheckCircle2 className="h-5 w-5" />}
            tone="emerald"
          />
          <CashMetricTile
            label="Deposited"
            value={deposited.length}
            helper="Awaiting bank statement credit"
            icon={<Clock3 className="h-5 w-5" />}
            tone="cyan"
          />
          <CashMetricTile
            label="Exceptions"
            value={exceptions.length}
            helper={
              exceptionAmount
                ? `${formatTreasuryMoney(Math.abs(exceptionAmount))} net difference`
                : 'Zero variance exceptions'
            }
            icon={<AlertTriangle className="h-5 w-5" />}
            tone={exceptions.length ? 'rose' : 'slate'}
          />
        </div>

        <div className="grid gap-5 xl:grid-cols-[1.15fr_0.85fr]">
          <CashPanel
            eyebrow="Deposit Lifecycle"
            title="Seven-Day Bank Pipeline"
            subtitle="Expected cash entering banking batches over the trailing 7 days."
            icon={<Activity className="h-4 w-4" />}
            tone="emerald"
            action={<TrendingUp className="h-4 w-4 text-emerald-300" />}
            bodyClassName="p-5 sm:p-6"
          >
            <div className="flex h-36 items-end gap-2.5 sm:gap-4">
              {depositTrend.map((day) => {
                const height = day.amount
                  ? Math.max((day.amount / depositTrendMax) * 100, 10)
                  : 4;
                return (
                  <div
                    key={day.date.toISOString()}
                    className="group flex h-full flex-1 flex-col items-center justify-end gap-2"
                  >
                    <div className="relative flex h-full w-full items-end justify-center">
                      <span className="pointer-events-none absolute bottom-full z-10 mb-2 hidden whitespace-nowrap rounded-lg border border-white/10 bg-[#0D0E12] px-2.5 py-1 text-[10px] font-semibold text-[#F8F6F0] shadow-xl tabular-nums group-hover:block">
                        {formatTreasuryMoney(day.amount, 'NGN', 0)} · {day.count}
                      </span>
                      <div
                        className="w-full max-w-12 rounded-t-lg bg-gradient-to-t from-emerald-500/80 to-cyan-300/75 transition-all group-hover:from-emerald-400 group-hover:to-cyan-200"
                        style={{ height: `${height}%` }}
                      />
                    </div>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      {day.date.toLocaleDateString('en-GB', { weekday: 'short' }).slice(0, 3)}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="mt-5 grid grid-cols-3 gap-3">
              <div className="rounded-xl border border-amber-400/20 bg-amber-500/[0.08] p-3">
                <p className="text-[11px] font-semibold text-amber-300">Awaiting Submission</p>
                <p className="mt-1 text-xl font-black text-white tabular-nums">
                  {pendingDeposits.length}
                </p>
              </div>
              <div className="rounded-xl border border-cyan-400/20 bg-cyan-500/[0.08] p-3">
                <p className="text-[11px] font-semibold text-cyan-300">Deposited</p>
                <p className="mt-1 text-xl font-black text-white tabular-nums">{deposited.length}</p>
              </div>
              <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/[0.08] p-3">
                <p className="text-[11px] font-semibold text-emerald-300">Reconciled</p>
                <p className="mt-1 text-xl font-black text-white tabular-nums">
                  {reconciled.length}
                </p>
              </div>
            </div>
          </CashPanel>

          <CashPanel
            eyebrow="Banking Posture"
            title="Treasury Custody & Controls"
            subtitle="Live safe balances and reconciliation exception status."
            icon={<ShieldCheck className="h-4 w-4" />}
            tone="indigo"
            bodyClassName="p-5 sm:p-6 space-y-3"
          >
            {allowedProperties.length === 1 && generalCashierSafe && cashInTransit ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-[#E5C17B]/25 bg-[#E5C17B]/[0.07] p-4">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#E5C17B]">
                    General Cashier Safe
                  </p>
                  <p className="mt-1.5 text-lg font-black text-white tabular-nums">
                    {formatTreasuryMoney(generalCashierSafe.balance)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    Received handovers
                  </p>
                </div>
                <div className="rounded-xl border border-amber-400/20 bg-amber-500/[0.08] p-4">
                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-amber-300">
                    Cash in Transit
                  </p>
                  <p className="mt-1.5 text-lg font-black text-white tabular-nums">
                    {formatTreasuryMoney(cashInTransit.balance)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    Staged for banking
                  </p>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-3 text-xs text-slate-400">
                Multi-property scope active. Deposits are automatically prepared after handover confirmation.
              </div>
            )}

            <div className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-3.5">
              <div>
                <p className="text-xs font-semibold text-white">Exception Queue</p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  Variances remain pinned until explained
                </p>
              </div>
              <span
                className={
                  exceptions.length
                    ? 'text-xs font-bold text-rose-300'
                    : 'text-xs font-bold text-emerald-300'
                }
              >
                {exceptions.length
                  ? `${exceptions.length} action${exceptions.length === 1 ? '' : 's'} needed`
                  : 'All Clear'}
              </span>
            </div>

            {allowedProperties.length === 1 && availableCash <= 0 && (
              <p className="text-xs text-slate-500">
                No unbatched cash is currently awaiting direct submission.
              </p>
            )}
          </CashPanel>
        </div>

        <DepositsRegisterClient deposits={registerRows} />
      </div>
    </div>
  );
}
