import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { fetchMyDossiers, type DossierStatus } from '../api/dossierApi'
import { useAccessToken } from '../auth/useAccessToken'
import { useAsync } from '../hooks/useAsync'
import { useLocalized } from '../i18n/useLocalized'
import { CardsSkeleton } from '../components/Skeleton'
import { MetaList } from '../components/MetaList'

const STATUS_STYLES: Record<DossierStatus, string> = {
  DRAFT: 'bg-slate-100 text-slate-800 border-slate-400',
  PUBLISHED: 'bg-green-50 text-green-900 border-green-600',
  CLOSED: 'bg-white text-slate-700 border-slate-300',
}

export function DossierStatusBadge({ status }: { status: DossierStatus }) {
  const { t } = useTranslation()
  return (
    <span className={`inline-block rounded-full border px-3 py-0.5 text-sm font-semibold ${STATUS_STYLES[status]}`}>
      {t(`employer.status.${status}`)}
    </span>
  )
}

/** An organization's dossiers, with how many candidates are working on each and how many have sent theirs. */
export function EmployerDossiersPage() {
  const { t } = useTranslation()
  const { date } = useLocalized()
  const token = useAccessToken()
  const { state } = useAsync((signal) => fetchMyDossiers(token, signal), [token])

  return (
    <section className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <p className="eyebrow">{t('employer.eyebrow')}</p>
          <h1 className="page-title">{t('employer.title')}</h1>
        </div>
        <Link to="/employer/dossiers/new" className="btn-primary">
          {t('employer.new')}
        </Link>
      </div>

      {state.status === 'loading' && <CardsSkeleton />}
      {state.status === 'error' && <p role="alert">{t('errors.LOAD_FAILED')}</p>}
      {state.status === 'success' && state.data.length === 0 && (
        <div className="card space-y-3">
          <p>{t('employer.empty')}</p>
        </div>
      )}
      {state.status === 'success' && state.data.length > 0 && (
        <ul className="grid gap-4 md:grid-cols-2">
          {state.data.map((d) => (
            <li key={d.id} className="card card-hover relative flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <DossierStatusBadge status={d.status} />
                <span className="font-mono text-sm text-slate-700">{d.code}</span>
              </div>
              <h2 className="font-display text-xl font-semibold text-brand-900">
                <Link to={`/employer/dossiers/${d.id}`} className="after:absolute after:inset-0 focus-visible:outline-none">
                  {d.title}
                </Link>
              </h2>
              <MetaList
                className="text-sm text-slate-700"
                items={[
                  t('dossiers.documentCount', { count: d.requirements.length }),
                  d.deadline && t('dossiers.deadline', { date: date(d.deadline) }),
                ]}
              />
              <dl className="mt-auto grid grid-cols-2 gap-2">
                <div className="rounded-lg bg-green-50 px-3 py-2">
                  <dt className="text-sm text-green-900">{t('employer.submitted')}</dt>
                  <dd className="font-display text-2xl font-bold text-green-900">{d.submittedCount}</dd>
                </div>
                <div className="rounded-lg bg-amber-50 px-3 py-2">
                  <dt className="text-sm text-amber-900">{t('employer.inProgress')}</dt>
                  <dd className="font-display text-2xl font-bold text-amber-900">{d.inProgressCount}</dd>
                </div>
              </dl>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
