import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from 'react-oidc-context'
import { Link, useNavigate, useParams } from 'react-router'
import { fetchPublicDossier, startApplication } from '../api/dossierApi'
import { ApiError } from '../api/http'
import { useRoles } from '../auth/useRoles'
import { RequirementRules } from '../components/dossier/DossierParts'
import { useAsync } from '../hooks/useAsync'
import { useLocalized } from '../i18n/useLocalized'
import { PageSkeleton } from '../components/Skeleton'
import { currentPath } from '../auth/returnPath'

/** One dossier as anyone sees it; a citizen starts (or resumes) an application from here. */
export function DossierPage() {
  const { code = '' } = useParams()
  const { t } = useTranslation()
  const { date } = useLocalized()
  const auth = useAuth()
  const { roles } = useRoles()
  const navigate = useNavigate()
  const { state } = useAsync((signal) => fetchPublicDossier(code, signal), [code])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const apply = async () => {
    setBusy(true)
    setError(null)
    try {
      const application = await startApplication(auth.user?.access_token ?? '', code)
      void navigate(`/citizen/dossiers/${application.id}`)
    } catch (e) {
      setError(t(`errors.${e instanceof ApiError && e.code ? e.code : 'GENERIC'}`, { defaultValue: t('errors.GENERIC') }))
      setBusy(false)
    }
  }

  if (state.status === 'loading') return <PageSkeleton />
  if (state.status === 'error') {
    return (
      <section className="space-y-4">
        <h1 className="page-title">{t('dossiers.notFound')}</h1>
        <Link to="/dossiers" className="btn-secondary">{t('dossiers.backToList')}</Link>
      </section>
    )
  }

  const dossier = state.data
  return (
    <section className="space-y-8">
      <Link to="/dossiers" className="text-brand-900 underline">← {t('dossiers.backToList')}</Link>
      <div className="max-w-3xl space-y-3">
        <p className="eyebrow">{dossier.organization}</p>
        <h1 className="page-title">{dossier.title}</h1>
        {dossier.description && <p className="whitespace-pre-line text-lg text-slate-700">{dossier.description}</p>}
        <p className="text-slate-700">
          {dossier.deadline ? t('dossiers.deadline', { date: date(dossier.deadline) }) : t('dossiers.noDeadline')}
        </p>
      </div>

      <div className="flex flex-wrap items-start gap-6">
        <section aria-labelledby="requirements-title" className="card min-w-0 flex-[999_1_32rem]">
          <h2 id="requirements-title" className="section-title">{t('dossiers.requirementsTitle')}</h2>
          <ol className="mt-4 space-y-3">
            {dossier.requirements.map((r) => (
              <li key={r.id} className="flex gap-4 rounded-surface border border-slate-200 bg-slate-50 p-4">
                <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-100 font-bold text-brand-900">
                  {r.position}
                </span>
                <div className="min-w-0">
                  <p className="font-semibold">
                    {r.name}
                    {!r.required && <span className="font-normal text-slate-700"> ({t('form.optional')})</span>}
                  </p>
                  {r.instructions && <p className="text-sm text-slate-700">{r.instructions}</p>}
                  <RequirementRules requirement={r} />
                </div>
              </li>
            ))}
          </ol>
        </section>

        <aside className="flex flex-[1_1_20rem] flex-col gap-4">
          <section className="navy-panel rounded-surface bg-brand-900 p-6 text-white">
            <h2 className="font-display text-xl font-semibold">{t('dossiers.agentTitle')}</h2>
            <p className="mt-2 text-brand-100">{t('dossiers.agentText')}</p>
          </section>
          <section className="card space-y-3">
            {!dossier.open && <p className="font-semibold text-red-900">{t('dossiers.closed')}</p>}
            {dossier.open && !auth.isAuthenticated && (
              <>
                <p>{t('dossiers.loginToApply')}</p>
                <button type="button" className="btn-primary w-full" onClick={() => void auth.signinRedirect({ state: currentPath() })}>
                  {t('auth.login')}
                </button>
              </>
            )}
            {dossier.open && auth.isAuthenticated && roles.includes('CITIZEN') && (
              <button type="button" className="btn-primary w-full" disabled={busy} onClick={() => void apply()}>
                {busy ? t('common.loading') : t('dossiers.apply')}
              </button>
            )}
            {dossier.open && auth.isAuthenticated && !roles.includes('CITIZEN') && <p>{t('dossiers.citizensOnly')}</p>}
            {error && <p role="alert" className="text-red-900">{error}</p>}
          </section>
        </aside>
      </div>
    </section>
  )
}
