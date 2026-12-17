import type { OrgRole } from '@orbitdesk/contracts';

export type Permission =
  | 'org:manage'
  | 'org:invite'
  | 'integration:manage'
  | 'integration:read'
  | 'workflow:run'
  | 'workflow:approve'
  | 'assistant:use'
  | 'billing:manage'
  | 'audit:read'
  | 'workspace:read'
  | 'workspace:write';

const ROLE_PERMISSIONS: Record<OrgRole, ReadonlySet<Permission>> = {
  owner: new Set<Permission>([
    'org:manage',
    'org:invite',
    'integration:manage',
    'integration:read',
    'workflow:run',
    'workflow:approve',
    'assistant:use',
    'billing:manage',
    'audit:read',
    'workspace:read',
    'workspace:write',
  ]),
  admin: new Set<Permission>([
    'org:manage',
    'org:invite',
    'integration:manage',
    'integration:read',
    'workflow:run',
    'workflow:approve',
    'assistant:use',
    'audit:read',
    'workspace:read',
    'workspace:write',
  ]),
  manager: new Set<Permission>([
    'integration:read',
    'workflow:run',
    'workflow:approve',
    'assistant:use',
    'audit:read',
    'workspace:read',
    'workspace:write',
  ]),
  member: new Set<Permission>([
    'integration:read',
    'workflow:run',
    'assistant:use',
    'workspace:read',
  ]),
};

/**
 * Raised when a user lacks the required permission in the active organization.
 */
export class AuthorizationError extends Error {
  public readonly permission: Permission;
  public readonly role: OrgRole;

  constructor(role: OrgRole, permission: Permission) {
    super(`Role "${role}" does not have permission "${permission}"`);
    this.name = 'AuthorizationError';
    this.role = role;
    this.permission = permission;
  }
}

/**
 * Checks whether an organization role grants a specific permission.
 */
export function hasPermission(role: OrgRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].has(permission);
}

/**
 * Asserts that an organization role grants a permission, throwing AuthorizationError otherwise.
 */
export function assertPermission(role: OrgRole, permission: Permission): void {
  if (!hasPermission(role, permission)) {
    throw new AuthorizationError(role, permission);
  }
}
