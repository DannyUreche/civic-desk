import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from 'react-oidc-context'
import type { Role } from './roles'
import { useRoles } from './useRoles'

interface Props {
  anyOf: readonly Role[]
  children: ReactNode
}

/** Shows children only to logged-in users with at least one of the given roles. */
export function RequireRole({ anyOf, children }: Props) {
  const auth = useAuth()
  const { roles } = useRoles()
  const { t } = useTranslation()

  if (auth.isLoading) {
    return <p role="status">{t('common.loading')}</p>
  }

  if (!auth.isAuthenticated) {
    return (
      <section className="space-y-4">
        <h1 className="text-2xl font-semibold">{t('auth.loginRequired')}</h1>
        <button
          type="button"
          className="btn-primary"
          onClick={() => void auth.signinRedirect({ state: window.location.pathname })}
        >
          {t('auth.login')}
        </button>
      </section>
    )
  }

  if (!anyOf.some((role) => roles.includes(role))) {
    return (
      <section>
        <h1 className="text-2xl font-semibold">{t('auth.forbiddenTitle')}</h1>
        <p className="mt-2">{t('auth.forbiddenText')}</p>
      </section>
    )
  }

  return <>{children}</>
}
