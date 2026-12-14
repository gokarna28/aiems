import type { AdminPermission, PlatformRole } from '@aiem/types';

export type AdminRole = Exclude<PlatformRole, 'none'>;

export const ADMIN_PERMISSIONS: AdminPermission[] = [
  'overview:read',
  'merchants:read',
  'merchants:manage',
  'stores:read',
  'stores:manage',
  'integration_requests:read',
  'integration_requests:manage',
  'subscriptions:read',
  'subscriptions:manage',
  'usage:read',
  'support:read',
  'support:manage',
  'announcements:read',
  'announcements:manage',
  'team:read',
  'team:manage',
  'audit_logs:read',
  'settings:read',
  'settings:manage',
];

export const ADMIN_ROLES: AdminRole[] = [
  'super_admin',
  'admin',
  'support_agent',
  'technical_operator',
];

/**
 * Permission matrix for the platform admin portal.
 * `super_admin` always gets every permission.
 */
export const ADMIN_ROLE_PERMISSIONS: Record<
  AdminRole,
  AdminPermission[] | 'all'
> = {
  super_admin: 'all',
  admin: [
    'overview:read',
    'merchants:read',
    'merchants:manage',
    'stores:read',
    'stores:manage',
    'integration_requests:read',
    'integration_requests:manage',
    'subscriptions:read',
    'subscriptions:manage',
    'usage:read',
    'support:read',
    'support:manage',
    'announcements:read',
    'announcements:manage',
    'team:read',
    'audit_logs:read',
    'settings:read',
  ],
  support_agent: [
    'overview:read',
    'merchants:read',
    'stores:read',
    'integration_requests:read',
    'integration_requests:manage',
    'support:read',
    'support:manage',
    'announcements:read',
    'team:read',
  ],
  technical_operator: [
    'overview:read',
    'merchants:read',
    'stores:read',
    'stores:manage',
    'integration_requests:read',
    'usage:read',
    'audit_logs:read',
  ],
};

export function isAdminRole(role: PlatformRole | null | undefined): role is AdminRole {
  return role === 'super_admin' || role === 'admin' || role === 'support_agent' || role === 'technical_operator';
}

export function permissionsForRole(role: PlatformRole | null | undefined): AdminPermission[] {
  if (!isAdminRole(role)) return [];
  const granted = ADMIN_ROLE_PERMISSIONS[role];
  if (granted === 'all') {
    return [...ADMIN_PERMISSIONS];
  }
  return [...granted];
}

export function hasAdminPermission(
  role: PlatformRole | null | undefined,
  permission: AdminPermission,
): boolean {
  if (!isAdminRole(role)) return false;
  const granted = ADMIN_ROLE_PERMISSIONS[role];
  return granted === 'all' || granted.includes(permission);
}
