"use client";

import { useState, useEffect } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import CustomWebsiteAddonModal from "./CustomWebsiteAddonModal";
import CustomDomainAddonModal from "./CustomDomainAddonModal";

/* ─────────────────────────────────────────────────────────────
   TYPES
───────────────────────────────────────────────────────────── */
type Price = { id: string; amount: number; currency: string; interval: string };
type ServiceRequest = { id: string; status: string; priceId: string; quantity: number; product: { name: string; code: string }; property: { name: string } | null; approvedAmount: number | null; currency: string; serviceSubscription: { id: string; status: string; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean } | null };
  type Product = {
  id: string;
  code: string;
  name: string;
  type: string;
  prices: Price[];
  modules?: { id: string; code: string; name: string; description: string | null }[];
  metadata?: unknown;
};
type PlanItem = { id: string; required: boolean; includedQty: number | null; product: Product };
type Plan = { id: string; code: string; name: string; description: string | null; metadata: unknown; items: PlanItem[] };
type BillingDiscount = { planId: string | null; productId: string | null; percentage: number; reason: string | null };

/* ─────────────────────────────────────────────────────────────
   HELPERS
───────────────────────────────────────────────────────────── */
const money = (amount: number, currency = "NGN") =>
  new Intl.NumberFormat("en-NG", { style: "currency", currency, maximumFractionDigits: 0 }).format(amount / 100);

const labelify = (value: string) =>
  value.replace(/([A-Z])/g, " $1").replace(/^./, c => c.toUpperCase());

function addOnFeatures(product: Product): string[] {
  const code = product.code.toUpperCase();
  const mapped: Record<string, string[]> = {
    ADDON_OTA_CHANNEL_MANAGER: ["OTA channel availability sync", "Reservation import automation", "Rate & inventory distribution", "Channel performance reporting"],
    ADDON_BEDS24: ["Beds24 API synchronization", "Automated booking import", "Live availability updates", "Dynamic rate push"],
    ADDON_BOOKING_ENGINE: ["Direct booking website", "Live room availability", "Rate-plan and seasonal pricing", "Guest holds and secure checkout"],
    ADDON_CORPORATE_API: ["Partner-ready corporate booking API", "Secure partner credentials and scopes", "Contracted corporate rates", "Quotes, bookings and cancellations", "Corporate payments and invoices", "Reservation and invoice visibility"],
    ADDON_CUSTOM_DOMAIN: ["Branded booking URL", "DNS ownership verification", "Vercel domain attachment", "Automatic SSL provisioning"],
    ADDON_CUSTOM_WEBSITE_API: ["Standalone custom website", "LodgeCore public API integration", "Brand-led visual direction", "HQ design and launch support"],
    ADDON_CUSTOM_WEBSITE_PMS: ["PMS-connected custom website", "Live LodgeCore PMS integration", "Brand-led visual direction", "HQ design and launch support"],
    ADDON_REACH: ["LodgeCore referral network listing", "Trackable referral campaigns", "Property-level booking attribution", "Referral performance reporting"],
    ADDON_EXTRA_TERMINAL: ["One additional licensed POS terminal", "Assigned to one outlet and property", "Offline terminal identity preservation", "Activation after confirmed payment"],
    ADDON_FOOD_COMMERCE: ["Branded online food ordering", "Live menu and category management", "Secure checkout and payment collection", "Offline-first POS order bridge", "Delivery operations and fulfilment", "Advanced food analytics", "Meal pass management"],
    ADDON_FOOD_STANDALONE: ["Standalone restaurant ordering channel", "Menu, modifier and product management", "Customer order tracking", "POS-ready order synchronization", "Delivery operations and fulfilment", "Advanced food analytics", "Meal pass management"],
    ADDON_HOTEL_SPA_STARTER: ["Spa appointments & treatment calendar", "Therapists & treatment rooms", "Offline Desktop Reception & Spa POS", "Hotel guest room folio charging"],
    ADDON_HOTEL_SPA_PRO: ["Everything in Hotel Spa Starter", "Therapist commissions & payroll bridge", "Memberships & prepaid packages", "Treatment consumables & batch expiry", "Online spa booking widget", "Hotel guest room folio charging"],
    ADDON_HOTEL_SPA_BUSINESS: ["Everything in Hotel Spa Pro", "Multi-location spa management", "Centralized spa inventory & transfers", "Branch analytics & reporting"],
    ADDON_HOTEL_SPA_ENTERPRISE: ["Multi-property hotel group spa suite", "Custom therapist & room limits", "Dedicated onboarding & SLA"],
    SERVICE_STANDARD_SETUP: ["Property configuration review", "Initial operating checklist", "Core outlet and user setup guidance", "Go-live readiness review"],
    SERVICE_PROFESSIONAL_ONBOARDING: ["Guided property configuration", "Front Desk and POS workflow setup", "Staff onboarding sessions", "Go-live support and handover"],
    SERVICE_ENTERPRISE_ONBOARDING: ["Multi-property implementation planning", "Governance and permissions design", "Data and integration coordination", "Milestone-based enterprise go-live"],
    SERVICE_DATA_MIGRATION: ["Source-data assessment", "Validated import template", "Data quality and exception review", "Migration sign-off report"],
    SERVICE_ONSITE_TRAINING: ["On-site staff training day", "Role-based operating exercises", "Front Desk and POS practice", "Attendance and handover record"],
    SERVICE_CUSTOM_REPORTS: ["Requirements discovery", "Report specification and design", "Secure data validation", "Acceptance review and handover"],
    SERVICE_CUSTOM_INTEGRATION: ["Integration requirements review", "Technical design and credentials plan", "Build and acceptance testing", "Production handover documentation"],
    SERVICE_PREMIUM_SUPPORT: ["Priority support queue", "Defined response targets", "Operational issue coordination", "Monthly service review"],
    SERVICE_ACCOUNT_MANAGER: ["Named LodgeCore contact", "Implementation and adoption planning", "Regular commercial reviews", "Escalation coordination"],
  };
  return mapped[code] || product.modules?.map(m => m.name) || ["Defined capability scope", "Configuration guidance", "Operational support documentation", "Post-activation review"];
}

const ADDON_DESCRIPTIONS: Record<string, string> = {
  SERVICE_STANDARD_SETUP: "Optional assisted implementation. Self-service setup, standard documentation and the initial setup guide are included with every LodgeCore plan.",
  SERVICE_PROFESSIONAL_ONBOARDING: "A guided implementation for hotels that want configuration, training and go-live support handled by LodgeCore.",
  SERVICE_ENTERPRISE_ONBOARDING: "A contracted implementation for enterprise hotel groups with negotiated scope and delivery milestones.",
  SERVICE_DATA_MIGRATION: "LodgeCore specialists prepare, validate and import approved hotel data under a documented migration scope.",
  SERVICE_ONSITE_TRAINING: "On-site staff training delivered after an approved schedule and scope.",
  SERVICE_CUSTOM_REPORTS: "A scoped report-development engagement delivered after requirements and acceptance criteria are approved.",
  SERVICE_CUSTOM_INTEGRATION: "A scoped integration project with agreed technical requirements, delivery milestones and acceptance testing.",
  SERVICE_PREMIUM_SUPPORT: "Optional high-touch support with monthly recurring billing after approval. Standard support remains included.",
  SERVICE_ACCOUNT_MANAGER: "Optional dedicated account management with monthly recurring billing after approval.",
  ADDON_FOOD_COMMERCE: "A complete digital ordering channel for hospitality businesses, including delivery, advanced analytics and meal passes, connected to LodgeCore operations and POS.",
  ADDON_FOOD_STANDALONE: "A self-contained food ordering operation with delivery, advanced analytics and meal passes for businesses that need commerce without a LodgeCore hotel plan.",
  ADDON_FOOD_ANALYTICS: "Advanced reporting for food revenue, products, categories, order channels and operational performance.",
  ADDON_FOOD_DELIVERY: "Coordinate delivery areas, fees, drivers and customer fulfilment from one operational workspace.",
  ADDON_FOOD_MEAL_PASS: "Issue and manage prepaid meal entitlements with controlled redemption and clear usage history.",
  ADDON_EXTRA_TERMINAL: "Add licensed POS capacity to an existing outlet. Each terminal is tied to one outlet and property and retains its assigned identity for offline operation.",
  ADDON_BEDS24: "Connect Beds24 to synchronize reservations, rates and availability for a selected property.",
  ADDON_BOOKING_ENGINE: "Accept direct reservations through a branded booking experience connected to LodgeCore availability and rates.",
  ADDON_CORPORATE_API: "A governed partner API for contracted corporate booking, rates, invoices and reservation operations.",
  ADDON_CUSTOM_DOMAIN: "Use a branded booking domain with verified DNS and managed SSL for a property's public booking experience.",
  ADDON_CUSTOM_WEBSITE_API: "A standalone website project powered by LodgeCore's public API, delivered through an approved implementation scope.",
  ADDON_CUSTOM_WEBSITE_PMS: "A PMS-connected website project with live LodgeCore integration, brand direction and launch support.",
  ADDON_REACH: "List a property in LodgeCore's referral network and track attributable booking activity and campaign performance.",
};

function addOnDescription(product: Product) {
  if (product.metadata && typeof product.metadata === "object" && !Array.isArray(product.metadata)) {
    const value = (product.metadata as Record<string, unknown>).billingDescription;
    if (typeof value === "string" && value.trim()) return value;
  }
  if (product.metadata && typeof product.metadata === "object" && !Array.isArray(product.metadata)) {
    const value = (product.metadata as Record<string, unknown>).description;
    if (typeof value === "string" && value.trim()) return value;
  }
  return ADDON_DESCRIPTIONS[product.code] ?? "Extend your LodgeCore operation with a focused capability module.";
}

function isPropertyScoped(product: Product) {
  return product.metadata && typeof product.metadata === "object" && !Array.isArray(product.metadata) && (product.metadata as Record<string, unknown>).unit === "PROPERTY";
}

function isRecommended(product: Product) {
  return Boolean(product.metadata && typeof product.metadata === "object" && !Array.isArray(product.metadata)
    && (product.metadata as Record<string, unknown>).recommended === true);
}

function isStandaloneEligible(product: Product) {
  return Boolean(product.metadata && typeof product.metadata === "object" && !Array.isArray(product.metadata)
    && (product.metadata as Record<string, unknown>).standaloneEligible === true);
}

function planFeatures(plan: Plan): { feature: string; included: boolean | string }[] {
  const code = plan.code.toUpperCase();
  if (code.startsWith("SPA_") || code.startsWith("PLAN_SPA_")) {
    const isStarter = code.includes("STARTER");
    const isProfessional = code.includes("PROFESSIONAL");
    const isBusiness = code.includes("BUSINESS");
    const isEnterprise = code.includes("ENTERPRISE");
    const all = [
      { feature: "Spa appointments & calendar", starter: true, pro: true, biz: true, ent: true },
      { feature: "Therapists & treatment rooms", starter: "Up to 3 / 2", pro: "Up to 10 / 5", biz: "Up to 25 / 15", ent: "Custom" },
      { feature: "Offline Desktop Reception & Spa POS", starter: true, pro: true, biz: true, ent: true },
      { feature: "Retail products & inventory", starter: true, pro: true, biz: true, ent: true },
      { feature: "Therapist commissions", starter: false, pro: true, biz: true, ent: true },
      { feature: "Memberships & prepaid packages", starter: false, pro: true, biz: true, ent: true },
      { feature: "Consumables & batch/expiry tracking", starter: false, pro: true, biz: true, ent: true },
      { feature: "Online spa appointment booking", starter: false, pro: true, biz: true, ent: true },
      { feature: "Multi-branch & central inventory", starter: false, pro: false, biz: "Up to 3 locations", ent: "Unlimited" },
    ];
    return all.map((f) => {
      const val = isEnterprise ? f.ent : isBusiness ? f.biz : isProfessional ? f.pro : isStarter ? f.starter : f.starter;
      return { feature: typeof val === "string" ? `${f.feature}: ${val}` : f.feature, included: Boolean(val) };
    });
  }
  const isStarter = code.includes("ESSENTIAL") || code.includes("STARTER");
  const isProfessional = code.includes("PROFESSIONAL");
  const isBusiness = code.includes("BUSINESS");
  const isEnterprise = code.includes("ENTERPRISE");
  const all = [
    { feature: "Front desk & reservations", essential: true, professional: true, enterprise: true },
    { feature: "Tape chart & room assignment", essential: true, professional: true, enterprise: true },
    { feature: "Guest profiles & folios", essential: true, professional: true, enterprise: true },
    { feature: "Check-in & check-out", essential: true, professional: true, enterprise: true },
    { feature: "Night audit engine", essential: true, professional: true, enterprise: true },
    { feature: "Basic occupancy reports", essential: true, professional: true, enterprise: true },
    { feature: "Offline engine", essential: true, professional: true, enterprise: true },
    { feature: "Point of sale (POS + KDS)", essential: false, professional: true, enterprise: true },
    { feature: "Housekeeping management", essential: false, professional: true, enterprise: true },
    { feature: "Maintenance tracking", essential: false, professional: true, enterprise: true },
    { feature: "Inventory & procurement", essential: false, professional: true, enterprise: true },
    { feature: "Events & banqueting", essential: false, professional: true, enterprise: true },
    { feature: "Direct booking engine", essential: false, professional: true, enterprise: true },
    { feature: "Finance & accounting", essential: "Basic", professional: true, enterprise: true },
    { feature: "FIRS tax compliance", essential: false, professional: false, enterprise: true },
    { feature: "Guest loyalty & CRM", essential: false, professional: false, enterprise: true },
    { feature: "Channel Manager & OTA connectivity", essential: false, professional: false, enterprise: true },
    { feature: "AI revenue management", essential: false, professional: false, enterprise: true },
    { feature: "Multi-property dashboard", essential: false, professional: false, enterprise: true },
    { feature: "RBAC & audit controls", essential: false, professional: false, enterprise: true },
    { feature: "Open API & SSO", essential: false, professional: false, enterprise: true },
    { feature: "Dedicated account manager", essential: false, professional: false, enterprise: true },
  ];

  return all.map(f => ({
    feature: f.feature,
    included: isEnterprise ? !!f.enterprise : isBusiness ? (f.feature !== "AI revenue management" ? !!(f.enterprise || f.professional) : false) : isProfessional ? !!f.professional : isStarter ? !!f.essential : false,
  }));
}

function planLimits(plan: Plan): { label: string; value: string }[] {
  if (!plan.metadata || typeof plan.metadata !== "object" || Array.isArray(plan.metadata)) return [];
  return Object.entries(plan.metadata as Record<string, unknown>)
    .filter(([key, v]) => key.toLowerCase() !== "version" && v !== null && v !== undefined)
    .map(([k, v]) => ({ label: labelify(k), value: String(v) === "null" ? "Unlimited" : String(v) }));
}

const PLAN_TIER: Record<string, { badge: string; color: string; dim: string; glow: string; icon: string }> = {
  ESSENTIAL: { badge: "Starter", color: "#00d4e8", dim: "rgba(0,212,232,0.08)", glow: "rgba(0,212,232,0.2)", icon: "◈" },
  STARTER: { badge: "Starter", color: "#00d4e8", dim: "rgba(0,212,232,0.08)", glow: "rgba(0,212,232,0.2)", icon: "◈" },
  PROFESSIONAL: { badge: "Professional", color: "#3ef5a0", dim: "rgba(62,245,160,0.08)", glow: "rgba(62,245,160,0.2)", icon: "⬡" },
  BUSINESS: { badge: "Business", color: "#f5c542", dim: "rgba(245,197,66,0.08)", glow: "rgba(245,197,66,0.2)", icon: "◆" },
  ENTERPRISE: { badge: "Enterprise", color: "#a78bfa", dim: "rgba(167,139,250,0.08)", glow: "rgba(167,139,250,0.2)", icon: "▣" },
  ENTERPRISE_PLUS: { badge: "Enterprise Plus", color: "#f59eeb", dim: "rgba(245,158,235,0.08)", glow: "rgba(245,158,235,0.2)", icon: "✦" },
};

function getPlanTier(code: string) {
  const c = code.toUpperCase();
  if (c.includes("ENTERPRISE_PLUS")) return PLAN_TIER.ENTERPRISE_PLUS;
  if (c.includes("ENTERPRISE")) return PLAN_TIER.ENTERPRISE;
  if (c.includes("BUSINESS")) return PLAN_TIER.BUSINESS;
  if (c.includes("PROFESSIONAL")) return PLAN_TIER.PROFESSIONAL;
  if (c.includes("STARTER") || c.includes("ESSENTIAL")) return PLAN_TIER.STARTER;
  return PLAN_TIER[c] || { badge: code, color: "var(--accent)", dim: "var(--accent-dim)", glow: "var(--accent-glow)", icon: "◎" };
}

function planRank(code: string) {
  const normalized = code.toUpperCase();
  if (normalized.includes("ENTERPRISE_PLUS")) return 5;
  if (normalized.includes("ENTERPRISE")) return 4;
  if (normalized.includes("BUSINESS")) return 3;
  if (normalized.includes("PROFESSIONAL")) return 2;
  if (normalized.includes("STARTER") || normalized.includes("ESSENTIAL")) return 1;
  return 0;
}

/* ─────────────────────────────────────────────────────────────
   DETAIL DRAWER
───────────────────────────────────────────────────────────── */
function DetailDrawer({
  details,
  interval,
  onClose,
}: {
  details: { kind: "plan" | "addon"; value: Plan | Product };
  interval: "month" | "year";
  onClose: () => void;
}) {
  const value = details.value;
  const plan = details.kind === "plan" ? value as Plan : null;
  const product = details.kind === "addon" ? value as Product : null;
  const prices = product ? product.prices.filter(p => p.interval === interval || p.interval === "one_time") : [];
  const displayPrices = prices.length ? prices : product?.prices ?? [];
  const limits = plan ? planLimits(plan) : [];
  const features = plan ? planFeatures(plan) : [];
  const addonFeatures = product ? addOnFeatures(product) : [];
  const tier = plan ? getPlanTier(plan.code) : null;

  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, []);

  if (!mounted) return null;

  return createPortal(
    <div
      className="sub-modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="sub-modal-title"
    >
      <div className="sub-modal" onClick={e => e.stopPropagation()}>
        {/* Drawer header */}
        <div className="sub-modal-header">
          <div>
            <div className="sub-section-kicker">{details.kind === "plan" ? "Plan detail" : "Add-on detail"}</div>
            <h2 id="sub-modal-title" className="sub-modal-title">{value.name}</h2>
            <div style={{ fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--accent)", marginTop: 4 }}>
              {value.code}
            </div>
          </div>
          <button className="sub-modal-close" onClick={onClose} aria-label="Close details">
            <svg viewBox="0 0 14 14" fill="none" width="14">
              <path d="M1 1l12 12M13 1L1 13" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <div className="sub-modal-body">
          {/* Plan detail */}
          {plan && (
            <>
              {plan.description && (
                <p style={{ fontSize: 13, color: "var(--text-muted)", lineHeight: 1.75, marginBottom: 24 }}>
                  {plan.description}
                </p>
              )}

              {/* Tier highlights */}
              {tier && (
                <div className="sub-modal-tier-badge" style={{ background: tier.dim, border: `1px solid ${tier.glow}` }}>
                  <span style={{ fontSize: 20 }}>{tier.icon}</span>
                  <div>
                    <div style={{ color: tier.color, fontSize: 13, fontWeight: 700 }}>{tier.badge}</div>
                    <div style={{ color: "rgba(255,255,255,0.4)", fontSize: 11 }}>
                      {plan.code.toUpperCase().startsWith("SPA_") || plan.code.toUpperCase().startsWith("PLAN_SPA_")
                        ? plan.code.toUpperCase().includes("STARTER")
                          ? "1 spa location · Up to 3 therapists · 2 rooms"
                          : plan.code.toUpperCase().includes("PROFESSIONAL")
                            ? "1 spa location · Up to 10 therapists · 5 rooms"
                            : plan.code.toUpperCase().includes("BUSINESS")
                              ? "Up to 3 spa locations · Up to 25 therapists · 15 rooms"
                              : "Custom spa locations, therapists and room limits"
                        : plan.code.toUpperCase() === "ESSENTIAL" || plan.code.toUpperCase() === "STARTER"
                          ? "Up to 20 rooms · Up to 10 users"
                          : plan.code.toUpperCase() === "PROFESSIONAL"
                            ? "Up to 50 rooms · Up to 30 users"
                            : plan.code.toUpperCase() === "BUSINESS"
                              ? "Up to 100 rooms · Up to 60 users"
                              : "Custom room and user limits"}
                    </div>
                  </div>
                </div>
              )}

              {/* Feature list */}
              <DrawerSection title="Platform capabilities">
                <div className="sub-modal-features">
                  {features.map(f => (
                    <div key={f.feature} className="sub-modal-feature-row">
                      <span style={{
                        width: 16, height: 16, borderRadius: 4,
                        background: f.included ? "rgba(62,245,160,0.12)" : "rgba(255,255,255,0.04)",
                        border: `1px solid ${f.included ? "rgba(62,245,160,0.3)" : "rgba(255,255,255,0.08)"}`,
                        display: "flex", alignItems: "center", justifyContent: "center",
                        fontSize: 9, color: f.included ? "#3ef5a0" : "rgba(255,255,255,0.2)",
                        flexShrink: 0,
                      }}>
                        {f.included ? "✓" : "—"}
                      </span>
                      <span style={{ color: f.included ? "var(--text-secondary)" : "rgba(255,255,255,0.25)", fontSize: 12 }}>
                        {f.feature}
                      </span>
                    </div>
                  ))}
                </div>
              </DrawerSection>

              {/* Included products */}
              {plan.items.length > 0 && (
                <DrawerSection title="Included catalogue items">
                  {plan.items.map(item => (
                    <div key={item.id} style={{
                      display: "flex", justifyContent: "space-between", alignItems: "center",
                      padding: "10px 0", borderBottom: "1px solid var(--border)",
                      fontSize: 13, color: "var(--text-secondary)",
                    }}>
                      <span>{item.product.name} {!item.required && <span className="portal-badge badge-inactive" style={{ marginLeft: 6 }}>Optional</span>}</span>
                      <span style={{ color: "var(--text-muted)", fontSize: 12 }}>
                        {item.includedQty === null ? "Unlimited" : `${item.includedQty} included`}
                      </span>
                    </div>
                  ))}
                </DrawerSection>
              )}

              {/* Limits */}
              {limits.length > 0 && (
                <DrawerSection title="Plan limits">
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                    {limits.map(lim => (
                      <div key={lim.label} style={{
                        padding: "12px 14px",
                        border: "1px solid var(--border)",
                        borderRadius: 10,
                        background: "rgba(255,255,255,0.02)",
                      }}>
                        <div style={{ fontSize: 10, fontFamily: "var(--font-mono)", color: "var(--text-muted)", letterSpacing: "0.1em", textTransform: "uppercase" }}>
                          {lim.label}
                        </div>
                        <div style={{ color: "var(--text-primary)", marginTop: 6, fontSize: 14, fontWeight: 700 }}>
                          {lim.value}
                        </div>
                      </div>
                    ))}
                  </div>
                </DrawerSection>
              )}
            </>
          )}

          {/* Add-on detail */}
          {product && (
            <>
              <DrawerSection title="Key capabilities">
                <div className="sub-modal-features">
                  {addonFeatures.map(f => (
                    <div key={f} className="sub-modal-feature-row">
                      <span style={{
                        width: 16, height: 16, borderRadius: 4,
                        background: "rgba(0,212,232,0.1)", border: "1px solid rgba(0,212,232,0.25)",
                        display: "flex", alignItems: "center", justifyContent: "center",
                        fontSize: 9, color: "var(--accent)", flexShrink: 0,
                      }}>✓</span>
                      <span style={{ color: "var(--text-secondary)", fontSize: 12 }}>{f}</span>
                    </div>
                  ))}
                </div>
              </DrawerSection>

              {product.modules && product.modules.length > 0 && (
                <DrawerSection title="Module breakdown">
                  {product.modules.map(mod => (
                    <div key={mod.id} style={{
                      padding: "12px 14px", border: "1px solid var(--border)",
                      borderRadius: 10, marginBottom: 8, background: "rgba(255,255,255,0.02)",
                    }}>
                      <div style={{ color: "var(--text-primary)", fontSize: 13, fontWeight: 600 }}>{mod.name}</div>
                      <div style={{ fontFamily: "var(--font-mono)", fontSize: 9, color: "var(--accent)", marginTop: 2, letterSpacing: "0.1em" }}>{mod.code}</div>
                      {mod.description && (
                        <div style={{ color: "var(--text-muted)", fontSize: 12, lineHeight: 1.6, marginTop: 6 }}>{mod.description}</div>
                      )}
                    </div>
                  ))}
                </DrawerSection>
              )}

              <DrawerSection title="Pricing">
                {displayPrices.length ? (
                  displayPrices.map(p => (
                    <div key={p.id} style={{
                      padding: "14px 16px", border: "1px solid var(--border-strong)",
                      borderRadius: 10, background: "var(--accent-dim)",
                      display: "flex", justifyContent: "space-between", alignItems: "center",
                    }}>
                      <div>
                        <div style={{ fontSize: 20, fontWeight: 800, color: "var(--text-primary)", letterSpacing: "-0.04em" }}>
                          {money(p.amount, p.currency.toUpperCase())}
                        </div>
                        <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2 }}>{p.interval === "one_time" ? "per approved request" : `per ${p.interval}`}</div>
                      </div>
                      <span className="portal-badge badge-normal">{p.interval === "one_time" ? "Per request" : interval === "year" ? "Annual" : "Monthly"}</span>
                    </div>
                  ))
                ) : (
                  <p style={{ color: "var(--text-muted)", fontSize: 13 }}>
                    Price not yet published for the selected billing interval.
                  </p>
                )}
              </DrawerSection>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

function PropertyScopeDialog({
  product,
  price,
  properties,
  selectedPropertyIds,
  onToggle,
  onClose,
  onContinue,
}: {
  product: Product;
  price: Price;
  properties: { id: string; name: string }[];
  selectedPropertyIds: string[];
  onToggle: (propertyId: string) => void;
  onClose: () => void;
  onContinue: () => void;
}) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = ""; };
  }, []);

  if (!mounted) return null;
  const total = price.amount * selectedPropertyIds.length;

  return createPortal(
    <div className="sub-modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-labelledby="property-scope-title">
      <div className="sub-modal sub-property-scope-modal" onClick={event => event.stopPropagation()}>
        <div className="sub-modal-header">
          <div>
            <div className="sub-section-kicker">Add-on activation</div>
            <h2 id="property-scope-title" className="sub-modal-title">Choose properties</h2>
            <p style={{ color: "var(--text-muted)", fontSize: 12, marginTop: 6, lineHeight: 1.5 }}>
              Select where {product.name} should be activated. Each selected property is billed separately.
            </p>
          </div>
          <button className="sub-modal-close" onClick={onClose} aria-label="Close property selection">
            <svg viewBox="0 0 14 14" fill="none" width="14"><path d="M1 1l12 12M13 1L1 13" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
          </button>
        </div>
        <div className="sub-modal-body">
          <div className="sub-scope-summary">
            <div>
              <div className="sub-scope-summary-label">Billing frequency</div>
              <div className="sub-scope-summary-value">{price.interval === "year" ? "Annual" : "Monthly"}</div>
            </div>
            <div>
              <div className="sub-scope-summary-label">Rate per property</div>
              <div className="sub-scope-summary-value">{money(price.amount, price.currency.toUpperCase())} / {price.interval}</div>
            </div>
            <div>
              <div className="sub-scope-summary-label">Selected total</div>
              <div className="sub-scope-summary-value sub-scope-summary-total">{money(total, price.currency.toUpperCase())}</div>
            </div>
          </div>

          <div className="sub-scope-dialog-heading">
            <span>Properties</span>
            <span>{selectedPropertyIds.length} of {properties.length} selected</span>
          </div>
          <div className="sub-scope-dialog-list">
            {properties.map(property => (
              <label key={property.id} className={`sub-scope-dialog-option${selectedPropertyIds.includes(property.id) ? " selected" : ""}`}>
                <input type="checkbox" checked={selectedPropertyIds.includes(property.id)} onChange={() => onToggle(property.id)} />
                <span className="sub-scope-dialog-check">{selectedPropertyIds.includes(property.id) ? "✓" : ""}</span>
                <span>{property.name}</span>
              </label>
            ))}
          </div>
          <div className="sub-scope-dialog-note">You will review and complete payment securely through Flutterwave.</div>
          <div className="sub-modal-actions">
            <button className="btn btn-outline btn-sm" onClick={onClose}>Cancel</button>
            <button className="btn btn-sm sub-plan-cta" disabled={!selectedPropertyIds.length} onClick={onContinue}>
              Continue to payment <span aria-hidden="true">→</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

type ReachActivationProperty = {
  id: string;
  name: string;
  eligible: boolean;
  program: {
    enabled: boolean;
    activationPaymentStatus: string;
    activationFeeAmount: number;
    activationFeeCurrency: string;
  } | null;
};

function ReachActivationDialog({ onClose }: { onClose: () => void }) {
  const [mounted, setMounted] = useState(false);
  const [properties, setProperties] = useState<ReachActivationProperty[]>([]);
  const [propertyId, setPropertyId] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
    document.body.style.overflow = "hidden";
    fetch("/api/portal/reach-activation", { cache: "no-store" })
      .then(async response => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Unable to load properties");
        setProperties(payload.properties || []);
        setPropertyId(payload.properties?.find((property: ReachActivationProperty) => property.eligible)?.id || payload.properties?.[0]?.id || "");
      })
      .catch(error => setMessage(error instanceof Error ? error.message : "Unable to load properties"))
      .finally(() => setLoading(false));
    return () => { document.body.style.overflow = ""; };
  }, []);

  if (!mounted) return null;
  const selected = properties.find(property => property.id === propertyId);

  async function activate() {
    if (!selected?.eligible || selected.program?.enabled) return;
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/portal/reach-activation", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ propertyId: selected.id }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Unable to start Reach activation");
      if (payload.checkoutUrl) window.location.assign(payload.checkoutUrl);
      else setMessage("Reach is already active for this property.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to start Reach activation");
      setBusy(false);
    }
  }

  return createPortal(
    <div className="sub-modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-labelledby="reach-activation-title">
      <div className="sub-modal sub-property-scope-modal" onClick={event => event.stopPropagation()}>
        <div className="sub-modal-header">
          <div>
            <div className="sub-section-kicker">Reach add-on</div>
            <h2 id="reach-activation-title" className="sub-modal-title">Choose a property</h2>
            <p style={{ color: "var(--text-muted)", fontSize: 12, marginTop: 6, lineHeight: 1.5 }}>
              Select the property where you want to activate LodgeCore Reach.
            </p>
          </div>
          <button className="sub-modal-close" onClick={onClose} aria-label="Close Reach activation">
            <svg viewBox="0 0 14 14" fill="none" width="14"><path d="M1 1l12 12M13 1L1 13" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
          </button>
        </div>
        <div className="sub-modal-body">
          {loading ? <p style={{ color: "var(--text-muted)", fontSize: 13 }}>Loading properties…</p> : properties.length === 0 ? (
            <p style={{ color: "var(--text-muted)", fontSize: 13 }}>Add an active property before activating Reach.</p>
          ) : (
            <>
              <div className="sub-scope-dialog-list">
                {properties.map(property => (
                  <label key={property.id} className={`sub-scope-dialog-option${property.id === propertyId ? " selected" : ""}`} style={!property.eligible ? { opacity: 0.62 } : undefined}>
                    <input type="radio" name="reach-property" checked={property.id === propertyId} onChange={() => setPropertyId(property.id)} />
                    <span className="sub-scope-dialog-check">{property.id === propertyId ? "✓" : ""}</span>
                    <span style={{ display: "grid", gap: 4 }}>
                      <span>{property.name}</span>
                      <span style={{ color: "var(--text-muted)", fontSize: 11 }}>
                        {property.program?.enabled ? "Reach is active" : property.eligible ? "Eligible for Reach" : "Requires Booking Engine, Standalone API, or Custom Website"}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
              <div className="sub-scope-dialog-note">After selection, payment opens securely in Flutterwave.</div>
              {message && <p role="alert" style={{ color: "#ff5f72", fontSize: 12, marginTop: 12 }}>{message}</p>}
              <div className="sub-modal-actions">
                <button className="btn btn-outline btn-sm" onClick={onClose}>Cancel</button>
                <button className="btn btn-sm sub-plan-cta" disabled={busy || !selected?.eligible || Boolean(selected?.program?.enabled)} onClick={() => void activate()}>
                  {busy ? "Opening Flutterwave…" : selected?.program?.enabled ? "Reach active" : "Continue to payment →"}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function DrawerSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section style={{ marginBottom: 24 }}>
      <div style={{
        fontSize: 10, fontFamily: "var(--font-mono)", fontWeight: 600,
        letterSpacing: "0.18em", textTransform: "uppercase",
        color: "var(--text-muted)", marginBottom: 12,
      }}>{title}</div>
      {children}
    </section>
  );
}

/* ─────────────────────────────────────────────────────────────
   PLAN CARD
───────────────────────────────────────────────────────────── */
function PlanCard({
  plan,
  interval,
  busy,
  onCheckout,
  onStartTrial,
  onDetails,
  currentPlanCode,
  isTrialing = false,
  isHighestPlan,
  trialEligible,
  discount,
}: {
  plan: Plan;
  interval: "month" | "year";
  busy: string | null;
  onCheckout: (key: string, priceIds: string[], planId: string) => void;
  onStartTrial: (planCode: string) => void;
  onDetails: () => void;
  currentPlanCode: string | null;
  isTrialing?: boolean;
  isHighestPlan: boolean;
  trialEligible: boolean;
  discount?: BillingDiscount;
}) {
  // Modules are bundled into a plan and intentionally have no standalone
  // prices. Only the plan product itself contributes to the checkout total.
  const billableItems = plan.items.filter(item => item.required && item.product.code.toUpperCase().startsWith("PLAN_"));
  const prices = billableItems.map(item => item.product.prices.find(p => p.interval === interval)).filter(Boolean) as Price[];
  const complete = prices.length === billableItems.length && billableItems.length > 0;
  const total = prices.reduce((s, p) => s + p.amount, 0);
  const discountedTotal = discount ? Math.round(total * (1 - discount.percentage / 100)) : total;
  const tier = getPlanTier(plan.code);
  const features = planFeatures(plan).filter(f => f.included).slice(0, 6);
  const limits = planLimits(plan);
  const isPopular = plan.code.toUpperCase() === "PROFESSIONAL";
  const isCustomPricing = plan.code.toUpperCase() === "ENTERPRISE_PLUS"
    || (typeof plan.metadata === "object" && plan.metadata !== null && !Array.isArray(plan.metadata)
      && (plan.metadata as Record<string, unknown>).customPricing === true);
  const currentRank = currentPlanCode ? planRank(currentPlanCode) : 0;
  const thisRank = planRank(plan.code);
  const isCurrent = Boolean(currentPlanCode && plan.code.toUpperCase() === currentPlanCode.toUpperCase());
  const isLowerPlan = !isTrialing && Boolean(currentRank && thisRank && thisRank < currentRank);
  const isUpgrade = Boolean(currentRank && thisRank > currentRank);
  const planLocked = !isTrialing && (isCurrent || isLowerPlan);

  return (
    <div className={`sub-plan-card${isPopular ? " sub-plan-card--popular" : ""}${isCurrent ? " sub-plan-card--current" : ""}${isLowerPlan ? " sub-plan-card--disabled" : ""}`} style={{
      "--plan-color": tier.color,
      "--plan-dim": tier.dim,
      "--plan-glow": tier.glow,
    } as React.CSSProperties}>
      {isPopular && (
        <div className="sub-plan-popular-badge">Most popular</div>
      )}
      {(isCurrent || isLowerPlan) && (
        <div className={`sub-plan-state-badge${isCurrent ? " sub-plan-state-badge--current" : ""}`}>
          {isCurrent ? (isTrialing ? "Active trial" : "Current plan") : "Lower tier"}
        </div>
      )}

      {/* Card header */}
      <div className="sub-plan-card-header" style={{ borderBottom: `1px solid ${tier.glow}` }}>
        <div className="sub-plan-tier-icon" style={{ background: tier.dim, color: tier.color }}>
          {tier.icon}
        </div>
        <div>
          <div className="sub-plan-name">{plan.name}</div>
          <div style={{ fontFamily: "var(--font-mono)", fontSize: 9, color: tier.color, letterSpacing: "0.15em", marginTop: 2 }}>
            {plan.code}
          </div>
        </div>
      </div>

      {/* Price */}
      <div className="sub-plan-price">
        {isCustomPricing ? (
          <div>
            <span className="sub-plan-price-pending">Custom pricing</span>
            <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>Contact support for a tailored quote</div>
          </div>
        ) : complete ? (
          <>
            {discount && <div style={{ color: "var(--text-muted)", fontSize: 12, textDecoration: "line-through", marginBottom: 3 }}>{money(total, prices[0]?.currency.toUpperCase() ?? "NGN")}</div>}
            <span className="sub-plan-price-amount" style={{ color: tier.color }}>{money(discountedTotal, prices[0]?.currency.toUpperCase() ?? "NGN")}</span>
            <span className="sub-plan-price-interval">/ {interval}</span>
            {discount && <div style={{ color: "var(--mint)", fontSize: 10, marginTop: 5, fontWeight: 700 }}>{discount.percentage}% organisation discount{discount.reason ? ` · ${discount.reason}` : ""}</div>}
          </>
        ) : (
          <span className="sub-plan-price-pending">Price pending</span>
        )}
        {interval === "year" && complete && (
          <div style={{ fontSize: 10, color: "var(--mint)", marginTop: 4 }}>
            2 months free vs monthly
          </div>
        )}
      </div>

      {/* Description */}
      <p className="sub-plan-desc">
        {plan.description ?? "A LodgeCore subscription package for your hospitality operation."}
      </p>

      {/* Limits chips */}
      {limits.length > 0 && (
        <div className="sub-plan-limits">
          {limits.slice(0, 3).map(lim => (
            <div key={lim.label} className="sub-plan-limit-chip" style={{ borderColor: tier.glow, background: tier.dim }}>
              <span style={{ color: "rgba(255,255,255,0.4)", fontSize: 9 }}>{lim.label}:</span>
              <span style={{ color: tier.color, fontSize: 10, fontWeight: 700 }}>{lim.value}</span>
            </div>
          ))}
        </div>
      )}

      {/* Features */}
      <div className="sub-plan-features">
        {features.map(f => (
          <div key={f.feature} className="sub-plan-feature">
            <span style={{ color: tier.color, fontSize: 10, flexShrink: 0 }}>✓</span>
            <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{f.feature}</span>
          </div>
        ))}
        {planFeatures(plan).filter(f => f.included).length > 6 && (
          <div style={{ fontSize: 11, color: tier.color, marginTop: 4, cursor: "pointer" }} onClick={onDetails}>
            +{planFeatures(plan).filter(f => f.included).length - 6} more capabilities →
          </div>
        )}
      </div>

      {/* Actions */}
      <div className="sub-plan-actions">
        <button className="btn btn-outline btn-sm" onClick={onDetails}>
          Full details
        </button>
        {isCustomPricing ? (
          <a
            className="btn btn-sm sub-plan-cta"
            style={{ flex: 1, background: tier.color, color: "#050c14", boxShadow: `0 4px 20px ${tier.glow}`, textAlign: "center" }}
            href="/portal/support"
          >
            Contact support →
          </a>
        ) : (
          <button
            className="btn btn-sm sub-plan-cta"
            style={{ flex: 1, background: planLocked ? "rgba(255,255,255,0.06)" : tier.color, color: planLocked ? "var(--text-muted)" : "#050c14", boxShadow: planLocked ? "none" : `0 4px 20px ${tier.glow}` }}
            disabled={busy !== null || (!trialEligible && !complete) || planLocked}
            onClick={() => trialEligible ? onStartTrial(plan.code) : onCheckout(`plan-${plan.id}`, prices.map(p => p.id), plan.id)}
          >
            {busy === `plan-${plan.id}` ? (trialEligible ? "Starting trial…" : "Opening checkout…") : trialEligible ? "Start 7-day trial" : !complete ? "Price not available" : isCurrent ? (isTrialing ? "Subscribe now →" : "Current plan") : isLowerPlan ? "Unavailable" : isUpgrade ? (isHighestPlan ? "Upgrade →" : "Update plan →") : "Subscribe →"}
          </button>
        )}
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────
   ADD-ON CARD
───────────────────────────────────────────────────────────── */
function ExtraTerminalDialog({ product, interval, busy, onClose, onCheckout }: { product?: Product; interval: "month" | "year"; busy: string | null; onClose: () => void; onCheckout: (quantity: number) => void }) {
  const [quantity, setQuantity] = useState(1);
  const price = product?.prices.find(item => item.interval === interval) ?? product?.prices[0];
  if (!product || !price) return null;
  const total = price.amount * quantity;
  return createPortal(<div className="sub-modal-backdrop" onClick={onClose} role="dialog" aria-modal="true"><div className="sub-modal" onClick={event => event.stopPropagation()}><div className="sub-modal-header"><div><div className="sub-section-kicker">POS capacity</div><h2 className="sub-modal-title">Add POS terminals</h2><p className="sub-modal-copy">Extend your Professional workspace with additional terminals. Each terminal is billed separately on the selected billing interval.</p></div><button className="sub-modal-close" onClick={onClose} aria-label="Close">×</button></div><div className="sub-scope-summary"><div><div className="sub-scope-summary-label">Unit price</div><div className="sub-scope-summary-value">{money(price.amount, price.currency)} / {interval}</div></div><div><div className="sub-scope-summary-label">Quantity</div><div className="sub-scope-summary-value"><input type="number" min={1} max={25} value={quantity} onChange={event => setQuantity(Math.max(1, Math.min(25, Number(event.target.value) || 1)))} style={{ width: 70, border: '1px solid var(--border)', borderRadius: 8, background: 'rgba(255,255,255,.04)', color: 'var(--text-primary)', padding: '7px 8px' }} /></div></div><div><div className="sub-scope-summary-label">New recurring total</div><div className="sub-scope-summary-value sub-scope-summary-total">{money(total, price.currency)} / {interval}</div></div></div><div style={{ padding: 14, border: '1px solid var(--border)', borderRadius: 12, color: 'var(--text-muted)', fontSize: 12, lineHeight: 1.6 }}>Your current terminals remain included. This purchase adds {quantity} extra licensed terminal{quantity === 1 ? '' : 's'} to your organisation after successful Flutterwave payment.</div><div className="sub-modal-actions"><button className="btn btn-outline btn-sm" onClick={onClose} disabled={busy !== null}>Cancel</button><button className="btn btn-primary btn-sm" onClick={() => onCheckout(quantity)} disabled={busy !== null}>{busy ? 'Opening checkout…' : `Continue to payment · ${money(total, price.currency)}`}</button></div></div></div>, document.body);
}

function AddOnCard({
  product,
  interval,
  busy,
  onCheckout,
  onSpecialAddon,
  onRequestService,
  onDetails,
  canSubscribe,
  prerequisiteReady = true,
  scopeReady,
  isActive,
  discount,
}: {
  product: Product;
  interval: "month" | "year";
  busy: string | null;
  onCheckout: (key: string, priceIds: string[], quantity?: number) => void;
  onSpecialAddon?: () => void;
  onRequestService?: () => void;
  onDetails: () => void;
  canSubscribe: boolean;
  prerequisiteReady?: boolean;
  scopeReady: boolean;
  isActive: boolean;
  discount?: BillingDiscount;
}) {
  const price = product.prices.find(p => p.interval === interval) ?? product.prices.find(p => p.interval === "one_time") ?? product.prices[0];
  const isPropertyPriced = product.metadata && typeof product.metadata === "object" && !Array.isArray(product.metadata) && (product.metadata as Record<string, unknown>).unit === "PROPERTY";
  const key = `addon-${product.id}`;
  const features = addOnFeatures(product);
  const isReach = product.code === "ADDON_REACH";
  const isExtraTerminal = product.code === "ADDON_EXTRA_TERMINAL";
  const requiresApproval = Boolean(product.metadata && typeof product.metadata === "object" && !Array.isArray(product.metadata) && (product.metadata as Record<string, unknown>).requiresApproval === true);
  const requestBased = Boolean(
    (product.metadata && typeof product.metadata === "object" && !Array.isArray(product.metadata) && (product.metadata as Record<string, unknown>).requestBased === true)
    || (product.code.startsWith("SERVICE_") && requiresApproval && price?.interval === "one_time"),
  );
  const canPurchaseWithoutBasePlan = isStandaloneEligible(product);
  const discountedAmount = price && discount ? Math.round(price.amount * (1 - discount.percentage / 100)) : price?.amount;

  return (
    <div className={`sub-addon-card${isActive ? " sub-addon-card--active" : ""}`}>
      <div className="sub-addon-header">
        <div className="sub-addon-icon">
          <span style={{ fontSize: 18 }}>
            {product.code.includes("INTELLIGENCE") ? "◈"
              : product.code.includes("GUEST") ? "✦"
              : product.code.includes("ACCESS") ? "⟳"
              : product.code.includes("CHANNEL") ? "◎"
              : "◇"}
          </span>
        </div>
        <div>
          <div className="sub-addon-name">{product.name}</div>
          {isRecommended(product) && <span className="sub-addon-status" style={{ color: "#f5c542" }}>Recommended</span>}
          {isActive && <span className="sub-addon-status">Active</span>}
          <div style={{ fontFamily: "var(--font-mono)", fontSize: 9, color: "var(--accent)", letterSpacing: "0.12em", marginTop: 2 }}>
            {product.code}
          </div>
        </div>
      </div>

      <div className="sub-addon-features">
        {features.slice(0, 4).map(f => (
          <div key={f} className="sub-addon-feature">
            <span style={{ color: "var(--accent)", fontSize: 9, flexShrink: 0 }}>✓</span>
            <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{f}</span>
          </div>
        ))}
      </div>

      <p className="sub-addon-desc">{addOnDescription(product)}</p>

      <div className="sub-addon-price">
        {price ? (
          <>
            {discount && <div style={{ color: "var(--text-muted)", fontSize: 12, textDecoration: "line-through", marginBottom: 3 }}>{money(price.amount, price.currency.toUpperCase())}</div>}
            <span className="sub-addon-price-amount">{money(discountedAmount ?? price.amount, price.currency.toUpperCase())}</span>
            <span className="sub-addon-price-interval">{price.interval === "one_time" ? "per approved request" : isPropertyPriced ? `/ property / ${price.interval}` : `/ ${price.interval}`}</span>
            {discount && <div style={{ color: "var(--mint)", fontSize: 10, marginTop: 5, fontWeight: 700 }}>{discount.percentage}% organisation discount{discount.reason ? ` · ${discount.reason}` : ""}</div>}
          </>
        ) : (
          <span style={{ color: "var(--text-muted)", fontSize: 13 }}>Price pending</span>
        )}
      </div>

      <div className="sub-addon-actions">
        <button className="btn btn-outline btn-sm" onClick={onDetails}>Details</button>
        <button
          className="btn btn-outline btn-sm sub-addon-cta"
          style={{ flex: 1 }}
          disabled={busy !== null || !price || (!canSubscribe && !canPurchaseWithoutBasePlan) || !prerequisiteReady || !scopeReady || (isActive && !requestBased)}
          onClick={() => price && (onRequestService ? onRequestService() : onSpecialAddon ? onSpecialAddon() : onCheckout(key, [price.id]))}
        >
          {busy === key ? "Opening…" : requestBased ? "Request again →" : isActive ? "Active add-on" : isReach ? "Configure Reach →" : isExtraTerminal ? "Choose terminals →" : !prerequisiteReady ? "Professional plan + website required" : (!canSubscribe && !canPurchaseWithoutBasePlan) ? "Base plan required" : !scopeReady ? "No property available" : price ? requiresApproval ? "Request approval →" : ["ADDON_CUSTOM_WEBSITE_API", "ADDON_CUSTOM_WEBSITE_PMS"].includes(product.code) ? "Design my website →" : product.code === "ADDON_CUSTOM_DOMAIN" ? "Check domain →" : "Add on →" : "Unavailable"}
        </button>
      </div>
    </div>
  );
}

function InitialSubscriptionDialog({
  plan,
  interval,
  basePrice,
  addOns,
  property,
  busy,
  onClose,
  onContinue,
}: {
  plan: Plan;
  interval: "month" | "year";
  basePrice: Price;
  addOns: Product[];
  property?: { id: string; name: string };
  busy: boolean;
  onClose: () => void;
  onContinue: (priceIds: string[], propertyIds: string[]) => void;
}) {
  const options = addOns.map(product => ({
    product,
    price: product.prices.find(price => price.interval === interval),
  })).filter((option): option is { product: Product; price: Price } => Boolean(option.price))
    .filter(option => {
      const metadata = option.product.metadata;
      return metadata && typeof metadata === "object" && !Array.isArray(metadata)
        && (metadata as Record<string, unknown>).sellable === true
        && (metadata as Record<string, unknown>).requiresApproval !== true
        && !(metadata as Record<string, unknown>).minimumPlanCode
        && !Array.isArray((metadata as Record<string, unknown>).requiredPlanCodes)
        && !Array.isArray((metadata as Record<string, unknown>).requiredProducts)
        && !Array.isArray((metadata as Record<string, unknown>).requiredAnyProducts);
    });
  const [selected, setSelected] = useState<string[]>([]);
  const selectedOptions = options.filter(option => selected.includes(option.product.id));
  const total = basePrice.amount + selectedOptions.reduce((sum, option) => sum + option.price.amount, 0);

  return createPortal(
    <div className="sub-modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-labelledby="initial-subscription-title">
      <div className="sub-modal" onClick={event => event.stopPropagation()} style={{ maxWidth: 720 }}>
        <div className="sub-modal-header">
          <div>
            <div className="sub-section-kicker">First subscription review</div>
            <h2 id="initial-subscription-title" className="sub-modal-title">{plan.name} plan</h2>
            <p className="sub-modal-copy">Review what is included, then optionally add verified capability packs before payment.</p>
          </div>
          <button className="sub-modal-close" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="sub-modal-body">
          <div className="sub-scope-summary">
            <div><div className="sub-scope-summary-label">Plan</div><div className="sub-scope-summary-value">{money(basePrice.amount, basePrice.currency)} / {interval}</div></div>
            <div><div className="sub-scope-summary-label">Property</div><div className="sub-scope-summary-value">{property?.name ?? "Your first property"}</div></div>
            <div><div className="sub-scope-summary-label">Initial total</div><div className="sub-scope-summary-value sub-scope-summary-total">{money(total, basePrice.currency)} / {interval}</div></div>
          </div>

          <DrawerSection title="Included with your plan">
            <div className="sub-modal-features">
              {planFeatures(plan).filter(feature => feature.included).slice(0, 10).map(feature => <div key={feature.feature} className="sub-modal-feature-row"><span style={{ color: "var(--mint)" }}>✓</span><span style={{ color: "var(--text-secondary)", fontSize: 12 }}>{feature.feature}</span></div>)}
            </div>
            <p style={{ color: "var(--text-muted)", fontSize: 11, lineHeight: 1.6, marginTop: 12 }}>Your room, user, outlet and terminal allowances are shown in the plan details. Security, standard updates, backups, data export and offline desktop capability are included.</p>
          </DrawerSection>

          <DrawerSection title="Optional add-ons for this first subscription">
            {options.length ? <div style={{ display: "grid", gap: 9 }}>{options.map(option => { const checked = selected.includes(option.product.id); return <label key={option.product.id} className={`sub-scope-dialog-option${checked ? " selected" : ""}`}><input type="checkbox" checked={checked} onChange={() => setSelected(current => checked ? current.filter(id => id !== option.product.id) : [...current, option.product.id])} /><span className="sub-scope-dialog-check">{checked ? "✓" : ""}</span><span style={{ flex: 1 }}><strong style={{ display: "block", color: "var(--text-secondary)" }}>{option.product.name}</strong><span style={{ display: "block", color: "var(--text-muted)", fontSize: 11, marginTop: 3 }}>{addOnDescription(option.product)}</span></span><span style={{ color: "var(--accent)", fontSize: 12, whiteSpace: "nowrap" }}>{money(option.price.amount, option.price.currency)} / {interval}</span></label>; })}</div> : <p style={{ color: "var(--text-muted)", fontSize: 12 }}>No additional self-service add-ons are published for this billing interval. Approval-based services can be requested after your account is configured.</p>}
            <p style={{ color: "var(--text-muted)", fontSize: 11, lineHeight: 1.6, marginTop: 12 }}>Selected add-ons are billed with this subscription and renew on the same interval. You can manage them later from your subscription workspace.</p>
          </DrawerSection>

          <div className="sub-modal-actions"><button className="btn btn-outline btn-sm" onClick={onClose} disabled={busy}>Back</button><button className="btn btn-primary btn-sm" onClick={() => onContinue([basePrice.id, ...selectedOptions.map(option => option.price.id)], property ? [property.id] : [])} disabled={busy}>{busy ? "Opening secure checkout…" : `Continue to payment · ${money(total, basePrice.currency)}`}</button></div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/* ─────────────────────────────────────────────────────────────
   MAIN CATALOGUE
───────────────────────────────────────────────────────────── */
export default function SubscriptionCatalogue({
  plans,
  addOns,
  discounts,
  properties,
  activeAddonCodes,
  activeAddonPropertyIds,
  currentPlanCode,
  isTrialing = false,
  hasActiveBaseSubscription,
  trialEligible,
}: {
  plans: Plan[];
  addOns: Product[];
  discounts: BillingDiscount[];
  properties: { id: string; name: string }[];
  activeAddonCodes: string[];
  activeAddonPropertyIds: Record<string, string[]>;
  currentPlanCode: string | null;
  isTrialing?: boolean;
  hasActiveBaseSubscription: boolean;
  trialEligible: boolean;
}) {
  const [interval, setInterval] = useState<"month" | "year">("month");
  const [selectedPropertyIds, setSelectedPropertyIds] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState<{ kind: "plan" | "addon"; value: Plan | Product } | null>(null);
  const [scopeProduct, setScopeProduct] = useState<{ product: Product; key: string; priceIds: string[] } | null>(null);
  const [websiteModalOpen, setWebsiteModalOpen] = useState(false);
  const [domainModalOpen, setDomainModalOpen] = useState(false);
  const [reachModalOpen, setReachModalOpen] = useState(false);
  const [terminalModalOpen, setTerminalModalOpen] = useState(false);
  const [initialSubscription, setInitialSubscription] = useState<{ plan: Plan; basePrice: Price } | null>(null);
  const hasCommerceWebsitePrerequisite = activeAddonCodes.includes("ADDON_CUSTOM_WEBSITE_API") || activeAddonCodes.includes("ADDON_CUSTOM_WEBSITE_PMS");
  const foodCommercePrerequisiteReady = planRank(currentPlanCode ?? '') >= planRank('PROFESSIONAL') && hasCommerceWebsitePrerequisite;

  const [serviceRequests, setServiceRequests] = useState<ServiceRequest[]>([]);
  useEffect(() => { fetch("/api/billing/service-requests").then(response => response.ok ? response.json() : null).then(payload => setServiceRequests(payload?.requests ?? [])).catch(() => undefined); }, []);

  async function checkout(key: string, priceIds: string[], planId?: string, requestedPropertyIds = selectedPropertyIds.slice(0, 1), quantity = 1, serviceRequestId?: string) {
    if (!priceIds.length) return setError("This option does not have a published price for the selected billing interval yet.");
    setBusy(key);
    setError(null);
    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          priceIds,
          quantities: priceIds.map(() => quantity),
          planId,
          propertyIds: requestedPropertyIds,
          serviceRequestId,
          successUrl: `${window.location.origin}/portal/subscription?success=true`,
          cancelUrl: `${window.location.origin}/portal/subscription?cancelled=true`,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || typeof payload.url !== "string") throw new Error(payload.error || "Unable to open payment checkout");
      window.location.assign(payload.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to open payment checkout");
      setBusy(null);
    }
  }

  async function payServiceRequest(request: ServiceRequest) {
    const product = addOns.find(item => item.code === request.product.code);
    const price = product?.prices.find(item => item.id === request.priceId);
    if (!price) return setError("The approved service price is no longer available.");
    await checkout(`service-pay-${request.id}`, [price.id], undefined, [], request.quantity, request.id);
  }

  async function cancelServiceSubscription(request: ServiceRequest) {
    if (!request.serviceSubscription) return;
    setBusy(`service-cancel-${request.id}`); setError(null);
    try {
      const response = await fetch("/api/billing/service-subscriptions/cancel", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ subscriptionId: request.serviceSubscription.id }) });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "Unable to cancel recurring service");
      setServiceRequests(current => current.map(item => item.id === request.id ? { ...item, serviceSubscription: item.serviceSubscription ? { ...item.serviceSubscription, cancelAtPeriodEnd: true } : null } : item));
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to cancel recurring service"); }
    finally { setBusy(null); }
  }

  async function startTrial(planCode: string) {
    const key = `trial-${planCode}`;
    setBusy(key);
    setError(null);
    try {
      const response = await fetch("/api/portal/trial", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({ planCode }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "Unable to start your trial");
      window.location.assign("/portal/subscription?trial=started");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to start your trial");
      setBusy(null);
    }
  }

  async function requestService(product: Product) {
    const price = product.prices.find(item => item.interval === interval) ?? product.prices.find(item => item.interval === "one_time") ?? product.prices[0];
    if (!price) return setError("This service does not have a published price yet.");
    const propertyId = isPropertyScoped(product) ? properties[0]?.id : undefined;
    if (isPropertyScoped(product) && !propertyId) return setError("Add an active property before requesting this service.");
    const key = `service-request-${product.id}`;
    setBusy(key); setError(null);
    try {
      const response = await fetch("/api/billing/service-requests", { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() }, body: JSON.stringify({ productId: product.id, priceId: price.id, propertyId }) });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "Unable to submit service request");
      setError(payload.message || "Request submitted. HQ will review it and send a payment link.");
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to submit service request"); }
    finally { setBusy(null); }
  }

  function startAddonCheckout(product: Product, key: string, priceIds: string[], quantity = 1) {
    const propertyPriced = isPropertyScoped(product);
    if (!propertyPriced) return checkout(key, priceIds, undefined, [], quantity);
    if (!properties.length) return setError("Add a property before purchasing this add-on.");
    if (properties.length === 1) return checkout(key, priceIds, undefined, [properties[0].id], quantity);
    const activeProperties = new Set(activeAddonPropertyIds[product.code] ?? []);
    const availableProperties = properties.filter(property => !activeProperties.has(property.id));
    setSelectedPropertyIds((availableProperties.length ? availableProperties : properties).map(property => property.id));
    setScopeProduct({ product, key, priceIds });
  }

  function beginPlanCheckout(plan: Plan, priceIds: string[]) {
    const basePrice = plan.items.filter(item => item.required && item.product.code.toUpperCase().startsWith("PLAN_")).map(item => item.product.prices.find(price => price.id === priceIds[0])).find(Boolean);
    if (!basePrice) return checkout(`plan-${plan.id}`, priceIds, plan.id);
    setInitialSubscription({ plan, basePrice });
  }

  return (
    <div>
      {/* Catalogue header */}
      <div className="sub-catalogue-header">
        <div>
          <div className="sub-section-kicker">Self-service catalogue</div>
          <h2 className="sub-section-title">Choose your plan</h2>
          <p style={{ fontSize: 13, color: "var(--text-muted)", marginTop: 4, maxWidth: 520 }}>
            Select a plan and pay the resulting invoice through Flutterwave. Contact billing support for custom arrangements or multi-property pricing.
          </p>
        </div>
        <div className="sub-catalogue-controls">
          {/* Billing interval toggle */}
          <div className="sub-catalogue-control-group">
            <label style={{ fontSize: 11, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>Billing interval</label>
            <div className="sub-interval-toggle">
              <button
                className={`sub-interval-btn${interval === "month" ? " active" : ""}`}
                onClick={() => setInterval("month")}
              >
                Monthly
              </button>
              <button
                className={`sub-interval-btn${interval === "year" ? " active" : ""}`}
                onClick={() => setInterval("year")}
              >
                Annual
                <span className="sub-interval-save">Save 17%</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div className="sub-error-banner portal-card" role="alert" style={{ marginBottom: 20 }}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
            <circle cx="8" cy="8" r="7" stroke="#ff5f72" strokeWidth="1.4"/>
            <path d="M8 5v4M8 11v.5" stroke="#ff5f72" strokeWidth="1.5" strokeLinecap="round"/>
          </svg>
          {error}
        </div>
      )}

      <div className="portal-card" style={{ marginBottom: 24, padding: 18, borderColor: "rgba(62,245,160,.22)", background: "rgba(62,245,160,.04)" }}>
        <div className="sub-section-kicker" style={{ color: "var(--mint)" }}>Included with every plan</div>
        <div style={{ fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.7, marginTop: 6 }}>
          Self-service setup, standard documentation, security, updates, standard backups, data export and core hotel operations are included. Paid professional services are optional and require explicit HQ approval before payment.
        </div>
      </div>

      {serviceRequests.some(request => ["REQUESTED", "APPROVED", "PAYMENT_PENDING", "PAID", "COMPLETED"].includes(request.status)) && <div className="portal-card" style={{ marginBottom: 24, padding: 18 }}><div className="sub-section-kicker">Professional services</div><h3 style={{ margin: '6px 0' }}>Service requests</h3>{serviceRequests.filter(request => !["REJECTED", "CANCELLED"].includes(request.status)).map(request => <div key={request.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '12px 0', borderTop: '1px solid var(--border)' }}><div><strong>{request.product.name}</strong><div style={{ color: 'var(--text-muted)', fontSize: 12 }}>{request.property?.name || 'Organisation-wide'} · {request.status}{request.serviceSubscription ? ` · recurring ${request.serviceSubscription.status}` : ''}</div></div>{request.status === 'APPROVED' && <button className="btn btn-primary btn-sm" disabled={busy !== null} onClick={() => void payServiceRequest(request)}>Pay approved request</button>}{request.status === 'PAYMENT_PENDING' && <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>Payment pending</span>}{request.status === 'PAID' && request.serviceSubscription && ["ACTIVE", "PAST_DUE", "PENDING"].includes(request.serviceSubscription.status) && (request.serviceSubscription.cancelAtPeriodEnd ? <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>Cancels at period end</span> : <button className="btn btn-outline btn-sm" disabled={busy !== null} onClick={() => void cancelServiceSubscription(request)}>Cancel at period end</button>)}{request.status === 'PAID' && !request.serviceSubscription && <span style={{ color: 'var(--mint)', fontSize: 12 }}>Paid · fulfilment pending</span>}</div>)}</div>}

      {/* Plan cards */}
      <div className="sub-plans-grid">
        {plans.map(plan => (
          <PlanCard
            key={plan.id}
            plan={plan}
            interval={interval}
            busy={busy}
            onCheckout={(key, priceIds, planId) => { const selectedPlan = plans.find(candidate => candidate.id === planId); if (selectedPlan && !currentPlanCode) beginPlanCheckout(selectedPlan, priceIds); else checkout(key, priceIds, planId); }}
            onStartTrial={startTrial}
            onDetails={() => setDetails({ kind: "plan", value: plan })}
            currentPlanCode={currentPlanCode}
            isTrialing={isTrialing}
            isHighestPlan={planRank(plan.code) === Math.max(...plans.map(candidate => planRank(candidate.code)))}
            trialEligible={trialEligible}
            discount={discounts.find(discount => discount.planId === plan.id)}
          />
        ))}
      </div>

      {!plans.length && (
        <div className="sub-empty-state" style={{ margin: "32px 0" }}>
          <div className="sub-empty-icon">⬡</div>
          <div className="sub-empty-text">No plans are currently published. Contact the LodgeCore team to configure your subscription.</div>
        </div>
      )}

      {/* Add-ons section */}
      {addOns.length > 0 && (
        <div style={{ marginTop: 48 }}>
          <div className="sub-section-head" style={{ marginBottom: 24 }}>
            <div>
              <div className="sub-section-kicker">Optional expansion</div>
              <h2 className="sub-section-title">Capability add-ons</h2>
              <p style={{ fontSize: 13, color: "var(--text-muted)", marginTop: 4 }}>
                Extend your platform with targeted capability packs. Each add-on is billed separately and scoped to the selected property.
              </p>
            </div>
          </div>

          {!hasActiveBaseSubscription && (
            <div className="sub-error-banner portal-card" role="status" style={{ marginBottom: 20 }}>
              Select and activate a base plan before purchasing most capability add-ons. Standalone-eligible products can be purchased independently.
            </div>
          )}

          <div className="sub-addons-grid">
            {addOns.map(product => (
              <AddOnCard
                key={product.id}
                product={product}
                interval={interval}
                busy={busy}
                onCheckout={(key, priceIds, quantity) => startAddonCheckout(product, key, priceIds, quantity)}
                onSpecialAddon={["ADDON_CUSTOM_WEBSITE_API", "ADDON_CUSTOM_WEBSITE_PMS"].includes(product.code) ? () => setWebsiteModalOpen(true) : product.code === "ADDON_CUSTOM_DOMAIN" ? () => setDomainModalOpen(true) : product.code === "ADDON_REACH" ? () => setReachModalOpen(true) : product.code === "ADDON_EXTRA_TERMINAL" ? () => setTerminalModalOpen(true) : undefined}
                onRequestService={Boolean(product.metadata && typeof product.metadata === "object" && !Array.isArray(product.metadata) && (product.metadata as Record<string, unknown>).requiresApproval === true) ? () => void requestService(product) : undefined}
                canSubscribe={hasActiveBaseSubscription}
                prerequisiteReady={product.code !== 'ADDON_FOOD_COMMERCE' || foodCommercePrerequisiteReady}
                scopeReady={!isPropertyScoped(product) || properties.length > 0}
                isActive={product.code === "ADDON_EXTRA_TERMINAL" ? false : isPropertyScoped(product) ? properties.length > 0 && properties.every(property => (activeAddonPropertyIds[product.code] ?? []).includes(property.id)) : activeAddonCodes.includes(product.code)}
                discount={discounts.find(discount => discount.productId === product.id)}
                onDetails={() => setDetails({ kind: "addon", value: product })}
              />
            ))}
          </div>
        </div>
      )}

      {/* Detail Drawer */}
      {details && (
        <DetailDrawer
          details={details}
          interval={interval}
          onClose={() => setDetails(null)}
        />
      )}
      {scopeProduct && (
        <PropertyScopeDialog
          product={scopeProduct.product}
          price={scopeProduct.product.prices.find(price => price.id === scopeProduct.priceIds[0]) ?? scopeProduct.product.prices[0]!}
          properties={properties}
          selectedPropertyIds={selectedPropertyIds}
          onToggle={propertyId => setSelectedPropertyIds(current => current.includes(propertyId) ? current.filter(id => id !== propertyId) : [...current, propertyId])}
          onClose={() => setScopeProduct(null)}
          onContinue={() => { const selection = scopeProduct; setScopeProduct(null); void checkout(selection.key, selection.priceIds, undefined, selectedPropertyIds); }}
        />
      )}
      {websiteModalOpen && <CustomWebsiteAddonModal properties={properties} websitePrices={{ standalone: addOns.find(product => product.code === "ADDON_CUSTOM_WEBSITE_API")?.prices.find(price => price.interval === "one_time"), pms: addOns.find(product => product.code === "ADDON_CUSTOM_WEBSITE_PMS")?.prices.find(price => price.interval === "one_time") }} domainPrice={addOns.find(product => product.code === "ADDON_CUSTOM_DOMAIN")?.prices.find(price => price.interval === "month") ?? addOns.find(product => product.code === "ADDON_CUSTOM_DOMAIN")?.prices.find(price => price.interval === "year")} onError={message => setError(message || null)} initiallyOpen onClose={() => setWebsiteModalOpen(false)} />}
      {domainModalOpen && <CustomDomainAddonModal properties={properties} domainPrice={addOns.find(product => product.code === "ADDON_CUSTOM_DOMAIN")?.prices.find(price => price.interval === "month") ?? addOns.find(product => product.code === "ADDON_CUSTOM_DOMAIN")?.prices.find(price => price.interval === "year")} onError={message => setError(message || null)} onClose={() => setDomainModalOpen(false)} />}
      {reachModalOpen && <ReachActivationDialog onClose={() => setReachModalOpen(false)} />}
      {terminalModalOpen && <ExtraTerminalDialog product={addOns.find(product => product.code === "ADDON_EXTRA_TERMINAL")} interval={interval} busy={busy} onClose={() => setTerminalModalOpen(false)} onCheckout={(quantity) => { const product = addOns.find(item => item.code === "ADDON_EXTRA_TERMINAL"); const price = product?.prices.find(item => item.interval === interval) ?? product?.prices[0]; if (product && price) { setTerminalModalOpen(false); void startAddonCheckout(product, `addon-${product.id}`, [price.id], quantity); } }} />}
      {initialSubscription && <InitialSubscriptionDialog plan={initialSubscription.plan} interval={interval} basePrice={initialSubscription.basePrice} addOns={addOns} property={properties[0]} busy={busy !== null} onClose={() => setInitialSubscription(null)} onContinue={(priceIds, propertyIds) => { const selection = initialSubscription; setInitialSubscription(null); void checkout(`plan-${selection.plan.id}`, priceIds, selection.plan.id, propertyIds); }} />}
      <style>{`.sub-property-scope-modal{max-width:520px}.sub-scope-summary{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;padding:14px;border:1px solid var(--border);border-radius:12px;background:rgba(255,255,255,.025);margin-bottom:24px}.sub-scope-summary-label{font:10px var(--font-mono);letter-spacing:.08em;text-transform:uppercase;color:var(--text-muted)}.sub-scope-summary-value{margin-top:6px;color:var(--text-primary);font-size:13px;font-weight:650}.sub-scope-summary-total{color:var(--accent)}.sub-scope-dialog-heading{display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;color:var(--text-secondary);font-size:12px;font-weight:650}.sub-scope-dialog-heading span+span{color:var(--text-muted);font:10px var(--font-mono)}.sub-scope-dialog-list{display:grid;gap:8px;max-height:260px;overflow:auto}.sub-scope-dialog-option{display:flex;align-items:center;gap:10px;padding:13px 14px;border:1px solid var(--border);border-radius:10px;background:rgba(255,255,255,.018);color:var(--text-secondary);font-size:13px;cursor:pointer;transition:border-color .2s,background .2s}.sub-scope-dialog-option:hover,.sub-scope-dialog-option.selected{border-color:rgba(0,212,232,.42);background:rgba(0,212,232,.07)}.sub-scope-dialog-option input{position:absolute;opacity:0;pointer-events:none}.sub-scope-dialog-check{display:flex;align-items:center;justify-content:center;width:18px;height:18px;border:1px solid rgba(255,255,255,.18);border-radius:5px;color:#06121c;background:transparent;font-size:11px;font-weight:800}.sub-scope-dialog-option.selected .sub-scope-dialog-check{border-color:var(--accent);background:var(--accent)}.sub-scope-dialog-note{margin-top:16px;color:var(--text-muted);font-size:11px;line-height:1.5}.sub-modal-actions{display:flex;justify-content:flex-end;gap:10px;margin-top:22px;padding-top:18px;border-top:1px solid var(--border)}@media (max-width:600px){.sub-scope-summary{grid-template-columns:1fr}.sub-modal-actions{flex-direction:column-reverse}.sub-modal-actions .btn{width:100%}}`}</style>
    </div>
  );
}
