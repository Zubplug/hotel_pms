import {
  Building2,
  UtensilsCrossed,
  Sparkles,
  Banknote,
  Package,
  BarChart3,
  FileText,
  Moon,
  RefreshCw,
  Wrench,
  Users,
  Waves,
  Landmark,
  Flower2,
  type LucideIcon,
} from 'lucide-react';

export interface WorkspaceTileDefinition {
  id: string;
  label: string;
  hubLabel: string;
  href: string;
  icon: LucideIcon;
  module: 'MODULE_PMS' | 'MODULE_OPERATIONS' | 'MODULE_ENTERPRISE' | 'MODULE_ADVANCED_INVENTORY' | 'MODULE_CORPORATE' | 'MODULE_ADVANCED_FNB' | 'MODULE_SPA_CORE';
  color: string;
  cap: readonly string[];
  roles?: readonly string[];
  inHub?: boolean;
  inSwitcher?: boolean;
}

const MANAGEMENT_ROLES = [
  'CEO',
  'SUPER_ADMIN',
  'GENERAL_MANAGER',
  'MANAGER',
  'ADMIN',
  'DIRECTOR',
] as const;

/**
 * Focused workspace roles whose Hub and Switcher must stay strictly scoped
 * to their primary workspace plus Night Audit rather than all property tiles.
 */
const STRICT_ROLE_ALLOWED_HREFS: Record<string, readonly string[]> = {
  ACCOUNTANT: ['/accountant', '/hr', '/night-audit'],
  GENERAL_CASHIER: ['/cash-management', '/hr', '/night-audit'],
  NIGHT_AUDITOR: ['/cash-management', '/night-audit'],
};

const POS_ROLES = ['WAITER', 'WAITRESS', 'CASHIER', 'POS', 'POS_OPERATOR', 'POOL_OPERATOR'] as const;
const FRONT_DESK_ROLES = ['RECEPTIONIST', 'FRONT_DESK', 'FRONT_DESK_MANAGER'] as const;
const INVENTORY_ROLES = ['STOCK_MANAGER', 'STOCK_KEEPER', 'PROCUREMENT_MANAGER', 'OUTLET_HEAD'] as const;
const HR_ROLES = [
  'HR_MANAGER',
  'PAYROLL_OFFICER',
  'PAYROLL_APPROVER',
  'HR_OFFICER',
  'HOD',
  'DEPARTMENT_HEAD',
  ...MANAGEMENT_ROLES,
] as const;
const SPA_ROLES = [
  'SPA_MANAGER',
  'SPA_RECEPTIONIST',
  'SPA_CASHIER',
  'SPA_FRONT_DESK',
  'SPA_THERAPIST',
  'SPA_STOCK_KEEPER',
] as const;

export const WORKSPACE_TILES: readonly WorkspaceTileDefinition[] = [
  {
    id: 'frontdesk',
    label: 'Front Desk',
    hubLabel: 'FRONT DESK',
    href: '/frontdesk',
    icon: Building2,
    module: 'MODULE_PMS',
    color: 'bg-indigo-600 hover:bg-indigo-700',
    cap: ['ACCESS_FRONT_DESK'],
    roles: [...FRONT_DESK_ROLES, ...MANAGEMENT_ROLES],
  },
  {
    id: 'pos',
    label: 'Point of Sale',
    hubLabel: 'POINT OF SALE',
    href: '/pos',
    icon: UtensilsCrossed,
    module: 'MODULE_OPERATIONS',
    color: 'bg-emerald-600 hover:bg-emerald-700',
    cap: ['ACCESS_POS'],
    roles: [...POS_ROLES, ...MANAGEMENT_ROLES],
  },
  {
    id: 'pool',
    label: 'Pool Operations',
    hubLabel: 'POOL OPERATIONS',
    href: '/pos/swimming-pool',
    icon: Waves,
    module: 'MODULE_OPERATIONS',
    color: 'bg-sky-600 hover:bg-sky-700',
    cap: ['ACCESS_POS'],
    roles: ['POOL_OPERATOR', 'CASHIER', ...MANAGEMENT_ROLES],
    inHub: false,
  },
  {
    id: 'housekeeping',
    label: 'Housekeeping',
    hubLabel: 'HOUSEKEEPING',
    href: '/housekeeping',
    icon: Sparkles,
    module: 'MODULE_OPERATIONS',
    color: 'bg-cyan-600 hover:bg-cyan-700',
    cap: ['ACCESS_HOUSEKEEPING'],
    roles: ['HOUSEKEEPER', 'HOUSEKEEPING', ...FRONT_DESK_ROLES, ...MANAGEMENT_ROLES],
  },
  {
    id: 'cash-management',
    label: 'Cash Management',
    hubLabel: 'CASH MANAGEMENT',
    href: '/cash-management',
    icon: Banknote,
    module: 'MODULE_PMS',
    color: 'bg-green-600 hover:bg-green-700',
    cap: ['ACCESS_CASH_MANAGEMENT'],
    roles: [...MANAGEMENT_ROLES, 'GENERAL_CASHIER', 'NIGHT_AUDITOR'],
  },
  {
    id: 'accountant',
    label: 'Finance & Accounting',
    hubLabel: 'FINANCE & ACCOUNTING',
    href: '/accountant',
    icon: Landmark,
    module: 'MODULE_OPERATIONS',
    color: 'bg-teal-700 hover:bg-teal-600',
    cap: ['ACCESS_ACCOUNTING'],
    roles: ['ACCOUNTANT', 'FINANCE_MANAGER', ...MANAGEMENT_ROLES],
  },
  {
    id: 'inventory',
    label: 'Inventory',
    hubLabel: 'INVENTORY',
    href: '/inventory',
    icon: Package,
    module: 'MODULE_ADVANCED_INVENTORY',
    color: 'bg-amber-600 hover:bg-amber-700',
    cap: [
      'ACCESS_INVENTORY',
      'inventory.cost.view',
      'inventory.recipe.manage',
      'inventory.stocktake.view',
      'inventory.grn.view',
    ],
    roles: [...INVENTORY_ROLES, ...MANAGEMENT_ROLES],
  },
  {
    id: 'maintenance',
    label: 'Maintenance',
    hubLabel: 'MAINTENANCE',
    href: '/maintenance',
    icon: Wrench,
    module: 'MODULE_OPERATIONS',
    color: 'bg-orange-600 hover:bg-orange-700',
    cap: ['ACCESS_MAINTENANCE'],
    roles: ['MAINTENANCE', ...FRONT_DESK_ROLES, ...MANAGEMENT_ROLES],
  },
  {
    id: 'management',
    label: 'Management',
    hubLabel: 'MANAGEMENT',
    href: '/management',
    icon: BarChart3,
    // The management workspace is also the property setup and operating
    // control surface. Enterprise-only portfolio capabilities are gated
    // inside their individual pages, not at the workspace entry point.
    module: 'MODULE_PMS',
    color: 'bg-slate-700 hover:bg-slate-600',
    cap: ['ACCESS_MANAGEMENT'],
    roles: MANAGEMENT_ROLES,
  },
  {
    id: 'reports',
    label: 'Reports',
    hubLabel: 'REPORTS',
    href: '/reports',
    icon: FileText,
    // Standard property reports are included with Starter through Operations.
    // Enterprise-only portfolio reporting remains gated inside the report centre.
    module: 'MODULE_OPERATIONS',
    color: 'bg-indigo-700 hover:bg-indigo-600',
    cap: ['ACCESS_REPORTS', 'ACCESS_MANAGEMENT'],
    roles: [...MANAGEMENT_ROLES, 'NIGHT_AUDITOR'],
    inSwitcher: false,
  },
  {
    id: 'hr',
    label: 'HR & Payroll',
    hubLabel: 'HR & PAYROLL',
    href: '/hr',
    icon: Users,
    module: 'MODULE_ENTERPRISE',
    color: 'bg-teal-600 hover:bg-teal-700',
    cap: ['ACCESS_HR', 'hr.employee.view', 'hr.payroll.view'],
    roles: HR_ROLES,
  },
  {
    id: 'night-audit',
    label: 'Night Audit',
    hubLabel: 'NIGHT AUDIT',
    href: '/night-audit',
    icon: Moon,
    module: 'MODULE_PMS',
    color: 'bg-purple-600 hover:bg-purple-700',
    cap: ['ACCESS_NIGHT_AUDIT'],
    roles: [...MANAGEMENT_ROLES, 'ACCOUNTANT', 'NIGHT_AUDITOR', 'GENERAL_CASHIER'],
  },
  {
    id: 'spa',
    label: 'Spa & Wellness',
    hubLabel: 'SPA & WELLNESS',
    href: '/spa',
    icon: Flower2,
    module: 'MODULE_SPA_CORE',
    color: 'bg-rose-600 hover:bg-rose-700',
    cap: ['ACCESS_SPA', 'spa.dashboard.view', 'spa.appointments.view', 'spa.pos.operate', 'spa.sessions.execute', 'spa.inventory.manage'],
    roles: [...SPA_ROLES, ...MANAGEMENT_ROLES],
  },
  {
    id: 'sync-center',
    label: 'Sync Center',
    hubLabel: 'SYNC CENTER',
    href: '/sync-center',
    icon: RefreshCw,
    module: 'MODULE_PMS',
    color: 'bg-blue-600 hover:bg-blue-700',
    cap: ['ACCESS_SYNC_CENTER'],
    roles: [...POS_ROLES, ...FRONT_DESK_ROLES, ...MANAGEMENT_ROLES],
  },
];

export function filterWorkspaceTiles(params: {
  surface: 'hub' | 'switcher';
  role?: string | null;
  capabilities?: readonly string[] | null;
  isSuperAdmin?: boolean;
  enabledModules?: readonly string[];
  hideOperations?: boolean;
}): WorkspaceTileDefinition[] {
  const normalizedRole = String(params.role || '').trim().toUpperCase();
  const capabilities = params.capabilities ?? [];
  const enabledModules = params.enabledModules ?? [];
  const strictAllowedHrefs = !params.isSuperAdmin ? STRICT_ROLE_ALLOWED_HREFS[normalizedRole] : undefined;

  return WORKSPACE_TILES.filter((tile) => {
    if (params.surface === 'hub' && tile.inHub === false) return false;
    if (params.surface === 'switcher' && tile.inSwitcher === false) return false;
    if (params.hideOperations && (tile.href === '/housekeeping' || tile.href === '/maintenance')) {
      return false;
    }
    if (!enabledModules.includes(tile.module)) {
      return false;
    }
    if (params.isSuperAdmin) {
      return true;
    }
    if (strictAllowedHrefs) {
      return strictAllowedHrefs.includes(tile.href);
    }
    const matchesCapability = tile.cap.some((capability) => capabilities.includes(capability));
    const matchesRole = Boolean(normalizedRole && tile.roles?.includes(normalizedRole));
    return matchesCapability || matchesRole;
  });
}
