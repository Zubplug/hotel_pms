"use client";

import Link from "next/link";
import { useEffect, useState, useRef } from "react";
import { PublicFooter, PublicHeader } from "@/components/public-shell";

const FAQS = [
  {
    q: "How does LodgeCore pricing work?",
    a: "LodgeCore is configured per organisation through a central control plane. Launch plans publish their monthly and annual prices, room limits and operating allowances clearly. Enterprise arrangements remain contract-based.",
  },
  {
    q: "Can I add modules later?",
    a: "Yes. LodgeCore is modular — start with the core PMS and add Operations, Events, Finance and connectivity as your operation grows. Smart Access is included in the PMS/front-desk workflow.",
  },
  {
    q: "Is there a minimum property size?",
    a: "LodgeCore works with properties from boutique guesthouses to large hotel groups. Our team will recommend the right configuration based on your room count, team size and operational complexity.",
  },
  {
    q: "What support is included?",
    a: "All plans include onboarding support and access to the LodgeCore team. Dedicated account management, priority SLAs and on-site support are available on higher tiers.",
  },
  {
    q: "Does LodgeCore work offline?",
    a: "Yes. Critical workflows — check-in, check-out, POS, room status — continue to function during connectivity interruptions. Data syncs automatically when the connection is restored.",
  },
  {
    q: "How long does implementation take?",
    a: "Most properties go live within 2–4 weeks. Your timeline depends on the number of modules, integrations, hardware installation and data migration requirements.",
  },
  {
    q: "Does hardware come with the software?",
    a: "LodgeCore uniquely combines software and hardware. Electronic locks, smart room systems, access control and POS hardware can all be supplied, installed and integrated by the LodgeCore team.",
  },
  {
    q: "Is there a free trial?",
    a: "Yes. New organisations can create an account and start one 7-day trial. A trial does not automatically charge your card; choose a paid plan explicitly when you are ready.",
  },
];

type Plan = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  metadata?: Record<string, unknown> | null;
  items: { required: boolean; includedQty: number | null; product: { name: string; code: string; prices: { amount: number; currency: string; interval: string }[] } }[];
};

type ComparisonRow = { feature: string; values: string[] };

function formatLimit(value: unknown, noun: string) {
  if (value === null || value === undefined) return "Custom";
  return `${value} ${noun}${Number(value) === 1 ? "" : "s"}`;
}

function FaqItem({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div
      className={`faq-item${open ? " open" : ""}`}
      onClick={() => setOpen((v) => !v)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setOpen((v) => !v)}
      aria-expanded={open}
    >
      <div className="faq-q">
        <span>{q}</span>
        <span className="faq-toggle" aria-hidden="true">+</span>
      </div>
      <div className="faq-a">{a}</div>
    </div>
  );
}

function Reveal({ children, delay = 0 }: { children: React.ReactNode; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setVisible(true); obs.disconnect(); }
    }, { threshold: 0.1 });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  return (
    <div ref={ref} style={{
      opacity: visible ? 1 : 0,
      transform: visible ? "none" : "translateY(24px)",
      transition: `opacity .65s ${delay}ms cubic-bezier(.25,.46,.45,.94), transform .65s ${delay}ms cubic-bezier(.25,.46,.45,.94)`,
    }}>
      {children}
    </div>
  );
}

export default function PricingPage() {
  const [liveLoaded, setLiveLoaded] = useState(false);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [productLine, setProductLine] = useState<"hotel" | "spa">("hotel");
  const [billingInterval, setBillingInterval] = useState<"month" | "year">("month");
  const [openFaq, setOpenFaq] = useState<number | null>(null);

  useEffect(() => {
    fetch("/api/catalog?catalog=launch")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { plans?: Plan[] } | null) => setPlans(data?.plans ?? []))
      .then(() => setLiveLoaded(true))
      .catch(() => setLiveLoaded(true));
  }, []);

  const isSpaPlan = (plan: Plan) =>
    plan.code.startsWith("SPA_") || plan.metadata?.productFamily === "SPA";

  const scopedPlans = plans.filter((plan) =>
    productLine === "spa" ? isSpaPlan(plan) : !isSpaPlan(plan),
  );

  const spaStaticFallback = [
    {
      id: "spa_starter_2026",
      name: "Spa Starter",
      description: "For independent massage centres and boutique spas.",
      features: ["1 spa location", "Up to 3 therapists", "Up to 2 treatment rooms", "Appointments & calendar", "Offline-first Spa POS & Retail inventory"],
      featured: false,
      cta: "Start Spa 7-day trial →",
      priceLabel: billingInterval === "year" ? "NGN 200,000 / year" : "NGN 20,000 / month",
      live: true,
      index: 0,
    },
    {
      id: "spa_professional_2026",
      name: "Spa Professional",
      description: "For established spas & wellness centres.",
      features: ["1 spa location", "Up to 10 therapists", "Up to 5 treatment rooms", "Memberships & prepaid packages", "Therapist commissions & consumables"],
      featured: true,
      cta: "Start Spa 7-day trial →",
      priceLabel: billingInterval === "year" ? "NGN 350,000 / year" : "NGN 35,000 / month",
      live: true,
      index: 1,
    },
    {
      id: "spa_business_2026",
      name: "Spa Business",
      description: "For multi-branch wellness brands and day spas.",
      features: ["Up to 3 spa locations", "Up to 25 therapists", "Up to 15 treatment rooms", "Cross-branch inventory transfers", "Central analytics & staff roles"],
      featured: false,
      cta: "Start Spa 7-day trial →",
      priceLabel: billingInterval === "year" ? "NGN 650,000 / year" : "NGN 65,000 / month",
      live: true,
      index: 2,
    },
    {
      id: "spa_enterprise_2026",
      name: "Spa Enterprise",
      description: "Custom chains, resort collectives, and white-glove rollout.",
      features: ["Custom spa locations & rooms", "Unlimited therapists & terminals", "Group reporting & API access", "Hybrid Hotel + Spa expansion", "Dedicated SLA onboarding"],
      featured: false,
      cta: "Request a quote →",
      priceLabel: "Pricing on request",
      live: true,
      index: 3,
    },
  ];

  const liveDisplayPlans = scopedPlans.map((plan, index) => {
        const price = plan.items.filter((item) => item.required).flatMap((item) => item.product.prices).find((item) => item.interval === billingInterval)
          ?? plan.items.filter((item) => item.required).flatMap((item) => item.product.prices).find((item) => item.interval === "month");
        const isCustom = Boolean(plan.metadata && typeof plan.metadata === "object" && plan.metadata.customPricing === true);
        return {
          id: plan.code.toLowerCase(),
          name: plan.name,
          description: plan.description ?? "A modular LodgeCore subscription for hospitality operations.",
          features: (() => {
            const metadata = plan.metadata && typeof plan.metadata === "object" ? plan.metadata : {};
            const includedCore = Array.isArray(metadata.includedCore) ? metadata.includedCore.filter((value): value is string => typeof value === "string") : [];
            const limits = productLine === "spa"
              ? [
                  typeof metadata.maxSpaLocations === "number" ? `${metadata.maxSpaLocations} spa location${metadata.maxSpaLocations === 1 ? "" : "s"}` : null,
                  typeof metadata.maxTherapists === "number" ? `Up to ${metadata.maxTherapists} therapists` : null,
                  typeof metadata.maxTreatmentRooms === "number" ? `Up to ${metadata.maxTreatmentRooms} treatment rooms` : null,
                  typeof metadata.maxUsers === "number" ? `Up to ${metadata.maxUsers} staff users` : null,
                  typeof metadata.maxTerminals === "number" ? `${metadata.maxTerminals} POS terminals` : null,
                ].filter((value): value is string => Boolean(value))
              : [
                  typeof metadata.maxRooms === "number" ? `Up to ${metadata.maxRooms} rooms` : null,
                  typeof metadata.maxProperties === "number" ? `${metadata.maxProperties} property${metadata.maxProperties === 1 ? "" : "ies"}` : null,
                  typeof metadata.maxUsers === "number" ? `Up to ${metadata.maxUsers} users` : null,
                  typeof metadata.maxOutlets === "number" ? `${metadata.maxOutlets} POS outlets` : null,
                  typeof metadata.maxTerminals === "number" ? `${metadata.maxTerminals} POS terminals` : null,
                ].filter((value): value is string => Boolean(value));
            return [...limits, ...includedCore].slice(0, 8);
          })(),
          featured: plan.code.includes("PROFESSIONAL"),
          cta: plan.code.includes("ENTERPRISE") ? "Request a quote →" : productLine === "spa" ? "Start Spa 7-day trial →" : "Start your 7-day trial →",
          priceLabel: isCustom
            ? "Pricing on request"
            : price
              ? `${price.currency.toUpperCase()} ${(price.amount / 100).toLocaleString()} / ${price.interval}`
              : "Pricing on request",
          live: true,
          index,
        };
      });

  const displayPlans =
    productLine === "spa" && liveDisplayPlans.length === 0
      ? spaStaticFallback
      : liveDisplayPlans;

  const comparisonColumns = scopedPlans.map((plan) => ({ id: plan.code, name: plan.name }));
  const comparisonRows: ComparisonRow[] = (() => {
    const rows: ComparisonRow[] = [];
    const limits: Array<[string, keyof Record<string, unknown>, string]> = productLine === "spa"
      ? [
          ["Spa locations", "maxSpaLocations", "location"],
          ["Therapists", "maxTherapists", "therapist"],
          ["Treatment rooms", "maxTreatmentRooms", "room"],
          ["Staff users", "maxUsers", "user"],
          ["POS terminals", "maxTerminals", "terminal"],
        ]
      : [
          ["Room capacity", "maxRooms", "room"],
          ["Properties", "maxProperties", "property"],
          ["Staff users", "maxUsers", "user"],
          ["POS outlets", "maxOutlets", "outlet"],
          ["POS terminals", "maxTerminals", "terminal"],
        ];
    for (const [feature, key, noun] of limits) {
      rows.push({ feature, values: scopedPlans.map((plan) => formatLimit(plan.metadata?.[key], noun)) });
    }
    const included = [...new Set(scopedPlans.flatMap((plan) => Array.isArray(plan.metadata?.includedCore)
      ? plan.metadata.includedCore.filter((value): value is string => typeof value === "string")
      : []))];
    for (const feature of included) {
      rows.push({ feature, values: scopedPlans.map((plan) => Array.isArray(plan.metadata?.includedCore) && plan.metadata.includedCore.includes(feature) ? "Included" : "—") });
    }
    const moduleLabels = productLine === "spa"
      ? new Map<string, string>([
          ["MODULE_SPA_CORE", "Appointments, rooms, POS & spa inventory"],
          ["MODULE_SPA_PACKAGES", "Memberships & prepaid packages"],
          ["MODULE_SPA_COMMISSIONS", "Therapist commissions & shifts"],
          ["MODULE_SPA_CONSUMABLES", "Treatment BOM & consumable deduction"],
          ["MODULE_SPA_ONLINE_BOOKING", "Online guest self-booking portal"],
          ["MODULE_SPA_MULTI_BRANCH", "Multi-branch management & transfers"],
        ])
      : new Map<string, string>([
          ["MODULE_OPERATIONS", "Operations, POS & outlet workflows"],
          ["MODULE_ADVANCED_INVENTORY", "Advanced inventory operations"],
          ["MODULE_CORPORATE", "Corporate accounts & city ledger"],
          ["MODULE_ADVANCED_FNB", "Advanced food & beverage operations"],
          ["MODULE_ENTERPRISE", "Multi-property control plane"],
        ]);
    for (const [code, feature] of moduleLabels) {
      rows.push({ feature, values: scopedPlans.map((plan) => plan.items.some((item) => item.product.code === code) ? "Included" : "—") });
    }
    return rows;
  })();

  return (
    <main className="site-shell">
      <PublicHeader />

      {/* ── HERO ──────────────────────────────────────────── */}
      <section style={{ paddingTop: 130, paddingBottom: 80, position: "relative", overflow: "hidden" }}>
        <div aria-hidden style={{
          position: "absolute", inset: 0, pointerEvents: "none",
          background: "radial-gradient(ellipse 60% 50% at 50% 0%, rgba(0,212,232,.07) 0%, transparent 65%)",
        }} />
        <div aria-hidden style={{
          position: "absolute", inset: 0, pointerEvents: "none", opacity: .02,
          backgroundImage: "linear-gradient(rgba(255,255,255,1) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,1) 1px, transparent 1px)",
          backgroundSize: "48px 48px",
        }} />
        <div className="contain" style={{ position: "relative", zIndex: 1, textAlign: "center" }}>
          <div style={{
            display: "inline-flex", alignItems: "center", gap: 6,
            fontFamily: "var(--font-mono)", fontSize: 9, fontWeight: 700,
            letterSpacing: ".18em", textTransform: "uppercase", color: "var(--accent)",
            marginBottom: 20, padding: "5px 14px",
            border: "1px solid var(--border-strong)", borderRadius: "var(--radius-pill)",
            background: "var(--accent-dim)",
          }}>
            <span style={{ width: 5, height: 5, borderRadius: "50%", background: "var(--accent)", display: "inline-block" }} />
            Transparent Pricing
          </div>
          <h1 style={{
            fontFamily: "var(--font-display)", fontWeight: 900,
            fontSize: "clamp(2.4rem,5vw,4rem)", letterSpacing: "-.07em",
            lineHeight: .88, color: "var(--text-primary)", marginBottom: 20,
          }}>
            Choose the operating depth<br />
            <span style={{
              background: "linear-gradient(135deg, #00d4e8 0%, #a78bfa 60%)",
              WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent",
            }}>
              your property needs.
            </span>
          </h1>
          <p style={{ fontSize: 16, lineHeight: 1.75, color: "var(--text-secondary)", maxWidth: 540, margin: "0 auto 36px" }}>
            Every LodgeCore plan is modular — start with the core PMS and expand to POS, bookings, access, smart rooms and hardware as your operation grows.
          </p>
          <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
            <Link href="/book-demo" className="btn btn-primary" style={{ background: "linear-gradient(135deg,#00d4e8,#0099aa)", border: "none", boxShadow: "0 0 28px rgba(0,212,232,.2)" }}>
              Book a demo →
            </Link>
            <Link href="#compare" className="btn btn-outline">Compare plans</Link>
          </div>
        </div>
      </section>

      {/* ── PLAN CARDS ────────────────────────────────────── */}
      <section className="section-gap" style={{ paddingTop: 0 }}>
        <div className="contain">
          <Reveal>
            <div style={{ display: "flex", justifyContent: "center", gap: 8, marginBottom: 16, flexWrap: "wrap" }} role="group" aria-label="Product line">
              <button
                type="button"
                onClick={() => setProductLine("hotel")}
                className={`btn btn-sm ${productLine === "hotel" ? "btn-primary" : "btn-outline"}`}
              >
                LodgeCore Hotel PMS
              </button>
              <button
                type="button"
                onClick={() => setProductLine("spa")}
                className={`btn btn-sm ${productLine === "spa" ? "btn-primary" : "btn-outline"}`}
                style={productLine === "spa" ? { background: "linear-gradient(135deg,#f43f5e,#e11d48)", border: "none", color: "#fff" } : undefined}
              >
                LodgeCore Spa &amp; Wellness (Standalone)
              </button>
            </div>
            {(plans.length > 0 || productLine === "spa") && <div style={{ display: "flex", justifyContent: "center", gap: 6, marginBottom: 20 }} role="group" aria-label="Billing interval">
              {(["month", "year"] as const).map((interval) => <button key={interval} type="button" onClick={() => setBillingInterval(interval)} className={`btn btn-sm ${billingInterval === interval ? "btn-primary" : "btn-outline"}`}>{interval === "month" ? "Monthly" : "Annual · save two months"}</button>)}
            </div>}
            {productLine === "spa" && (
              <div style={{
                marginBottom: 24,
                padding: "14px 18px",
                borderRadius: "var(--radius-lg)",
                border: "1px solid rgba(244,63,94,.25)",
                background: "rgba(244,63,94,.06)",
                fontSize: 13,
                color: "var(--text-secondary)",
                textAlign: "center",
              }}>
                Already running LodgeCore Hotel PMS? Activate <strong style={{ color: "var(--text-primary)" }}>Hotel Spa &amp; Wellness Add-on</strong> from ₦15,000/mo inside your billing settings for automatic room folio charging.
              </div>
            )}
            <div className="pricing-grid" style={{ marginBottom: 40 }}>
              {displayPlans.map((plan) => (
                <article key={plan.id} className={`pricing-card${plan.featured ? " featured" : ""}`}>
                  {plan.featured && <div className="pricing-badge">Most popular</div>}
                  <div className="plan-name">{plan.name}</div>
                  <p className="plan-desc">{plan.description}</p>
                  {"priceLabel" in plan && <div style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--accent)", marginTop: 10 }}>{String(plan.priceLabel)}</div>}
                  <div className="plan-divider" />
                  <ul className="plan-features" role="list">
                    {plan.features.map((f) => (
                      <li key={f} className="plan-feature">
                        <span className="plan-check">✓</span>
                        {f}
                      </li>
                    ))}
                  </ul>
                  <div className="plan-cta" style={{ marginTop: 20 }}>
                    <Link
                      href={
                        plan.id.includes("enterprise")
                          ? "/book-demo"
                          : productLine === "spa"
                            ? `/portal/register?product=spa&track=spa&plan=${encodeURIComponent(plan.id.toUpperCase())}`
                            : "/portal/register"
                      }
                      className={`btn${plan.featured ? " btn-primary" : " btn-outline"}`}
                      style={{ width: "100%", justifyContent: "center", ...(plan.featured ? { background: "linear-gradient(135deg,#00d4e8,#0099aa)", border: "none" } : {}) }}
                    >
                      {plan.cta}
                    </Link>
                  </div>
                  <p style={{ fontFamily: "var(--font-mono)", fontSize: 9, letterSpacing: ".08em", textTransform: "uppercase", color: "var(--text-muted)", textAlign: "center", marginTop: 12 }}>
                    {"live" in plan && plan.live ? "Published launch pricing · No automatic trial charge" : "Pricing on request · No long-term lock-in"}
                  </p>
                </article>
              ))}
            </div>
            {!liveLoaded && productLine === "hotel" && <p style={{ padding: "18px", textAlign: "center", color: "var(--text-muted)" }}>Loading the published catalogue…</p>}
            {liveLoaded && productLine === "hotel" && !scopedPlans.length && <div style={{ padding: "20px", textAlign: "center", color: "var(--text-muted)", border: "1px solid var(--border-card)", borderRadius: "var(--radius-xl)" }}>Published pricing is temporarily unavailable. Please contact LodgeCore sales for the current catalogue.</div>}
          </Reveal>

          {/* Hardware add-on banner */}
          <Reveal delay={100}>
            <div style={{
              background: "var(--surface-1)", border: "1px solid rgba(62,245,160,.15)",
              borderRadius: "var(--radius-xl)", padding: "28px 32px",
              display: "flex", alignItems: "center", gap: 24, flexWrap: "wrap",
              marginBottom: 40,
            }}>
              <div style={{ fontSize: 32, flexShrink: 0 }}>🔑</div>
              <div style={{ flex: 1 }}>
                <div style={{ fontFamily: "var(--font-display)", fontSize: 16, fontWeight: 800, color: "var(--text-primary)", letterSpacing: "-.04em", marginBottom: 4 }}>
                  Need hardware too?
                </div>
                <p style={{ fontSize: 13, color: "var(--text-muted)", lineHeight: 1.6 }}>
                  Add electronic locks, smart room systems, access control hardware, POS terminals and CCTV — all supplied, installed and integrated by the LodgeCore team.
                </p>
              </div>
              <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
                <Link href="/hardware" className="btn btn-outline btn-sm">Browse hardware</Link>
                <Link href="/book-demo" className="btn btn-primary btn-sm" style={{ background: "linear-gradient(135deg,#3ef5a0,#00c882)", border: "none", color: "#000", fontWeight: 700 }}>
                  Get a quote →
                </Link>
              </div>
            </div>
          </Reveal>

          {/* Enterprise CTA */}
          <Reveal delay={150}>
            <div className="platform-cta-panel" style={{ marginBottom: 64 }}>
              <div>
                <div className="section-kicker">Enterprise & Groups</div>
                <h2 className="display-md" style={{ marginTop: 12 }}>Running multiple properties?</h2>
                <p style={{ marginTop: 12, fontSize: 14, lineHeight: 1.75, color: "var(--text-secondary)", maxWidth: 480 }}>
                  LodgeCore&apos;s enterprise tier connects multiple properties under a shared control plane — consolidated reporting, centralised user management and group-wide guest profiles.
                </p>
              </div>
              <div className="platform-cta-actions">
                <Link href="/book-demo" className="btn btn-primary btn-lg" style={{ background: "linear-gradient(135deg,#00d4e8,#0099aa)", border: "none" }}>Talk to enterprise sales →</Link>
                <Link href="/integrations" className="btn btn-outline btn-sm">View integrations</Link>
              </div>
            </div>
          </Reveal>

          {/* Feature comparison table */}
          <Reveal>
            <div id="compare" style={{ scrollMarginTop: 80, marginBottom: 64 }}>
              <div style={{ textAlign: "center", marginBottom: 32 }}>
                <div className="section-kicker">Full Comparison</div>
                <h2 className="display-md" style={{ marginTop: 10 }}>What&apos;s included in each plan</h2>
              </div>
              <div style={{
                border: "1px solid var(--border-card)",
                borderRadius: "var(--radius-xl)",
                overflow: "hidden",
                overflowX: "auto",
                background: "var(--surface-1)",
              }}>
                {/* Table header */}
                <div style={{ display: "grid", minWidth: 900, gridTemplateColumns: `2fr repeat(${comparisonColumns.length}, 1fr)`, borderBottom: "1px solid var(--border-card)", background: "var(--surface-2)" }}>
                  <div style={{ padding: "14px 20px", fontFamily: "var(--font-mono)", fontSize: 9, letterSpacing: ".14em", textTransform: "uppercase", color: "var(--text-muted)" }}>Feature</div>
                  {comparisonColumns.map((col, i) => (
                    <div key={col.id} style={{
                      padding: "14px 20px", textAlign: "center",
                      fontFamily: "var(--font-display)", fontSize: 13, fontWeight: 700, letterSpacing: "-.03em",
                      color: i === 1 ? "var(--accent)" : "var(--text-primary)",
                      borderLeft: "1px solid var(--border-card)",
                    }}>
                      {col.name}
                      {i === 1 && (
                        <div style={{ fontFamily: "var(--font-mono)", fontSize: 8, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--accent)", opacity: .7, marginTop: 2 }}>Popular</div>
                      )}
                    </div>
                  ))}
                </div>
                {/* Rows */}
                {comparisonRows.length ? comparisonRows.map((row, i) => (
                  <div key={row.feature} style={{
                    display: "grid",
                    minWidth: 900,
                    gridTemplateColumns: `2fr repeat(${comparisonColumns.length}, 1fr)`,
                    borderBottom: i < comparisonRows.length - 1 ? "1px solid var(--border-card)" : "none",
                    background: i % 2 === 0 ? "transparent" : "rgba(255,255,255,.012)",
                  }}>
                    <div style={{ padding: "12px 20px", fontSize: 13, color: "var(--text-secondary)" }}>{row.feature}</div>
                    {row.values.map((value, j) => (
                      <div key={j} style={{
                        padding: "12px 20px", textAlign: "center",
                        borderLeft: "1px solid var(--border-card)",
                        fontSize: 13,
                        color: value === "—" ? "var(--border)" : (j === 1 ? "var(--accent)" : "var(--mint)"),
                      }}>
                        {value}
                      </div>
                    ))}
                  </div>
                )) : <div style={{ padding: "20px", fontSize: 13, color: "var(--text-muted)" }}>Published plan comparison is temporarily unavailable. Please contact sales for the current catalogue.</div>}
              </div>
            </div>
          </Reveal>

          {/* FAQ */}
          <Reveal>
            <div className="faq-section">
              <div style={{ textAlign: "center", marginBottom: 32 }}>
                <div className="section-kicker">Common Questions</div>
                <h2 className="display-md" style={{ marginTop: 10 }}>
                  Everything you need to <em>know</em>
                </h2>
              </div>
              <div className="faq-grid">
                {FAQS.map((faq, i) => (
                  <div
                    key={i}
                    className={`faq-item${openFaq === i ? " open" : ""}`}
                    onClick={() => setOpenFaq(openFaq === i ? null : i)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setOpenFaq(openFaq === i ? null : i)}
                    aria-expanded={openFaq === i}
                  >
                    <div className="faq-q">
                      <span>{faq.q}</span>
                      <span className="faq-toggle" aria-hidden="true">+</span>
                    </div>
                    <div className="faq-a">{faq.a}</div>
                  </div>
                ))}
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      {/* ── CTA ───────────────────────────────────────────── */}
      <section className="cta-v2">
        <div className="contain" style={{ position: "relative", zIndex: 1, textAlign: "center" }}>
          <Reveal>
            <h2 className="cta-v2-headline">
              Ready to deploy<br />
              <span style={{ background: "linear-gradient(135deg,#00d4e8,#a78bfa)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent" }}>
                LodgeCore?
              </span>
            </h2>
            <p style={{ fontSize: 16, color: "var(--text-secondary)", maxWidth: 440, margin: "18px auto 36px", lineHeight: 1.7 }}>
              Book a demo and our team will configure a plan tailored to your property, team and technology requirements.
            </p>
            <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
              <Link href="/book-demo" className="btn btn-primary btn-lg" style={{ background: "linear-gradient(135deg,#00d4e8,#0099aa)", border: "none", boxShadow: "0 0 36px rgba(0,212,232,.25)" }}>
                Book a demo →
              </Link>
              <Link href="/hospitality" className="btn btn-outline btn-lg">Explore the platform</Link>
            </div>
          </Reveal>
        </div>
      </section>

      <PublicFooter />
    </main>
  );
}
