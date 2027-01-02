import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { PortalShell } from "@/components/portal-shell";
import {
  IconArrowUpRight,
  IconCreditCard,
  IconLayers,
  IconReceipt,
  IconShield,
} from "@/components/portal-icons";
import { loadSubscriptionData } from "./load-subscription-data";
import { SubscriptionSubnav } from "./SubscriptionSubnav";

export const dynamic = "force-dynamic";

function formatMoney(amountMinor: number, currency = "NGN") {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: currency.toUpperCase(),
    maximumFractionDigits: 0,
  }).format(amountMinor / 100);
}

function formatDate(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function statusBadge(status?: string | null) {
  const s = (status ?? "").toUpperCase();
  if (s === "ACTIVE" || s === "PAID") return { cls: "lp-badge-success", label: s === "PAID" ? "Paid" : "Active" };
  if (s === "TRIALING") return { cls: "lp-badge-teal", label: "Trialing" };
  if (["PAST_DUE", "FAILED", "UNCOLLECTIBLE"].includes(s)) {
    return { cls: "lp-badge-danger", label: "Action needed" };
  }
  return { cls: "lp-badge-neutral", label: s || "No plan" };
}

export default async function SubscriptionPage() {
  const session = await auth();
  const user = session?.user as
    | { organizationId?: string; name?: string | null; email?: string | null }
    | undefined;
  if (!user?.organizationId) redirect("/portal/login");

  const data = await loadSubscriptionData(user.organizationId);
  const sub = data.subscription;
  const badge = statusBadge(sub?.status);
  const recentInvoices = data.invoices.slice(0, 5);
  const primaryCurrency = data.invoices[0]?.currency ?? "NGN";

  const periodStart = sub ? new Date(sub.periodStart).getTime() : 0;
  const periodEnd = sub ? new Date(sub.periodEnd).getTime() : 0;
  const now = Date.now();
  const progressPct =
    sub && periodEnd > periodStart
      ? Math.max(0, Math.min(100, Math.round(((now - periodStart) / (periodEnd - periodStart)) * 100)))
      : 0;
  const daysLeft = sub ? Math.max(0, Math.ceil((periodEnd - now) / (1000 * 60 * 60 * 24))) : null;

  return (
    <PortalShell userName={user.name ?? user.email ?? undefined}>
      <div className="lp-page-header">
        <div>
          <div className="lp-kicker">Billing & Plans</div>
          <h1 className="lp-page-title">Subscription</h1>
          <p className="lp-page-sub">
            Plan summary, renewal cycle, and quick access to upgrades and invoices.
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link href="/portal/billing" className="lp-btn lp-btn-secondary">
            <IconReceipt /> View invoices
          </Link>
          <Link href="/portal/subscription/plans" className="lp-btn lp-btn-primary">
            <IconLayers /> {sub ? "Change plan" : "Choose a plan"}
          </Link>
        </div>
      </div>

      <SubscriptionSubnav />

      {data.trialExpired && !sub && (
        <div className="lp-alert lp-alert-danger" role="alert">
          <IconShield />
          <div>
            <strong>Your free trial has ended.</strong> Choose a plan under{" "}
            <Link href="/portal/subscription/plans" style={{ color: "inherit", fontWeight: 700 }}>
              Plans & Add-ons
            </Link>{" "}
            to restore uninterrupted access across your properties.
          </div>
        </div>
      )}

      {/* KPI Summary Strip */}
      <div className="lp-kpi-grid">
        <div className="lp-kpi-card">
          <div className="lp-kpi-label">Current plan</div>
          <div className="lp-kpi-value" style={{ fontSize: "1.25rem" }}>
            {sub?.planName ?? "None"}
          </div>
          <div className="lp-kpi-meta">
            <span className={`lp-badge ${badge.cls}`}>{badge.label}</span>
          </div>
        </div>

        <div className="lp-kpi-card">
          <div className="lp-kpi-label">Next renewal</div>
          <div className="lp-kpi-value" style={{ fontSize: "1.25rem" }}>
            {sub ? formatDate(sub.periodEnd) : "—"}
          </div>
          <div className="lp-kpi-meta">
            {daysLeft !== null
              ? sub?.cancelAtPeriodEnd
                ? `Cancels in ${daysLeft} day${daysLeft === 1 ? "" : "s"}`
                : `${daysLeft} day${daysLeft === 1 ? "" : "s"} remaining`
              : "No active billing cycle"}
          </div>
        </div>

        <div className="lp-kpi-card">
          <div className="lp-kpi-label">Active modules</div>
          <div className="lp-kpi-value">{data.metrics.activeEntitlements}</div>
          <div className="lp-kpi-meta">
            {data.metrics.readyProperties} / {data.metrics.activeProperties} properties ready
          </div>
        </div>

        <div className="lp-kpi-card">
          <div className="lp-kpi-label">Amount due</div>
          <div className="lp-kpi-value" style={{ fontSize: "1.25rem" }}>
            {formatMoney(data.metrics.invoiceDue, primaryCurrency)}
          </div>
          <div className="lp-kpi-meta">
            {data.metrics.failedInvoices > 0
              ? `${data.metrics.failedInvoices} overdue invoice${data.metrics.failedInvoices === 1 ? "" : "s"}`
              : "All invoices current"}
          </div>
        </div>
      </div>

      {/* Split Overview */}
      <div className="lp-split-grid">
        <section className="lp-card">
          <div className="lp-card-header">
            <h2 className="lp-card-title">Billing cycle & status</h2>
            <span className={`lp-badge ${badge.cls}`}>{badge.label}</span>
          </div>
          <div style={{ padding: "20px 22px" }}>
            {sub ? (
              <>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "baseline",
                    gap: 12,
                    marginBottom: 10,
                  }}
                >
                  <div>
                    <div style={{ fontSize: 16, fontWeight: 700, color: "var(--lp-ink)" }}>
                      {sub.planName}
                    </div>
                    <div style={{ fontSize: 12.5, color: "var(--lp-ink-muted)", marginTop: 2 }}>
                      {formatDate(sub.periodStart)} — {formatDate(sub.periodEnd)}
                    </div>
                  </div>
                  <div
                    style={{
                      fontSize: 12.5,
                      fontWeight: 600,
                      color: "var(--lp-ink-secondary)",
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {progressPct}% elapsed
                  </div>
                </div>
                <div
                  style={{
                    height: 8,
                    borderRadius: 999,
                    background: "var(--lp-surface-hover)",
                    overflow: "hidden",
                    border: "1px solid var(--lp-border)",
                  }}
                >
                  <div
                    style={{
                      width: `${progressPct}%`,
                      height: "100%",
                      borderRadius: 999,
                      background:
                        sub.status === "PAST_DUE"
                          ? "var(--lp-danger)"
                          : sub.status === "TRIALING"
                            ? "var(--lp-teal)"
                            : "var(--lp-ink)",
                    }}
                  />
                </div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    marginTop: 18,
                    paddingTop: 16,
                    borderTop: "1px solid var(--lp-border)",
                    fontSize: 13,
                    color: "var(--lp-ink-muted)",
                    gap: 12,
                    flexWrap: "wrap",
                  }}
                >
                  <span>{sub.items.length} core modules included</span>
                  <span>
                    {sub.cancelAtPeriodEnd
                      ? "Auto-renew disabled"
                      : sub.status === "TRIALING"
                        ? `Trial ends ${formatDate(sub.trialEndsAt)}`
                        : "Auto-renew enabled"}
                  </span>
                </div>
              </>
            ) : (
              <div className="lp-empty" style={{ padding: "24px 12px" }}>
                <h3>No active subscription</h3>
                <p>Select a base plan to activate LodgeCore across your properties.</p>
                <div style={{ marginTop: 14 }}>
                  <Link href="/portal/subscription/plans" className="lp-btn lp-btn-primary">
                    Explore plans
                  </Link>
                </div>
              </div>
            )}
          </div>
        </section>

        <section className="lp-card">
          <div className="lp-card-header">
            <h2 className="lp-card-title">Manage subscription</h2>
          </div>
          <div style={{ padding: "14px 16px", display: "grid", gap: 8 }}>
            <Link href="/portal/subscription/plans" className="lp-dir-card" style={{ boxShadow: "none" }}>
              <div className="lp-dir-icon">
                <IconLayers />
              </div>
              <div className="lp-dir-body">
                <div className="lp-dir-title">
                  <span>Plans & Add-ons</span>
                  <IconArrowUpRight />
                </div>
                <p className="lp-dir-desc">Upgrade plan tiers or add property-scoped modules.</p>
              </div>
            </Link>
            <Link href="/portal/subscription/modules" className="lp-dir-card" style={{ boxShadow: "none" }}>
              <div className="lp-dir-icon">
                <IconShield />
              </div>
              <div className="lp-dir-body">
                <div className="lp-dir-title">
                  <span>Active Modules</span>
                  <IconArrowUpRight />
                </div>
                <p className="lp-dir-desc">Review active entitlements and property readiness.</p>
              </div>
            </Link>
            <Link href="/portal/billing" className="lp-dir-card" style={{ boxShadow: "none" }}>
              <div className="lp-dir-icon">
                <IconCreditCard />
              </div>
              <div className="lp-dir-body">
                <div className="lp-dir-title">
                  <span>Invoices & Payment Method</span>
                  <IconArrowUpRight />
                </div>
                <p className="lp-dir-desc">Download VAT receipts and manage billing cards.</p>
              </div>
            </Link>
          </div>
        </section>
      </div>

      {/* Recent Invoices Snapshot */}
      <section className="lp-card">
        <div className="lp-card-header">
          <h2 className="lp-card-title">Recent invoices</h2>
          <Link href="/portal/billing" className="lp-btn lp-btn-secondary" style={{ fontSize: 12 }}>
            See all invoices
          </Link>
        </div>
        {recentInvoices.length === 0 ? (
          <div className="lp-empty">
            <h3>No invoices yet</h3>
            <p>Your subscription invoices and PDF receipts will appear here once billed.</p>
          </div>
        ) : (
          <div className="lp-table-wrap">
            <table className="lp-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Description</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {recentInvoices.map((inv) => {
                  const invBadge = statusBadge(inv.status);
                  return (
                    <tr key={inv.id}>
                      <td>{formatDate(inv.createdAt)}</td>
                      <td style={{ color: "var(--lp-ink)", fontWeight: 500 }}>
                        {inv.billingDescription ?? "LodgeCore subscription"}
                      </td>
                      <td style={{ fontWeight: 600, color: "var(--lp-ink)" }}>
                        {formatMoney(inv.total, inv.currency)}
                      </td>
                      <td>
                        <span className={`lp-badge ${invBadge.cls}`}>{invBadge.label}</span>
                      </td>
                      <td style={{ textAlign: "right" }}>
                        {inv.invoicePdf || inv.hostedInvoiceUrl ? (
                          <a
                            href={inv.invoicePdf ?? inv.hostedInvoiceUrl ?? "#"}
                            target="_blank"
                            rel="noreferrer"
                            className="lp-btn lp-btn-secondary"
                            style={{ fontSize: 12, padding: "5px 10px" }}
                          >
                            PDF
                          </a>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </PortalShell>
  );
}
