import { useTranslation } from 'react-i18next'
import { useAuth } from 'react-oidc-context'
import { Link } from 'react-router'
import { fetchPublicDossiers } from '../api/dossierApi'
import { fetchPublicStats } from '../api/publicApi'
import { homePathFor } from '../auth/roles'
import { useRoles } from '../auth/useRoles'
import { CityHallIllustration } from '../components/CityHallIllustration'
import { DemoAccountsPanel } from '../components/DemoAccess'
import { useAsync } from '../hooks/useAsync'
import { useCountUp } from '../hooks/useCountUp'
import { currentPath } from '../auth/returnPath'

const TILES = [
  { key: 'services', to: '/services', icon: 'M4 5h16v14H4zM8 9h8M8 13h5' },
  { key: 'dossiers', to: '/dossiers', icon: 'M4 7h16v12H4zM9 7V5h6v2M4 12h16' },
  { key: 'track', to: '/track', icon: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4' },
  { key: 'verify', to: '/verify', icon: 'M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6zM9 12l2 2 4-4' },
] as const

const STEPS = [
  { key: 'choose', icon: 'M4 5h16v14H4zM8 9h8M8 13h5' },
  { key: 'upload', icon: 'M12 16V4m0 0L7 9m5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3' },
  { key: 'receive', icon: 'M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6zM9 12l2 2 4-4' },
] as const

export function HomePage() {
  const { t } = useTranslation()
  const auth = useAuth()
  const { roles } = useRoles()

  return (
    <div className="space-y-14">
      <section className="navy-panel relative overflow-hidden rounded-3xl bg-brand-900 px-6 py-10 text-white sm:px-10 sm:py-14">
        <div aria-hidden="true" className="absolute -top-24 -right-24 size-72 rounded-full bg-brand-800 opacity-60" />
        <div className="relative flex flex-wrap items-center gap-8">
          <div className="max-w-2xl flex-[1_1_28rem] space-y-5">
            <p className="text-sm font-semibold tracking-wider text-accent-300 uppercase">{t('home.eyebrow')}</p>
            <h1 className="font-display text-4xl leading-tight font-bold sm:text-5xl">{t('home.title')}</h1>
            <p className="text-lg text-brand-100">{t('home.intro')}</p>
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
          <div className="hidden max-w-sm flex-[1_1_16rem] md:block">
            <CityHallIllustration />
          </div>
        </div>
      </section>

      <DemoAccountsPanel />

      <LiveFigures />

      <section aria-labelledby="home-tiles" className="space-y-4">
        <h2 id="home-tiles" className="section-title">{t('home.tilesTitle')}</h2>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {TILES.map((tile) => (
            <li key={tile.key} className="card card-hover relative flex flex-col gap-3">
              <span aria-hidden="true" className="flex size-11 items-center justify-center rounded-xl bg-brand-100 text-brand-900">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d={tile.icon} />
                </svg>
              </span>
              <h3 className="font-display text-lg font-semibold text-brand-900">
                <Link to={tile.to} className="after:absolute after:inset-0 focus-visible:outline-none">
                  {t(`home.tiles.${tile.key}.title`)}
                </Link>
              </h3>
              <p className="text-slate-700">{t(`home.tiles.${tile.key}.text`)}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="home-how" className="space-y-6">
        <h2 id="home-how" className="section-title">{t('home.how.title')}</h2>
        <ol className="grid gap-6 md:grid-cols-3">
          {STEPS.map((step, index) => (
            <li key={step.key} className="flex gap-4">
              <span aria-hidden="true" className="relative flex size-12 shrink-0 items-center justify-center rounded-2xl bg-accent-400 text-brand-950">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d={step.icon} />
                </svg>
                <span className="absolute -top-2 -right-2 flex size-6 items-center justify-center rounded-full bg-brand-900 text-xs font-bold text-white">
                  {index + 1}
                </span>
              </span>
              <div>
                <h3 className="font-display text-lg font-semibold text-brand-900">{t(`home.how.${step.key}.title`)}</h3>
                <p className="text-slate-700">{t(`home.how.${step.key}.text`)}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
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
      <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Figure label={t('home.figures.submitted')} value={data?.stats.submittedTotal} />
        <Figure label={t('home.figures.resolved')} value={data?.stats.resolvedTotal} />
        <div className="card">
          <dt className="text-sm text-slate-700">{t('home.figures.averageDays')}</dt>
          <dd className="font-display text-4xl font-bold text-brand-900">
            {loading ? <span className="skeleton inline-block h-9 w-16" /> : days == null ? '—' : days < 1 ? t('home.figures.underOneDay') : t('home.figures.days', { count: days, value: format.format(days) })}
          </dd>
        </div>
        <Figure label={t('home.figures.openJobs')} value={data?.openJobs} />
      </dl>
    </section>
  )
}

function Figure({ label, value }: { label: string; value: number | undefined }) {
  const shown = useCountUp(value ?? 0)
  return (
    <div className="card">
      <dt className="text-sm text-slate-700">{label}</dt>
      <dd className="font-display text-4xl font-bold text-brand-900 tabular-nums">
        {value === undefined ? (
          <span className="skeleton inline-block h-9 w-16" />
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
