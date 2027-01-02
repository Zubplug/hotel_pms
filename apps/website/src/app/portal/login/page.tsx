"use client";

import { FormEvent, useState } from "react";
import { signIn } from "next-auth/react";
import Link from "next/link";
import { IconCheck, IconShield } from "@/components/portal-icons";

export default function PortalLogin() {
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(false);
    setLoading(true);
    const form = new FormData(event.currentTarget);
    const requestedCallback = new URLSearchParams(window.location.search).get("callbackUrl");
    const callbackUrl =
      requestedCallback && requestedCallback.startsWith("/") && !requestedCallback.startsWith("//")
        ? requestedCallback
        : "/portal/dashboard";
    const result = await signIn("credentials", {
      email: form.get("email"),
      password: form.get("password"),
      redirect: false,
      callbackUrl,
    });
    setLoading(false);
    if (!result?.ok) setError(true);
    else window.location.href = result.url || callbackUrl;
  }

  return (
    <div className="lc-auth">
      <main className="lp-auth-shell">
        {/* Left Brand Pane */}
        <aside className="lp-auth-brand-pane">
          <div>
            <Link href="/" style={{ display: "inline-flex", alignItems: "center", gap: 10, textDecoration: "none", color: "#ffffff" }}>
              <span
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 9,
                  background: "#ffffff",
                  color: "#0f172a",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 12,
                  fontWeight: 800,
                  letterSpacing: "-0.04em",
                }}
              >
                LC
              </span>
              <span style={{ fontSize: 16, fontWeight: 700, letterSpacing: "-0.03em" }}>
                Lodge<span style={{ color: "#5eead4" }}>Core</span>
              </span>
            </Link>
          </div>

          <div style={{ maxWidth: 440, position: "relative", zIndex: 1 }}>
            <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", color: "#5eead4", marginBottom: 14 }}>
              Customer &amp; Billing Portal
            </div>
            <h2 style={{ margin: 0, fontSize: "clamp(1.9rem, 3vw, 2.5rem)", fontWeight: 700, letterSpacing: "-0.035em", lineHeight: 1.12, color: "#ffffff" }}>
              One control plane for your hospitality subscriptions.
            </h2>
            <p style={{ marginTop: 16, fontSize: 14.5, lineHeight: 1.65, color: "#94a3b8" }}>
              Manage invoices, renewals, properties, offline desktop licensing, and priority support from one secure workspace.
            </p>

            <div style={{ marginTop: 28, display: "flex", flexDirection: "column", gap: 12 }}>
              {[
                "Download verified PDF invoices & billing statements",
                "Manage active hotel, resort, and standalone spa licenses",
                "Authorize offline desktop terminals with zero downtime",
              ].map((line) => (
                <div key={line} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13.5, color: "#e2e8f0" }}>
                  <span
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: "50%",
                      background: "rgba(94, 234, 212, 0.14)",
                      color: "#5eead4",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                    }}
                  >
                    <IconCheck size={12} />
                  </span>
                  <span>{line}</span>
                </div>
              ))}
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "#64748b", position: "relative", zIndex: 1 }}>
            <IconShield size={14} />
            <span>Protected by encrypted session authentication · LodgeCore</span>
          </div>
        </aside>

        {/* Right Sign-in Form Pane */}
        <section className="lp-auth-form-pane">
          <div className="lp-auth-card">
            <div style={{ marginBottom: 28 }}>
              <div className="lp-eyebrow">Portal Sign In</div>
              <h1 style={{ margin: 0, fontSize: "1.6rem", fontWeight: 700, letterSpacing: "-0.03em", color: "var(--lp-ink)" }}>
                Welcome back
              </h1>
              <p style={{ marginTop: 6, fontSize: 13.5, color: "var(--lp-ink-muted)", lineHeight: 1.5 }}>
                Sign in with your work email to access billing and workspace controls.
              </p>
            </div>

            <form onSubmit={submit} noValidate style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div>
                <label htmlFor="login-email" className="lp-label">Work email</label>
                <input
                  id="login-email"
                  required
                  type="email"
                  name="email"
                  autoComplete="email"
                  className="lp-input"
                  placeholder="you@yourproperty.com"
                />
              </div>

              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                  <label htmlFor="login-password" className="lp-label" style={{ marginBottom: 0 }}>Password</label>
                  <Link href="/portal/forgot-password" style={{ fontSize: 12, color: "var(--lp-teal)", textDecoration: "none", fontWeight: 500 }}>
                    Forgot password?
                  </Link>
                </div>
                <input
                  id="login-password"
                  required
                  type="password"
                  name="password"
                  autoComplete="current-password"
                  className="lp-input"
                  placeholder="••••••••"
                />
              </div>

              {error && (
                <div className="lp-alert lp-alert-danger" role="alert" style={{ marginBottom: 0 }}>
                  Invalid email or password. Check your credentials and try again.
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="lp-btn lp-btn-primary"
                style={{ width: "100%", height: 42, marginTop: 4 }}
              >
                {loading ? "Signing in…" : "Sign in to portal"}
              </button>
            </form>

            <div
              style={{
                marginTop: 24,
                paddingTop: 18,
                borderTop: "1px solid var(--lp-border)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 12,
                flexWrap: "wrap",
                fontSize: 12,
                color: "var(--lp-ink-muted)",
              }}
            >
              <Link href="/portal/register" style={{ color: "var(--lp-ink)", fontWeight: 600, textDecoration: "none" }}>
                Start a 7-day trial →
              </Link>
              <Link href="/" style={{ color: "var(--lp-ink-muted)", textDecoration: "none" }}>
                ← Back to website
              </Link>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
