import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { fetchMyCases } from '../api/caseApi'
import { useAccessToken } from '../auth/useAccessToken'
import { StatusBadge } from '../components/StatusBadge'
import { useAsync } from '../hooks/useAsync'
import { useLocalized } from '../i18n/useLocalized'

export function MyRequestsPage() {
  const { t } = useTranslation()
  const { text, date } = useLocalized()
  const token = useAccessToken()
  const { state } = useAsync((signal) => fetchMyCases(token, 0, signal), [token])

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-bold">{t('citizen.title')}</h1>
        <Link to="/services" className="btn-primary">
          {t('citizen.newRequest')}
        </Link>
      </div>

      {state.status === 'loading' && <p role="status">{t('common.loading')}</p>}
      {state.status === 'error' && <p role="alert">{t('errors.LOAD_FAILED')}</p>}
      {state.status === 'success' && state.data.items.length === 0 && <p>{t('citizen.empty')}</p>}
      {state.status === 'success' && state.data.items.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse bg-white text-left">
            <caption className="sr-only">{t('citizen.title')}</caption>
            <thead>
              <tr className="border-b-2 border-slate-300">
                <th scope="col" className="p-3">{t('case.registrationNumber')}</th>
                <th scope="col" className="p-3">{t('case.type')}</th>
                <th scope="col" className="p-3">{t('case.status')}</th>
                <th scope="col" className="p-3">{t('case.submittedAt')}</th>
                <th scope="col" className="p-3">{t('case.dueDate')}</th>
              </tr>
            </thead>
            <tbody>
              {state.data.items.map((c) => (
                <tr key={c.id} className="border-b border-slate-200">
                  <td className="p-3">
                    <Link
                      className="font-mono text-blue-900 underline"
                      to={c.status === 'DRAFT' ? `/citizen/new/${c.requestTypeCode}?case=${c.id}` : `/citizen/cases/${c.id}`}
                    >
                      {c.registrationNumber ?? t('citizen.continueDraft')}
                    </Link>
                  </td>
                  <td className="p-3">{text(c.requestTypeName)}</td>
                  <td className="p-3">
                    <StatusBadge status={c.status} />
                  </td>
                  <td className="p-3">{c.submittedAt ? date(c.submittedAt) : '—'}</td>
                  <td className="p-3">{c.slaDueAt ? date(c.slaDueAt) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
