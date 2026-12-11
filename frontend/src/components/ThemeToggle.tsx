import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { currentTheme, setTheme, type Theme } from '../theme'

/** Light / dark switch. A toggle button: its name stays the same and aria-pressed says the state. */
export function ThemeToggle() {
  const { t } = useTranslation()
  const [theme, setLocal] = useState<Theme>(currentTheme)

  useEffect(() => {
    const sync = () => setLocal(currentTheme())
    window.addEventListener('civicdesk:theme', sync)
    return () => window.removeEventListener('civicdesk:theme', sync)
  }, [])

  const dark = theme === 'dark'
  return (
    <button
      type="button"
      className="btn-on-dark px-3"
      aria-pressed={dark}
      onClick={() => setTheme(dark ? 'light' : 'dark')}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {dark ? (
          <path d="M12 4V2m0 20v-2m8-8h2M2 12h2m13.7-5.7 1.4-1.4M4.9 19.1l1.4-1.4m0-11.4L4.9 4.9m14.2 14.2-1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z" />
        ) : (
          <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />
        )}
      </svg>
      <span className="sr-only">{t('theme.dark')}</span>
    </button>
  )
}
