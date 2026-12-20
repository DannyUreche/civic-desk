import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { fetchDashboard, fetchQueue } from '../api/backOfficeApi'
import type { QueueScope } from '../api/types'
import { useAccessToken } from '../auth/useAccessToken'
import { useRoles } from '../auth/useRoles'
import { Avatar } from '../components/Avatar'
import { DailyColumnChart } from '../components/charts/DailyColumnChart'
import { TableSkeleton } from '../components/Skeleton'
import { SlaBadge } from '../components/SlaBadge'
import { StatTile } from '../components/StatTile'
import { StatusBadge } from '../components/StatusBadge'
import { useAsync } from '../hooks/useAsync'
import { useLocalized } from '../i18n/useLocalized'
import { useLiveReload } from '../hooks/useLiveReload'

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
  const { state, reload } = useAsync((signal) => fetchQueue(token, scope, 0, signal), [token, scope])
  useLiveReload(null, reload)

  return (
    <section className="space-y-6">
      <h1 className="page-title">{t('backOffice.title')}</h1>

      <Dashboard token={token} />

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

      {state.status === 'loading' && <TableSkeleton />}
      {state.status === 'error' && <p role="alert">{t('errors.LOAD_FAILED')}</p>}
      {state.status === 'success' &&
        (state.data.items.length === 0 ? (
          <p>{t('backOffice.empty')}</p>
        ) : (
          <div className="overflow-x-auto rounded-surface border border-slate-200 shadow-sm">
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
                      <Link to={`/back-office/cases/${item.id}`} className="text-brand-900 underline">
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
                    <td className="p-3">
                      {item.assigneeName ? (
                        <span className="flex items-center gap-2">
                          <Avatar name={item.assigneeName} size="sm" />
                          {item.assigneeName}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
    </section>
  )
}

const ICONS = {
  unassigned: 'M4 6h16M4 12h16M4 18h10',
  mine: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 20a7 7 0 0 1 14 0',
  overdue: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  approvals: 'M5 5h14v14H5zM9 12l2 2 4-4',
  resolved: 'M5 12l5 5L20 7',
}

/** Figures for the clerk's departments and the submissions of the last 14 days. */
function Dashboard({ token }: { token: string }) {
  const { t, i18n } = useTranslation()
  const { roles } = useRoles()
  const { state, reload } = useAsync((signal) => fetchDashboard(token, signal), [token])
  useLiveReload(null, reload)

  if (state.status === 'error') return null
  if (state.status === 'loading') {
    return (
      <div aria-hidden="true" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="card flex items-center gap-4">
            <div className="skeleton size-11" />
            <div className="flex-1 space-y-2">
              <div className="skeleton h-7 w-12" />
              <div className="skeleton h-3 w-24" />
            </div>
          </div>
        ))}
      </div>
    )
  }
  const stats = state.data
  return (
    <section aria-labelledby="dashboard-title" className="space-y-4">
      <h2 id="dashboard-title" className="section-title">{t('dashboard.title')}</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label={t('dashboard.unassigned')} value={stats.unassigned} icon={ICONS.unassigned} />
        <StatTile label={t('dashboard.mine')} value={stats.mine} icon={ICONS.mine} />
        {roles.includes('HEAD_OF_DEPARTMENT') ? (
          <StatTile label={t('dashboard.approvals')} value={stats.awaitingApproval} icon={ICONS.approvals} />
        ) : (
          <StatTile label={t('dashboard.resolved')} value={stats.resolvedLast7Days} icon={ICONS.resolved} tone="good" />
        )}
        <StatTile label={t('dashboard.overdue')} value={stats.overdue} icon={ICONS.overdue} tone={stats.overdue > 0 ? 'alert' : 'neutral'} />
      </div>
      <div className="card">
        <DailyColumnChart title={t('dashboard.chartTitle')} data={stats.submittedPerDay} locale={i18n.language === 'ro' ? 'ro-RO' : 'en-GB'} />
      </div>
    </section>
  )
}
