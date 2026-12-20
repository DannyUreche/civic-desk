import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { fetchIssueContext } from '../api/issueApi'
import { useAccessToken } from '../auth/useAccessToken'
import { useAsync } from '../hooks/useAsync'
import { StatusBadge } from './StatusBadge'
import { MetaList } from './MetaList'

/**
 * Beside an issue report in the back office (ADR 0024): how many citizens support it, and the open reports of the
 * same category within 30 m that are probably the same problem. A duplicate is closed by rejecting it with a
 * reason that names the report kept.
 */
export function SimilarIssuesPanel({ caseId }: { caseId: string }) {
  const { t } = useTranslation()
  const token = useAccessToken()
  const { state } = useAsync((signal) => fetchIssueContext(token, caseId, signal), [token, caseId])

  if (state.status !== 'success') return null
  const { supporters, nearby } = state.data

  return (
    <div className="card space-y-3">
      <h2 className="text-lg font-semibold">{t('similar.title')}</h2>
      <p>{t('similar.supporters', { count: supporters })}</p>
      {nearby.length === 0 ? (
        <p className="text-slate-600">{t('similar.none')}</p>
      ) : (
        <>
          <p>{t('similar.intro')}</p>
          <ul className="space-y-2">
            {nearby.map((issue) => (
              <li key={issue.id} className="flex flex-wrap items-center gap-3">
                <Link to={`/back-office/cases/${issue.id}`} className="font-medium underline">
                  {issue.registrationNumber}
                </Link>
                <StatusBadge status={issue.status} />
                <MetaList
                  className="text-sm text-slate-600"
                  items={[
                    t('nearby.distance', { meters: issue.distanceMeters }),
                    t('nearby.supporters', { count: issue.supporters }),
                  ]}
                />
              </li>
            ))}
          </ul>
          <p className="text-sm text-slate-600">{t('similar.howToClose')}</p>
        </>
      )}
    </div>
  )
}
