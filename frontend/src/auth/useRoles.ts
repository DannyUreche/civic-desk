import { useAuth } from 'react-oidc-context'
import { departmentsFromToken, rolesFromToken, type Role } from './roles'

export function useRoles(): { roles: Role[]; departments: string[] } {
  const auth = useAuth()
  const token = auth.user?.access_token
  return { roles: rolesFromToken(token), departments: departmentsFromToken(token) }
}
