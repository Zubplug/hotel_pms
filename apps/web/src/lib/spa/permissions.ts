import prisma from '@hotel-pms/db';

export const SPA_PERMISSIONS = [
  { name: 'ACCESS_SPA', resource: 'spa', action: 'access', riskLevel: 'LOW', description: 'Access LodgeCore Spa & Wellness workspace' },
  { name: 'spa.dashboard.view', resource: 'spa.dashboard', action: 'view', riskLevel: 'LOW', description: 'View Spa Command Center KPIs and live operations' },
  { name: 'spa.appointments.view', resource: 'spa.appointments', action: 'view', riskLevel: 'LOW', description: 'View Spa appointment calendar and customer bookings' },
  { name: 'spa.appointments.manage', resource: 'spa.appointments', action: 'manage', riskLevel: 'MEDIUM', description: 'Create, reschedule, check-in, and cancel Spa appointments' },
  { name: 'spa.sessions.execute', resource: 'spa.sessions', action: 'execute', riskLevel: 'LOW', description: 'Start, pause, resume, and complete assigned treatments' },
  { name: 'spa.pos.operate', resource: 'spa.pos', action: 'operate', riskLevel: 'MEDIUM', description: 'Operate Spa POS checkout, retail sales, and shifts' },
  { name: 'spa.pos.refund', resource: 'spa.pos', action: 'refund', riskLevel: 'HIGH', description: 'Issue Spa POS refunds and voids' },
  { name: 'spa.inventory.manage', resource: 'spa.inventory', action: 'manage', riskLevel: 'MEDIUM', description: 'Manage Spa retail products, consumables, GRNs, and stocktakes' },
  { name: 'spa.services.manage', resource: 'spa.services', action: 'manage', riskLevel: 'MEDIUM', description: 'Configure Spa treatments, pricing, and consumables' },
  { name: 'spa.therapists.manage', resource: 'spa.therapists', action: 'manage', riskLevel: 'MEDIUM', description: 'Manage therapist profiles, specialties, and schedules' },
  { name: 'spa.rooms.manage', resource: 'spa.rooms', action: 'manage', riskLevel: 'MEDIUM', description: 'Manage treatment rooms, equipment, and turnaround states' },
  { name: 'spa.commissions.view', resource: 'spa.commissions', action: 'view', riskLevel: 'LOW', description: 'View therapist commission earnings' },
  { name: 'spa.commissions.approve', resource: 'spa.commissions', action: 'approve', riskLevel: 'HIGH', description: 'Approve and adjust therapist commission payouts' },
  { name: 'spa.reports.view', resource: 'spa.reports', action: 'view', riskLevel: 'LOW', description: 'View Spa financial, utilization, and retail analytics' },
  { name: 'spa.settings.manage', resource: 'spa.settings', action: 'manage', riskLevel: 'HIGH', description: 'Manage Spa locations, outlets, and operational settings' },
  // Granular Therapist / Practitioner Workspace permissions
  { name: 'spa.therapist.dashboard.view', resource: 'spa.therapist.dashboard', action: 'view', riskLevel: 'LOW', description: 'Access personal Therapist / Practitioner dashboard' },
  { name: 'spa.therapist.appointments.view', resource: 'spa.therapist.appointments', action: 'view', riskLevel: 'LOW', description: 'View assigned therapist appointments' },
  { name: 'spa.therapist.appointments.update', resource: 'spa.therapist.appointments', action: 'update', riskLevel: 'LOW', description: 'Confirm assignment, mark ready, report issues, and request reassignment on assigned appointments' },
  { name: 'spa.therapist.sessions.view', resource: 'spa.therapist.sessions', action: 'view', riskLevel: 'LOW', description: 'View assigned treatment sessions' },
  { name: 'spa.therapist.sessions.start', resource: 'spa.therapist.sessions', action: 'start', riskLevel: 'LOW', description: 'Start assigned treatment sessions' },
  { name: 'spa.therapist.sessions.update', resource: 'spa.therapist.sessions', action: 'update', riskLevel: 'LOW', description: 'Pause, resume, and update progress on assigned treatment sessions' },
  { name: 'spa.therapist.sessions.complete', resource: 'spa.therapist.sessions', action: 'complete', riskLevel: 'LOW', description: 'Complete assigned treatment sessions' },
  { name: 'spa.therapist.clients.view', resource: 'spa.therapist.clients', action: 'view', riskLevel: 'LOW', description: 'View client profiles assigned through appointments or treatment history' },
  { name: 'spa.therapist.history.view', resource: 'spa.therapist.history', action: 'view', riskLevel: 'LOW', description: 'View personal finalized treatment history' },
  { name: 'spa.therapist.notes.create', resource: 'spa.therapist.notes', action: 'create', riskLevel: 'LOW', description: 'Create treatment assessments, notes, and aftercare recommendations' },
  { name: 'spa.therapist.products.record_usage', resource: 'spa.therapist.products', action: 'record_usage', riskLevel: 'LOW', description: 'Record treatment consumables and product usage' },
  { name: 'spa.therapist.availability.view', resource: 'spa.therapist.availability', action: 'view', riskLevel: 'LOW', description: 'View personal working hours, breaks, and leave schedule' },
  { name: 'spa.therapist.availability.request', resource: 'spa.therapist.availability', action: 'request', riskLevel: 'LOW', description: 'Submit personal availability and time-off requests for approval' },
  { name: 'spa.therapist.performance.view', resource: 'spa.therapist.performance', action: 'view', riskLevel: 'LOW', description: 'View personal performance metrics and authorized commission summary' },
  { name: 'spa.therapist.consultations.access', resource: 'spa.therapist.consultations', action: 'access', riskLevel: 'MEDIUM', description: 'Access assigned virtual consultations (requires SpaTherapist.isConsultant opt-in)' },
] as const;

export const SPA_ROLE_TEMPLATES: Record<string, { description: string; permissions: string[] }> = {
  SPA_MANAGER: {
    description: 'Full operational and financial management for Spa & Wellness',
    permissions: SPA_PERMISSIONS.map((p) => p.name),
  },
  SPA_RECEPTIONIST: {
    description: 'Spa reception, customer registration, calendar, and room/therapist assignment',
    permissions: ['ACCESS_SPA', 'spa.appointments.view', 'spa.appointments.manage'],
  },
  SPA_CASHIER: {
    description: 'Dedicated Spa POS cashier for treatments, retail sales, and shift reconciliation',
    permissions: ['ACCESS_SPA', 'ACCESS_POS', 'spa.pos.operate'],
  },
  SPA_FRONT_DESK: {
    description: 'Combined Spa Receptionist & Cashier handling bookings and POS checkout in one shell',
    permissions: ['ACCESS_SPA', 'ACCESS_POS', 'spa.appointments.view', 'spa.appointments.manage', 'spa.pos.operate'],
  },
  SPA_THERAPIST: {
    description: 'Dedicated Therapist / Practitioner workspace, treatment execution, client history, availability, and personal performance',
    // spa.therapist.consultations.access is intentionally omitted so consultation access requires explicit opt-in
    permissions: [
      'ACCESS_SPA',
      'spa.sessions.execute',
      'spa.commissions.view',
      'spa.therapist.dashboard.view',
      'spa.therapist.appointments.view',
      'spa.therapist.appointments.update',
      'spa.therapist.sessions.view',
      'spa.therapist.sessions.start',
      'spa.therapist.sessions.update',
      'spa.therapist.sessions.complete',
      'spa.therapist.clients.view',
      'spa.therapist.history.view',
      'spa.therapist.notes.create',
      'spa.therapist.products.record_usage',
      'spa.therapist.availability.view',
      'spa.therapist.availability.request',
      'spa.therapist.performance.view',
    ],
  },
  SPA_STOCK_KEEPER: {
    description: 'Spa retail inventory, consumables, batch expiry, and stocktake manager',
    permissions: ['ACCESS_SPA', 'spa.inventory.manage'],
  },
};

const ENSURED_TTL_MS = 10 * 60 * 1000;
const ensuredOrgTimestamps = new Map<string, number>();
const inFlightByOrg = new Map<string, Promise<void>>();

const ALL_REQUIRED_PERMISSIONS = [
  {
    name: 'ACCESS_POS',
    resource: 'SYSTEM',
    action: 'ACCESS',
    riskLevel: 'LOW',
    description: 'Access POS module',
  },
  ...SPA_PERMISSIONS,
] as const;

async function syncSpaRolesAndPermissions(organizationId: string): Promise<void> {
  const permNames = ALL_REQUIRED_PERMISSIONS.map((p) => p.name);
  const roleNames = Object.keys(SPA_ROLE_TEMPLATES);

  // 1. Fetch existing permissions and org roles in one parallel round-trip
  const [existingPerms, existingRoles] = await Promise.all([
    prisma.permission.findMany({
      where: { name: { in: permNames } },
      select: { id: true, name: true },
    }),
    prisma.role.findMany({
      where: { organizationId, name: { in: roleNames } },
      select: { id: true, name: true },
    }),
  ]);

  const permIdByName = new Map(existingPerms.map((p) => [p.name, p.id]));
  const missingPerms = ALL_REQUIRED_PERMISSIONS.filter((p) => !permIdByName.has(p.name));

  if (missingPerms.length > 0) {
    await prisma.permission.createMany({
      data: missingPerms.map((p) => ({
        name: p.name,
        resource: p.resource,
        action: p.action,
        riskLevel: p.riskLevel,
        description: p.description,
      })),
      skipDuplicates: true,
    });
    const refreshedPerms = await prisma.permission.findMany({
      where: { name: { in: permNames } },
      select: { id: true, name: true },
    });
    for (const p of refreshedPerms) permIdByName.set(p.name, p.id);
  }

  const roleIdByName = new Map(existingRoles.map((r) => [r.name, r.id]));
  const missingRoles = roleNames.filter((name) => !roleIdByName.has(name));

  if (missingRoles.length > 0) {
    await prisma.role.createMany({
      data: missingRoles.map((roleName) => ({
        organizationId,
        name: roleName,
        description: SPA_ROLE_TEMPLATES[roleName].description,
        isSystem: true,
      })),
      skipDuplicates: true,
    });
    const refreshedRoles = await prisma.role.findMany({
      where: { organizationId, name: { in: roleNames } },
      select: { id: true, name: true },
    });
    for (const r of refreshedRoles) roleIdByName.set(r.name, r.id);
  }

  // 2. Batch-insert only missing RolePermission links (avoids 31 sequential upserts)
  const roleIds = Array.from(roleIdByName.values());
  const existingLinks = await prisma.rolePermission.findMany({
    where: { roleId: { in: roleIds } },
    select: { roleId: true, permissionId: true },
  });
  const linkKeySet = new Set(existingLinks.map((l) => `${l.roleId}:${l.permissionId}`));

  const missingLinks: Array<{ roleId: string; permissionId: string }> = [];
  for (const [roleName, template] of Object.entries(SPA_ROLE_TEMPLATES)) {
    const roleId = roleIdByName.get(roleName);
    if (!roleId) continue;
    for (const permName of template.permissions) {
      const permissionId = permIdByName.get(permName);
      if (!permissionId) continue;
      if (!linkKeySet.has(`${roleId}:${permissionId}`)) {
        missingLinks.push({ roleId, permissionId });
      }
    }
  }

  if (missingLinks.length > 0) {
    await prisma.rolePermission.createMany({
      data: missingLinks,
      skipDuplicates: true,
    });
  }
}

/**
 * Ensures Spa & Wellness Permission rows and default organization Roles exist
 * idempotently without disturbing existing Hotel PMS roles.
 *
 * Uses batched reads/writes plus a 10-minute per-instance TTL cache and
 * in-flight deduplication so Spa admin pages don't execute ~59 sequential
 * upsert round-trips on every load.
 */
export async function ensureSpaRolesAndPermissions(
  organizationId: string,
  options?: { force?: boolean },
) {
  const now = Date.now();
  if (!options?.force) {
    const cachedAt = ensuredOrgTimestamps.get(organizationId);
    if (cachedAt && now - cachedAt < ENSURED_TTL_MS) {
      return;
    }
  }

  const existingPromise = inFlightByOrg.get(organizationId);
  if (existingPromise) {
    return existingPromise;
  }

  const promise = syncSpaRolesAndPermissions(organizationId)
    .then(() => {
      ensuredOrgTimestamps.set(organizationId, Date.now());
    })
    .finally(() => {
      inFlightByOrg.delete(organizationId);
    });

  inFlightByOrg.set(organizationId, promise);
  return promise;
}
