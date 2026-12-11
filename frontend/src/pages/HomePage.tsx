import { useTranslation } from 'react-i18next'
import { useAuth } from 'react-oidc-context'
import { Link } from 'react-router'
import { homePathFor } from '../auth/roles'
import { useRoles } from '../auth/useRoles'

const TILES = [
  { key: 'services', to: '/services', icon: 'M4 5h16v14H4zM8 9h8M8 13h5' },
  { key: 'dossiers', to: '/dossiers', icon: 'M4 7h16v12H4zM9 7V5h6v2M4 12h16' },
  { key: 'track', to: '/track', icon: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4' },
  { key: 'verify', to: '/verify', icon: 'M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6zM9 12l2 2 4-4' },
] as const

export function HomePage() {
  const { t } = useTranslation()
  const auth = useAuth()
  const { roles } = useRoles()

  return (
    <div className="space-y-10">
      <section className="rounded-3xl bg-brand-900 px-6 py-10 text-white sm:px-10 sm:py-14">
        <div className="max-w-2xl space-y-5">
          <p className="text-sm font-semibold tracking-wider text-accent-300 uppercase">{t('home.eyebrow')}</p>
          <h1 className="font-display text-4xl leading-tight font-bold sm:text-5xl">{t('home.title')}</h1>
          <p className="text-lg text-brand-100">{t('home.intro')}</p>
          <div className="flex flex-wrap gap-3 pt-2">
            {auth.isAuthenticated ? (
              <Link to={homePathFor(roles)} className="btn-accent">
                {t('home.ctaContinue')}
              </Link>
            ) : (
              <button type="button" className="btn-accent" onClick={() => void auth.signinRedirect()}>
                {t('home.ctaLogin')}
              </button>
            )}
            <Link to="/services" className="btn-on-dark">
              {t('home.ctaServices')}
            </Link>
          </div>
        </div>
      </section>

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
    </div>
  )
}
