import type { Role } from '../auth/roles'

export interface NavItem {
  /** Translation key under nav.* */
  key: string
  to: string
  end?: boolean
}

/** The destinations a user can reach, used by the header menu and the command palette alike. */
export function navItems(roles: readonly Role[], authenticated: boolean): NavItem[] {
  const isStaff = roles.includes('CLERK') || roles.includes('HEAD_OF_DEPARTMENT')
  const items: (NavItem | false)[] = [
    { key: 'home', to: '/', end: true },
    { key: 'services', to: '/services' },
    { key: 'dossiers', to: '/dossiers' },
    { key: 'issues', to: '/issues' },
    { key: 'track', to: '/track' },
    { key: 'verify', to: '/verify' },
    { key: 'transparency', to: '/transparency' },
    roles.includes('CITIZEN') && { key: 'citizen', to: '/citizen' },
    roles.includes('CITIZEN') && { key: 'appointments', to: '/appointments' },
    isStaff && { key: 'backOffice', to: '/back-office' },
    isStaff && { key: 'counter', to: '/counter' },
    roles.includes('HEAD_OF_DEPARTMENT') && { key: 'analytics', to: '/analytics' },
    roles.includes('EMPLOYER') && { key: 'employer', to: '/employer' },
    roles.includes('ADMIN') && { key: 'admin', to: '/admin' },
    authenticated && { key: 'account', to: '/account' },
  ]
  return items.filter((item): item is NavItem => item !== false)
}

export const COMMAND_PALETTE_EVENT = 'civicdesk:command-palette'

/** Opens the command palette from a button, for people who do not use Ctrl+K. */
export function openCommandPalette(): void {
  window.dispatchEvent(new Event(COMMAND_PALETTE_EVENT))
}
