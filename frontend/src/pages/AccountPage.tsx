import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from 'react-oidc-context'
import { fetchMe, type Me } from '../api/caseApi'
import { useRoles } from '../auth/useRoles'
import { MyData } from '../components/MyData'
import { LinesSkeleton } from '../components/Skeleton'

type BackendState =
  | { kind: 'loading' }
  | { kind: 'ok'; me: Me }
  | { kind: 'error'; message: string }

export function AccountPage() {
  const { t } = useTranslation()
  const auth = useAuth()
  const { roles, departments } = useRoles()
  const token = auth.user?.access_token
  const [backend, setBackend] = useState<BackendState>({ kind: 'loading' })

  useEffect(() => {
    if (!token) return
    const controller = new AbortController()
    fetchMe(token, controller.signal)
      .then((me) => setBackend({ kind: 'ok', me }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setBackend({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
      })
    return () => controller.abort()
  }, [token])

  const profile = auth.user?.profile
  const list = (values: readonly string[], translate = false) =>
    values.length ? values.map((v) => (translate ? t(`roles.${v}`) : v)).join(', ') : t('account.none')

  return (
    <section className="space-y-6">
      <h1 className="page-title">{t('account.title')}</h1>

      <div className="card">
        <h2 className="mb-3 text-lg font-semibold">{t('account.fromToken')}</h2>
        <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2">
          <dt className="font-medium">{t('account.username')}</dt>
          <dd>{profile?.preferred_username}</dd>
          <dt className="font-medium">{t('account.name')}</dt>
          <dd>{profile?.name}</dd>
          <dt className="font-medium">{t('account.email')}</dt>
          <dd>{profile?.email}</dd>
          <dt className="font-medium">{t('account.roles')}</dt>
          <dd data-testid="token-roles">{list(roles, true)}</dd>
          <dt className="font-medium">{t('account.departments')}</dt>
          <dd>{list(departments)}</dd>
        </dl>
      </div>

      <div className="card" aria-live="polite">
        <h2 className="mb-3 text-lg font-semibold">{t('account.fromBackend')}</h2>
        {backend.kind === 'loading' && <LinesSkeleton />}
        {backend.kind === 'error' && (
          <p role="alert" className="text-red-800">
            {t('account.backendError', { message: backend.message })}
          </p>
        )}
        {backend.kind === 'ok' && (
          <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2">
            <dt className="font-medium">{t('account.username')}</dt>
            <dd>{backend.me.username}</dd>
            <dt className="font-medium">{t('account.roles')}</dt>
            <dd data-testid="backend-roles">{list(backend.me.roles, true)}</dd>
            <dt className="font-medium">{t('account.departments')}</dt>
            <dd>{list(backend.me.departments)}</dd>
          </dl>
        )}
      </div>

      <MyData
        // Staff accounts are closed by an administrator (the backend refuses them too).
        canErase={roles.includes('CITIZEN') && !roles.some((r) => r === 'CLERK' || r === 'HEAD_OF_DEPARTMENT' || r === 'ADMIN')}
      />
    </section>
  )
}
