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
    description: 'Therapist personal queue, treatment execution timer, and commission view',
    permissions: ['ACCESS_SPA', 'spa.sessions.execute', 'spa.commissions.view'],
  },
  SPA_STOCK_KEEPER: {
    description: 'Spa retail inventory, consumables, batch expiry, and stocktake manager',
    permissions: ['ACCESS_SPA', 'spa.inventory.manage'],
  },
};

/**
 * Ensures Spa & Wellness Permission rows and default organization Roles exist
 * idempotently without disturbing existing Hotel PMS roles.
 */
export async function ensureSpaRolesAndPermissions(organizationId: string) {
  const permissionRecords = new Map<string, string>();
  const accessPos = await prisma.permission.upsert({
    where: { name: 'ACCESS_POS' },
    update: {},
    create: {
      name: 'ACCESS_POS',
      resource: 'SYSTEM',
      action: 'ACCESS',
      riskLevel: 'LOW',
      description: 'Access POS module',
    },
    select: { id: true, name: true },
  });
  permissionRecords.set(accessPos.name, accessPos.id);

  for (const perm of SPA_PERMISSIONS) {
    const record = await prisma.permission.upsert({
      where: { name: perm.name },
      update: { description: perm.description, riskLevel: perm.riskLevel },
      create: {
        name: perm.name,
        resource: perm.resource,
        action: perm.action,
        riskLevel: perm.riskLevel,
        description: perm.description,
      },
      select: { id: true, name: true },
    });
    permissionRecords.set(record.name, record.id);
  }

  for (const [roleName, template] of Object.entries(SPA_ROLE_TEMPLATES)) {
    const existingRole = await prisma.role.findFirst({
      where: { organizationId, name: roleName },
      select: { id: true },
    });
    const role = existingRole
      ? await prisma.role.update({
          where: { id: existingRole.id },
          data: { description: template.description },
          select: { id: true },
        })
      : await prisma.role.create({
          data: {
            organizationId,
            name: roleName,
            description: template.description,
            isSystem: true,
          },
          select: { id: true },
        });

    for (const permName of template.permissions) {
      const permissionId = permissionRecords.get(permName);
      if (!permissionId) continue;
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId } },
        update: {},
        create: { roleId: role.id, permissionId },
      });
    }
  }
}
