import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from 'react-oidc-context'
import { NavLink, Outlet, useLocation } from 'react-router'
import { useRoles } from '../auth/useRoles'
import { LanguageToggle } from './LanguageToggle'
import { NotificationBell } from './NotificationBell'

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  `rounded px-3 py-2 ${isActive ? 'bg-blue-900 text-white' : 'text-blue-900 hover:bg-blue-100'}`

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
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <a href="#main" className="skip-link">
        {t('app.skipToContent')}
      </a>

      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3">
          <div>
            <p className="text-xl font-bold text-blue-900">{t('app.name')}</p>
            <p className="text-sm text-slate-600">{t('app.tagline')}</p>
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

          <div className="flex items-center gap-2">
            {auth.isAuthenticated && <NotificationBell />}
            <LanguageToggle />
            {auth.isAuthenticated ? (
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void auth.signoutRedirect()}
              >
                {t('auth.logout')}
              </button>
            ) : (
              <button
                type="button"
                className="btn-primary"
                onClick={() => void auth.signinRedirect()}
              >
                {t('auth.login')}
              </button>
            )}
          </div>
        </div>
      </header>

      <main id="main" ref={mainRef} tabIndex={-1} className="mx-auto max-w-6xl px-4 py-8 focus:outline-none">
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
