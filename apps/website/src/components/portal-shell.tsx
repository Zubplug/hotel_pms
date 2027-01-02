"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import { useState } from "react";
import {
  IconBuilding,
  IconCode,
  IconCpu,
  IconCreditCard,
  IconExternal,
  IconLayers,
  IconLifeBuoy,
  IconLogOut,
  IconMenu,
  IconMonitor,
  IconOverview,
  IconPlug,
  IconRocket,
  IconSettings,
  IconUsers,
  IconX,
} from "./portal-icons";

type NavItem = {
  href: string;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
};

const NAV_GROUPS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: "Overview",
    items: [
      { href: "/portal/dashboard", label: "Dashboard", icon: IconOverview },
    ],
  },
  {
    title: "Billing & Plans",
    items: [
      { href: "/portal/billing", label: "Billing & Invoices", icon: IconCreditCard },
      { href: "/portal/subscription", label: "Subscription", icon: IconLayers },
    ],
  },
  {
    title: "Workspace",
    items: [
      { href: "/portal/properties", label: "Properties", icon: IconBuilding },
      { href: "/portal/terminal-licensing", label: "Desktop Licensing", icon: IconMonitor },
      { href: "/portal/team", label: "Team Access", icon: IconUsers },
      { href: "/portal/implementation", label: "Implementation", icon: IconRocket },
      { href: "/portal/hardware", label: "Hardware", icon: IconCpu },
    ],
  },
  {
    title: "Developer & Support",
    items: [
      { href: "/portal/integrations", label: "Integrations", icon: IconPlug },
      { href: "/portal/api-access", label: "API Access", icon: IconCode },
      { href: "/portal/support", label: "Support", icon: IconLifeBuoy },
      { href: "/portal/settings", label: "Settings", icon: IconSettings },
    ],
  },
];

const ALL_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

export function PortalShell({
  children,
  orgName,
  userName,
}: {
  children: React.ReactNode;
  orgName?: string;
  userName?: string;
}) {
  const pathname = usePathname() || "/portal/dashboard";
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const initials = (s?: string) =>
    (s || "LC")
      .split(/[\s@._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0])
      .join("")
      .toUpperCase() || "LC";

  const currentLabel =
    ALL_ITEMS.find((n) => pathname === n.href || pathname.startsWith(`${n.href}/`))?.label ?? "Portal";

  return (
    <div className="lc-portal">
      <div className="lp-shell">
        {/* ── Sidebar ─────────────────────────────────────────── */}
        <aside
          className={`lp-sidebar${sidebarOpen ? " is-open" : ""}`}
          aria-label="Portal navigation"
        >
          <div className="lp-brand-row">
            <Link
              href="/portal/dashboard"
              className="lp-brand"
              onClick={() => setSidebarOpen(false)}
            >
              <span className="lp-brand-mark" aria-hidden="true">LC</span>
              <span>
                <span className="lp-brand-word">
                  Lodge<em>Core</em>
                </span>
                <span className="lp-brand-sub">Billing Portal</span>
              </span>
            </Link>
            <button
              type="button"
              className="lp-sidebar-close"
              onClick={() => setSidebarOpen(false)}
              aria-label="Close navigation"
            >
              <IconX size={15} />
            </button>
          </div>

          {orgName && (
            <div className="lp-org-card">
              <div className="lp-org-avatar">{initials(orgName)}</div>
              <div className="lp-org-meta">
                <span className="lp-org-name">{orgName}</span>
                <span className="lp-org-role">Organisation</span>
              </div>
              <span className="lp-live-dot" title="Active workspace" />
            </div>
          )}

          <nav className="lp-nav" aria-label="Portal sections">
            {NAV_GROUPS.map((group) => (
              <div key={group.title} className="lp-nav-group">
                <div className="lp-nav-heading">{group.title}</div>
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active =
                    pathname === item.href || pathname.startsWith(`${item.href}/`);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`lp-nav-link${active ? " is-active" : ""}`}
                      aria-current={active ? "page" : undefined}
                      onClick={() => setSidebarOpen(false)}
                    >
                      <Icon size={16} />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>

          <div className="lp-sidebar-footer">
            {userName && (
              <div className="lp-user-row">
                <div className="lp-user-avatar">{initials(userName)}</div>
                <div className="lp-user-meta">
                  <span className="lp-user-name">{userName}</span>
                  <span className="lp-user-role">Account Owner</span>
                </div>
              </div>
            )}
            <div className="lp-footer-actions">
              <Link href="/" className="lp-footer-btn">
                <IconExternal size={12} />
                Website
              </Link>
              <button
                type="button"
                className="lp-footer-btn"
                onClick={() => signOut({ callbackUrl: "/portal/login" })}
              >
                <IconLogOut size={12} />
                Sign out
              </button>
            </div>
          </div>
        </aside>

        {sidebarOpen && (
          <div
            className="lp-backdrop"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
        )}

        {/* ── Main Content ────────────────────────────────────── */}
        <div className="lp-main">
          <header className="lp-topbar">
            <div className="lp-topbar-left">
              <button
                type="button"
                className="lp-menu-btn"
                onClick={() => setSidebarOpen(true)}
                aria-label="Open navigation"
                aria-expanded={sidebarOpen}
              >
                <IconMenu size={18} />
              </button>
              <div className="lp-breadcrumb">
                <Link href="/portal/dashboard">LodgeCore</Link>
                <span aria-hidden="true">/</span>
                <span className="lp-breadcrumb-current">{currentLabel}</span>
              </div>
            </div>

            <div className="lp-topbar-right">
              <span className="lp-topbar-pill">
                <span className="lp-live-dot" style={{ width: 6, height: 6, boxShadow: "none" }} />
                All systems operational
              </span>
              <Link
                href="/portal/support"
                className="lp-icon-btn"
                title="Support"
                aria-label="Support"
              >
                <IconLifeBuoy size={16} />
              </Link>
              <Link
                href="/portal/settings"
                className="lp-icon-btn"
                title="Settings"
                aria-label="Settings"
              >
                <IconSettings size={16} />
              </Link>
            </div>
          </header>

          <main className="lp-content">{children}</main>
        </div>
      </div>
    </div>
  );
}
