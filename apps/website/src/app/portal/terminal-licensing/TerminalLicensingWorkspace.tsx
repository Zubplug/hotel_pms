"use client";

import { useEffect, useState } from "react";

type Row = {
  property: { id: string; name: string; isActive: boolean };
  eligibility: { eligible: boolean; frontDeskEligible?: boolean; posEligible?: boolean; reason?: string; subscriptionExpiresAt?: string };
  license: { keyId: string; status: string; activationCount: number; lastUsedAt: string | null } | null;
};

export function TerminalLicensingWorkspace() {
  const [rows, setRows] = useState<Row[]>([]);
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  const load = async () => {
    const response = await fetch("/api/portal/property-licensing", { cache: "no-store" });
    const json = await response.json();
    if (!response.ok) throw new Error(json.error || "Unable to load terminal licensing");
    setRows(json.data);
  };

  useEffect(() => { void load().catch((error) => setMessage(error.message)); }, []);

  const generate = async (propertyId: string) => {
    setBusy(propertyId); setMessage("");
    try {
      const response = await fetch("/api/portal/property-licensing", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ propertyId }) });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || "Unable to generate enrollment key");
      setKeys((current) => ({ ...current, [propertyId]: json.data.enrollmentKey }));
      await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Unable to generate enrollment key"); }
    finally { setBusy(null); }
  };

  const revoke = async (propertyId: string) => {
    setBusy(propertyId); setMessage("");
    try {
      const response = await fetch("/api/portal/property-licensing", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ propertyId }) });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || "Unable to revoke enrollment key");
      await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Unable to revoke enrollment key"); }
    finally { setBusy(null); }
  };

  return <div className="portal-page"><div className="portal-page-header"><div><span className="portal-eyebrow">Device management</span><h1>Desktop enrollment</h1><p>Manage secure enrollment for offline Front Desk and POS desktop terminals.</p></div></div>{message && <div className="portal-card" style={{ borderColor: "#fecaca", color: "#991b1b" }}>{message}</div>}<div className="portal-card"><div className="portal-card-title">Property enrollment keys</div><p className="portal-muted">Keys are displayed only once. Existing terminals keep their credentials when a key is rotated.</p><div className="portal-table-wrap"><table className="portal-table"><thead><tr><th>Property</th><th>Access</th><th>Terminals</th><th>Subscription</th><th /></tr></thead><tbody>{rows.map((row) => { const active = row.license?.status === "ACTIVE"; const access = row.eligibility.eligible ? row.eligibility.posEligible ? "Front Desk / POS eligible" : "Front Desk only" : row.eligibility.reason === "PROPERTY_PMS_ENTITLEMENT_MISSING" ? "PMS entitlement required" : "Not eligible"; return <tr key={row.property.id}><td><strong>{row.property.name}</strong></td><td>{row.eligibility.eligible ? <span className="badge-active">{access}</span> : <span className="badge-inactive">{access}</span>}</td><td>{row.license?.activationCount ?? 0}</td><td>{row.eligibility.subscriptionExpiresAt ? new Date(row.eligibility.subscriptionExpiresAt).toLocaleDateString() : "Not available"}</td><td>{row.eligibility.eligible && <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}><button className="btn btn-primary btn-sm" disabled={busy === row.property.id} onClick={() => void generate(row.property.id)}>{active ? "Rotate key" : "Generate key"}</button>{active && <button className="btn btn-outline btn-sm" disabled={busy === row.property.id} onClick={() => void revoke(row.property.id)}>Revoke</button>}</div>}</td></tr>; })}</tbody></table></div>{Object.entries(keys).map(([propertyId, key]) => <div className="portal-card" style={{ marginTop: 20, background: "#fffbeb", borderColor: "#fde68a" }} key={propertyId}><strong>Copy this enrollment key now</strong><p className="portal-muted">The secret will not be shown again.</p><code style={{ display: "block", marginTop: 10, overflowWrap: "anywhere" }}>{key}</code></div>)}</div></div>;
}
