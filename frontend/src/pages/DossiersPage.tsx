import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { fetchPublicDossiers } from '../api/dossierApi'
import { useAsync } from '../hooks/useAsync'
import { useLocalized } from '../i18n/useLocalized'
import { CardsSkeleton } from '../components/Skeleton'

/** Public list of open dossiers, e.g. employers' hiring files (ADR 0018). */
export function DossiersPage() {
  const { t } = useTranslation()
  const { date } = useLocalized()
  const { state } = useAsync((signal) => fetchPublicDossiers(signal), [])

  return (
    <section className="space-y-8">
      <div className="max-w-3xl space-y-3">
        <p className="eyebrow">{t('dossiers.eyebrow')}</p>
        <h1 className="page-title">{t('dossiers.title')}</h1>
        <p className="text-lg text-slate-700">{t('dossiers.intro')}</p>
      </div>

      <ol className="grid gap-4 md:grid-cols-2" aria-label={t('dossiers.listLabel')}>
        <HowItWorks step={1} title={t('dossiers.how.1.title')} text={t('dossiers.how.1.text')} />
        <HowItWorks step={2} title={t('dossiers.how.2.title')} text={t('dossiers.how.2.text')} />
      </ol>

      {state.status === 'loading' && <CardsSkeleton />}
      {state.status === 'error' && <p role="alert">{t('errors.LOAD_FAILED')}</p>}
      {state.status === 'success' && state.data.length === 0 && <p className="card">{t('dossiers.empty')}</p>}
      {state.status === 'success' && state.data.length > 0 && (
        <ul className="grid gap-4 md:grid-cols-2">
          {state.data.map((dossier) => (
            <li key={dossier.code} className="card card-hover relative flex flex-col gap-3">
              <p className="text-sm font-semibold text-slate-700">{dossier.organization}</p>
              <h2 className="font-display text-xl font-semibold text-brand-900">
                <Link to={`/dossiers/${dossier.code}`} className="after:absolute after:inset-0 focus-visible:outline-none">
                  {dossier.title}
                </Link>
              </h2>
              {dossier.description && <p className="line-clamp-2 text-slate-700">{dossier.description}</p>}
              <p className="mt-auto flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-700">
                <span>{t('dossiers.documentCount', { count: dossier.requirements.length })}</span>
                {dossier.deadline && <span>{t('dossiers.deadline', { date: date(dossier.deadline) })}</span>}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function HowItWorks({ step, title, text }: { step: number; title: string; text: string }) {
  return (
    <li className="navy-panel flex gap-4 rounded-surface bg-brand-900 p-5 text-white">
      <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-control bg-accent-400 font-display text-lg font-bold text-brand-900">
        {step}
      </span>
      <div>
        <h2 className="font-display text-lg font-semibold">{title}</h2>
        <p className="text-brand-100">{text}</p>
      </div>
    </li>
  )
}
