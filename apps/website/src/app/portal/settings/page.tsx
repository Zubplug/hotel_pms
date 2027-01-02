import { redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/auth";
import prisma from "@hotel-pms/db";
import { PortalShell } from "@/components/portal-shell";
import {
  IconArrowUpRight,
  IconGlobe,
  IconPlug,
  IconShield,
  IconUsers,
} from "@/components/portal-icons";

type SessionUser = { organizationId?: string; email?: string | null; name?: string | null };

export default async function SettingsPage() {
  const session = await auth();
  const user = session?.user as SessionUser | undefined;
  if (!user?.organizationId) redirect("/portal/login");

  const [organization, memberCount] = await Promise.all([
    prisma.organization.findUnique({
      where: { id: user.organizationId },
      select: { name: true, slug: true, createdAt: true },
    }),
    prisma.user.count({
      where: { membership: { organizationId: user.organizationId } },
    }),
  ]);

  return (
    <PortalShell userName={user.name ?? user.email ?? undefined}>
      <div className="lp-page-header">
        <div>
          <div className="lp-kicker">Workspace</div>
          <h1 className="lp-page-title">Settings</h1>
          <p className="lp-page-sub">
            Organization profile, booking sites, channel integrations, and security posture.
          </p>
        </div>
      </div>

      {/* Dedicated Configuration Modules */}
      <div className="lp-directory-grid" style={{ marginBottom: 20 }}>
        <Link href="/portal/settings/booking-engine" className="lp-dir-card">
          <div className="lp-dir-icon">
            <IconGlobe />
          </div>
          <div className="lp-dir-body">
            <div className="lp-dir-title">
              <span>Booking Engine & Website</span>
              <IconArrowUpRight />
            </div>
            <p className="lp-dir-desc">
              Configure templates, payment gateways, custom domains, and booking policies.
            </p>
          </div>
        </Link>

        <Link href="/portal/settings/integrations" className="lp-dir-card">
          <div className="lp-dir-icon">
            <IconPlug />
          </div>
          <div className="lp-dir-body">
            <div className="lp-dir-title">
              <span>Beds24 Channel Manager</span>
              <IconArrowUpRight />
            </div>
            <p className="lp-dir-desc">
              Map rooms and rate plans for live reservation, rate, and availability sync.
            </p>
          </div>
        </Link>

        <Link href="/portal/team" className="lp-dir-card">
          <div className="lp-dir-icon">
            <IconUsers />
          </div>
          <div className="lp-dir-body">
            <div className="lp-dir-title">
              <span>Team Access ({memberCount})</span>
              <IconArrowUpRight />
            </div>
            <p className="lp-dir-desc">
              Invite administrators and manage property-scoped role assignments.
            </p>
          </div>
        </Link>
      </div>

      <div className="lp-split-grid">
        {/* Organization Details */}
        <section className="lp-card">
          <div className="lp-card-header">
            <h2 className="lp-card-title">Organization profile</h2>
            <Link href="/portal/support" className="lp-btn lp-btn-secondary" style={{ fontSize: 12 }}>
              Request change
            </Link>
          </div>
          <div
            style={{
              padding: "20px 22px",
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
              gap: 20,
            }}
          >
            <div>
              <div className="lp-kpi-label">Organization name</div>
              <div style={{ fontSize: 14.5, fontWeight: 600, color: "var(--lp-ink)", marginTop: 6 }}>
                {organization?.name ?? "—"}
              </div>
            </div>
            <div>
              <div className="lp-kpi-label">Workspace slug</div>
              <div className="lp-mono" style={{ color: "var(--lp-teal)", marginTop: 6 }}>
                {organization?.slug ?? "—"}
              </div>
            </div>
            <div>
              <div className="lp-kpi-label">Member since</div>
              <div style={{ fontSize: 13.5, color: "var(--lp-ink-secondary)", marginTop: 6 }}>
                {organization?.createdAt
                  ? new Date(organization.createdAt).toLocaleDateString("en-GB", {
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                    })
                  : "—"}
              </div>
            </div>
          </div>
        </section>

        {/* Current User Account */}
        <section className="lp-card">
          <div className="lp-card-header">
            <h2 className="lp-card-title">Your account</h2>
            <Link href="/portal/support" className="lp-btn lp-btn-secondary" style={{ fontSize: 12 }}>
              Change password
            </Link>
          </div>
          <div style={{ padding: "20px 22px", display: "flex", alignItems: "center", gap: 14 }}>
            <div
              className="portal-user-avatar"
              style={{
                width: 44,
                height: 44,
                borderRadius: 10,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 15,
                flexShrink: 0,
              }}
            >
              {(user.name || user.email || "U").slice(0, 2).toUpperCase()}
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14.5, fontWeight: 600, color: "var(--lp-ink)" }}>
                {user.name ?? "Portal user"}
              </div>
              <div
                className="lp-mono"
                style={{ color: "var(--lp-ink-muted)", marginTop: 2, overflow: "hidden", textOverflow: "ellipsis" }}
              >
                {user.email}
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Security Posture */}
      <section className="lp-card">
        <div className="lp-card-header">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <IconShield />
            <h2 className="lp-card-title">Security & compliance</h2>
          </div>
          <Link href="/security" className="lp-btn lp-btn-secondary" style={{ fontSize: 12 }}>
            Security policy
          </Link>
        </div>
        <div
          style={{
            padding: "20px 22px",
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
            gap: 20,
          }}
        >
          {[
            { label: "Transport & Storage", value: "TLS 1.3 + AES-256" },
            { label: "Access Control", value: "Role-based (RBAC)" },
            { label: "Audit Trail", value: "All operations logged" },
            { label: "Standards", value: "SOC 2 · PCI DSS" },
          ].map((item) => (
            <div key={item.label}>
              <div className="lp-kpi-label">{item.label}</div>
              <div style={{ fontSize: 13.5, fontWeight: 600, color: "var(--lp-ink)", marginTop: 6 }}>
                {item.value}
              </div>
            </div>
          ))}
        </div>
      </section>
    </PortalShell>
  );
}
