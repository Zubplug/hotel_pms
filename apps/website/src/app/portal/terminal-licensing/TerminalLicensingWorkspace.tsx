"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { QRCodeSVG } from "qrcode.react";

type OutletItem = {
  id: string;
  name: string;
  type: string;
  posType: string;
};

type TerminalItem = {
  id: string;
  terminalCode: string;
  name: string;
  terminalType: string;
  registrationState: string;
  licenseState: string;
  lastSyncAt: string | null;
  lastSeenAt: string | null;
  registeredAt: string;
  revokedAt: string | null;
  outlet: OutletItem;
};

type Row = {
  property: {
    id: string;
    name: string;
    code?: string;
    city?: string;
    country?: string;
    isActive: boolean;
  };
  eligibility: {
    eligible: boolean;
    frontDeskEligible?: boolean;
    posEligible?: boolean;
    reason?: string;
    subscriptionExpiresAt?: string;
  };
  license: {
    keyId: string;
    status: string;
    activationCount: number;
    activatedAt?: string | null;
    lastUsedAt: string | null;
    rotatedAt?: string | null;
    revokedAt?: string | null;
  } | null;
  outlets?: OutletItem[];
  terminals?: TerminalItem[];
};

type Meta = {
  maxTerminals: number | null;
  activeTerminalCount: number;
};

type FilterKey = "all" | "eligible" | "active_key" | "needs_key" | "ineligible";

type ConfirmAction = {
  mode: "rotate" | "revoke";
  propertyId: string;
  propertyName: string;
  keyId?: string;
  activeTerminals: number;
};

function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return "Never";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const diffMs = Date.now() - date.getTime();
  const absMins = Math.floor(Math.abs(diffMs) / 60000);
  if (absMins < 1) return "Just now";
  if (absMins < 60) return `${absMins}m ago`;
  const absHours = Math.floor(absMins / 60);
  if (absHours < 24) return `${absHours}h ago`;
  const absDays = Math.floor(absHours / 24);
  if (absDays < 30) return `${absDays}d ago`;
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "Not available";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Not available";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function getDaysRemaining(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return Math.ceil((d.getTime() - Date.now()) / 86400000);
}

function formatIneligibleReason(reason?: string): { label: string; actionHref: string; actionLabel: string } {
  switch (reason) {
    case "PROPERTY_INACTIVE":
      return { label: "Property inactive", actionHref: "/portal/properties", actionLabel: "Manage property" };
    case "SUBSCRIPTION_EXPIRED":
      return { label: "Subscription expired", actionHref: "/portal/subscription", actionLabel: "Renew plan" };
    case "PROPERTY_PMS_ENTITLEMENT_MISSING":
    default:
      return { label: "PMS entitlement required", actionHref: "/portal/subscription", actionLabel: "Add PMS module" };
  }
}

function terminalLicenseBadge(state: string): { cls: string; label: string } {
  switch (state.toUpperCase()) {
    case "VALID":
      return { cls: "badge-active", label: "Valid" };
    case "GRACE":
      return { cls: "badge-pending", label: "Grace" };
    case "EXPIRED":
    case "REVOKED":
      return { cls: "badge-urgent", label: state.toLowerCase() };
    default:
      return { cls: "badge-inactive", label: state.toLowerCase() };
  }
}

function formatTerminalType(type: string): string {
  return type
    .split("_")
    .map((part) => part.charAt(0) + part.slice(1).toLowerCase())
    .join(" ");
}

function isSyncedRecently(iso: string | null | undefined): boolean {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return !Number.isNaN(t) && Date.now() - t < 24 * 60 * 60 * 1000;
}

export function TerminalLicensingWorkspace() {
  const [rows, setRows] = useState<Row[]>([]);
  const [meta, setMeta] = useState<Meta>({ maxTerminals: null, activeTerminalCount: 0 });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [revealedKeys, setRevealedKeys] = useState<Record<string, boolean>>({});
  const [selectedOutletByProp, setSelectedOutletByProp] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [noticeMsg, setNoticeMsg] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [search, setSearch] = useState("");
  const [expandedProps, setExpandedProps] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const [showGuide, setShowGuide] = useState(true);

  const load = useCallback(async (isInitial = false) => {
    if (!isInitial) setRefreshing(true);
    try {
      const response = await fetch("/api/portal/property-licensing", { cache: "no-store" });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || "Unable to load terminal licensing");
      const nextRows = (json.data ?? []) as Row[];
      setRows(nextRows);
      if (json.meta) {
        setMeta(json.meta as Meta);
      } else {
        const count = nextRows.reduce((s, r) => s + (r.license?.activationCount ?? 0), 0);
        setMeta({ maxTerminals: null, activeTerminalCount: count });
      }
      setErrorMsg("");
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : "Unable to load terminal licensing");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load(true);
  }, [load]);

  useEffect(() => {
    if (!confirmAction) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) {
        setConfirmAction(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmAction, busy]);

  const copyValue = async (id: string, value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      setNoticeMsg(`${label} copied to clipboard.`);
      setTimeout(() => {
        setCopiedId((current) => (current === id ? null : current));
      }, 2200);
    } catch {
      setErrorMsg("Clipboard access was blocked. Please select and copy the value manually.");
    }
  };

  const generate = async (propertyId: string, propertyName: string, isRotation: boolean) => {
    setBusy(propertyId);
    setErrorMsg("");
    setNoticeMsg("");
    try {
      const response = await fetch("/api/portal/property-licensing", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ propertyId }),
      });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || "Unable to generate enrollment key");
      setKeys((current) => ({ ...current, [propertyId]: json.data.enrollmentKey }));
      setRevealedKeys((current) => ({ ...current, [propertyId]: true }));
      setConfirmAction(null);
      setNoticeMsg(
        isRotation
          ? `Rotated enrollment key for ${propertyName}. Save the new secret below.`
          : `Enrollment key generated for ${propertyName}. Copy it now — it will not be shown again.`
      );
      await load();
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : "Unable to generate enrollment key");
    } finally {
      setBusy(null);
    }
  };

  const revoke = async (propertyId: string, propertyName: string) => {
    setBusy(propertyId);
    setErrorMsg("");
    setNoticeMsg("");
    try {
      const response = await fetch("/api/portal/property-licensing", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ propertyId }),
      });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || "Unable to revoke enrollment key");
      setKeys((current) => {
        const next = { ...current };
        delete next[propertyId];
        return next;
      });
      setConfirmAction(null);
      setNoticeMsg(`Enrollment key revoked for ${propertyName}. Existing terminals retain their device credentials.`);
      await load();
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : "Unable to revoke enrollment key");
    } finally {
      setBusy(null);
    }
  };

  const stats = useMemo(() => {
    const totalProperties = rows.length;
    const eligibleCount = rows.filter((r) => r.eligibility.eligible).length;
    const activeKeysCount = rows.filter((r) => r.license?.status === "ACTIVE").length;
    const needsKeyCount = rows.filter((r) => r.eligibility.eligible && r.license?.status !== "ACTIVE").length;
    const allTerminals = rows.flatMap((r) => r.terminals ?? []).filter((t) => t.registrationState !== "REVOKED");
    const synced24hCount = allTerminals.filter((t) => isSyncedRecently(t.lastSyncAt)).length;
    const latestSync = allTerminals
      .map((t) => t.lastSyncAt)
      .filter((d): d is string => Boolean(d))
      .sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0] ?? null;

    const terminalCount = allTerminals.length > 0 ? allTerminals.length : meta.activeTerminalCount;
    return {
      totalProperties,
      eligibleCount,
      activeKeysCount,
      needsKeyCount,
      terminalCount,
      synced24hCount,
      latestSync,
    };
  }, [rows, meta.activeTerminalCount]);

  const filterCounts = useMemo(() => {
    return {
      all: rows.length,
      eligible: rows.filter((r) => r.eligibility.eligible).length,
      active_key: rows.filter((r) => r.license?.status === "ACTIVE").length,
      needs_key: rows.filter((r) => r.eligibility.eligible && r.license?.status !== "ACTIVE").length,
      ineligible: rows.filter((r) => !r.eligibility.eligible).length,
    };
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (filter === "eligible" && !row.eligibility.eligible) return false;
      if (filter === "active_key" && row.license?.status !== "ACTIVE") return false;
      if (filter === "needs_key" && (!row.eligibility.eligible || row.license?.status === "ACTIVE")) return false;
      if (filter === "ineligible" && row.eligibility.eligible) return false;

      if (!q) return true;
      const propMatch =
        row.property.name.toLowerCase().includes(q) ||
        (row.property.code ?? "").toLowerCase().includes(q) ||
        (row.property.city ?? "").toLowerCase().includes(q) ||
        (row.property.country ?? "").toLowerCase().includes(q);
      const keyMatch = (row.license?.keyId ?? "").toLowerCase().includes(q);
      const terminalMatch = (row.terminals ?? []).some(
        (t) =>
          t.name.toLowerCase().includes(q) ||
          t.terminalCode.toLowerCase().includes(q) ||
          t.outlet.name.toLowerCase().includes(q)
      );
      return propMatch || keyMatch || terminalMatch;
    });
  }, [rows, filter, search]);

  const capacityPct =
    meta.maxTerminals && meta.maxTerminals > 0
      ? Math.min(100, Math.round((stats.terminalCount / meta.maxTerminals) * 100))
      : null;

  const capacityColor =
    capacityPct === null
      ? "var(--accent)"
      : capacityPct >= 100
      ? "var(--red)"
      : capacityPct >= 80
      ? "var(--amber)"
      : "var(--mint)";

  const toggleExpand = (propertyId: string) => {
    setExpandedProps((current) => ({ ...current, [propertyId]: !current[propertyId] }));
  };

  const activeSecretEntries = Object.entries(keys);

  return (
    <div className="tl-workspace">
      {/* ── HERO HEADER ─────────────────────────────────────────── */}
      <section className="tl-hero">
        <div className="tl-hero-copy">
          <div className="tl-eyebrow">
            <span className="tl-eyebrow-dot" aria-hidden="true" />
            Device fleet &amp; enrollment
          </div>
          <h1 className="tl-hero-title">Desktop enrollment</h1>
          <p className="tl-hero-sub">
            Issue property-scoped enrollment keys to provision offline-first Front Desk and POS desktop terminals.
            Keys are shown once at creation; rotating or revoking a key never disconnects active terminals.
          </p>
        </div>

        <div className="tl-hero-actions">
          <Link href="/downloads" className="btn btn-outline btn-sm">
            Download desktop app ↗
          </Link>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => setShowGuide((v) => !v)}
            aria-expanded={showGuide}
          >
            {showGuide ? "Hide playbook" : "Setup playbook"}
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => void load()}
            disabled={refreshing}
          >
            {refreshing ? "Refreshing…" : "Refresh fleet"}
          </button>
        </div>
      </section>

      {/* ── KPI TELEMETRY STRIP ─────────────────────────────────── */}
      {loading ? (
        <div className="tl-kpi-grid" aria-label="Loading fleet metrics">
          <div className="tl-skeleton" style={{ height: 112 }} />
          <div className="tl-skeleton" style={{ height: 112 }} />
          <div className="tl-skeleton" style={{ height: 112 }} />
          <div className="tl-skeleton" style={{ height: 112 }} />
        </div>
      ) : (
        <section className="tl-kpi-grid" aria-label="Terminal licensing summary">
          <div className="tl-kpi-card">
            <div className="tl-kpi-accent-bar" style={{ background: "var(--accent)" }} />
            <div className="tl-kpi-top">
              <span className="tl-kpi-label">Eligible properties</span>
              <span className="tl-kpi-icon" style={{ background: "var(--accent-dim)", color: "var(--accent)" }}>
                🏨
              </span>
            </div>
            <div className="tl-kpi-value-row">
              <span className="tl-kpi-value">{stats.eligibleCount}</span>
              <span className="tl-kpi-denom">/ {stats.totalProperties}</span>
            </div>
            <div className="tl-meter">
              <div
                className="tl-meter-fill"
                style={{
                  width: `${stats.totalProperties ? Math.round((stats.eligibleCount / stats.totalProperties) * 100) : 0}%`,
                  background: "var(--accent)",
                }}
              />
            </div>
            <div className="tl-kpi-sub">
              {stats.eligibleCount === stats.totalProperties && stats.totalProperties > 0
                ? "All properties carry PMS entitlement"
                : `${stats.totalProperties - stats.eligibleCount} missing entitlement or inactive`}
            </div>
          </div>

          <div className="tl-kpi-card">
            <div className="tl-kpi-accent-bar" style={{ background: "var(--mint)" }} />
            <div className="tl-kpi-top">
              <span className="tl-kpi-label">Active keys</span>
              <span className="tl-kpi-icon" style={{ background: "var(--mint-dim)", color: "var(--mint)" }}>
                ⌘
              </span>
            </div>
            <div className="tl-kpi-value-row">
              <span className="tl-kpi-value">{stats.activeKeysCount}</span>
              <span className="tl-kpi-denom">issued</span>
            </div>
            <div className="tl-meter">
              <div
                className="tl-meter-fill"
                style={{
                  width: `${stats.eligibleCount ? Math.round((stats.activeKeysCount / stats.eligibleCount) * 100) : 0}%`,
                  background: "var(--mint)",
                }}
              />
            </div>
            <div className="tl-kpi-sub">
              {stats.needsKeyCount > 0
                ? `${stats.needsKeyCount} eligible ${stats.needsKeyCount === 1 ? "property needs" : "properties need"} a key`
                : "All eligible properties ready to enroll"}
            </div>
          </div>

          <div className="tl-kpi-card">
            <div className="tl-kpi-accent-bar" style={{ background: capacityColor }} />
            <div className="tl-kpi-top">
              <span className="tl-kpi-label">Enrolled terminals</span>
              <span className="tl-kpi-icon" style={{ background: "rgba(167,139,250,.12)", color: "#a78bfa" }}>
                ▣
              </span>
            </div>
            <div className="tl-kpi-value-row">
              <span className="tl-kpi-value">{stats.terminalCount}</span>
              <span className="tl-kpi-denom">
                {meta.maxTerminals !== null ? `/ ${meta.maxTerminals} seat limit` : "· unlimited seats"}
              </span>
            </div>
            <div className="tl-meter">
              <div
                className="tl-meter-fill"
                style={{
                  width: `${capacityPct !== null ? capacityPct : stats.terminalCount > 0 ? 100 : 0}%`,
                  background: capacityColor,
                }}
              />
            </div>
            <div className="tl-kpi-sub">
              {capacityPct !== null
                ? `${capacityPct}% of plan terminal capacity used`
                : "Across active desktop installations"}
            </div>
          </div>

          <div className="tl-kpi-card">
            <div className="tl-kpi-accent-bar" style={{ background: "var(--amber)" }} />
            <div className="tl-kpi-top">
              <span className="tl-kpi-label">Sync telemetry</span>
              <span className="tl-kpi-icon" style={{ background: "var(--amber-dim)", color: "var(--amber)" }}>
                ⟳
              </span>
            </div>
            <div className="tl-kpi-value-row">
              <span className="tl-kpi-value">{stats.synced24hCount}</span>
              <span className="tl-kpi-denom">active (24h)</span>
            </div>
            <div className="tl-meter">
              <div
                className="tl-meter-fill"
                style={{
                  width: `${stats.terminalCount ? Math.round((stats.synced24hCount / stats.terminalCount) * 100) : 0}%`,
                  background: "var(--amber)",
                }}
              />
            </div>
            <div className="tl-kpi-sub">
              {stats.latestSync ? `Latest sync ${formatRelativeTime(stats.latestSync)}` : "No terminal syncs recorded yet"}
            </div>
          </div>
        </section>
      )}

      {/* ── LIVE STATUS & ERROR BANNERS ─────────────────────────── */}
      {errorMsg && (
        <div className="tl-alert tl-alert-error" role="alert">
          <span>{errorMsg}</span>
          <button
            type="button"
            className="tl-alert-dismiss"
            aria-label="Dismiss error"
            onClick={() => setErrorMsg("")}
          >
            ×
          </button>
        </div>
      )}
      {noticeMsg && (
        <div className="tl-alert tl-alert-info" role="status" aria-live="polite">
          <span>✓ {noticeMsg}</span>
          <button
            type="button"
            className="tl-alert-dismiss"
            aria-label="Dismiss notice"
            onClick={() => setNoticeMsg("")}
          >
            ×
          </button>
        </div>
      )}

      {/* ── ONE-TIME SECRET REVEAL VAULT ────────────────────────── */}
      {activeSecretEntries.map(([propertyId, rawKey]) => {
        const row = rows.find((item) => item.property.id === propertyId);
        const propName = row?.property.name ?? "Property";
        const outlets = row?.outlets ?? [];
        const chosenOutletId = selectedOutletByProp[propertyId] ?? outlets[0]?.id ?? "";
        const chosenOutlet = outlets.find((o) => o.id === chosenOutletId) ?? outlets[0];
        const isRevealed = revealedKeys[propertyId] !== false;
        const maskedDisplay = `${rawKey.slice(0, 16)}${"•".repeat(24)}`;

        return (
          <section key={propertyId} className="tl-vault" aria-label={`One-time enrollment secret for ${propName}`}>
            <div className="tl-vault-head">
              <div>
                <div className="tl-vault-title-row">
                  <h2 className="tl-vault-title">{propName} — Enrollment secret</h2>
                  <span className="tl-vault-warn">Shown once · Save now</span>
                </div>
                <p className="tl-vault-sub">
                  Paste this secret on the desktop terminal provisioning screen. Once dismissed or reloaded, it cannot be retrieved again.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() =>
                  setKeys((current) => {
                    const next = { ...current };
                    delete next[propertyId];
                    return next;
                  })
                }
              >
                I&apos;ve saved this key
              </button>
            </div>

            <div className="tl-vault-grid">
              <div>
                <div className="tl-secret-box">
                  <code className="tl-secret-code">{isRevealed ? rawKey : maskedDisplay}</code>
                  <button
                    type="button"
                    className="tl-copy-chip"
                    onClick={() =>
                      setRevealedKeys((current) => ({ ...current, [propertyId]: !isRevealed }))
                    }
                  >
                    {isRevealed ? "Hide" : "Reveal"}
                  </button>
                  <button
                    type="button"
                    className={`tl-copy-chip${copiedId === `secret-${propertyId}` ? " copied" : ""}`}
                    onClick={() => void copyValue(`secret-${propertyId}`, rawKey, `${propName} enrollment key`)}
                  >
                    {copiedId === `secret-${propertyId}` ? "✓ Copied" : "Copy key"}
                  </button>
                </div>

                {outlets.length > 0 && (
                  <div className="tl-vault-quick-outlet">
                    <span className="tl-kpi-label" style={{ margin: 0 }}>
                      Target outlet:
                    </span>
                    <select
                      aria-label={`Select outlet for ${propName}`}
                      className="portal-select"
                      style={{ padding: "6px 10px", fontSize: 12 }}
                      value={chosenOutletId}
                      onChange={(e) =>
                        setSelectedOutletByProp((current) => ({ ...current, [propertyId]: e.target.value }))
                      }
                    >
                      {outlets.map((outlet) => (
                        <option key={outlet.id} value={outlet.id}>
                          {outlet.name} ({formatTerminalType(outlet.posType)})
                        </option>
                      ))}
                    </select>
                    {chosenOutlet && (
                      <button
                        type="button"
                        className={`tl-copy-chip${copiedId === `vault-outlet-${propertyId}` ? " copied" : ""}`}
                        onClick={() =>
                          void copyValue(
                            `vault-outlet-${propertyId}`,
                            chosenOutlet.id,
                            `${chosenOutlet.name} Outlet ID`
                          )
                        }
                      >
                        {copiedId === `vault-outlet-${propertyId}`
                          ? "✓ Outlet ID copied"
                          : `Copy Outlet ID (${chosenOutlet.id.slice(0, 8)}…)`}
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="tl-vault-qr" title="QR representation of enrollment key">
                <QRCodeSVG value={rawKey} size={86} />
                <span className="tl-vault-qr-label">Key QR</span>
              </div>
            </div>
          </section>
        );
      })}

      {/* ── FILTER & SEARCH TOOLBAR ─────────────────────────────── */}
      <div className="tl-toolbar">
        <div className="tl-filter-pills" role="tablist" aria-label="Filter properties by licensing state">
          {(
            [
              { key: "all", label: "All properties" },
              { key: "eligible", label: "Eligible" },
              { key: "active_key", label: "Active key" },
              { key: "needs_key", label: "Needs key" },
              { key: "ineligible", label: "Not entitled" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={filter === tab.key}
              className={`tl-filter-pill${filter === tab.key ? " active" : ""}`}
              onClick={() => setFilter(tab.key)}
            >
              <span>{tab.label}</span>
              <span className="tl-filter-count">{filterCounts[tab.key]}</span>
            </button>
          ))}
        </div>

        <div className="tl-search-wrap">
          <svg
            className="tl-search-icon"
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="7" cy="7" r="5" stroke="currentColor" strokeWidth="1.5" />
            <path d="M11 11l3.5 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <input
            type="search"
            className="tl-search-input"
            placeholder="Search property, key ID, or terminal…"
            aria-label="Search property, key ID, or terminal"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button
              type="button"
              className="tl-search-clear"
              aria-label="Clear search"
              onClick={() => setSearch("")}
            >
              ×
            </button>
          )}
        </div>
      </div>

      {/* ── PROPERTY FLEET MATRIX ───────────────────────────────── */}
      {loading ? (
        <div className="tl-fleet-list" aria-label="Loading property enrollment list">
          <div className="tl-skeleton" />
          <div className="tl-skeleton" />
          <div className="tl-skeleton" />
        </div>
      ) : filteredRows.length === 0 ? (
        <div className="portal-card">
          <div className="portal-empty">
            <div className="portal-empty-icon">⌘</div>
            <div className="portal-empty-title">
              {rows.length === 0 ? "No properties found" : "No matching properties"}
            </div>
            <div className="portal-empty-body">
              {rows.length === 0
                ? "Add an active property with a PMS subscription before issuing desktop terminal enrollment keys."
                : "Adjust your filter or search query to view other properties in your organization."}
            </div>
            {rows.length === 0 ? (
              <Link href="/portal/properties" className="btn btn-primary btn-sm">
                Go to properties →
              </Link>
            ) : (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => {
                  setFilter("all");
                  setSearch("");
                }}
              >
                Reset filters
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="tl-fleet-list">
          <div className="tl-matrix-head" aria-hidden="true">
            <span>Property</span>
            <span>Access scope</span>
            <span>Enrollment key</span>
            <span>Terminals</span>
            <span>Subscription</span>
            <span style={{ textAlign: "right" }}>Actions</span>
          </div>

          {filteredRows.map((row) => {
            const active = row.license?.status === "ACTIVE";
            const revoked = row.license?.status === "REVOKED";
            const terminals = row.terminals ?? [];
            const activeTerminals = terminals.filter((t) => t.registrationState !== "REVOKED");
            const outlets = row.outlets ?? [];
            const terminalDisplayCount =
              terminals.length > 0 ? activeTerminals.length : row.license?.activationCount ?? 0;
            const anyLiveSync = activeTerminals.some((t) => isSyncedRecently(t.lastSyncAt));
            const daysLeft = getDaysRemaining(row.eligibility.subscriptionExpiresAt);
            const ineligibleInfo = !row.eligibility.eligible
              ? formatIneligibleReason(row.eligibility.reason)
              : null;
            const isExpanded = Boolean(expandedProps[row.property.id]);

            return (
              <article
                key={row.property.id}
                className={`tl-prop-card${isExpanded ? " expanded" : ""}`}
              >
                <div className="tl-prop-row">
                  {/* 1. Property identity */}
                  <div className="tl-prop-identity">
                    <div className="tl-prop-name-line">
                      <span className="tl-prop-name">{row.property.name}</span>
                      {row.property.code && <span className="tl-prop-code">{row.property.code}</span>}
                      {!row.property.isActive && (
                        <span className="portal-badge badge-inactive">Inactive</span>
                      )}
                    </div>
                    <div className="tl-prop-loc">
                      <span>
                        {[row.property.city, row.property.country].filter(Boolean).join(", ") ||
                          "Property workspace"}
                      </span>
                      <span>·</span>
                      <span>
                        {outlets.length} {outlets.length === 1 ? "outlet" : "outlets"}
                      </span>
                    </div>
                  </div>

                  {/* 2. Entitlement scope */}
                  <div>
                    <div className="tl-cell-label">Access scope</div>
                    {row.eligibility.eligible ? (
                      <div className="tl-cap-pills">
                        <span className="tl-cap-pill tl-cap-pill--ok">✓ Front Desk</span>
                        {row.eligibility.posEligible ? (
                          <span className="tl-cap-pill tl-cap-pill--pos">✓ Outlet POS</span>
                        ) : (
                          <Link
                            href="/portal/subscription"
                            className="tl-cap-pill tl-cap-pill--warn"
                            title="Add MODULE_OPERATIONS on Subscription to enroll Restaurant, Bar & Pool POS terminals"
                          >
                            + Add POS
                          </Link>
                        )}
                      </div>
                    ) : (
                      <div className="tl-cap-pills">
                        <span className="tl-cap-pill tl-cap-pill--off">
                          {ineligibleInfo?.label}
                        </span>
                        {ineligibleInfo && (
                          <Link
                            href={ineligibleInfo.actionHref}
                            className="text-link"
                            style={{ fontSize: 11 }}
                          >
                            {ineligibleInfo.actionLabel} →
                          </Link>
                        )}
                      </div>
                    )}
                  </div>

                  {/* 3. Enrollment key status */}
                  <div className="tl-key-cell">
                    <div className="tl-cell-label">Enrollment key</div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      {active ? (
                        <span className="portal-badge badge-active">Active</span>
                      ) : revoked ? (
                        <span className="portal-badge badge-urgent">Revoked</span>
                      ) : (
                        <span className="portal-badge badge-inactive">Not issued</span>
                      )}
                      {row.license?.keyId && (
                        <code className="tl-key-masked">
                          LC-PROP-{row.license.keyId.slice(0, 8)}••••
                        </code>
                      )}
                    </div>
                    <div className="tl-key-meta">
                      {active
                        ? row.license?.lastUsedAt
                          ? `Last enrolled ${formatRelativeTime(row.license.lastUsedAt)}`
                          : row.license?.rotatedAt
                          ? `Rotated ${formatRelativeTime(row.license.rotatedAt)}`
                          : "Ready for terminal enrollment"
                        : revoked && row.license?.revokedAt
                        ? `Revoked ${formatRelativeTime(row.license.revokedAt)}`
                        : row.eligibility.eligible
                        ? "Generate a key to start provisioning"
                        : "Requires active PMS entitlement"}
                    </div>
                  </div>

                  {/* 4. Terminals */}
                  <div className="tl-terminal-cell">
                    <div className="tl-cell-label">Terminals</div>
                    <div className="tl-terminal-count">
                      <span
                        className={`tl-sync-pip ${anyLiveSync ? "live" : "idle"}`}
                        title={anyLiveSync ? "Synced in the last 24h" : "No recent sync"}
                      />
                      <span>{terminalDisplayCount}</span>
                      <span style={{ fontSize: 11, fontWeight: 500, color: "var(--text-muted)" }}>
                        {terminalDisplayCount === 1 ? "device" : "devices"}
                      </span>
                    </div>
                    <div className="tl-key-meta">
                      {row.license?.activationCount
                        ? `${row.license.activationCount} total ${row.license.activationCount === 1 ? "enrollment" : "enrollments"}`
                        : "None enrolled"}
                    </div>
                  </div>

                  {/* 5. Subscription expiry */}
                  <div className="tl-expiry-cell">
                    <div className="tl-cell-label">Subscription</div>
                    <div className="tl-expiry-date">
                      {formatDate(row.eligibility.subscriptionExpiresAt)}
                    </div>
                    <div
                      className="tl-expiry-note"
                      style={{
                        color:
                          daysLeft === null
                            ? "var(--text-muted)"
                            : daysLeft <= 0
                            ? "var(--red)"
                            : daysLeft <= 14
                            ? "var(--amber)"
                            : "var(--mint)",
                      }}
                    >
                      {daysLeft === null
                        ? "No active term"
                        : daysLeft <= 0
                        ? "Expired"
                        : `${daysLeft}d remaining`}
                    </div>
                  </div>

                  {/* 6. Actions */}
                  <div className="tl-prop-actions">
                    <button
                      type="button"
                      className="tl-expand-btn"
                      aria-expanded={isExpanded}
                      onClick={() => toggleExpand(row.property.id)}
                    >
                      <span>{isExpanded ? "Hide" : "Inspect"}</span>
                      <span aria-hidden="true">{isExpanded ? "▴" : "▾"}</span>
                    </button>

                    {row.eligibility.eligible && (
                      <>
                        {active ? (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={busy === row.property.id}
                            onClick={() =>
                              setConfirmAction({
                                mode: "rotate",
                                propertyId: row.property.id,
                                propertyName: row.property.name,
                                keyId: row.license?.keyId,
                                activeTerminals: terminalDisplayCount,
                              })
                            }
                          >
                            {busy === row.property.id ? "Working…" : "Rotate key"}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={busy === row.property.id}
                            onClick={() => void generate(row.property.id, row.property.name, false)}
                          >
                            {busy === row.property.id ? "Issuing…" : "Generate key"}
                          </button>
                        )}

                        {active && (
                          <button
                            type="button"
                            className="btn btn-sm tl-btn-danger-outline"
                            disabled={busy === row.property.id}
                            onClick={() =>
                              setConfirmAction({
                                mode: "revoke",
                                propertyId: row.property.id,
                                propertyName: row.property.name,
                                keyId: row.license?.keyId,
                                activeTerminals: terminalDisplayCount,
                              })
                            }
                          >
                            Revoke
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* ── EXPANDABLE FLEET & OUTLETS DRAWER ───────────── */}
                {isExpanded && (
                  <div className="tl-drawer">
                    {/* Enrolled Terminals */}
                    <div className="tl-drawer-panel">
                      <div className="tl-drawer-head">
                        <span className="tl-drawer-title">
                          Enrolled desktop terminals ({terminals.length})
                        </span>
                        <span className="tl-key-meta">Registered device credentials</span>
                      </div>

                      {terminals.length === 0 ? (
                        <div className="tl-drawer-empty">
                          No desktop terminals have enrolled for {row.property.name} yet.
                          <br />
                          Generate a key and enter it with an Outlet ID on the desktop provisioning screen.
                        </div>
                      ) : (
                        terminals.map((terminal) => {
                          const badge = terminalLicenseBadge(terminal.licenseState);
                          const live =
                            terminal.registrationState !== "REVOKED" &&
                            isSyncedRecently(terminal.lastSyncAt);
                          return (
                            <div key={terminal.id} className="tl-terminal-item">
                              <div className="tl-item-main">
                                <div className="tl-item-title">
                                  <span className={`tl-sync-pip ${live ? "live" : "idle"}`} />
                                  <span>{terminal.name}</span>
                                  <code className="tl-prop-code">{terminal.terminalCode}</code>
                                </div>
                                <div className="tl-item-meta">
                                  <span>{formatTerminalType(terminal.terminalType)}</span>
                                  <span>·</span>
                                  <span>Outlet: {terminal.outlet.name}</span>
                                  <span>·</span>
                                  <span>Last sync: {formatRelativeTime(terminal.lastSyncAt)}</span>
                                </div>
                              </div>
                              <span className={`portal-badge ${badge.cls}`}>{badge.label}</span>
                            </div>
                          );
                        })
                      )}
                    </div>

                    {/* Active Outlets for Provisioning */}
                    <div className="tl-drawer-panel">
                      <div className="tl-drawer-head">
                        <span className="tl-drawer-title">
                          Active outlets &amp; setup IDs ({outlets.length})
                        </span>
                        <span className="tl-key-meta">Required during terminal setup</span>
                      </div>

                      {outlets.length === 0 ? (
                        <div className="tl-drawer-empty">
                          No active outlets found for this property yet. Configure Front Desk or POS outlets inside your property PMS.
                        </div>
                      ) : (
                        outlets.map((outlet) => {
                          const needsPosAddon =
                            outlet.posType !== "FRONT_DESK" && !row.eligibility.posEligible;
                          return (
                            <div key={outlet.id} className="tl-outlet-item">
                              <div className="tl-item-main">
                                <div className="tl-item-title">
                                  <span>{outlet.name}</span>
                                  <span
                                    className={`tl-cap-pill ${
                                      outlet.posType === "FRONT_DESK"
                                        ? "tl-cap-pill--ok"
                                        : needsPosAddon
                                        ? "tl-cap-pill--warn"
                                        : "tl-cap-pill--pos"
                                    }`}
                                  >
                                    {formatTerminalType(outlet.posType)}
                                  </span>
                                </div>
                                <div className="tl-item-meta">
                                  <code>{outlet.id}</code>
                                  {needsPosAddon && (
                                    <span style={{ color: "var(--amber)" }}>
                                      · Requires Operations add-on
                                    </span>
                                  )}
                                </div>
                              </div>
                              <button
                                type="button"
                                className={`tl-copy-chip${
                                  copiedId === `outlet-${outlet.id}` ? " copied" : ""
                                }`}
                                onClick={() =>
                                  void copyValue(
                                    `outlet-${outlet.id}`,
                                    outlet.id,
                                    `${outlet.name} Outlet ID`
                                  )
                                }
                              >
                                {copiedId === `outlet-${outlet.id}` ? "✓ Copied" : "Copy ID"}
                              </button>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* ── 3-STEP ENROLLMENT PLAYBOOK ──────────────────────────── */}
      {showGuide && (
        <section className="tl-playbook" aria-label="Desktop terminal enrollment playbook">
          <div className="tl-playbook-head">
            <div>
              <div className="portal-page-kicker" style={{ marginBottom: 4 }}>
                Provisioning workflow
              </div>
              <h2 className="portal-card-title" style={{ marginBottom: 0 }}>
                How desktop terminal enrollment works
              </h2>
            </div>
            <Link href="/downloads" className="text-link">
              Open Desktop Release Center →
            </Link>
          </div>

          <div className="tl-playbook-grid">
            <div className="tl-playbook-step">
              <span className="tl-step-num">STEP 01</span>
              <div className="tl-step-title">Install the desktop app</div>
              <p className="tl-step-desc">
                Download the signed LodgeCore Desktop package from the Release Center onto your Front Desk or POS workstation.
              </p>
            </div>
            <div className="tl-playbook-step">
              <span className="tl-step-num">STEP 02</span>
              <div className="tl-step-title">Issue key &amp; copy Outlet ID</div>
              <p className="tl-step-desc">
                Generate a property enrollment key above and expand Inspect to copy the target Outlet ID. Terminal type is locked automatically by the outlet.
              </p>
            </div>
            <div className="tl-playbook-step">
              <span className="tl-step-num">STEP 03</span>
              <div className="tl-step-title">Activate &amp; hydrate offline</div>
              <p className="tl-step-desc">
                The terminal exchanges the enrollment key for a dedicated device credential, syncs property data locally, and operates offline-first.
              </p>
            </div>
          </div>
        </section>
      )}

      {/* ── ROTATE / REVOKE CONFIRMATION MODAL ──────────────────── */}
      {confirmAction && (
        <div
          className="tl-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tl-confirm-title"
          onClick={() => {
            if (!busy) setConfirmAction(null);
          }}
        >
          <div className="tl-modal" onClick={(e) => e.stopPropagation()}>
            <div className="tl-modal-head">
              <div>
                <div className="section-kicker" style={{ color: confirmAction.mode === "revoke" ? "var(--red)" : "var(--amber)" }}>
                  {confirmAction.mode === "revoke" ? "Security action" : "Key rotation"}
                </div>
                <h2 id="tl-confirm-title" className="tl-modal-title">
                  {confirmAction.mode === "revoke"
                    ? `Revoke key for ${confirmAction.propertyName}?`
                    : `Rotate key for ${confirmAction.propertyName}?`}
                </h2>
              </div>
              <button
                type="button"
                className="sub-modal-close"
                aria-label="Close confirmation dialog"
                disabled={Boolean(busy)}
                onClick={() => setConfirmAction(null)}
              >
                ×
              </button>
            </div>

            <p className="tl-modal-copy">
              {confirmAction.mode === "revoke"
                ? `This will immediately deactivate enrollment key ${
                    confirmAction.keyId ? `LC-PROP-${confirmAction.keyId.slice(0, 8)}••••` : ""
                  }. New desktop terminals will not be able to enroll until you issue a new key.`
                : `This will invalidate the current enrollment key ${
                    confirmAction.keyId ? `LC-PROP-${confirmAction.keyId.slice(0, 8)}••••` : ""
                  } and generate a fresh one-time secret.`}
            </p>

            <div className="tl-modal-callout">
              <strong style={{ color: "var(--text-primary)", display: "block", marginBottom: 4 }}>
                Impact on active fleet ({confirmAction.activeTerminals} enrolled{" "}
                {confirmAction.activeTerminals === 1 ? "terminal" : "terminals"})
              </strong>
              Existing terminals keep their issued device credentials and continue syncing normally without interruption.
            </div>

            <div className="tl-modal-actions">
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={Boolean(busy)}
                onClick={() => setConfirmAction(null)}
              >
                Cancel
              </button>
              {confirmAction.mode === "revoke" ? (
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ background: "var(--red)", color: "#fff" }}
                  disabled={Boolean(busy)}
                  onClick={() => void revoke(confirmAction.propertyId, confirmAction.propertyName)}
                >
                  {busy === confirmAction.propertyId ? "Revoking…" : "Revoke enrollment key"}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={Boolean(busy)}
                  onClick={() => void generate(confirmAction.propertyId, confirmAction.propertyName, true)}
                >
                  {busy === confirmAction.propertyId ? "Rotating…" : "Confirm rotation"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
