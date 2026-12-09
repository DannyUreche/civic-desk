import { useTranslation } from 'react-i18next'
import { useAuth } from 'react-oidc-context'
import { Link } from 'react-router'
import { homePathFor } from '../auth/roles'
import { useRoles } from '../auth/useRoles'

export function HomePage() {
  const { t } = useTranslation()
  const auth = useAuth()
  const { roles } = useRoles()

  return (
    <section className="space-y-4">
      <h1 className="text-3xl font-bold">{t('home.title')}</h1>
      <p className="max-w-2xl text-lg">{t('home.intro')}</p>
      <div className="flex flex-wrap gap-3">
        {auth.isAuthenticated ? (
          <Link to={homePathFor(roles)} className="btn-primary inline-block">
            {t('home.ctaContinue')}
          </Link>
        ) : (
          <button type="button" className="btn-primary" onClick={() => void auth.signinRedirect()}>
            {t('home.ctaLogin')}
          </button>
        )}
        <Link to="/services" className="btn-secondary inline-block">
          {t('home.ctaServices')}
        </Link>
      </div>
    </section>
  )
}
