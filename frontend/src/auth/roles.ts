export const ROLES = ['CITIZEN', 'CLERK', 'HEAD_OF_DEPARTMENT', 'ADMIN', 'EMPLOYER'] as const
export type Role = (typeof ROLES)[number]

interface AccessTokenClaims {
  realm_access?: { roles?: unknown }
  departments?: unknown
}

/**
 * Reads the payload of a JWT access token WITHOUT verifying it.
 * Only for UI decisions (which menu to show): the backend verifies every token.
 */
export function decodeAccessToken(token: string): AccessTokenClaims {
  const payload = token.split('.')[1]
  if (!payload) return {}
  try {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/')
    const json = new TextDecoder().decode(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)))
    return JSON.parse(json) as AccessTokenClaims
  } catch {
    return {}
  }
}

function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value)
}

export function rolesFromToken(token: string | undefined): Role[] {
  if (!token) return []
  const roles = decodeAccessToken(token).realm_access?.roles
  return Array.isArray(roles) ? roles.filter(isRole) : []
}

export function departmentsFromToken(token: string | undefined): string[] {
  if (!token) return []
  const departments = decodeAccessToken(token).departments
  return Array.isArray(departments)
    ? departments.filter((d): d is string => typeof d === 'string')
    : []
}

/** Landing page for a user after login, by most specific role. */
export function homePathFor(roles: readonly Role[]): string {
  if (roles.includes('ADMIN')) return '/admin'
  if (roles.includes('CLERK') || roles.includes('HEAD_OF_DEPARTMENT')) return '/back-office'
  if (roles.includes('EMPLOYER')) return '/employer'
  if (roles.includes('CITIZEN')) return '/citizen'
  return '/'
}
