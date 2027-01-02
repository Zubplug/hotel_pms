import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { PortalShell } from "@/components/portal-shell";
import { loadSubscriptionData } from "../load-subscription-data";
import { SubscriptionSubnav } from "../SubscriptionSubnav";

export const dynamic = "force-dynamic";

export default async function SubscriptionModulesPage() {
  const session = await auth();
  const user = session?.user as
    | { organizationId?: string; name?: string | null; email?: string | null }
    | undefined;
  if (!user?.organizationId) redirect("/portal/login");

  const data = await loadSubscriptionData(user.organizationId);
  const planItems = data.subscription?.items ?? [];

  return (
    <PortalShell userName={user.name ?? user.email ?? undefined}>
      <div className="lp-page-header">
        <div>
          <div className="lp-kicker">Billing & Plans</div>
          <h1 className="lp-page-title">Active Modules</h1>
          <p className="lp-page-sub">
            Plan entitlements, property-scoped add-ons, and operational readiness.
          </p>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <Link href="/portal/subscription/plans" className="lp-btn lp-btn-primary">
            Add modules
          </Link>
        </div>
      </div>

      <SubscriptionSubnav />

      <div className="lp-split-grid">
        <section className="lp-card">
          <div className="lp-card-header">
            <h2 className="lp-card-title">Included in current plan</h2>
            <span className="lp-badge lp-badge-neutral">{planItems.length} items</span>
          </div>
          {planItems.length === 0 ? (
            <div className="lp-empty">
              <h3>No active base plan</h3>
              <p>Select a LodgeCore plan to unlock core modules and property entitlements.</p>
            </div>
          ) : (
            <div className="lp-table-wrap">
              <table className="lp-table">
                <thead>
                  <tr>
                    <th>Module</th>
                    <th>Code</th>
                    <th>Included qty</th>
                  </tr>
                </thead>
                <tbody>
                  {planItems.map((item) => (
                    <tr key={item.code}>
                      <td style={{ fontWeight: 600, color: "var(--lp-ink)" }}>{item.name}</td>
                      <td>
                        <span className="lp-mono">{item.code}</span>
                      </td>
                      <td>{item.includedQty ?? "Unlimited"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="lp-card">
          <div className="lp-card-header">
            <h2 className="lp-card-title">Property readiness</h2>
            <span className="lp-badge lp-badge-success">
              {data.metrics.readyProperties} / {data.metrics.activeProperties} ready
            </span>
          </div>
          <div className="lp-table-wrap">
            <table className="lp-table">
              <thead>
                <tr>
                  <th>Property</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {data.properties.map((property) => (
                  <tr key={property.id}>
                    <td style={{ fontWeight: 600, color: "var(--lp-ink)" }}>{property.name}</td>
                    <td>
                      <span
                        className={`lp-badge ${
                          property.ready
                            ? "lp-badge-success"
                            : property.isActive
                              ? "lp-badge-warning"
                              : "lp-badge-neutral"
                        }`}
                      >
                        {property.ready ? "Ready" : property.isActive ? "Setup pending" : "Inactive"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="lp-card">
        <div className="lp-card-header">
          <h2 className="lp-card-title">Active add-on entitlements</h2>
          <span className="lp-badge lp-badge-neutral">{data.entitlements.length} active</span>
        </div>
        {data.entitlements.length === 0 ? (
          <div className="lp-empty">
            <h3>No add-ons enabled yet</h3>
            <p>
              Extend your workspace with Online Booking Engine, Beds24 Sync, Spa Suite, or extra
              POS terminals.
            </p>
            <div style={{ marginTop: 14 }}>
              <Link href="/portal/subscription/plans" className="lp-btn lp-btn-secondary">
                Browse add-ons
              </Link>
            </div>
          </div>
        ) : (
          <div className="lp-table-wrap">
            <table className="lp-table">
              <thead>
                <tr>
                  <th>Entitlement</th>
                  <th>Scope</th>
                  <th>Expires</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {data.entitlements.map((ent) => (
                  <tr key={ent.id}>
                    <td>
                      <div style={{ fontWeight: 600, color: "var(--lp-ink)" }}>{ent.name}</div>
                      <div className="lp-mono" style={{ color: "var(--lp-ink-muted)", marginTop: 2 }}>
                        {ent.code}
                      </div>
                    </td>
                    <td>{ent.propertyName}</td>
                    <td>
                      {ent.expiresAt
                        ? new Date(ent.expiresAt).toLocaleDateString("en-GB", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          })
                        : "Auto-renewing"}
                    </td>
                    <td>
                      <span className="lp-badge lp-badge-success">Active</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </PortalShell>
  );
}
