"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  DESKTOP_UPDATE_BASE_URL,
  formatReleaseBytes,
  releaseAssetChecksum,
  summarizeReleaseNotes,
  type DesktopRelease,
} from "@/lib/desktop-releases";

type OutletItem = {
  id: string;
  name: string;
  type: string;
  posType: string;
  desktopTerminalEnabled: boolean;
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
  mode: "rotate" | "revoke" | "terminal-revoke";
  propertyId: string;
  propertyName: string;
  keyId?: string;
  terminalId?: string;
  terminalName?: string;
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

function ReleaseNotesBlock({ notes }: { notes: string }) {
  return (
    <div className="downloads-rendered-notes">
      {notes.split("\n").map((line, index) => {
        const value = line.trim();
        if (!value) return null;

        const heading = value.match(/^#{1,6}\s+(.+)$/)?.[1];
        if (heading) return <h4 key={index}>{heading}</h4>;

        const bullet = value.replace(/^[-*]\s+/, "");
        if (bullet !== value) {
          return (
            <div className="downloads-note-bullet" key={index}>
              <span>•</span>
              {bullet.replace(/\*\*/g, "")}
            </div>
          );
        }

        return <p key={index}>{value.replace(/\*\*/g, "")}</p>;
      })}
    </div>
  );
}

export function TerminalLicensingWorkspace({
  releases = [],
}: {
  releases?: DesktopRelease[];
}) {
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
  const [inspectedPropertyId, setInspectedPropertyId] = useState<string | null>(null);
  const [inspectTab, setInspectTab] = useState<"terminals" | "outlets">("terminals");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const [showAllReleases, setShowAllReleases] = useState(false);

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
    if (!confirmAction && !inspectedPropertyId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (confirmAction) {
        if (!busy) setConfirmAction(null);
        return;
      }
      if (inspectedPropertyId) {
        setInspectedPropertyId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmAction, inspectedPropertyId, busy]);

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

  const revokeTerminal = async (propertyId: string, propertyName: string, terminalId: string, terminalName: string) => {
    setBusy(terminalId);
    setErrorMsg("");
    setNoticeMsg("");
    try {
      const response = await fetch("/api/portal/property-licensing/terminals/revoke", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ propertyId, terminalId }),
      });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || "Unable to revoke terminal");
      setConfirmAction(null);
      setNoticeMsg(`${terminalName} was revoked for ${propertyName}. Its audit record is retained and a replacement terminal can now be enrolled.`);
      await load();
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : "Unable to revoke terminal");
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
    const latestSync =
      allTerminals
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

  const inspectedRow = useMemo(
    () => (inspectedPropertyId ? rows.find((r) => r.property.id === inspectedPropertyId) ?? null : null),
    [rows, inspectedPropertyId]
  );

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

  const openInspectModal = (propertyId: string, initialTab: "terminals" | "outlets" = "terminals") => {
    setInspectTab(initialTab);
    setInspectedPropertyId(propertyId);
  };

  const activeSecretEntries = Object.entries(keys);
  const latestRelease = releases[0];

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
          <a href="#desktop-releases" className="btn btn-outline btn-sm">
            Desktop installer &amp; releases ↓
          </a>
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

      {/* ── PROPERTY FLEET CARDS ────────────────────────────────── */}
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
                ? "Add an active property with a PMS or Spa subscription before issuing desktop terminal enrollment keys."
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

            return (
              <article key={row.property.id} className="tl-prop-card">
                <div className="tl-prop-header">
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

                  <div className="tl-prop-actions">
                    <button
                      type="button"
                      className="tl-expand-btn"
                      onClick={() => openInspectModal(row.property.id, "terminals")}
                    >
                      <span>Inspect fleet</span>
                      <span className="tl-filter-count">{terminalDisplayCount}</span>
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

                <div className="tl-prop-metrics">
                  {/* 1. Entitlement scope */}
                  <div className="tl-metric-cell">
                    <span className="tl-cell-label">Access scope</span>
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

                  {/* 2. Enrollment key status */}
                  <div className="tl-metric-cell">
                    <span className="tl-cell-label">Enrollment key</span>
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

                  {/* 3. Terminals */}
                  <div className="tl-metric-cell">
                    <span className="tl-cell-label">Terminals</span>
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

                  {/* 4. Subscription expiry */}
                  <div className="tl-metric-cell">
                    <span className="tl-cell-label">Subscription</span>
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
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* ── 3-STEP ENROLLMENT PLAYBOOK (ALWAYS VISIBLE) ─────────── */}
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
        </div>

        <div className="tl-playbook-grid">
          <div className="tl-playbook-step">
            <span className="tl-step-num">STEP 01</span>
            <div className="tl-step-title">Install the desktop app</div>
            <p className="tl-step-desc">
              Download the signed LodgeCore Desktop certificate and App Installer below onto your Windows Front Desk or POS workstation.
            </p>
          </div>
          <div className="tl-playbook-step">
            <span className="tl-step-num">STEP 02</span>
            <div className="tl-step-title">Issue key &amp; copy Outlet ID</div>
            <p className="tl-step-desc">
              Generate a property enrollment key above and click Inspect fleet to copy the target Outlet ID. Terminal type is locked automatically by the outlet.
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

      {/* ── IN-PAGE DESKTOP INSTALLER & RELEASES ────────────────── */}
      <section id="desktop-releases" className="tl-releases" aria-label="Desktop installer and release downloads">
        <div className="tl-releases-head">
          <div>
            <div className="portal-page-kicker" style={{ marginBottom: 4 }}>
              Windows desktop client · Auto-updating feed
            </div>
            <h2 className="portal-card-title" style={{ marginBottom: 4 }}>
              Desktop installer &amp; releases
            </h2>
            <p className="tl-hero-sub">
              Install LodgeCore Desktop directly from your portal. Future desktop releases update automatically once App Installer is set up.
            </p>
          </div>
          {latestRelease ? (
            <span className="portal-badge badge-active">
              Latest · v{latestRelease.version}
            </span>
          ) : (
            <span className="portal-badge badge-pending">Feed standby</span>
          )}
        </div>

        {latestRelease ? (
          <>
            <div className="tl-releases-grid">
              {/* Guided Installer Card */}
              <div className="tl-release-card">
                <div className="tl-release-version-row">
                  <span className="tl-release-version">
                    LodgeCore Desktop {latestRelease.version}
                  </span>
                  <span className="tl-prop-code">{latestRelease.tag}</span>
                  <span className="tl-key-meta">{latestRelease.releasedAt}</span>
                </div>

                <p className="tl-hero-sub">
                  {summarizeReleaseNotes(latestRelease.notes)}
                </p>

                <div className="tl-release-actions">
                  {latestRelease.appinstaller && (
                    <a
                      className="btn btn-primary btn-sm"
                      href={`${DESKTOP_UPDATE_BASE_URL}/LodgeCore.appinstaller`}
                    >
                      Install / update via App Installer ↓
                    </a>
                  )}
                  {latestRelease.certificate && (
                    <a
                      className="btn btn-outline btn-sm"
                      href={`${DESKTOP_UPDATE_BASE_URL}/LodgeCore.cer`}
                    >
                      Download trust certificate (.cer) ↓
                    </a>
                  )}
                </div>

                <div className="tl-trust-callout">
                  <strong>First-time Windows workstation trust</strong>
                  <span>
                    Install <code>LodgeCore.cer</code> into Local Machine → Trusted People before launching <code>LodgeCore.appinstaller</code>. Verify SHA-256 fingerprint:
                  </span>
                  <code>{releaseAssetChecksum(latestRelease.certificate)}</code>
                </div>
              </div>

              {/* Direct Package Files Card */}
              <div className="tl-release-card">
                <div className="tl-drawer-head">
                  <span className="tl-drawer-title">Installation &amp; IT repair packages</span>
                  <span className="tl-key-meta">Windows x86 / MSIX</span>
                </div>

                <div className="tl-release-files">
                  <div className="tl-release-file-row">
                    <div className="tl-release-file-info">
                      <strong>LodgeCore.appinstaller</strong>
                      <span>Guided setup &amp; automatic update feed</span>
                    </div>
                    {latestRelease.appinstaller ? (
                      <a
                        className="tl-copy-chip"
                        href={`${DESKTOP_UPDATE_BASE_URL}/LodgeCore.appinstaller`}
                      >
                        Download ↓
                      </a>
                    ) : (
                      <span className="tl-key-meta">Unavailable</span>
                    )}
                  </div>

                  <div className="tl-release-file-row">
                    <div className="tl-release-file-info">
                      <strong>LodgeCore.cer</strong>
                      <span>Code-signing certificate · Release {latestRelease.version}</span>
                    </div>
                    {latestRelease.certificate ? (
                      <a
                        className="tl-copy-chip"
                        href={`${DESKTOP_UPDATE_BASE_URL}/LodgeCore.cer`}
                      >
                        Download ↓
                      </a>
                    ) : (
                      <span className="tl-key-meta">Unavailable</span>
                    )}
                  </div>

                  <div className="tl-release-file-row">
                    <div className="tl-release-file-info">
                      <strong>Desktop MSIX package</strong>
                      <span>{formatReleaseBytes(latestRelease.msix?.size)} · Manual repair</span>
                    </div>
                    {latestRelease.msix ? (
                      <a
                        className="tl-copy-chip"
                        href={latestRelease.msix.browser_download_url}
                      >
                        Download ↓
                      </a>
                    ) : (
                      <span className="tl-key-meta">Unavailable</span>
                    )}
                  </div>

                  <div className="tl-release-file-row">
                    <div className="tl-release-file-info">
                      <strong>Windows App Runtime</strong>
                      <span>{formatReleaseBytes(latestRelease.runtime?.size)} · Dependency</span>
                    </div>
                    {latestRelease.runtime ? (
                      <a
                        className="tl-copy-chip"
                        href={latestRelease.runtime.browser_download_url}
                      >
                        Download ↓
                      </a>
                    ) : (
                      <span className="tl-key-meta">Unavailable</span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {releases.length > 0 && (
              <div className="tl-release-history">
                <div className="tl-drawer-head">
                  <span className="tl-drawer-title">
                    Release log ({releases.length} stable {releases.length === 1 ? "release" : "releases"})
                  </span>
                  {releases.length > 1 && (
                    <button
                      type="button"
                      className="tl-copy-chip"
                      onClick={() => setShowAllReleases((v) => !v)}
                    >
                      {showAllReleases ? "Show latest only" : `View all ${releases.length} releases`}
                    </button>
                  )}
                </div>

                {(showAllReleases ? releases : releases.slice(0, 1)).map((release, index) => (
                  <div key={release.tag} className="tl-release-log-item">
                    <div className="tl-release-log-top">
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <strong style={{ color: "var(--text-primary)", fontSize: 13 }}>
                          v{release.version}
                        </strong>
                        {index === 0 && <span className="portal-badge badge-active">Current</span>}
                        <span className="tl-key-meta">{release.releasedAt}</span>
                      </div>
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        {release.msix && (
                          <a className="tl-copy-chip" href={release.msix.browser_download_url}>
                            MSIX ↓
                          </a>
                        )}
                        {release.runtime && (
                          <a className="tl-copy-chip" href={release.runtime.browser_download_url}>
                            Runtime ↓
                          </a>
                        )}
                      </div>
                    </div>
                    <details className="downloads-notes" style={{ marginTop: 0 }}>
                      <summary>Release notes</summary>
                      <ReleaseNotesBlock notes={release.notes} />
                    </details>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="tl-drawer-empty">
            <strong style={{ color: "var(--text-primary)", display: "block", marginBottom: 6 }}>
              Desktop release feed is temporarily unavailable
            </strong>
            You can still trigger the standard App Installer or certificate endpoints directly for approved Windows workstations:
            <div className="tl-release-actions" style={{ justifyContent: "center", marginTop: 14 }}>
              <a
                className="btn btn-primary btn-sm"
                href={`${DESKTOP_UPDATE_BASE_URL}/LodgeCore.appinstaller`}
              >
                LodgeCore.appinstaller ↓
              </a>
              <a
                className="btn btn-outline btn-sm"
                href={`${DESKTOP_UPDATE_BASE_URL}/LodgeCore.cer`}
              >
                LodgeCore.cer ↓
              </a>
            </div>
          </div>
        )}
      </section>

      {/* ── INSPECT FLEET POPUP MODAL ───────────────────────────── */}
      {inspectedRow && (
        <div
          className="tl-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tl-inspect-title"
          onClick={() => setInspectedPropertyId(null)}
        >
          <div className="tl-inspect-modal" onClick={(e) => e.stopPropagation()}>
            <div className="tl-inspect-head">
              <div style={{ minWidth: 0 }}>
                <div className="section-kicker">Property fleet inspector</div>
                <div className="tl-prop-name-line" style={{ marginTop: 6 }}>
                  <h2 id="tl-inspect-title" className="tl-modal-title" style={{ marginTop: 0 }}>
                    {inspectedRow.property.name}
                  </h2>
                  {inspectedRow.property.code && (
                    <span className="tl-prop-code">{inspectedRow.property.code}</span>
                  )}
                  {inspectedRow.property.isActive ? (
                    <span className="portal-badge badge-active">Active</span>
                  ) : (
                    <span className="portal-badge badge-inactive">Inactive</span>
                  )}
                </div>
                <p className="tl-vault-sub">
                  {[inspectedRow.property.city, inspectedRow.property.country].filter(Boolean).join(", ") ||
                    "Property workspace"}{" "}
                  · Subscription expires {formatDate(inspectedRow.eligibility.subscriptionExpiresAt)}
                </p>
              </div>

              <div className="tl-inspect-head-actions">
                {inspectedRow.eligibility.eligible && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busy === inspectedRow.property.id}
                    onClick={() => {
                      const active = inspectedRow.license?.status === "ACTIVE";
                      const count =
                        (inspectedRow.terminals?.length ?? 0) > 0
                          ? (inspectedRow.terminals ?? []).filter((t) => t.registrationState !== "REVOKED").length
                          : inspectedRow.license?.activationCount ?? 0;
                      if (active) {
                        setConfirmAction({
                          mode: "rotate",
                          propertyId: inspectedRow.property.id,
                          propertyName: inspectedRow.property.name,
                          keyId: inspectedRow.license?.keyId,
                          activeTerminals: count,
                        });
                      } else {
                        void generate(inspectedRow.property.id, inspectedRow.property.name, false);
                      }
                    }}
                  >
                    {inspectedRow.license?.status === "ACTIVE" ? "Rotate key" : "Generate key"}
                  </button>
                )}
                <button
                  type="button"
                  className="sub-modal-close"
                  aria-label="Close inspector modal"
                  onClick={() => setInspectedPropertyId(null)}
                >
                  ×
                </button>
              </div>
            </div>

            {/* Summary Strip */}
            <div className="tl-inspect-summary">
              <div className="tl-inspect-stat">
                <span className="tl-cell-label">Key status</span>
                <strong style={{ fontSize: 13, color: "var(--text-primary)" }}>
                  {inspectedRow.license?.status === "ACTIVE"
                    ? "Active"
                    : inspectedRow.license?.status === "REVOKED"
                    ? "Revoked"
                    : "Not issued"}
                </strong>
                <span className="tl-key-meta">
                  {inspectedRow.license?.keyId
                    ? `LC-PROP-${inspectedRow.license.keyId.slice(0, 8)}••••`
                    : "No secret created"}
                </span>
              </div>
              <div className="tl-inspect-stat">
                <span className="tl-cell-label">Terminals</span>
                <strong style={{ fontSize: 13, color: "var(--text-primary)" }}>
                  {(inspectedRow.terminals ?? []).filter((t) => t.registrationState !== "REVOKED").length} active
                </strong>
                <span className="tl-key-meta">
                  {inspectedRow.license?.activationCount ?? 0} total enrollments
                </span>
              </div>
              <div className="tl-inspect-stat">
                <span className="tl-cell-label">Outlets</span>
                <strong style={{ fontSize: 13, color: "var(--text-primary)" }}>
                  {(inspectedRow.outlets ?? []).length} configured
                </strong>
                <span className="tl-key-meta">Copy IDs below</span>
              </div>
              <div className="tl-inspect-stat">
                <span className="tl-cell-label">Scope</span>
                <strong style={{ fontSize: 13, color: "var(--text-primary)" }}>
                  {inspectedRow.eligibility.eligible
                    ? inspectedRow.eligibility.posEligible
                      ? "Front Desk + POS"
                      : "Front Desk only"
                    : "Not entitled"}
                </strong>
                <span className="tl-key-meta">
                  {inspectedRow.license?.lastUsedAt
                    ? `Last used ${formatRelativeTime(inspectedRow.license.lastUsedAt)}`
                    : "Awaiting first terminal"}
                </span>
              </div>
            </div>

            {/* Modal Tabs */}
            <div className="tl-inspect-tabs" role="tablist" aria-label="Inspector sections">
              <button
                type="button"
                role="tab"
                aria-selected={inspectTab === "terminals"}
                className={`tl-inspect-tab${inspectTab === "terminals" ? " active" : ""}`}
                onClick={() => setInspectTab("terminals")}
              >
                <span>Enrolled terminals</span>
                <span className="tl-filter-count">{(inspectedRow.terminals ?? []).length}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inspectTab === "outlets"}
                className={`tl-inspect-tab${inspectTab === "outlets" ? " active" : ""}`}
                onClick={() => setInspectTab("outlets")}
              >
                <span>Active outlets &amp; setup IDs</span>
                <span className="tl-filter-count">{(inspectedRow.outlets ?? []).length}</span>
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="tl-inspect-body">
              {inspectTab === "terminals" ? (
                (inspectedRow.terminals ?? []).length === 0 ? (
                  <div className="tl-drawer-empty">
                    No desktop terminals have enrolled for {inspectedRow.property.name} yet.
                    <br />
                    Generate an enrollment key and use an Outlet ID from the{" "}
                    <button
                      type="button"
                      style={{ color: "var(--accent)", textDecoration: "underline" }}
                      onClick={() => setInspectTab("outlets")}
                    >
                      Active outlets &amp; setup IDs
                    </button>{" "}
                    tab on your desktop provisioning screen.
                  </div>
                ) : (
                  (inspectedRow.terminals ?? []).map((terminal) => {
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
                            <span className="tl-cap-pill tl-cap-pill--pos">
                              {formatTerminalType(terminal.terminalType)}
                            </span>
                          </div>
                          <div className="tl-item-meta">
                            <span>Outlet: {terminal.outlet.name}</span>
                            <span>·</span>
                            <span>Last sync: {formatRelativeTime(terminal.lastSyncAt)}</span>
                            <span>·</span>
                            <span>Registered {formatDate(terminal.registeredAt)}</span>
                          </div>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <span className={`portal-badge ${badge.cls}`}>{badge.label}</span>
                          {terminal.registrationState !== "REVOKED" && (
                            <button
                              type="button"
                              className="btn btn-sm tl-btn-danger-outline"
                              disabled={busy === terminal.id}
                              onClick={() => setConfirmAction({
                                mode: "terminal-revoke",
                                propertyId: inspectedRow.property.id,
                                propertyName: inspectedRow.property.name,
                                terminalId: terminal.id,
                                terminalName: terminal.name,
                                activeTerminals: (inspectedRow.terminals ?? []).filter((item) => item.registrationState !== "REVOKED").length,
                              })}
                            >
                              Revoke terminal
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )
              ) : (inspectedRow.outlets ?? []).length === 0 ? (
                <div className="tl-drawer-empty">
                  No active outlets found for {inspectedRow.property.name}. Configure Front Desk or POS outlets in your property PMS first.
                </div>
              ) : (
                (inspectedRow.outlets ?? []).map((outlet) => {
                  const needsPosAddon =
                    outlet.posType !== "FRONT_DESK" && !inspectedRow.eligibility.posEligible;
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
                          copiedId === `modal-outlet-${outlet.id}` ? " copied" : ""
                        }`}
                        onClick={() =>
                          void copyValue(
                            `modal-outlet-${outlet.id}`,
                            outlet.id,
                            `${outlet.name} Outlet ID`
                          )
                        }
                      >
                        {copiedId === `modal-outlet-${outlet.id}` ? "✓ Copied" : "Copy Outlet ID"}
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            <div className="tl-inspect-footer">
              <span className="tl-key-meta">
                {keys[inspectedRow.property.id]
                  ? "A new one-time enrollment key for this property is open in the secret vault above."
                  : "Existing enrolled terminals retain their device credentials even if you rotate or revoke the key."}
              </span>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setInspectedPropertyId(null)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── ROTATE / REVOKE CONFIRMATION MODAL ──────────────────── */}
      {confirmAction && (
        <div
          className="tl-modal-backdrop"
          style={{ zIndex: 1010 }}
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
                <div
                  className="section-kicker"
                  style={{ color: confirmAction.mode === "revoke" || confirmAction.mode === "terminal-revoke" ? "var(--red)" : "var(--amber)" }}
                >
                  {confirmAction.mode === "terminal-revoke" ? "Terminal security action" : confirmAction.mode === "revoke" ? "Security action" : "Key rotation"}
                </div>
                <h2 id="tl-confirm-title" className="tl-modal-title">
                  {confirmAction.mode === "terminal-revoke"
                    ? `Revoke ${confirmAction.terminalName || "this terminal"}?`
                    : confirmAction.mode === "revoke"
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
              {confirmAction.mode === "terminal-revoke"
                ? `This will immediately disable ${confirmAction.terminalName || "this terminal"} from authenticating or synchronizing with LodgeCore. The terminal record and audit history will be retained, and a replacement can be enrolled after revocation.`
                : confirmAction.mode === "revoke"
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
                {confirmAction.mode === "terminal-revoke"
                  ? "Confirm that the terminal has no unsynchronized operational work before continuing. Revocation is intended for replacement, loss, compromise, or decommissioning."
                  : "Existing terminals keep their issued device credentials and continue syncing normally without interruption."}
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
              {confirmAction.mode === "terminal-revoke" ? (
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ background: "var(--red)", color: "#fff" }}
                  disabled={Boolean(busy)}
                  onClick={() => confirmAction.terminalId && void revokeTerminal(confirmAction.propertyId, confirmAction.propertyName, confirmAction.terminalId, confirmAction.terminalName || "Terminal")}
                >
                  {busy === confirmAction.terminalId ? "Revoking…" : "Confirm terminal revocation"}
                </button>
              ) : confirmAction.mode === "revoke" ? (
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
