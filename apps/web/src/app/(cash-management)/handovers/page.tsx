import prisma from '@hotel-pms/db';
import { auth } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { requireOrganizationContext } from '@/lib/organization-access';
import { CreateHandoverButton } from './create-handover-button';
import { HandoversRegisterClient, type HandoverRowItem } from './handovers-register-client';
import {
  CashHeroHeader,
  CashMetricTile,
  CashPanel,
  CashStatusBadge,
  formatTreasuryMoney,
} from '@/components/cash-management/cash-treasury-ui';
import {
  Activity,
  Banknote,
  CheckCircle2,
  Clock3,
  ShieldCheck,
  TrendingUp,
  WalletCards,
} from 'lucide-react';

export default async function HandoversPage() {
  const actor = await auth();
  if (!actor?.user) redirect('/login');

  const allowedProperties = (await requireOrganizationContext(actor.user.id)).propertyIds;
  const [handovers, approvedPos, approvedFrontdesk] = await Promise.all([
    prisma.cashHandover.findMany({
      where: { propertyId: { in: [...allowedProperties] } },
      orderBy: { handedOverAt: 'desc' },
      include: {
        handedOverBy: { select: { firstName: true, lastName: true } },
        receivedBy: { select: { firstName: true, lastName: true } },
        property: { select: { name: true } },
        posSessions: { select: { id: true, controlStatus: true, actualCash: true } },
        frontdeskSessions: { select: { id: true, status: true, declaredCash: true } },
      },
    }),
    prisma.posSession.findMany({
      where: {
        propertyId: { in: [...allowedProperties] },
        controlStatus: { in: ['APPROVED', 'APPROVED_WITH_VARIANCE'] },
        cashHandoverId: null,
      },
      select: { id: true, propertyId: true },
    }),
    prisma.frontdeskSession.findMany({
      where: {
        propertyId: { in: [...allowedProperties] },
        controlStatus: { in: ['APPROVED', 'APPROVED_WITH_VARIANCE'] },
        cashHandoverId: null,
      },
      select: { id: true, propertyId: true },
    }),
  ]);

  const canCreate =
    allowedProperties.length === 1 &&
    (approvedPos.length > 0 || approvedFrontdesk.length > 0);
  const pendingHandovers = handovers.filter((handover) => handover.status === 'PENDING');
  const completedHandovers = handovers.filter((handover) => handover.status === 'COMPLETED');
  const pendingAmount = pendingHandovers.reduce((sum, handover) => sum + Number(handover.amount || 0), 0);
  const completedAmount = completedHandovers.reduce((sum, handover) => sum + Number(handover.amount || 0), 0);
  const totalSessions = handovers.reduce(
    (sum, handover) => sum + handover.posSessions.length + handover.frontdeskSessions.length,
    0
  );

  const trendStart = new Date();
  trendStart.setDate(trendStart.getDate() - 6);
  const handoverTrend = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(trendStart);
    date.setDate(trendStart.getDate() + index);
    const key = date.toISOString().slice(0, 10);
    const dayHandovers = handovers.filter(
      (handover) => new Date(handover.handedOverAt).toISOString().slice(0, 10) === key
    );
    return {
      date,
      count: dayHandovers.length,
      amount: dayHandovers.reduce((sum, handover) => sum + Number(handover.amount || 0), 0),
    };
  });
  const trendMax = Math.max(...handoverTrend.map((day) => day.amount), 1);
  const averageHandover = handovers.length ? (pendingAmount + completedAmount) / handovers.length : 0;

  const registerRows: HandoverRowItem[] = handovers.map((h) => ({
    id: h.id,
    handoverReference: h.handoverReference,
    propertyName: h.property.name,
    amount: Number(h.amount || 0),
    status: h.status,
    handedOverBy: `${h.handedOverBy.firstName} ${h.handedOverBy.lastName}`.trim(),
    receivedBy: h.receivedBy
      ? `${h.receivedBy.firstName} ${h.receivedBy.lastName}`.trim()
      : null,
    handedOverAt: new Date(h.handedOverAt).toISOString(),
    posSessionCount: h.posSessions.length,
    frontdeskSessionCount: h.frontdeskSessions.length,
    paymentBreakdown: (h.paymentBreakdown || {}) as Record<
      string,
      { amount?: number; count?: number }
    >,
  }));

  return (
    <div className="min-h-full bg-[#09090B] text-[#F8F6F0]">
      <CashHeroHeader
        eyebrow="Cash Custody Operations"
        title="Payment Handovers"
        description="Transfer approved shift collections into General Cashier custody with end-to-end physical receipt accountability."
        pulseTone={pendingHandovers.length > 0 ? 'amber' : 'emerald'}
        statusBadge={
          <CashStatusBadge
            status={pendingHandovers.length > 0 ? 'PENDING_RECEIPT' : 'COMPLETED'}
            label={
              pendingHandovers.length > 0
                ? `${pendingHandovers.length} Pending Receipt`
                : 'Custody Balanced'
            }
          />
        }
        actions={
          canCreate ? (
            <CreateHandoverButton
              propertyId={allowedProperties[0]}
              posSessionIds={approvedPos
                .filter((s) => s.propertyId === allowedProperties[0])
                .map((s) => s.id)}
              frontdeskSessionIds={approvedFrontdesk
                .filter((s) => s.propertyId === allowedProperties[0])
                .map((s) => s.id)}
            />
          ) : undefined
        }
      />

      <div className="mx-auto max-w-[1520px] space-y-6 px-4 py-6 sm:px-8 sm:py-8">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <CashMetricTile
            label="Awaiting Receipt"
            value={pendingHandovers.length}
            helper={`${formatTreasuryMoney(pendingAmount)} in custody queue`}
            icon={<Clock3 className="h-5 w-5" />}
            tone="amber"
          />
          <CashMetricTile
            label="Completed Handovers"
            value={completedHandovers.length}
            helper={`${formatTreasuryMoney(completedAmount)} verified & received`}
            icon={<CheckCircle2 className="h-5 w-5" />}
            tone="emerald"
          />
          <CashMetricTile
            label="Sessions Transferred"
            value={totalSessions}
            helper="POS & Front Desk shifts batched"
            icon={<WalletCards className="h-5 w-5" />}
            tone="indigo"
          />
          <CashMetricTile
            label="Ready to Transfer"
            value={approvedPos.length + approvedFrontdesk.length}
            helper="Approved shifts unbatched"
            icon={<ShieldCheck className="h-5 w-5" />}
            tone="violet"
          />
        </div>

        <div className="grid gap-5 xl:grid-cols-[1.25fr_0.75fr]">
          <CashPanel
            eyebrow="Custody Flow"
            title="Seven-Day Handover Value"
            subtitle="Daily cash value entering the General Cashier custody chain."
            icon={<Activity className="h-4 w-4" />}
            tone="indigo"
            action={<TrendingUp className="h-4 w-4 text-emerald-300" />}
            bodyClassName="p-5 sm:p-6"
          >
            <div className="flex h-40 items-end gap-2.5 sm:gap-4">
              {handoverTrend.map((day) => {
                const height = day.amount ? Math.max((day.amount / trendMax) * 100, 10) : 4;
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
                        className="w-full max-w-12 rounded-t-lg bg-gradient-to-t from-indigo-500/80 to-cyan-300/75 transition-all group-hover:from-indigo-400 group-hover:to-cyan-200"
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
            <div className="mt-5 flex items-center justify-between border-t border-white/[0.07] pt-4 text-xs">
              <span className="text-slate-400">Average custody transfer</span>
              <span className="font-bold text-white tabular-nums">
                {formatTreasuryMoney(averageHandover)}
              </span>
            </div>
          </CashPanel>

          <CashPanel
            eyebrow="Custody Posture"
            title="Verification Queue Summary"
            subtitle="Live physical receipt readiness."
            icon={<Banknote className="h-4 w-4" />}
            tone="amber"
            bodyClassName="p-5 sm:p-6 space-y-3"
          >
            <div className="rounded-xl border border-amber-400/20 bg-amber-500/[0.08] p-4">
              <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-amber-300">
                Pending Physical Receipt
              </p>
              <p className="mt-1.5 text-2xl font-black text-white tabular-nums">
                {pendingHandovers.length}{' '}
                <span className="text-sm font-semibold text-slate-300">
                  handover{pendingHandovers.length === 1 ? '' : 's'}
                </span>
              </p>
              <p className="mt-1 text-xs text-amber-200/80 tabular-nums">
                {formatTreasuryMoney(pendingAmount)} awaiting General Cashier sign-off
              </p>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-4">
              <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
                Control Status
              </p>
              <p
                className={
                  pendingHandovers.length === 0
                    ? 'mt-1 text-sm font-semibold text-emerald-300'
                    : 'mt-1 text-sm font-semibold text-amber-300'
                }
              >
                {pendingHandovers.length === 0
                  ? 'Clear — All handovers verified into safe custody'
                  : 'Action required — Count cash and confirm pending receipts'}
              </p>
            </div>
          </CashPanel>
        </div>

        <HandoversRegisterClient handovers={registerRows} />
      </div>
    </div>
  );
}
