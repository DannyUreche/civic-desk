import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from 'react-oidc-context'
import { config } from '../config'
import { currentPath } from '../auth/returnPath'

/** Demo accounts offered on the public demo (ADR 0019). `admin` is left out: it has its own password there. */
const DEMO_ACCOUNTS = [
  { key: 'citizen', username: 'citizen.ion' },
  { key: 'clerk', username: 'clerk.taxe' },
  { key: 'head', username: 'head.urbanism' },
  { key: 'employer', username: 'employer.nordic' },
] as const

/** Shown on every page of the public demo: shared accounts, data wiped nightly. */
export function DemoBanner() {
  const { t } = useTranslation()
  if (!config.demoPassword) return null
  return (
    <p className="bg-amber-100 px-4 py-2 text-center text-sm font-medium text-amber-900">{t('demo.banner')}</p>
  )
}

/** Home page panel of the public demo: one sign-in button per role, the username already filled in. */
export function DemoAccountsPanel() {
  const { t } = useTranslation()
  const auth = useAuth()
  const [copied, setCopied] = useState(false)
  const password = config.demoPassword
  if (!password || auth.isAuthenticated) return null

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(password)
      setCopied(true)
    } catch {
      // No clipboard (insecure context or denied): the password stays visible to copy by hand.
    }
  }

  return (
    <section aria-labelledby="demo-accounts" className="card space-y-5">
      <div className="space-y-2">
        <h2 id="demo-accounts" className="section-title">{t('demo.title')}</h2>
        <p className="text-slate-700">{t('demo.intro')}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm text-slate-700">{t('demo.password')}</span>
        <code className="rounded-lg bg-brand-50 px-3 py-1.5 font-mono text-lg text-brand-900">{password}</code>
        <button type="button" className="btn-secondary" onClick={() => void copy()}>
          {t('demo.copy')}
        </button>
        <span aria-live="polite" className="text-sm text-slate-700">
          {copied ? t('demo.copied') : ''}
        </span>
      </div>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {DEMO_ACCOUNTS.map((account) => (
          <li key={account.key} className="flex flex-col gap-2 rounded-surface border border-slate-200 p-4">
            <h3 className="font-display text-lg font-semibold text-brand-900">{t(`demo.accounts.${account.key}.role`)}</h3>
            <code className="text-sm text-slate-700">{account.username}</code>
            <p className="grow text-sm text-slate-700">{t(`demo.accounts.${account.key}.text`)}</p>
            <button
              type="button"
              className="btn-primary"
              onClick={() => void auth.signinRedirect({ login_hint: account.username, state: currentPath() })}
            >
              {t(`demo.accounts.${account.key}.login`)}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
