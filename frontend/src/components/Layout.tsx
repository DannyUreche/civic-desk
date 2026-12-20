import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from 'react-oidc-context'
import { NavLink, Outlet, useLocation } from 'react-router'
import { useRoles } from '../auth/useRoles'
import { Avatar } from './Avatar'
import { CommandPalette } from './CommandPalette'
import { DemoBanner } from './DemoAccess'
import { LanguageToggle } from './LanguageToggle'
import { navItems, openCommandPalette } from './navigation'
import { LiveUpdates } from './LiveUpdates'
import { NotificationBell } from './NotificationBell'
import { OfflineBanner } from './OfflineBanner'
import { PageFrame } from './PageFrame'
import { ThemeToggle } from './ThemeToggle'
import { currentPath } from '../auth/returnPath'

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  `inline-flex min-h-11 items-center rounded-control px-3 py-2 font-medium transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-400 ${
    isActive ? 'bg-white text-brand-900' : 'text-white hover:bg-white/10'
  }`

/**
 * Accessibility of a single-page app:
 * - the document title follows the page's h1, so every page has its own title (WCAG 2.4.2);
 * - after a navigation, focus moves to the main region, so keyboard and screen-reader users start
 *   reading the new page instead of staying on the link they used (WCAG 2.4.3).
 */
function usePageTitleAndFocus(appName: string) {
  const mainRef = useRef<HTMLElement>(null)
  const { pathname } = useLocation()
  const firstRender = useRef(true)

  useEffect(() => {
    const main = mainRef.current
    if (!main) return
    const update = () => {
      const heading = main.querySelector('h1')?.textContent?.trim()
      document.title = heading ? `${heading} · ${appName}` : appName
    }
    update()
    // Pages render their heading after loading data: follow it.
    const observer = new MutationObserver(update)
    observer.observe(main, { subtree: true, childList: true, characterData: true })
    return () => observer.disconnect()
  }, [appName])

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false
      return
    }
    mainRef.current?.focus()
  }, [pathname])

  return mainRef
}

export function Layout() {
  const { t } = useTranslation()
  const auth = useAuth()
  const { roles } = useRoles()
  const { pathname } = useLocation()
  const profile = auth.user?.profile
  const userName = auth.isAuthenticated ? (profile?.name ?? profile?.preferred_username ?? '') : ''
  const mainRef = usePageTitleAndFocus(t('app.name'))

  return (
    <div className="min-h-screen">
      <a href="#main" className="skip-link">
        {t('app.skipToContent')}
      </a>

      <DemoBanner />

      <header className="navy-panel bg-brand-900 text-white">
        <div className="mx-auto max-w-6xl space-y-3 px-4 py-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <NavLink to="/" className="flex items-center gap-3 rounded-control focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-accent-400">
              <span aria-hidden="true" className="flex size-10 items-center justify-center rounded-control bg-accent-400 text-brand-900">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 10h18M5 10v10M19 10v10M9 10v10M15 10v10M3 20h18M12 3l9 5H3z" />
                </svg>
              </span>
              <span>
                <span className="block font-display text-xl font-bold">{t('app.name')}</span>
                <span className="block text-sm text-brand-100">{t('app.tagline')}</span>
              </span>
            </NavLink>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn-on-dark gap-3" onClick={openCommandPalette}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <path d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4" />
                </svg>
                {t('palette.open')}
                <kbd aria-hidden="true" className="hidden rounded border border-white/50 px-1.5 text-xs font-normal sm:inline">
                  Ctrl K
                </kbd>
              </button>
              {auth.isAuthenticated && <NotificationBell />}
              <ThemeToggle />
              <LanguageToggle />
              {userName && (
                <span className="flex items-center gap-2 text-sm">
                  <Avatar name={userName} />
                  <span className="hidden md:inline">{userName}</span>
                </span>
              )}
              {auth.isAuthenticated ? (
                <button
                  type="button"
                  className="btn-on-dark"
                  onClick={() => void auth.signoutRedirect()}
                >
                  {t('auth.logout')}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-accent"
                  onClick={() => void auth.signinRedirect({ state: currentPath() })}
                >
                  {t('auth.login')}
                </button>
              )}
            </div>
          </div>
          <nav aria-label={t('nav.label')}>
            <ul className="flex flex-wrap gap-1">
              {navItems(roles, auth.isAuthenticated).map((item) => (
                <li key={item.key}>
                  <NavLink to={item.to} end={item.end} className={navLinkClass}>
                    {t(`nav.${item.key}`)}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </header>

      <OfflineBanner />
      {auth.isAuthenticated && <LiveUpdates />}
      <main id="main" ref={mainRef} tabIndex={-1} className="mx-auto max-w-6xl px-4 py-10 focus:outline-none">
        {auth.error && (
          <p role="alert" className="mb-4 rounded border border-red-300 bg-red-50 p-3 text-red-800">
            {t('auth.error', { message: auth.error.message })}
          </p>
        )}
        {/* Keyed by path: each page fades in after a navigation (no motion with reduced-motion). */}
        <div key={pathname} className="page-enter">
          <PageFrame>
            <Outlet />
          </PageFrame>
        </div>
      </main>
      <CommandPalette />
    </div>
  )
}
