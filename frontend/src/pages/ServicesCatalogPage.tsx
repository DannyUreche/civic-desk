import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { fetchRequestTypes } from '../api/caseApi'
import { useAsync } from '../hooks/useAsync'
import { useLocalized } from '../i18n/useLocalized'
import { ServiceAssistant } from '../components/ServiceAssistant'
import { RowsSkeleton } from '../components/Skeleton'

/** Public list of services, generated from request types stored as data. */
export function ServicesCatalogPage() {
  const { t } = useTranslation()
  const { text, money } = useLocalized()
  const { state } = useAsync((signal) => fetchRequestTypes(signal), [])

  return (
    <section className="space-y-6">
      <h1 className="page-title">{t('services.title')}</h1>
      <p className="max-w-2xl">{t('services.intro')}</p>

      {state.status === 'loading' && <RowsSkeleton />}
      {state.status === 'error' && <p role="alert">{t('errors.LOAD_FAILED')}</p>}
      {state.status === 'success' && state.data.length > 0 && <ServiceAssistant services={state.data} />}
      {state.status === 'success' && (
        // A directory, not a grid of cards: one row per service, its terms beside it so they compare down the page.
        <ul className="divide-y divide-slate-300 border-y border-slate-300">
          {state.data.map((type) => (
            <li key={type.code} className="grid gap-x-10 gap-y-4 py-6 lg:grid-cols-[1fr_22rem]">
              <div className="space-y-2">
                <h2 className="font-display text-2xl font-semibold text-brand-900">{text(type.name)}</h2>
                <p className="max-w-[65ch] text-slate-800">{text(type.description)}</p>
                <Link to={`/citizen/new/${type.code}`} className="btn-primary mt-2">
                  {t('services.start')}
                  <span className="sr-only">: {text(type.name)}</span>
                </Link>
              </div>
              <dl className="grid grid-cols-[max-content_1fr] content-start gap-x-4 gap-y-1 text-sm">
                <dt className="text-slate-700">{t('services.deadline')}</dt>
                <dd className="font-semibold">{t('services.days', { count: type.slaDays })}</dd>
                <dt className="text-slate-700">{t('services.fee')}</dt>
                <dd className="font-semibold">{type.fee > 0 ? money(type.fee) : t('services.free')}</dd>
                <dt className="text-slate-700">{t('services.documents')}</dt>
                <dd className="font-semibold">{type.requiredDocuments.map((d) => text(d.label)).join(', ') || '—'}</dd>
              </dl>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
