import prisma from '@hotel-pms/db';
import { requireHQAdmin } from '@/lib/auth/hq';
import { HQDomainCard, type HQDomainItem } from './HQDomainCard';

export const dynamic = 'force-dynamic';

export default async function HQCustomDomainsPage() {
  await requireHQAdmin();
  const requests = await prisma.customDomainRequest.findMany({
    where: { status: { notIn: ['REJECTED', 'CANCELLED'] } },
    orderBy: { createdAt: 'desc' },
    include: {
      organization: { select: { name: true } },
      property: {
        select: {
          name: true,
          bookingSite: {
            select: {
              customDomain: true,
              domainStatus: true,
              verificationToken: true,
              verifiedAt: true,
            },
          },
        },
      },
    },
  });

  const items: HQDomainItem[] = requests.map((req) => {
    const meta =
      req.metadata && typeof req.metadata === 'object' && !Array.isArray(req.metadata)
        ? (req.metadata as Record<string, unknown>)
        : {};
    return {
      id: req.id,
      organizationName: req.organization.name,
      propertyName: req.property.name,
      domain: req.domain,
      status: req.status,
      amount: req.amount,
      currency: req.currency,
      domainTarget: typeof meta.domainTarget === 'string' ? meta.domainTarget : 'BOOKING_ENGINE',
      reviewedBy: req.reviewedBy,
      bookingSite: req.property.bookingSite
        ? {
            customDomain: req.property.bookingSite.customDomain,
            domainStatus: req.property.bookingSite.domainStatus,
            verificationToken: req.property.bookingSite.verificationToken,
            verifiedAt: req.property.bookingSite.verifiedAt?.toISOString() ?? null,
          }
        : null,
    };
  });

  const paidNeedsSetup = items.filter((i) => i.status === 'PAID').length;
  const liveCount = items.filter(
    (i) =>
      i.bookingSite?.customDomain === i.domain &&
      ['ACTIVE', 'VERIFIED'].includes((i.bookingSite.domainStatus || '').toUpperCase()),
  ).length;
  const pendingDns = items.filter(
    (i) =>
      i.status === 'ACTIVE' &&
      !(
        i.bookingSite?.customDomain === i.domain &&
        ['ACTIVE', 'VERIFIED'].includes((i.bookingSite.domainStatus || '').toUpperCase())
      ),
  ).length;
  const awaitingPayment = items.filter((i) =>
    ['REQUESTED', 'PAYMENT_PENDING'].includes(i.status),
  ).length;

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#0B0F19] p-4 sm:p-6 lg:p-10">
      <div className="pointer-events-none absolute left-0 top-0 h-[500px] w-[500px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-teal-600/10 blur-3xl" />
      <div className="pointer-events-none absolute bottom-0 right-0 h-[600px] w-[600px] translate-x-1/3 translate-y-1/3 rounded-full bg-indigo-600/10 blur-3xl" />

      <div className="relative z-10 mx-auto max-w-6xl space-y-6">
        <header>
          <div className="text-[11px] font-semibold uppercase tracking-widest text-teal-400">
            HQ Operations
          </div>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            Custom Domains
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">
            End-to-end domain provisioning on AWS EC2 + Nginx + Let&apos;s Encrypt: review paid requests, configure DNS records, issue Certbot SSL, verify TXT records, and mark customer portals live.
          </p>
        </header>

        {/* KPI Strip */}
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-slate-700/60 bg-slate-900/70 p-4">
            <div className="text-[11px] font-medium text-slate-400">Paid · Needs Setup</div>
            <div className="mt-1 text-2xl font-bold text-cyan-300 tabular-nums">{paidNeedsSetup}</div>
          </div>
          <div className="rounded-2xl border border-slate-700/60 bg-slate-900/70 p-4">
            <div className="text-[11px] font-medium text-slate-400">Pending DNS &amp; SSL</div>
            <div className="mt-1 text-2xl font-bold text-amber-300 tabular-nums">{pendingDns}</div>
          </div>
          <div className="rounded-2xl border border-slate-700/60 bg-slate-900/70 p-4">
            <div className="text-[11px] font-medium text-slate-400">Live Domains</div>
            <div className="mt-1 text-2xl font-bold text-emerald-300 tabular-nums">{liveCount}</div>
          </div>
          <div className="rounded-2xl border border-slate-700/60 bg-slate-900/70 p-4">
            <div className="text-[11px] font-medium text-slate-400">Awaiting Payment</div>
            <div className="mt-1 text-2xl font-bold text-slate-200 tabular-nums">{awaitingPayment}</div>
          </div>
        </section>

        {/* Domain Cards */}
        {items.length === 0 ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/50 px-6 py-16 text-center text-sm text-slate-400">
            No active custom domain requests yet.
          </div>
        ) : (
          <div className="space-y-4">
            {items.map((item) => (
              <HQDomainCard key={item.id} item={item} />
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
