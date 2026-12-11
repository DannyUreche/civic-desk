import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from 'react-oidc-context'
import { NavLink, Outlet, useLocation } from 'react-router'
import { useRoles } from '../auth/useRoles'
import { LanguageToggle } from './LanguageToggle'
import { NotificationBell } from './NotificationBell'

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  `inline-flex min-h-11 items-center rounded-xl px-3 py-2 font-medium transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-400 ${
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
  const isStaff = roles.includes('CLERK') || roles.includes('HEAD_OF_DEPARTMENT')
  const mainRef = usePageTitleAndFocus(t('app.name'))

  return (
    <div className="min-h-screen">
      <a href="#main" className="skip-link">
        {t('app.skipToContent')}
      </a>

      <header className="bg-brand-900 text-white">
        <div className="mx-auto max-w-6xl space-y-3 px-4 py-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <NavLink to="/" className="flex items-center gap-3 rounded-xl focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-accent-400">
              <span aria-hidden="true" className="flex size-10 items-center justify-center rounded-xl bg-accent-400 text-brand-900">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 10h18M5 10v10M19 10v10M9 10v10M15 10v10M3 20h18M12 3l9 5H3z" />
                </svg>
              </span>
              <span>
                <span className="block font-display text-xl font-bold">{t('app.name')}</span>
                <span className="block text-sm text-brand-100">{t('app.tagline')}</span>
              </span>
            </NavLink>
            <div className="flex items-center gap-2">
              {auth.isAuthenticated && <NotificationBell />}
              <LanguageToggle />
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
                  onClick={() => void auth.signinRedirect()}
                >
                  {t('auth.login')}
                </button>
              )}
            </div>
          </div>
          <nav aria-label={t('nav.label')}>
            <ul className="flex flex-wrap gap-1">
              <li>
                <NavLink to="/" end className={navLinkClass}>
                  {t('nav.home')}
                </NavLink>
              </li>
              <li>
                <NavLink to="/services" className={navLinkClass}>
                  {t('nav.services')}
                </NavLink>
              </li>
              <li>
                <NavLink to="/dossiers" className={navLinkClass}>
                  {t('nav.dossiers')}
                </NavLink>
              </li>
              <li>
                <NavLink to="/track" className={navLinkClass}>
                  {t('nav.track')}
                </NavLink>
              </li>
              <li>
                <NavLink to="/verify" className={navLinkClass}>
                  {t('nav.verify')}
                </NavLink>
              </li>
              {roles.includes('CITIZEN') && (
                <li>
                  <NavLink to="/citizen" className={navLinkClass}>
                    {t('nav.citizen')}
                  </NavLink>
                </li>
              )}
              {isStaff && (
                <li>
                  <NavLink to="/back-office" className={navLinkClass}>
                    {t('nav.backOffice')}
                  </NavLink>
                </li>
              )}
              {roles.includes('EMPLOYER') && (
                <li>
                  <NavLink to="/employer" className={navLinkClass}>
                    {t('nav.employer')}
                  </NavLink>
                </li>
              )}
              {roles.includes('ADMIN') && (
                <li>
                  <NavLink to="/admin" className={navLinkClass}>
                    {t('nav.admin')}
                  </NavLink>
                </li>
              )}
              {auth.isAuthenticated && (
                <li>
                  <NavLink to="/account" className={navLinkClass}>
                    {t('nav.account')}
                  </NavLink>
                </li>
              )}
            </ul>
          </nav>
        </div>
      </header>

      <main id="main" ref={mainRef} tabIndex={-1} className="mx-auto max-w-6xl px-4 py-10 focus:outline-none">
        {auth.error && (
          <p role="alert" className="mb-4 rounded border border-red-300 bg-red-50 p-3 text-red-800">
            {t('auth.error', { message: auth.error.message })}
          </p>
        )}
        <Outlet />
      </main>
    </div>
  )
}
