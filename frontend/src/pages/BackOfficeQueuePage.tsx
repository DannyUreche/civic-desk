import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { fetchQueue } from '../api/backOfficeApi'
import type { QueueScope } from '../api/types'
import { useAccessToken } from '../auth/useAccessToken'
import { useRoles } from '../auth/useRoles'
import { SlaBadge } from '../components/SlaBadge'
import { StatusBadge } from '../components/StatusBadge'
import { useAsync } from '../hooks/useAsync'
import { useLocalized } from '../i18n/useLocalized'

/** Work lists of a clerk or head of department, sorted by legal due date (ADR 0010). */
export function BackOfficeQueuePage() {
  const { t } = useTranslation()
  const { text, date } = useLocalized()
  const token = useAccessToken()
  const { roles } = useRoles()
  const scopes: QueueScope[] = roles.includes('HEAD_OF_DEPARTMENT')
    ? ['APPROVALS', 'UNASSIGNED', 'MINE', 'ALL']
    : ['UNASSIGNED', 'MINE', 'ALL']
  const [scope, setScope] = useState<QueueScope>(scopes[0] ?? 'UNASSIGNED')
  const { state } = useAsync((signal) => fetchQueue(token, scope, 0, signal), [token, scope])

  return (
    <section className="space-y-6">
      <h1 className="text-3xl font-bold">{t('backOffice.title')}</h1>

      <nav aria-label={t('backOffice.lists')}>
        <ul className="flex flex-wrap gap-2">
          {scopes.map((s) => (
            <li key={s}>
              <button
                type="button"
                aria-pressed={scope === s}
                className={scope === s ? 'btn-primary' : 'btn-secondary'}
                onClick={() => setScope(s)}
              >
                {t(`backOffice.scope.${s}`)}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      {state.status === 'loading' && <p role="status">{t('common.loading')}</p>}
      {state.status === 'error' && <p role="alert">{t('errors.LOAD_FAILED')}</p>}
      {state.status === 'success' &&
        (state.data.items.length === 0 ? (
          <p>{t('backOffice.empty')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse bg-white text-left">
              <caption className="sr-only">{t(`backOffice.scope.${scope}`)}</caption>
              <thead>
                <tr className="border-b-2 border-slate-300">
                  <th scope="col" className="p-3">{t('case.registrationNumber')}</th>
                  <th scope="col" className="p-3">{t('case.type')}</th>
                  <th scope="col" className="p-3">{t('backOffice.applicant')}</th>
                  <th scope="col" className="p-3">{t('case.dueDate')}</th>
                  <th scope="col" className="p-3">{t('case.status')}</th>
                  <th scope="col" className="p-3">{t('backOffice.assignee')}</th>
                </tr>
              </thead>
              <tbody>
                {state.data.items.map((item) => (
                  <tr key={item.id} className="border-b border-slate-200">
                    <td className="p-3 font-mono">
                      <Link to={`/back-office/cases/${item.id}`} className="text-blue-900 underline">
                        {item.registrationNumber}
                      </Link>
                    </td>
                    <td className="p-3">{text(item.requestTypeName)}</td>
                    <td className="p-3">{item.applicantName}</td>
                    <td className="p-3">
                      <span className="mr-2">{date(item.slaDueAt)}</span>
                      <SlaBadge state={item.slaState} />
                    </td>
                    <td className="p-3">
                      <StatusBadge status={item.status} />
                    </td>
                    <td className="p-3">{item.assigneeName ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
    </section>
  )
}
