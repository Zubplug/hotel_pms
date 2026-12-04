"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";

type PropertyOption = { id: string; name: string; code: string };

export function PublicSupportForm() {
  const [busy, setBusy] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [customerType, setCustomerType] = useState<"EXISTING" | "NEW">("NEW");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [properties, setProperties] = useState<PropertyOption[]>([]);
  const [propertyId, setPropertyId] = useState("");
  const [contextToken, setContextToken] = useState("");
  const [lookupMessage, setLookupMessage] = useState("");

  useEffect(() => {
    if (customerType !== "EXISTING" || (!email.trim() && !phone.trim())) {
      setProperties([]); setPropertyId(""); setContextToken(""); setLookupMessage(""); return;
    }
    const timer = window.setTimeout(async () => {
      setLookingUp(true); setLookupMessage("");
      try {
        const response = await fetch("/api/public/support/context", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, phone }) });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || "Unable to look up your customer context.");
        setProperties(body.properties || []); setContextToken(body.contextToken || ""); setPropertyId(body.properties?.length === 1 ? body.properties[0].id : "");
        setLookupMessage(body.available ? "We found your LodgeCore property context." : "We could not match that contact yet. You can still send a public request.");
      } catch (lookupError) { setLookupMessage(lookupError instanceof Error ? lookupError.message : "Lookup unavailable."); }
      finally { setLookingUp(false); }
    }, 650);
    return () => window.clearTimeout(timer);
  }, [customerType, email, phone]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    const form = event.currentTarget;
    const response = await fetch("/api/public/support", { method: "POST", headers: { "content-type": "application/json", "Idempotency-Key": crypto.randomUUID() }, body: JSON.stringify({ ...Object.fromEntries(new FormData(form).entries()), email, phone, propertyId, contextToken }) });
    const body = await response.json().catch(() => ({})); setBusy(false);
    if (!response.ok) { setError(body.error || "We could not submit your request."); return; }
    setResult(body.ticket?.number || "submitted"); form.reset();
  }

  if (result) return <div className="portal-card" role="status"><div className="portal-card-title">Support request received</div><p style={{ color: "var(--text-secondary)", lineHeight: 1.7 }}>Your reference is <strong style={{ color: "var(--accent)" }}>{result}</strong>. Our team will reply to the email address you provided.</p></div>;

  return <form onSubmit={submit} className="portal-card" style={{ display: "grid", gap: 14 }}><div><div className="portal-card-title">Contact LodgeCore Support</div><p style={{ color: "var(--text-muted)", fontSize: 13, lineHeight: 1.7 }}>Existing customers can enter their email or phone. We’ll find the linked property context automatically; signing in is optional.</p></div><input type="hidden" name="customerType" value={customerType} /><div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><button type="button" onClick={() => setCustomerType("NEW")} className={`btn btn-sm ${customerType === "NEW" ? "btn-primary" : "btn-outline"}`}>I am new to LodgeCore</button><button type="button" onClick={() => setCustomerType("EXISTING")} className={`btn btn-sm ${customerType === "EXISTING" ? "btn-primary" : "btn-outline"}`}>I am an existing customer</button></div>{customerType === "EXISTING" ? <div style={{ display: "grid", gap: 12 }}><p style={{ color: "var(--text-muted)", fontSize: 13, lineHeight: 1.7 }}>Enter either contact detail. If matched, choose the property this request concerns. For full ticket history, <Link href="/portal/login" style={{ color: "var(--accent)" }}>sign in to your customer portal</Link>.</p><div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12 }}><label className="form-label">Account email<input name="email" type="email" value={email} onChange={event => setEmail(event.target.value)} className="form-input" placeholder="you@company.com" /></label><label className="form-label">Account phone<input name="phone" value={phone} onChange={event => setPhone(event.target.value)} className="form-input" placeholder="Either email or phone" /></label></div>{lookingUp && <p style={{ color: "var(--text-muted)", fontSize: 12 }}>Finding your property…</p>}{lookupMessage && <p style={{ color: "var(--text-muted)", fontSize: 12 }}>{lookupMessage}</p>}{properties.length > 0 && <label className="form-label">Property this concerns *<select name="propertyId" value={propertyId} onChange={event => setPropertyId(event.target.value)} className="portal-select" required><option value="">Select your property</option>{properties.map(property => <option key={property.id} value={property.id}>{property.name} ({property.code})</option>)}</select></label>}</div> : <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12 }}><label className="form-label">Name *<input name="name" required className="form-input" placeholder="Your name" /></label><label className="form-label">Email *<input name="email" required type="email" className="form-input" placeholder="you@company.com" /></label><label className="form-label">Phone<input name="phone" className="form-input" placeholder="Optional" /></label><label className="form-label">Property<input name="propertyName" className="form-input" placeholder="Hotel or business name" /></label></div>}<label className="form-label">Subject *<input name="subject" required minLength={3} className="form-input" placeholder="What do you need help with?" /></label><label className="form-label">How can we help? *<textarea name="description" required minLength={10} rows={5} className="form-input" placeholder="Include the product, steps taken and any relevant reference." /></label><label className="form-label">Priority<select name="priority" className="portal-select"><option value="NORMAL">Normal — general assistance</option><option value="HIGH">High — affecting a team</option><option value="URGENT">Urgent — operations stopped</option><option value="LOW">Low — question or feedback</option></select></label><input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: "-10000px", opacity: 0 }} />{error && <p className="form-error">{error}</p>}<button type="submit" disabled={busy || lookingUp} className="btn btn-primary" style={{ justifySelf: "start", border: "none" }}>{busy ? "Submitting…" : "Send support request →"}</button></form>;
}
