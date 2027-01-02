"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/portal/subscription", label: "Overview", exact: true },
  { href: "/portal/subscription/plans", label: "Plans & Add-ons", exact: false },
  { href: "/portal/subscription/modules", label: "Active Modules", exact: false },
  { href: "/portal/billing", label: "Invoices & Billing", exact: false },
];

export function SubscriptionSubnav() {
  const pathname = usePathname();
  return (
    <nav className="lp-subnav" aria-label="Subscription navigation">
      {TABS.map((tab) => {
        const active = tab.exact
          ? pathname === tab.href
          : pathname === tab.href || pathname.startsWith(`${tab.href}/`);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={`lp-subnav-link${active ? " is-active" : ""}`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
