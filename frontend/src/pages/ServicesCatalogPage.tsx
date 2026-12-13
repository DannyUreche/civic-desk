import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { fetchRequestTypes } from '../api/caseApi'
import { useAsync } from '../hooks/useAsync'
import { useLocalized } from '../i18n/useLocalized'
import { ServiceAssistant } from '../components/ServiceAssistant'
import { CardsSkeleton } from '../components/Skeleton'

/** Public list of services, generated from request types stored as data. */
export function ServicesCatalogPage() {
  const { t } = useTranslation()
  const { text, money } = useLocalized()
  const { state } = useAsync((signal) => fetchRequestTypes(signal), [])

  return (
    <section className="space-y-6">
      <h1 className="page-title">{t('services.title')}</h1>
      <p className="max-w-2xl">{t('services.intro')}</p>

      {state.status === 'loading' && <CardsSkeleton />}
      {state.status === 'error' && <p role="alert">{t('errors.LOAD_FAILED')}</p>}
      {state.status === 'success' && state.data.length > 0 && <ServiceAssistant services={state.data} />}
      {state.status === 'success' && (
        <ul className="grid gap-4 md:grid-cols-2">
          {state.data.map((type) => (
            <li key={type.code} className="card flex flex-col">
              <h2 className="text-xl font-semibold">{text(type.name)}</h2>
              <p className="mt-2 flex-1">{text(type.description)}</p>
              <dl className="mt-4 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
                <dt className="font-medium">{t('services.deadline')}</dt>
                <dd>{t('services.days', { count: type.slaDays })}</dd>
                <dt className="font-medium">{t('services.fee')}</dt>
                <dd>{type.fee > 0 ? money(type.fee) : t('services.free')}</dd>
                <dt className="font-medium">{t('services.documents')}</dt>
                <dd>{type.requiredDocuments.map((d) => text(d.label)).join(', ') || '—'}</dd>
              </dl>
              <Link to={`/citizen/new/${type.code}`} className="btn-primary mt-4 self-start">
                {t('services.start')}
                <span className="sr-only">: {text(type.name)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
