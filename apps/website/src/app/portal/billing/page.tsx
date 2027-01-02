"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { PortalShell } from "@/components/portal-shell";
import {
  IconArrowUpRight,
  IconCheck,
  IconCreditCard,
  IconLifeBuoy,
  IconReceipt,
  IconShield,
} from "@/components/portal-icons";

type InvoiceRow = {
  id: string;
  status: string;
  currency: string;
  total: number;
  amountDue: number;
  createdAt: string;
  hostedInvoiceUrl: string | null;
  invoicePdf: string | null;
};

type InvoiceTab = "ALL" | "PAID" | "OPEN";

function formatMoney(amountMinor: number, currency: string) {
  const code = (currency || "NGN").toUpperCase();
  try {
    return new Intl.NumberFormat("en-NG", {
      style: "currency",
      currency: code,
      maximumFractionDigits: 2,
    }).format((Number(amountMinor) || 0) / 100);
  } catch {
    return `${code} ${((Number(amountMinor) || 0) / 100).toLocaleString()}`;
  }
}

function invoiceBadgeClass(status: string) {
  const s = (status || "").toUpperCase();
  if (s === "PAID" || s === "SUCCEEDED") return "lp-badge-success";
  if (s === "OPEN" || s === "PENDING" || s === "DRAFT") return "lp-badge-warning";
  if (s === "UNCOLLECTIBLE" || s === "VOID" || s === "PAST_DUE") return "lp-badge-danger";
  return "";
}

export default function BillingPage() {
  const [busy, setBusy] = useState(false);
  const [paymentRequestBusy, setPaymentRequestBusy] = useState(false);
  const [paymentRequestSent, setPaymentRequestSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<InvoiceTab>("ALL");

  useEffect(() => {
    fetch("/api/billing/invoices")
      .then((response) => (response.ok ? response.json() : { invoices: [] }))
      .then((payload) => setInvoices(Array.isArray(payload.invoices) ? payload.invoices : []))
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);

  async function handleCheckout() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/billing/portal", { method: "POST" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || typeof payload.url !== "string") {
        throw new Error(payload.error || "Unable to open billing portal");
      }
      window.location.assign(payload.url);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to open billing portal");
      setBusy(false);
    }
  }

  async function requestPaymentMethodUpdate() {
    setPaymentRequestBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/billing/payment-method", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ notes: "Customer requested a secure payment-method update." }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "Unable to submit the payment-method request");
      setPaymentRequestSent(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to submit the payment-method request");
    } finally {
      setPaymentRequestBusy(false);
    }
  }

  const metrics = useMemo(() => {
    const currency = invoices[0]?.currency || "NGN";
    let paidTotal = 0;
    let dueTotal = 0;
    let paidCount = 0;
    for (const inv of invoices) {
      const st = (inv.status || "").toUpperCase();
      if (st === "PAID" || st === "SUCCEEDED") {
        paidTotal += Number(inv.total || 0);
        paidCount += 1;
      } else {
        dueTotal += Number(inv.amountDue || inv.total || 0);
      }
    }
    return { currency, paidTotal, dueTotal, paidCount };
  }, [invoices]);

  const filteredInvoices = useMemo(() => {
    if (tab === "ALL") return invoices;
    if (tab === "PAID") {
      return invoices.filter((i) => ["PAID", "SUCCEEDED"].includes((i.status || "").toUpperCase()));
    }
    return invoices.filter((i) => !["PAID", "SUCCEEDED"].includes((i.status || "").toUpperCase()));
  }, [invoices, tab]);

  return (
    <PortalShell>
      {/* Header */}
      <div className="lp-page-header">
        <div>
          <div className="lp-eyebrow">Billing &amp; Finance</div>
          <h1 className="lp-title">Billing &amp; Invoices</h1>
          <p className="lp-subtitle">
            View billing history, download tax invoices, and manage your payment method securely.
          </p>
        </div>
        <div className="lp-actions">
          <Link href="/portal/subscription" className="lp-btn lp-btn-secondary">
            Manage plan
          </Link>
          <button type="button" className="lp-btn lp-btn-primary" onClick={handleCheckout} disabled={busy}>
            {busy ? "Opening…" : "Manage billing"}
            <IconArrowUpRight size={14} />
          </button>
        </div>
      </div>

      {error && (
        <div className="lp-alert lp-alert-danger" role="alert">
          <span>{error}</span>
        </div>
      )}

      {/* Financial KPI Summary */}
      <section className="lp-kpi-grid" aria-label="Billing summary">
        <div className="lp-kpi-card">
          <div className="lp-kpi-top">
            <span className="lp-kpi-label">Total Paid</span>
            <span className="lp-kpi-icon"><IconCheck size={14} /></span>
          </div>
          <div className="lp-kpi-value">{formatMoney(metrics.paidTotal, metrics.currency)}</div>
          <div className="lp-kpi-meta">
            <span>{metrics.paidCount} settled invoice{metrics.paidCount === 1 ? "" : "s"}</span>
          </div>
        </div>

        <div className="lp-kpi-card">
          <div className="lp-kpi-top">
            <span className="lp-kpi-label">Amount Due</span>
            <span className="lp-kpi-icon"><IconReceipt size={15} /></span>
          </div>
          <div
            className="lp-kpi-value"
            style={{ color: metrics.dueTotal > 0 ? "var(--lp-warning)" : "var(--lp-ink)" }}
          >
            {formatMoney(metrics.dueTotal, metrics.currency)}
          </div>
          <div className="lp-kpi-meta">
            <span>{metrics.dueTotal > 0 ? "Action required" : "Account in good standing"}</span>
          </div>
        </div>

        <div className="lp-kpi-card">
          <div className="lp-kpi-top">
            <span className="lp-kpi-label">Total Invoices</span>
            <span className="lp-kpi-icon"><IconReceipt size={15} /></span>
          </div>
          <div className="lp-kpi-value">{invoices.length}</div>
          <div className="lp-kpi-meta">
            <span>Historical billing ledger</span>
          </div>
        </div>

        <div className="lp-kpi-card">
          <div className="lp-kpi-top">
            <span className="lp-kpi-label">Payment Processor</span>
            <span className="lp-kpi-icon"><IconShield size={15} /></span>
          </div>
          <div className="lp-kpi-value" style={{ fontSize: "1.3rem" }}>Flutterwave</div>
          <div className="lp-kpi-meta">
            <span>Verified encrypted billing</span>
          </div>
        </div>
      </section>

      {/* Main Split: Invoice Ledger + Payment Method & Support */}
      <section className="lp-split-grid">
        {/* Invoice Ledger */}
        <div className="lp-card" style={{ overflow: "hidden" }}>
          <div className="lp-card-head" style={{ flexWrap: "wrap" }}>
            <div>
              <h2 className="lp-card-title">Invoice History</h2>
              <p className="lp-card-desc">All confirmed billing cycles and downloadable PDF receipts.</p>
            </div>
            <div className="lp-tabs" role="tablist" aria-label="Filter invoices">
              {(["ALL", "PAID", "OPEN"] as InvoiceTab[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  className={`lp-tab${tab === t ? " is-active" : ""}`}
                  onClick={() => setTab(t)}
                >
                  {t === "ALL" ? "All" : t === "PAID" ? "Paid" : "Open"}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="lp-empty">
              <p>Loading invoice history…</p>
            </div>
          ) : filteredInvoices.length === 0 ? (
            <div className="lp-empty">
              <div className="lp-empty-icon"><IconReceipt size={20} /></div>
              <h3>No invoices found</h3>
              <p>
                {tab === "ALL"
                  ? "Invoices appear here automatically once Flutterwave confirms your first billing cycle."
                  : `There are no ${tab.toLowerCase()} invoices for your account.`}
              </p>
            </div>
          ) : (
            <div className="lp-table-wrap">
              <table className="lp-table">
                <thead>
                  <tr>
                    <th>Invoice Date</th>
                    <th>Reference</th>
                    <th>Status</th>
                    <th style={{ textAlign: "right" }}>Amount</th>
                    <th style={{ textAlign: "right" }}>Receipt</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredInvoices.map((inv) => (
                    <tr key={inv.id}>
                      <td>
                        {new Date(inv.createdAt).toLocaleDateString("en-GB", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}
                      </td>
                      <td className="lp-mono">{inv.id.slice(0, 10).toUpperCase()}</td>
                      <td>
                        <span className={`lp-badge ${invoiceBadgeClass(inv.status)}`}>
                          <span className="lp-badge-dot" aria-hidden="true" />
                          {inv.status}
                        </span>
                      </td>
                      <td style={{ textAlign: "right", fontWeight: 600, color: "var(--lp-ink)" }}>
                        {formatMoney(inv.total, inv.currency)}
                      </td>
                      <td style={{ textAlign: "right" }}>
                        {inv.invoicePdf || inv.hostedInvoiceUrl ? (
                          <a
                            href={inv.invoicePdf || inv.hostedInvoiceUrl || "#"}
                            target="_blank"
                            rel="noreferrer"
                            className="lp-btn lp-btn-secondary lp-btn-sm"
                          >
                            View PDF
                          </a>
                        ) : (
                          <span style={{ fontSize: 12, color: "var(--lp-ink-faint)" }}>—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right Side Controls */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div className="lp-card">
            <div className="lp-card-head">
              <div>
                <h2 className="lp-card-title">Payment Method</h2>
                <p className="lp-card-desc">Secure updates processed by LodgeCore Finance.</p>
              </div>
              <span className="lp-kpi-icon"><IconCreditCard size={15} /></span>
            </div>
            <div className="lp-card-pad" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <p style={{ margin: 0, fontSize: 13, color: "var(--lp-ink-muted)", lineHeight: 1.6 }}>
                Payment-method updates and cancellation requests are handled securely through Flutterwave with our finance team to protect your workspace.
              </p>
              {paymentRequestSent ? (
                <div className="lp-alert lp-alert-success" role="status" style={{ marginBottom: 0 }}>
                  <IconCheck size={15} />
                  <span>Request received. Our finance team will reach out securely to complete the update.</span>
                </div>
              ) : (
                <button
                  type="button"
                  className="lp-btn lp-btn-secondary"
                  onClick={requestPaymentMethodUpdate}
                  disabled={paymentRequestBusy}
                >
                  {paymentRequestBusy ? "Submitting request…" : "Request payment-method update"}
                </button>
              )}
              <button
                type="button"
                className="lp-btn lp-btn-primary"
                onClick={handleCheckout}
                disabled={busy}
              >
                {busy ? "Opening…" : "Open billing change request"}
              </button>
            </div>
          </div>

          <div className="lp-card">
            <div className="lp-card-head">
              <div>
                <h2 className="lp-card-title">Finance &amp; VAT Support</h2>
                <p className="lp-card-desc">Invoice disputes or custom enterprise terms.</p>
              </div>
              <span className="lp-kpi-icon"><IconLifeBuoy size={15} /></span>
            </div>
            <div className="lp-card-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <p style={{ margin: 0, fontSize: 13, color: "var(--lp-ink-muted)", lineHeight: 1.6 }}>
                Need a VAT invoice, multi-property consolidated billing, or bank transfer instructions? Raise a priority ticket with our finance desk.
              </p>
              <Link href="/portal/support" className="lp-btn lp-btn-secondary" style={{ justifyContent: "space-between" }}>
                <span>Contact finance team</span>
                <IconArrowUpRight size={14} />
              </Link>
            </div>
          </div>
        </div>
      </section>
    </PortalShell>
  );
}
