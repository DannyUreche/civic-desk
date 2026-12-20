import { useTranslation } from 'react-i18next'
import { useAuth } from 'react-oidc-context'
import { Link } from 'react-router'
import { fetchPublicDossiers } from '../api/dossierApi'
import { fetchPublicStats } from '../api/publicApi'
import { homePathFor } from '../auth/roles'
import { useRoles } from '../auth/useRoles'
import { DemoAccountsPanel } from '../components/DemoAccess'
import { useAsync } from '../hooks/useAsync'
import { useCountUp } from '../hooks/useCountUp'
import { currentPath } from '../auth/returnPath'

/** The city hall's lobby directory: what a visitor can do here, one row each. */
const DIRECTORY = [
  { key: 'services', to: '/services' },
  { key: 'dossiers', to: '/dossiers' },
  { key: 'track', to: '/track' },
  { key: 'verify', to: '/verify' },
] as const

const STEPS = ['choose', 'upload', 'receive'] as const

export function HomePage() {
  const { t } = useTranslation()
  const auth = useAuth()
  const { roles } = useRoles()

  return (
    <div className="space-y-16">
      {/* A street-name plate: the small line names the kind of place, as "Strada" does, the large one the place. */}
      <section aria-labelledby="home-title" className="plate navy-panel">
        <div className="plate-inner space-y-5">
          <p className="font-display text-xl font-semibold text-accent-300">{t('home.eyebrow')}</p>
          <h1 id="home-title" className="font-display text-5xl leading-[1.05] font-bold sm:text-6xl">
            {t('home.title')}
          </h1>
          <p className="max-w-[56ch] text-lg text-brand-100">{t('home.intro')}</p>
          <div className="flex flex-wrap gap-3 pt-2">
            {auth.isAuthenticated ? (
              <Link to={homePathFor(roles)} className="btn-accent">
                {t('home.ctaContinue')}
              </Link>
            ) : (
              <button type="button" className="btn-accent" onClick={() => void auth.signinRedirect({ state: currentPath() })}>
                {t('home.ctaLogin')}
              </button>
            )}
            <Link to="/services" className="btn-on-dark">
              {t('home.ctaServices')}
            </Link>
          </div>
        </div>
      </section>

      <DemoAccountsPanel />

      <section aria-labelledby="home-directory" className="space-y-4">
        <h2 id="home-directory" className="section-title">{t('home.tilesTitle')}</h2>
        <ul className="divide-y divide-slate-300 border-y border-slate-300">
          {DIRECTORY.map((entry) => (
            <li
              key={entry.key}
              className="group relative grid gap-1 px-3 py-5 transition-colors hover:bg-brand-50 has-[a:focus-visible]:outline-3 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-accent-500 sm:grid-cols-[17rem_1fr] sm:items-baseline sm:gap-8"
            >
              <h3 className="font-display text-2xl font-semibold text-brand-900">
                <Link
                  to={entry.to}
                  className="underline-offset-4 group-hover:underline after:absolute after:inset-0 focus-visible:outline-none"
                >
                  {t(`home.tiles.${entry.key}.title`)}
                </Link>
              </h3>
              <p className="text-slate-700">{t(`home.tiles.${entry.key}.text`)}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="home-how" className="space-y-6">
        <h2 id="home-how" className="section-title">{t('home.how.title')}</h2>
        <ol className="grid gap-8 md:grid-cols-3">
          {STEPS.map((step, index) => (
            <li key={step} className="space-y-2">
              <p className="font-display text-5xl leading-none font-bold text-brand-900 tabular-nums">{index + 1}</p>
              <h3 className="font-display text-xl font-semibold text-brand-900">{t(`home.how.${step}.title`)}</h3>
              <p className="text-slate-700">{t(`home.how.${step}.text`)}</p>
            </li>
          ))}
        </ol>
      </section>

      <LiveFigures />
    </div>
  )
}

/** Real totals from case-service and the open jobs; the section is left out if they cannot be loaded. */
function LiveFigures() {
  const { t, i18n } = useTranslation()
  const { state } = useAsync(async (signal) => {
    const [stats, dossiers] = await Promise.all([fetchPublicStats(signal), fetchPublicDossiers(signal)])
    return { stats, openJobs: dossiers.length }
  }, [])

  if (state.status === 'error') return null
  const loading = state.status === 'loading'
  const data = state.status === 'success' ? state.data : null
  const days = data?.stats.averageResolutionDays
  const format = new Intl.NumberFormat(i18n.language === 'ro' ? 'ro-RO' : 'en-GB', { maximumFractionDigits: 1 })

  return (
    <section aria-labelledby="home-figures" aria-busy={loading} className="space-y-4">
      <h2 id="home-figures" className="section-title">{t('home.figures.title')}</h2>
      {/* One ruled row, like a registry ledger: the rules are the page ground showing through a 1px gap. */}
      <dl className="grid grid-cols-2 gap-px border-y border-slate-300 bg-slate-300 lg:grid-cols-4">
        <Figure label={t('home.figures.submitted')} value={data?.stats.submittedTotal} />
        <Figure label={t('home.figures.resolved')} value={data?.stats.resolvedTotal} />
        <div className={FIGURE}>
          <dt className="order-2 text-slate-700">{t('home.figures.averageDays')}</dt>
          <dd className={FIGURE_VALUE}>
            {loading ? <span className="skeleton inline-block h-12 w-24" /> : days == null ? '—' : days < 1 ? t('home.figures.underOneDay') : t('home.figures.days', { count: days, value: format.format(days) })}
          </dd>
        </div>
        <Figure label={t('home.figures.openJobs')} value={data?.openJobs} />
      </dl>
    </section>
  )
}

/** A cell of the figures row: the value above its label (the label comes first in the markup, for screen readers). */
const FIGURE = 'flex flex-col gap-1 bg-slate-50 px-4 py-5'
const FIGURE_VALUE = 'order-1 font-display text-5xl leading-none font-bold text-brand-900 tabular-nums'

function Figure({ label, value }: { label: string; value: number | undefined }) {
  const shown = useCountUp(value ?? 0)
  return (
    <div className={FIGURE}>
      <dt className="order-2 text-slate-700">{label}</dt>
      <dd className={FIGURE_VALUE}>
        {value === undefined ? (
          <span className="skeleton inline-block h-12 w-24" />
        ) : (
          <>
            <span aria-hidden="true">{shown}</span>
            <span className="sr-only">{value}</span>
          </>
        )}
      </dd>
    </div>
  )
}
