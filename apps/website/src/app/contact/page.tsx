import Link from "next/link";
import { PublicFooter, PublicHeader } from "@/components/public-shell";

const CONTACT_CHANNELS = [
  { label: "Call or WhatsApp", value: "0708 509 4454", description: "Speak with our team or start a WhatsApp conversation.", href: "https://wa.me/2347085094454", action: "Message us →" },
  { label: "Email", value: "lodgecore@gmail.com", description: "Send your question and we will respond within one business day.", href: "mailto:lodgecore@gmail.com", action: "Send an email →" },
  { label: "Office", value: "Wuse 2, Abuja", description: "No. 67 New Maitama Street, Wuse 2, Abuja, Nigeria.", href: "https://www.google.com/maps/search/?api=1&query=No.+67+New+Maitama+Street%2C+Wuse+2%2C+Abuja%2C+Nigeria", action: "Open in Maps →" },
] as const;

export default function ContactPage() {
  return (
    <main className="site-shell">
      <PublicHeader />
      <section style={{ padding: "150px 0 84px", position: "relative", overflow: "hidden" }}>
        <div aria-hidden style={{ position: "absolute", inset: 0, pointerEvents: "none", background: "radial-gradient(ellipse 65% 55% at 70% 0%, rgba(0,212,232,.13), transparent 70%)" }} />
        <div aria-hidden style={{ position: "absolute", inset: 0, pointerEvents: "none", opacity: .025, backgroundImage: "linear-gradient(rgba(255,255,255,1) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,1) 1px, transparent 1px)", backgroundSize: "48px 48px" }} />
        <div className="contain" style={{ position: "relative", zIndex: 1 }}>
          <div style={{ maxWidth: 760 }}>
            <div className="section-kicker">Contact LodgeCore</div>
            <h1 style={{ margin: "18px 0 22px", color: "var(--text-primary)", fontFamily: "var(--font-display)", fontSize: "clamp(2.8rem, 7vw, 6rem)", fontWeight: 900, letterSpacing: "-.08em", lineHeight: .9 }}>Let&apos;s build<br /><span style={{ color: "var(--accent)" }}>smarter properties.</span></h1>
            <p style={{ maxWidth: 620, color: "var(--text-secondary)", fontSize: 17, lineHeight: 1.75 }}>Talk to the LodgeCore team about hospitality software, access control, smart technology, or a complete property deployment.</p>
          </div>
        </div>
      </section>
      <section style={{ padding: "0 0 110px" }}>
        <div className="contain">
          <div style={{ display: "grid", gridTemplateColumns: "1.15fr .85fr", gap: 22, alignItems: "stretch" }} className="book-demo-grid">
            <div style={{ display: "grid", gap: 12 }}>
              {CONTACT_CHANNELS.map((channel, index) => (
                <a key={channel.label} href={channel.href} target={channel.href.startsWith("http") ? "_blank" : undefined} rel={channel.href.startsWith("http") ? "noreferrer" : undefined} style={{ display: "grid", gridTemplateColumns: "42px 1fr auto", gap: 16, alignItems: "center", padding: "22px 24px", border: "1px solid var(--border-card)", borderRadius: "var(--radius-lg)", background: "linear-gradient(135deg, rgba(255,255,255,.045), rgba(0,212,232,.035))" }}>
                  <span aria-hidden style={{ display: "grid", width: 42, height: 42, placeItems: "center", borderRadius: 13, background: index === 1 ? "var(--mint-dim)" : "var(--accent-dim)", color: index === 1 ? "var(--mint)" : "var(--accent)", fontFamily: "var(--font-mono)", fontWeight: 800, fontSize: 14 }}>{index === 0 ? "☎" : index === 1 ? "@" : "⌖"}</span>
                  <span><span style={{ display: "block", marginBottom: 5, color: "var(--text-muted)", fontFamily: "var(--font-mono)", fontSize: 9, letterSpacing: ".16em", textTransform: "uppercase" }}>{channel.label}</span><strong style={{ display: "block", color: "var(--text-primary)", fontFamily: "var(--font-display)", fontSize: 17, letterSpacing: "-.03em", overflowWrap: "anywhere" }}>{channel.value}</strong><span style={{ display: "block", marginTop: 4, color: "var(--text-secondary)", fontSize: 12, lineHeight: 1.55 }}>{channel.description}</span></span>
                  <span style={{ color: "var(--accent)", fontSize: 11, fontWeight: 700, whiteSpace: "nowrap" }}>{channel.action}</span>
                </a>
              ))}
            </div>
            <div className="portal-card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 32, background: "linear-gradient(145deg, rgba(0,212,232,.12), rgba(12,22,36,.92) 62%)", borderColor: "rgba(0,212,232,.24)" }}>
              <div><div className="section-kicker">Ready when you are</div><h2 style={{ margin: "14px 0 12px", color: "var(--text-primary)", fontFamily: "var(--font-display)", fontSize: 28, letterSpacing: "-.06em", lineHeight: 1.05 }}>Tell us what your property needs.</h2><p style={{ color: "var(--text-secondary)", fontSize: 13, lineHeight: 1.7 }}>Share your goals, and we&apos;ll connect you with the right LodgeCore specialist for a focused conversation.</p></div>
              <Link href="/book-demo" className="btn btn-primary" style={{ justifyContent: "center", marginTop: 30, border: "none" }}>Request a demo or quote →</Link>
            </div>
          </div>
        </div>
      </section>
      <PublicFooter />
    </main>
  );
}
