import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import prisma from "@hotel-pms/db";
import { PortalShell } from "@/components/portal-shell";
import { ReachWalletCard } from "@/components/reach-wallet-card";
import { getPmsAppOrigin, resolveOrganizationAppTarget } from "@/lib/app-origins";
import {
  IconArrowUpRight,
  IconBuilding,
  IconCpu,
  IconCreditCard,
  IconGlobe,
  IconLayers,
  IconLifeBuoy,
  IconMonitor,
  IconPlug,
  IconRocket,
  IconSettings,
} from "@/components/portal-icons";

type SessionUser = { organizationId?: string; name?: string | null; email?: string | null };

function StatusBadge({ status }: { status: string }) {
  const s = (status || "").toUpperCase();
  const map: Record<string, { cls: string; label: string }> = {
    ACTIVE: { cls: "lp-badge-success", label: "Active" },
    TRIALING: { cls: "lp-badge-warning", label: "Trial" },
    PAST_DUE: { cls: "lp-badge-danger", label: "Past Due" },
    CANCELED: { cls: "", label: "Canceled" },
  };
  const b = map[s] ?? { cls: "", label: status };
  return (
    <span className={`lp-badge ${b.cls}`}>
      <span className="lp-badge-dot" aria-hidden="true" />
      {b.label}
    </span>
  );
}

const DIRECTORY_ITEMS = [
  { href: "/portal/billing", icon: IconCreditCard, label: "Billing & Invoices", desc: "Review statements, download invoices, and request payment updates." },
  { href: "/portal/subscription", icon: IconLayers, label: "Subscription Plan", desc: "Manage active modules, add-ons, and plan upgrades." },
  { href: "/portal/properties", icon: IconBuilding, label: "Properties", desc: "View and manage connected hotels, resorts, and spas." },
  { href: "/portal/terminal-licensing", icon: IconMonitor, label: "Desktop Licensing", desc: "Authorize and monitor offline desktop POS and desk terminals." },
  { href: "/portal/implementation", icon: IconRocket, label: "Implementation", desc: "Track onboarding milestones, migration, and setup progress." },
  { href: "/portal/hardware", icon: IconCpu, label: "Hardware", desc: "Installed terminals, key encoders, printers, and pending items." },
  { href: "/portal/integrations", icon: IconPlug, label: "Integrations", desc: "Connect booking channels, payment accounts, and APIs." },
  { href: "/portal/settings/booking-engine", icon: IconGlobe, label: "Booking Engine", desc: "Configure public online booking portals for your properties." },
  { href: "/portal/support", icon: IconLifeBuoy, label: "Support Center", desc: "Raise priority tickets and track SLA response status." },
  { href: "/portal/settings", icon: IconSettings, label: "Organisation Settings", desc: "Update company details, billing profile, and access controls." },
];

export default async function PortalDashboard() {
  const session = await auth();
  const user = session?.user as (SessionUser & { isLodgeCoreAdmin?: boolean }) | undefined;
  if (user?.isLodgeCoreAdmin) {
    redirect(`${getPmsAppOrigin()}/hq`);
  }
  if (!user?.organizationId) redirect("/portal/login");

  const { organizationId } = user;

  const [org, subscription, properties, openTickets, hardware, pendingInstalls, appTarget, invoiceCount] =
    await Promise.all([
      prisma.organization.findUnique({ where: { id: organizationId }, select: { name: true, slug: true, defaultCurrency: true } }),
      prisma.subscription.findFirst({
        where: { organizationId, status: { in: ["ACTIVE", "TRIALING", "PAST_DUE"] }, planId: { not: null } },
        orderBy: { createdAt: "desc" },
        include: { plan: { select: { name: true, code: true } } },
      }),
      prisma.property.count({ where: { organizationId, isActive: true } }),
      prisma.supportTicket.count({ where: { organizationId, status: { not: "CLOSED" } } }),
      prisma.hardwareInventory.count({ where: { organizationId } }),
      prisma.hardwareInstallation.count({ where: { organizationId, status: { not: "COMPLETED" } } }),
      resolveOrganizationAppTarget(prisma, { organizationId }),
      prisma.billingInvoice.count({ where: { organizationId } }).catch(() => 0),
    ]);

  const now = new Date();
  const hour = now.getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const firstName = (user.name || user.email || "there").split(/[ @]/)[0];
  const dateStr = now.toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  const renewalDate = subscription?.currentPeriodEnd
    ? new Date(subscription.currentPeriodEnd).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : null;
  const daysRemaining = subscription?.currentPeriodEnd
    ? Math.max(0, Math.ceil((new Date(subscription.currentPeriodEnd).getTime() - now.getTime()) / 86_400_000))
    : null;

  return (
    <PortalShell orgName={org?.name} userName={user.name ?? user.email ?? undefined}>
      {/* Executive Header */}
      <div className="lp-page-header">
        <div>
          <div className="lp-eyebrow">{dateStr}</div>
          <h1 className="lp-title">{greeting}, {firstName}</h1>
          <p className="lp-subtitle">
            {org?.name ?? "Your organisation"} · Manage billing, subscriptions, properties, and workspace access.
          </p>
        </div>
        <div className="lp-actions">
          <Link href="/portal/billing" className="lp-btn lp-btn-secondary">
            View invoices
          </Link>
          <a href={`${appTarget.origin}/login`} className="lp-btn lp-btn-primary">
            {appTarget.brand === "SPA" ? "Open Spa Console" : "Open PMS Console"}
            <IconArrowUpRight size={14} />
          </a>
        </div>
      </div>

      {/* KPI Strip */}
      <section className="lp-kpi-grid" aria-label="Workspace summary">
        <Link href="/portal/subscription" className="lp-kpi-card">
          <div className="lp-kpi-top">
            <span className="lp-kpi-label">Current Plan</span>
            <span className="lp-kpi-icon"><IconLayers size={15} /></span>
          </div>
          <div className="lp-kpi-value">{subscription?.plan?.name ?? "Unassigned"}</div>
          <div className="lp-kpi-meta">
            <span>{renewalDate ? `Renews ${renewalDate}` : "No active plan"}</span>
            {subscription?.status && <StatusBadge status={subscription.status} />}
          </div>
        </Link>

        <Link href="/portal/properties" className="lp-kpi-card">
          <div className="lp-kpi-top">
            <span className="lp-kpi-label">Active Properties</span>
            <span className="lp-kpi-icon"><IconBuilding size={15} /></span>
          </div>
          <div className="lp-kpi-value">{properties}</div>
          <div className="lp-kpi-meta">
            <span>Registered &amp; operational</span>
          </div>
        </Link>

        <Link href="/portal/billing" className="lp-kpi-card">
          <div className="lp-kpi-top">
            <span className="lp-kpi-label">Billing Statements</span>
            <span className="lp-kpi-icon"><IconCreditCard size={15} /></span>
          </div>
          <div className="lp-kpi-value">{invoiceCount}</div>
          <div className="lp-kpi-meta">
            <span>Currency: {(org?.defaultCurrency || "NGN").toUpperCase()}</span>
          </div>
        </Link>

        <Link href="/portal/support" className="lp-kpi-card">
          <div className="lp-kpi-top">
            <span className="lp-kpi-label">Open Support</span>
            <span className="lp-kpi-icon"><IconLifeBuoy size={15} /></span>
          </div>
          <div className="lp-kpi-value">{openTickets}</div>
          <div className="lp-kpi-meta">
            <span>
              {openTickets === 0
                ? "No open tickets"
                : `${openTickets} awaiting response`}
            </span>
          </div>
        </Link>
      </section>

      {/* Split Summary: Subscription Status + Quick Actions */}
      <section className="lp-split-grid">
        <div className="lp-card">
          <div className="lp-card-head">
            <div>
              <h2 className="lp-card-title">Subscription &amp; Renewal Overview</h2>
              <p className="lp-card-desc">Live billing status for {org?.name ?? "your organisation"}.</p>
            </div>
            {subscription?.status && <StatusBadge status={subscription.status} />}
          </div>
          <div className="lp-card-pad" style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 16 }}>
            <div>
              <div style={{ fontSize: 11.5, color: "var(--lp-ink-muted)", marginBottom: 4 }}>Plan Tier</div>
              <div style={{ fontSize: 15, fontWeight: 700, color: "var(--lp-ink)" }}>
                {subscription?.plan?.name ?? "No Plan"}
              </div>
            </div>
            <div>
              <div style={{ fontSize: 11.5, color: "var(--lp-ink-muted)", marginBottom: 4 }}>Next Billing Date</div>
              <div style={{ fontSize: 15, fontWeight: 700, color: "var(--lp-ink)", fontVariantNumeric: "tabular-nums" }}>
                {renewalDate ?? "—"}
              </div>
            </div>
            <div>
              <div style={{ fontSize: 11.5, color: "var(--lp-ink-muted)", marginBottom: 4 }}>Days Remaining</div>
              <div
                style={{
                  fontSize: 15,
                  fontWeight: 700,
                  fontVariantNumeric: "tabular-nums",
                  color: daysRemaining != null && daysRemaining <= 7 ? "var(--lp-warning)" : "var(--lp-success)",
                }}
              >
                {daysRemaining != null ? `${daysRemaining} day${daysRemaining === 1 ? "" : "s"}` : "—"}
              </div>
            </div>
          </div>
          <div
            style={{
              padding: "14px 22px",
              borderTop: "1px solid var(--lp-border)",
              background: "var(--lp-surface-subtle)",
              borderRadius: "0 0 16px 16px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 10,
            }}
          >
            <span style={{ fontSize: 12.5, color: "var(--lp-ink-muted)" }}>
              {hardware} hardware item{hardware === 1 ? "" : "s"} · {pendingInstalls} pending install{pendingInstalls === 1 ? "" : "s"}
            </span>
            <div style={{ display: "flex", gap: 8 }}>
              <Link href="/portal/subscription" className="lp-btn lp-btn-secondary lp-btn-sm">
                Manage plan
              </Link>
              <Link href="/portal/billing" className="lp-btn lp-btn-primary lp-btn-sm">
                Billing &amp; invoices
              </Link>
            </div>
          </div>
        </div>

        <div className="lp-card">
          <div className="lp-card-head">
            <div>
              <h2 className="lp-card-title">Quick Actions</h2>
              <p className="lp-card-desc">Common administrative tasks.</p>
            </div>
          </div>
          <div className="lp-card-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <Link href="/portal/billing" className="lp-btn lp-btn-secondary" style={{ justifyContent: "space-between" }}>
              <span>Download recent invoices</span>
              <IconArrowUpRight size={14} />
            </Link>
            <Link href="/portal/terminal-licensing" className="lp-btn lp-btn-secondary" style={{ justifyContent: "space-between" }}>
              <span>Manage desktop terminals</span>
              <IconArrowUpRight size={14} />
            </Link>
            <Link href="/portal/team" className="lp-btn lp-btn-secondary" style={{ justifyContent: "space-between" }}>
              <span>Invite team members</span>
              <IconArrowUpRight size={14} />
            </Link>
            <Link href="/portal/support" className="lp-btn lp-btn-secondary" style={{ justifyContent: "space-between" }}>
              <span>Contact finance &amp; support</span>
              <IconArrowUpRight size={14} />
            </Link>
          </div>
        </div>
      </section>

      <div style={{ marginBottom: 20 }}>
        <ReachWalletCard />
      </div>

      {/* Workspace Directory */}
      <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--lp-ink-muted)", marginBottom: 12 }}>
        Workspace Directory
      </div>
      <section className="lp-directory-grid" aria-label="Workspace modules">
        {DIRECTORY_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <Link key={item.href} href={item.href} className="lp-dir-card">
              <span className="lp-dir-icon">
                <Icon size={17} />
              </span>
              <div className="lp-dir-body">
                <div className="lp-dir-title">
                  <span>{item.label}</span>
                  <IconArrowUpRight size={14} />
                </div>
                <p className="lp-dir-desc">{item.desc}</p>
              </div>
            </Link>
          );
        })}
      </section>
    </PortalShell>
  );
}
