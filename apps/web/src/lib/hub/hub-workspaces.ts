import { filterWorkspaceTiles } from '@/lib/auth/workspace-tiles';
import { resolveRoleLandingPath } from '@/lib/domain-brand';
import { resolveSpaWorkspaceAccess, formatSpaRoleLabel } from '@/lib/spa/workspace-access';

export type HubIconKey =
  | 'building'
  | 'utensils'
  | 'sparkles'
  | 'banknote'
  | 'landmark'
  | 'package'
  | 'wrench'
  | 'chart'
  | 'file-text'
  | 'users'
  | 'moon'
  | 'flower'
  | 'refresh'
  | 'shield'
  | 'layers';

export type HubAccentTone =
  | 'slate'
  | 'indigo'
  | 'emerald'
  | 'teal'
  | 'amber'
  | 'rose'
  | 'sky'
  | 'violet';

export interface HubWorkspaceItem {
  id: string;
  label: string;
  description: string;
  href: string;
  iconKey: HubIconKey;
  accentTone: HubAccentTone;
  category: string;
  roleLabel: string;
  isDefault: boolean;
}

const TILE_METADATA: Record<
  string,
  {
    description: string;
    iconKey: HubIconKey;
    accentTone: HubAccentTone;
    category: string;
  }
> = {
  frontdesk: {
    description: 'Manage reservations, arrivals, departures, rooms and guest folios.',
    iconKey: 'building',
    accentTone: 'indigo',
    category: 'Operations',
  },
  pos: {
    description: 'Run outlet orders, billing, payments, receipts and shift cashouts.',
    iconKey: 'utensils',
    accentTone: 'emerald',
    category: 'Operations',
  },
  housekeeping: {
    description: 'Track room readiness, cleaning queues and attendant assignments.',
    iconKey: 'sparkles',
    accentTone: 'sky',
    category: 'Operations',
  },
  'cash-management': {
    description: 'Oversee cashier sessions, floats, safe drops, expenses and handovers.',
    iconKey: 'banknote',
    accentTone: 'emerald',
    category: 'Finance',
  },
  accountant: {
    description: 'Control ledgers, reconciliations, city ledger and financial statements.',
    iconKey: 'landmark',
    accentTone: 'teal',
    category: 'Finance',
  },
  inventory: {
    description: 'Manage stock levels, requisitions, purchasing and goods receipts.',
    iconKey: 'package',
    accentTone: 'amber',
    category: 'Supply',
  },
  maintenance: {
    description: 'Handle work orders, asset upkeep and property engineering tasks.',
    iconKey: 'wrench',
    accentTone: 'amber',
    category: 'Operations',
  },
  management: {
    description: 'Monitor property performance, configuration, rates and controls.',
    iconKey: 'chart',
    accentTone: 'slate',
    category: 'Administration',
  },
  reports: {
    description: 'Review operational, revenue and departmental reporting suites.',
    iconKey: 'file-text',
    accentTone: 'indigo',
    category: 'Insights',
  },
  hr: {
    description: 'Manage employees, attendance, leave, payroll and team policies.',
    iconKey: 'users',
    accentTone: 'teal',
    category: 'People',
  },
  'night-audit': {
    description: 'Close the business date, verify postings and run audit reconciliations.',
    iconKey: 'moon',
    accentTone: 'violet',
    category: 'Finance',
  },
  spa: {
    description: 'Manage spa operations, services, appointments, staff and wellness settings.',
    iconKey: 'flower',
    accentTone: 'rose',
    category: 'Wellness',
  },
  'sync-center': {
    description: 'Monitor terminal sync health, queued events and conflict resolution.',
    iconKey: 'refresh',
    accentTone: 'sky',
    category: 'System',
  },
};

const MANAGEMENT_ROLES = new Set([
  'CEO',
  'SUPER_ADMIN',
  'GENERAL_MANAGER',
  'MANAGER',
  'ADMIN',
  'DIRECTOR',
]);

export function formatRoleDisplay(role?: string | null): string {
  const normalized = String(role || '').trim().toUpperCase();
  if (!normalized) return 'Team Member';
  if (normalized.startsWith('SPA_')) {
    return formatSpaRoleLabel(normalized);
  }
  const custom: Record<string, string> = {
    CEO: 'Chief Executive',
    SUPER_ADMIN: 'Super Admin',
    GENERAL_MANAGER: 'General Manager',
    FRONT_DESK: 'Front Desk',
    FRONT_DESK_MANAGER: 'Front Desk Manager',
    GENERAL_CASHIER: 'General Cashier',
    NIGHT_AUDITOR: 'Night Auditor',
    HR_MANAGER: 'HR Manager',
    HR_OFFICER: 'HR Officer',
    POS_OPERATOR: 'POS Operator',
    POOL_OPERATOR: 'Pool Operator',
    FNB_MANAGER: 'F&B Manager',
    HOD: 'Head of Department',
  };
  if (custom[normalized]) return custom[normalized];
  return normalized
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function getFirstName(fullName?: string | null, email?: string | null): string {
  const cleanName = String(fullName || '').trim();
  if (cleanName) {
    return cleanName.split(/\s+/)[0] || cleanName;
  }
  const emailLocal = String(email || '').split('@')[0]?.trim();
  if (emailLocal) {
    const piece = emailLocal.split(/[._-]+/)[0] || emailLocal;
    return piece.charAt(0).toUpperCase() + piece.slice(1);
  }
  return 'there';
}

export function getInitials(fullName?: string | null, email?: string | null): string {
  const cleanName = String(fullName || '').trim();
  if (cleanName) {
    const parts = cleanName.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    }
    return cleanName.slice(0, 2).toUpperCase();
  }
  const emailLocal = String(email || '').split('@')[0]?.trim();
  if (emailLocal) {
    return emailLocal.slice(0, 2).toUpperCase();
  }
  return 'LC';
}

export function getWorkspacePreferenceKey(userId?: string | null, propertyId?: string | null): string {
  const uid = String(userId || 'anon').trim();
  const pid = String(propertyId || 'default').trim();
  return `lodgecore.hub.preferred:${uid}:${pid}`;
}

export function canAccessSettingsRoute(params: {
  role?: string | null;
  capabilities?: readonly string[] | null;
  isLodgeCoreAdmin?: boolean;
  isSuperAdmin?: boolean;
  enabledModules?: readonly string[];
}): { href: string | null; label: string } {
  const role = String(params.role || '').trim().toUpperCase();
  const caps = params.capabilities ?? [];
  const enabledModules = params.enabledModules ?? [];
  const isAdmin = Boolean(params.isLodgeCoreAdmin || params.isSuperAdmin);

  const canPmsSettings =
    enabledModules.includes('MODULE_PMS') &&
    (isAdmin ||
      MANAGEMENT_ROLES.has(role) ||
      caps.includes('ACCESS_MANAGEMENT') ||
      caps.some((value) => value.startsWith('MANAGE_')));

  if (canPmsSettings) {
    return { href: '/settings', label: 'Account Settings' };
  }

  const spaAccess = resolveSpaWorkspaceAccess({
    role,
    capabilities: caps,
    isLodgeCoreAdmin: params.isLodgeCoreAdmin,
    isSuperAdmin: params.isSuperAdmin,
  });

  if (
    enabledModules.includes('MODULE_SPA_CORE') &&
    (spaAccess.isManagerOrAdmin || caps.includes('spa.settings.manage'))
  ) {
    return { href: '/spa/settings', label: 'Spa Settings' };
  }

  return { href: null, label: 'Account Settings' };
}

/**
 * Resolves the exact list of authorized online web Hub workspace cards
 * directly from the existing `filterWorkspaceTiles` RBAC and entitlement source.
 * Keeps offline Desktop / terminal workflows completely decoupled from `/hub`.
 */
export function resolveHubWorkspaces(params: {
  role?: string | null;
  capabilities?: readonly string[] | null;
  isLodgeCoreAdmin?: boolean;
  isSuperAdmin?: boolean;
  enabledModules?: readonly string[];
  isSpaDomain?: boolean;
}): HubWorkspaceItem[] {
  const role = String(params.role || '').trim().toUpperCase();
  const capabilities = params.capabilities ?? [];
  const isSuper = Boolean(params.isSuperAdmin || params.isLodgeCoreAdmin);
  const roleDisplay = formatRoleDisplay(role);

  const tiles = filterWorkspaceTiles({
    surface: 'hub',
    role,
    capabilities,
    isSuperAdmin: isSuper,
    enabledModules: params.enabledModules ?? [],
  });

  const landingPath = resolveRoleLandingPath({
    role,
    capabilities,
    isLodgeCoreAdmin: params.isLodgeCoreAdmin,
    isSpaDomain: params.isSpaDomain,
  });

  const items: HubWorkspaceItem[] = [];
  const seenHrefs = new Set<string>();

  for (const tile of tiles) {
    let href = tile.href;
    let label = tile.label;
    let description = TILE_METADATA[tile.id]?.description ?? `Open the ${tile.label} workspace.`;

    // Preserve exact role-specific Spa destination routes without splitting
    // the administrator's single clean "Spa & Wellness" card.
    if (tile.id === 'spa') {
      const spaAccess = resolveSpaWorkspaceAccess({
        role,
        capabilities,
        isLodgeCoreAdmin: params.isLodgeCoreAdmin,
        isSuperAdmin: params.isSuperAdmin,
      });
      if (!spaAccess.isManagerOrAdmin) {
        if (role === 'SPA_THERAPIST') {
          href = '/spa/therapist';
          label = 'Therapist Workspace';
          description = 'Personal schedule, assigned treatments, session timer and client care.';
        } else if (role === 'SPA_STOCK_KEEPER') {
          href = '/spa/inventory';
          label = 'Spa Inventory';
          description = 'Manage treatment consumables, retail products and stock counts.';
        } else if (spaAccess.defaultWorkspaceHref) {
          href = spaAccess.defaultWorkspaceHref;
        }
      }
    }

    if (seenHrefs.has(href)) continue;
    seenHrefs.add(href);

    const meta = TILE_METADATA[tile.id] ?? {
      description,
      iconKey: 'layers' as HubIconKey,
      accentTone: 'slate' as HubAccentTone,
      category: 'Workspace',
    };

    items.push({
      id: tile.id,
      label,
      description,
      href,
      iconKey: meta.iconKey,
      accentTone: meta.accentTone,
      category: meta.category,
      roleLabel: roleDisplay,
      isDefault: false,
    });
  }

  // Platform administrators also have access to LodgeCore HQ.
  if (params.isLodgeCoreAdmin && !seenHrefs.has('/hq')) {
    items.unshift({
      id: 'hq',
      label: 'LodgeCore HQ',
      description: 'Platform organizations, subscriptions, domains and support operations.',
      href: '/hq',
      iconKey: 'shield',
      accentTone: 'slate',
      category: 'Platform',
      roleLabel: 'Platform Admin',
      isDefault: false,
    });
  }

  // Mark the primary/default workspace without altering permissions.
  if (items.length === 1) {
    items[0].isDefault = true;
  } else if (items.length > 1) {
    let defaultIndex = landingPath ? items.findIndex((item) => item.href === landingPath) : -1;
    if (defaultIndex === -1 && role === 'ACCOUNTANT') {
      defaultIndex = items.findIndex((item) => item.href === '/accountant');
    }
    if (defaultIndex === -1 && role === 'GENERAL_CASHIER') {
      defaultIndex = items.findIndex((item) => item.href === '/cash-management');
    }
    if (defaultIndex === -1 && role === 'NIGHT_AUDITOR') {
      defaultIndex = items.findIndex((item) => item.href === '/night-audit');
    }
    if (defaultIndex === -1) {
      defaultIndex = 0;
    }
    items[defaultIndex].isDefault = true;
  }

  return items;
}

/**
 * Resolves whether /hub should auto-redirect immediately without showing the
 * workspace selector.
 *
 * Rules:
 * - On the dedicated Spa domain, always keep users in their Spa workspace.
 * - Users with exactly ONE authorized workspace always redirect straight in.
 * - On initial login (no `?pick=1`), honor `resolveRoleLandingPath`.
 */
export function resolveAutoRedirectHref(params: {
  workspaces: readonly HubWorkspaceItem[];
  isPickerRequested: boolean;
  isSpaDomain: boolean;
  role?: string | null;
  capabilities?: readonly string[] | null;
  isLodgeCoreAdmin?: boolean;
}): string | null {
  if (params.isSpaDomain) {
    return (
      resolveRoleLandingPath({
        role: params.role,
        capabilities: params.capabilities,
        isLodgeCoreAdmin: params.isLodgeCoreAdmin,
        isSpaDomain: true,
      }) || '/spa'
    );
  }

  if (params.workspaces.length === 1) {
    return params.workspaces[0].href;
  }

  if (!params.isPickerRequested) {
    const landing = resolveRoleLandingPath({
      role: params.role,
      capabilities: params.capabilities,
      isLodgeCoreAdmin: params.isLodgeCoreAdmin,
      isSpaDomain: false,
    });
    if (landing) return landing;
  }

  return null;
}

/**
 * Surfaces the primary/default workspace first, followed by the last used
 * workspace (when authorized), while preserving original order for the rest.
 */
export function sortHubWorkspaces(
  workspaces: readonly HubWorkspaceItem[],
  lastUsedHref?: string | null,
): HubWorkspaceItem[] {
  return [...workspaces].sort((a, b) => {
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
    const aLast = Boolean(lastUsedHref && a.href === lastUsedHref);
    const bLast = Boolean(lastUsedHref && b.href === lastUsedHref);
    if (aLast !== bLast) return aLast ? -1 : 1;
    return 0;
  });
}
