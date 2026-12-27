export type SpaWorkspaceId = 'admin' | 'desk' | 'pos' | 'therapist';

export type SpaWorkspaceOption = {
  id: SpaWorkspaceId;
  label: string;
  shortLabel: string;
  description: string;
  href: string;
};

export type SpaWorkspaceAccess = {
  role: string;
  isManagerOrAdmin: boolean;
  canAccessAdmin: boolean;
  canAccessDesk: boolean;
  canAccessPos: boolean;
  canAccessTherapist: boolean;
  canManageAppointments: boolean;
  canRefund: boolean;
  canOperateShift: boolean;
  canViewReports: boolean;
  isCombinedDeskAndPos: boolean;
  defaultWorkspaceHref: string;
  workspaces: SpaWorkspaceOption[];
};

const MANAGER_ROLES = new Set([
  'CEO',
  'SUPER_ADMIN',
  'GENERAL_MANAGER',
  'MANAGER',
  'ADMIN',
  'DIRECTOR',
  'SPA_MANAGER',
  'HOTEL_MANAGER',
]);

const DESK_ROLES = new Set([
  'SPA_RECEPTIONIST',
  'SPA_FRONT_DESK',
  'SPA_SUPERVISOR',
]);

const POS_ROLES = new Set([
  'SPA_CASHIER',
  'SPA_FRONT_DESK',
  'SPA_SUPERVISOR',
]);

const SUPERVISOR_ROLES = new Set([
  'SPA_SUPERVISOR',
  'SUPERVISOR',
]);

export const SPA_WORKSPACE_OPTIONS: Record<SpaWorkspaceId, SpaWorkspaceOption> = {
  desk: {
    id: 'desk',
    label: 'Reception Desk',
    shortLabel: 'Reception',
    description: 'Bookings, arrivals, live floor board, consultations & guest care',
    href: '/spa-desk',
  },
  pos: {
    id: 'pos',
    label: 'POS Terminal',
    shortLabel: 'POS',
    description: 'Fast register checkout, split payments, receipts & cash drawer',
    href: '/spa-pos',
  },
  therapist: {
    id: 'therapist',
    label: 'Therapist Workspace',
    shortLabel: 'Therapist',
    description: 'Personal schedule, assigned treatments, session timer & client care',
    href: '/spa/therapist',
  },
  admin: {
    id: 'admin',
    label: 'Spa Admin',
    shortLabel: 'Admin',
    description: 'Management analytics, services, staff, inventory & settings',
    href: '/spa',
  },
};

export function resolveSpaWorkspaceAccess(user?: {
  role?: string | null;
  capabilities?: readonly string[] | null;
  isLodgeCoreAdmin?: boolean;
  isSuperAdmin?: boolean;
} | null): SpaWorkspaceAccess {
  const role = String(user?.role || '').toUpperCase();
  const caps = new Set(Array.isArray(user?.capabilities) ? user!.capabilities! : []);
  const isPlatformAdmin = Boolean(user?.isLodgeCoreAdmin || user?.isSuperAdmin);
  const isManagerOrAdmin = isPlatformAdmin || MANAGER_ROLES.has(role);
  const isSupervisor = SUPERVISOR_ROLES.has(role);

  const canManageAppointments =
    isManagerOrAdmin ||
    isSupervisor ||
    DESK_ROLES.has(role) ||
    caps.has('spa.appointments.manage');

  const canAccessDesk =
    canManageAppointments ||
    caps.has('spa.appointments.view');

  const canAccessPos =
    role === 'SPA_CASHIER' ||
    role === 'SPA_FRONT_DESK' ||
    caps.has('spa.pos.operate') ||
    caps.has('spa.pos.refund');

  const canRefund = caps.has('spa.pos.refund');

  const canOperateShift = canAccessPos;

  const canViewReports =
    isManagerOrAdmin ||
    role === 'ACCOUNTANT' ||
    caps.has('spa.reports.view') ||
    caps.has('ACCESS_ACCOUNTING');

  const canAccessTherapist =
    role === 'SPA_THERAPIST' ||
    caps.has('spa.therapist.dashboard.view') ||
    caps.has('spa.sessions.execute');

  // Strict separation: therapist-only accounts must NOT gain Spa Admin access.
  const canAccessAdmin =
    isManagerOrAdmin ||
    isSupervisor ||
    role === 'ACCOUNTANT' ||
    role === 'SPA_STOCK_KEEPER' ||
    caps.has('spa.dashboard.view') ||
    caps.has('spa.services.manage') ||
    caps.has('spa.inventory.manage') ||
    caps.has('spa.therapists.manage') ||
    caps.has('spa.rooms.manage') ||
    caps.has('spa.settings.manage') ||
    caps.has('spa.reports.view');

  const isCombinedDeskAndPos = canAccessDesk && canAccessPos;
  const workspaces: SpaWorkspaceOption[] = [];
  if (isCombinedDeskAndPos) {
    workspaces.push({
      id: 'pos',
      label: 'Combined Terminal',
      shortLabel: 'Terminal',
      description: 'Unified Reception + Cashier POS workspace for guest care & checkout',
      href: '/spa-pos',
    });
    workspaces.push(SPA_WORKSPACE_OPTIONS.desk);
  } else {
    if (canAccessDesk) workspaces.push(SPA_WORKSPACE_OPTIONS.desk);
    if (canAccessPos) workspaces.push(SPA_WORKSPACE_OPTIONS.pos);
  }
  if (canAccessTherapist && !isManagerOrAdmin) {
    workspaces.push(SPA_WORKSPACE_OPTIONS.therapist);
  }
  if (canAccessAdmin) workspaces.push(SPA_WORKSPACE_OPTIONS.admin);

  let defaultWorkspaceHref = '/spa';
  if (isCombinedDeskAndPos && !isManagerOrAdmin) {
    defaultWorkspaceHref = '/spa-pos';
  } else if (isManagerOrAdmin) {
    defaultWorkspaceHref = '/spa';
  } else if (canAccessPos) {
    defaultWorkspaceHref = '/spa-pos';
  } else if (canAccessDesk) {
    defaultWorkspaceHref = '/spa-desk';
  } else if (canAccessTherapist) {
    defaultWorkspaceHref = '/spa/therapist';
  } else if (role === 'SPA_STOCK_KEEPER') {
    defaultWorkspaceHref = '/spa/inventory';
  }

  return {
    role,
    isManagerOrAdmin,
    canAccessAdmin,
    canAccessDesk,
    canAccessPos,
    canAccessTherapist,
    canManageAppointments,
    canRefund,
    canOperateShift,
    canViewReports,
    isCombinedDeskAndPos,
    defaultWorkspaceHref,
    workspaces,
  };
}

export function formatSpaRoleLabel(role?: string | null): string {
  if (!role) return 'Staff';
  const upper = role.trim().toUpperCase();
  if (upper === 'SPA_FRONT_DESK') return 'Reception + Cashier';
  if (upper === 'SPA_RECEPTIONIST') return 'Receptionist';
  if (upper === 'SPA_CASHIER') return 'Cashier';
  if (upper === 'SPA_MANAGER') return 'Spa Manager';
  if (upper === 'SPA_SUPERVISOR') return 'Supervisor';
  if (upper === 'SPA_THERAPIST') return 'Therapist';
  if (upper === 'SPA_STOCK_KEEPER') return 'Stock Keeper';
  return upper
    .replace(/^SPA_/, '')
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Extracts synced permission strings from a C# DesktopSession payload
 * (camelCase or PascalCase). Returns `undefined` when permissions are absent
 * or empty (e.g., PIN-only offline staff records with no linked UserRole) so
 * callers preserve existing offline-only fallbacks without weakening web RBAC.
 */
export function extractDesktopCapabilities(rawSession: unknown): string[] | undefined {
  if (!rawSession || typeof rawSession !== 'object') return undefined;
  const s = rawSession as Record<string, unknown>;
  const rawPerms = s.permissions ?? s.Permissions ?? s.capabilities ?? s.Capabilities;
  if (!Array.isArray(rawPerms)) return undefined;
  const normalized = rawPerms.filter(
    (p): p is string => typeof p === 'string' && p.trim().length > 0,
  );
  return normalized.length > 0 ? normalized : undefined;
}

export function resolveSpaDesktopPostLoginRoute({
  role,
  capabilities,
  terminalWorkspace,
}: {
  role?: string | null;
  capabilities?: readonly string[] | null;
  terminalWorkspace: 'spa-pos' | 'spa-reception';
}): { workspaceId: 'spa-pos' | 'spa-reception'; href: string } {
  const access = resolveSpaWorkspaceAccess({ role, capabilities });
  if (access.isCombinedDeskAndPos && !access.isManagerOrAdmin) {
    return { workspaceId: 'spa-pos', href: '/spa-pos' };
  }
  if (access.canAccessPos && !access.canAccessDesk) {
    return { workspaceId: 'spa-pos', href: '/spa-pos' };
  }
  if (access.canAccessDesk && !access.canAccessPos) {
    return { workspaceId: 'spa-reception', href: '/spa-desk' };
  }
  if (terminalWorkspace === 'spa-reception' && access.canAccessDesk) {
    return { workspaceId: 'spa-reception', href: '/spa-desk' };
  }
  if (access.canAccessPos) {
    return { workspaceId: 'spa-pos', href: '/spa-pos' };
  }
  if (!Array.isArray(capabilities)) {
    const roleUpper = String(role || '').toUpperCase();
    if (roleUpper === 'CASHIER' || roleUpper === 'POS_CASHIER') {
      return { workspaceId: 'spa-pos', href: '/spa-pos' };
    }
  }
  return {
    workspaceId: terminalWorkspace,
    href: terminalWorkspace === 'spa-reception' ? '/spa-desk' : '/spa-pos',
  };
}
