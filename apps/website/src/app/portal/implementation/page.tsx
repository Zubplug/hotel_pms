"use client";

import { useEffect, useState } from "react";
import { PortalShell } from "@/components/portal-shell";

type Project = {
  id: string;
  name?: string;
  status?: string;
  startDate?: string | null;
  targetGoLiveAt?: string | null;
  propertySetups: { id: string; status?: string; propertyName?: string; checklist?: Record<string, { status: string; note?: string; updatedAt?: string; updatedBy?: string }> | null; readiness?: Record<string, { passed: boolean; automatic: boolean; evidence: string }> }[];
  dataMigrations: { id: string; status?: string; type?: string }[];
  trainings: { id: string; status?: string; topic?: string; scheduledAt?: string | null }[];
};

const checklistDefinitions: Record<string, { label: string; description: string; href: string; action: string }> = {
  propertyProfile: { label: "Property profile", description: "Confirm identity, contact, currency, business date and operating location.", href: "/portal/properties", action: "Open properties" },
  roomTypesAndRooms: { label: "Room types and rooms", description: "Configure room inventory and capacity before reservations go live.", href: "/portal/properties", action: "Manage property" },
  staffAndRoles: { label: "Staff and roles", description: "Invite staff and assign least-privilege operating permissions.", href: "/portal/team", action: "Manage team" },
  outletsAndTerminals: { label: "Outlets and terminals", description: "Create outlets, assign terminals and verify device authorization.", href: "/portal/terminal-licensing", action: "Configure terminals" },
  taxAndAccounting: { label: "Tax and accounting", description: "Confirm tax policy, service charge behavior and accounting mappings.", href: "/portal/settings", action: "Open settings" },
  offlineDesktop: { label: "Offline desktop", description: "Provision Front Desk and POS, then complete an offline recovery test.", href: "/portal/hardware", action: "Review hardware" },
  goLiveReview: { label: "Go-live review", description: "Confirm training, opening balances, backup readiness and owner sign-off.", href: "/portal/support", action: "Contact implementation" },
};

const statusClass: Record<string, string> = {
  COMPLETED: "badge-active",
  IN_PROGRESS: "badge-pending",
  PENDING: "badge-inactive",
  SCHEDULED: "badge-normal",
};

function phaseCount(items: { status?: string }[], done = "COMPLETED") {
  return `${items.filter((i) => i.status === done).length} / ${items.length}`;
}

export default function ImplementationPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  useEffect(() => {
    fetch("/api/portal/implementation")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { setProjects(d?.projects ?? []); setLoading(false); })
      .catch(() => setLoading(false));
  }, []);

  async function updateChecklist(projectId: string, propertySetupId: string, item: string, status: string, note?: string) {
    const saveKey = `${propertySetupId}:${item}`;
    setSaving(saveKey);
    setError(null);
    try {
      const response = await fetch("/api/portal/implementation", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId, propertySetupId, item, status, note }) });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.error ?? "Unable to update the checklist");
      setProjects((current) => current.map((project) => project.id !== projectId ? project : {
        ...project,
        status: project.status === "DISCOVERY" ? "IN_PROGRESS" : project.status,
        propertySetups: project.propertySetups.map((setup) => setup.id !== propertySetupId ? setup : {
          ...setup,
          status: body.setup.status,
          checklist: body.setup.checklist,
        }),
      }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to update the checklist");
    } finally {
      setSaving(null);
    }
  }

  return (
    <PortalShell>
      <div className="portal-page-header">
        <div>
          <div className="portal-page-kicker">Customer workspace</div>
          <h1 className="portal-page-title">Implementation</h1>
          <p className="portal-page-sub" style={{ marginBottom: 0 }}>
            {loading ? "Loading…" : `${projects.length} project${projects.length !== 1 ? "s" : ""}`}
          </p>
        </div>
      </div>

      {loading && (
        <div className="portal-empty" style={{ marginTop: 16 }}>
          <div className="portal-empty-icon">⏳</div>
          <div className="portal-empty-title">Loading projects…</div>
        </div>
      )}

      {error && <div className="portal-card" style={{ marginTop: 16, color: "#fca5a5" }}>{error}</div>}

      {!loading && projects.length === 0 && (
        <div className="portal-empty">
          <div className="portal-empty-icon">🚀</div>
          <div className="portal-empty-title">No implementation projects yet</div>
          <div className="portal-empty-body">
            Your LodgeCore implementation project will appear here once the team has created it.
            Contact support if you expected to see a project.
          </div>
        </div>
      )}

      {projects.map((proj) => (
        <div key={proj.id} className="impl-project">
          <div className="impl-project-header">
            <div>
              <div className="impl-project-name">{proj.name ?? "Implementation project"}</div>
              {proj.startDate && (
                <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>
                  Started {new Date(proj.startDate).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
                  {proj.targetGoLiveAt && (
                    <> · Target go-live {new Date(proj.targetGoLiveAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</>
                  )}
                </div>
              )}
            </div>
            <span className={`portal-badge ${statusClass[proj.status ?? ""] ?? "badge-pending"}`}>
              {proj.status ?? "In progress"}
            </span>
          </div>

          <div className="impl-phase-grid">
            <div className="impl-phase">
              <div className="impl-phase-label">Property setup</div>
              <div className="impl-phase-value">{phaseCount(proj.propertySetups)}</div>
              <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 6 }}>
                {proj.propertySetups.slice(0, 4).map((ps) => (
                  <div key={ps.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                      {ps.propertyName ?? "Property"}
                    </span>
                    <span className={`portal-badge ${statusClass[ps.status ?? ""] ?? "badge-inactive"}`} style={{ fontSize: 8 }}>
                      {ps.status ?? "Pending"}
                    </span>
                  </div>
                ))}
                {proj.propertySetups.map((setup) => setup.checklist && Object.keys(setup.checklist).length > 0 && (
                  <div key={`${setup.id}-checklist`} style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid var(--border)" }}>
                    <div style={{ fontSize: 10, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: ".08em", marginBottom: 7 }}>Setup checklist</div>
                    {Object.entries(setup.checklist).map(([item, itemStatus]) => (
                      <div key={item}>
                      <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, cursor: "pointer" }}>
                        <input type="checkbox" checked={itemStatus.status === "COMPLETED"} disabled={saving === `${setup.id}:${item}` || (itemStatus.status !== "COMPLETED" && !setup.readiness?.[item]?.passed)} onChange={(event) => void updateChecklist(proj.id, setup.id, item, event.target.checked ? "COMPLETED" : "PENDING", itemStatus.note)} />
                        <span style={{ flex: 1, fontSize: 11, color: itemStatus.status === "COMPLETED" ? "var(--text-secondary)" : "var(--text-muted)" }}>{checklistDefinitions[item]?.label ?? item}</span>
                        <span className={`portal-badge ${statusClass[itemStatus.status] ?? "badge-inactive"}`} style={{ fontSize: 8 }}>{itemStatus.status}</span>
                      </label>
                      <div key={`${item}-details`} style={{ marginLeft: 26, marginTop: 3, marginBottom: 8 }}>
                        <div style={{ fontSize: 10, lineHeight: 1.45, color: "var(--text-muted)" }}>{checklistDefinitions[item]?.description}</div>
                        {setup.readiness?.[item] && <div style={{ fontSize: 10, lineHeight: 1.45, marginTop: 4, color: setup.readiness[item].passed ? "#86efac" : "#fbbf24" }}>{setup.readiness[item].passed ? "✓ Ready: " : "Needs action: "}{setup.readiness[item].evidence}</div>}
                        <div style={{ display: "flex", gap: 6, marginTop: 5 }}>
                          <input value={notes[`${setup.id}:${item}`] ?? itemStatus.note ?? ""} onChange={(event) => setNotes((current) => ({ ...current, [`${setup.id}:${item}`]: event.target.value }))} placeholder="Add an implementation note" maxLength={500} style={{ flex: 1, minWidth: 0, border: "1px solid var(--border)", borderRadius: 6, background: "transparent", color: "var(--text-secondary)", padding: "5px 7px", fontSize: 10 }} />
                          <button className="btn btn-outline btn-sm" style={{ fontSize: 10, padding: "4px 7px" }} disabled={saving === `${setup.id}:${item}`} onClick={() => void updateChecklist(proj.id, setup.id, item, itemStatus.status, notes[`${setup.id}:${item}`] ?? itemStatus.note ?? "")}>Save</button>
                        </div>
                        {itemStatus.updatedAt && <div style={{ fontSize: 9, color: "var(--text-muted)", marginTop: 4 }}>Last updated {new Date(itemStatus.updatedAt).toLocaleDateString("en-GB")} {itemStatus.updatedBy ? `by ${itemStatus.updatedBy}` : ""}</div>}
                        {checklistDefinitions[item]?.href && <a href={checklistDefinitions[item].href} style={{ display: "inline-block", marginTop: 4, color: "var(--accent)", fontSize: 10 }}>{checklistDefinitions[item].action} →</a>}
                      </div>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>

            <div className="impl-phase">
              <div className="impl-phase-label">Data migration</div>
              <div className="impl-phase-value">{phaseCount(proj.dataMigrations)}</div>
              <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 6 }}>
                {proj.dataMigrations.slice(0, 4).map((dm) => (
                  <div key={dm.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                      {dm.type ?? "Migration"}
                    </span>
                    <span className={`portal-badge ${statusClass[dm.status ?? ""] ?? "badge-inactive"}`} style={{ fontSize: 8 }}>
                      {dm.status ?? "Pending"}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="impl-phase">
              <div className="impl-phase-label">Training</div>
              <div className="impl-phase-value">{phaseCount(proj.trainings)}</div>
              <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 6 }}>
                {proj.trainings.slice(0, 4).map((tr) => (
                  <div key={tr.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                      {tr.topic ?? "Module"}
                      {tr.scheduledAt && (
                        <span style={{ color: "var(--text-muted)", fontSize: 10 }}>
                          {" "}{new Date(tr.scheduledAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
                        </span>
                      )}
                    </span>
                    <span className={`portal-badge ${statusClass[tr.status ?? ""] ?? "badge-inactive"}`} style={{ fontSize: 8 }}>
                      {tr.status ?? "Pending"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      ))}

      {/* Contact prompt */}
      <div className="portal-card" style={{ marginTop: 16, background: "transparent", border: "1px solid var(--border)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
        <div>
          <div className="portal-card-title" style={{ marginBottom: 4 }}>Questions about your implementation?</div>
          <p style={{ fontSize: 13, color: "var(--text-muted)" }}>Your implementation team is reachable through the support channel.</p>
        </div>
        <a href="/portal/support" className="btn btn-outline btn-sm">Open a ticket →</a>
      </div>
    </PortalShell>
  );
}
