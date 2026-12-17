import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { fetchIssueMap, type IssuePin } from '../api/publicApi'
import { IssueMap } from '../components/IssueMap'
import { LinesSkeleton } from '../components/Skeleton'
import { useLocalized } from '../i18n/useLocalized'

const CATEGORIES = ['POTHOLE', 'LIGHTING', 'GARBAGE', 'GREEN', 'OTHER'] as const

type StateFilter = 'ALL' | 'OPEN' | 'RESOLVED'

/** Public: issues citizens reported in the last year, on a map and in a table. */
export function IssueMapPage() {
  const { t } = useTranslation()
  const { date } = useLocalized()
  const [pins, setPins] = useState<IssuePin[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [category, setCategory] = useState('ALL')
  const [state, setState] = useState<StateFilter>('ALL')

  useEffect(() => {
    const controller = new AbortController()
    fetchIssueMap(controller.signal)
      .then(setPins)
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => controller.abort()
  }, [])

  const shown = useMemo(
    () =>
      (pins ?? []).filter(
        (pin) =>
          (category === 'ALL' || pin.category === category) &&
          (state === 'ALL' || pin.resolved === (state === 'RESOLVED')),
      ),
    [pins, category, state],
  )
  const openCount = shown.filter((pin) => !pin.resolved).length
  const categoryName = (code: string) =>
    t(`issueMap.category.${code}`, { defaultValue: t('issueMap.category.OTHER') })

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <h1 className="page-title">{t('issueMap.title')}</h1>
          <p className="max-w-2xl">{t('issueMap.intro')}</p>
        </div>
        <Link to="/citizen/new/PUBLIC_ISSUE_REPORT" className="btn-primary">
          {t('issueMap.report')}
        </Link>
      </div>

      <div className="flex flex-wrap items-end gap-4">
        <div>
          <label htmlFor="issue-category" className="block text-sm font-medium">
            {t('issueMap.categoryFilter')}
          </label>
          <select id="issue-category" className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="ALL">{t('issueMap.all')}</option>
            {CATEGORIES.map((code) => (
              <option key={code} value={code}>
                {categoryName(code)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="issue-state" className="block text-sm font-medium">
            {t('issueMap.stateFilter')}
          </label>
          <select
            id="issue-state"
            className="input"
            value={state}
            onChange={(e) => setState(e.target.value as StateFilter)}
          >
            <option value="ALL">{t('issueMap.all')}</option>
            <option value="OPEN">{t('issueMap.open')}</option>
            <option value="RESOLVED">{t('issueMap.resolved')}</option>
          </select>
        </div>
        {pins && (
          <p className="text-sm text-slate-600" aria-live="polite">
            {t('issueMap.count', { count: shown.length, open: openCount })}
          </p>
        )}
      </div>

      {failed && (
        <p role="alert" className="text-red-700">
          {t('issueMap.failed')}
        </p>
      )}
      {!pins && !failed && <LinesSkeleton lines={4} />}
      {pins && (
        <>
          <IssueMap pins={shown} label={t('issueMap.mapLabel')} />
          <ul className="flex flex-wrap gap-6 text-sm" aria-label={t('issueMap.legend')}>
            <li className="flex items-center gap-2">
              <span className="issue-legend issue-legend-open" aria-hidden="true" />
              {t('issueMap.open')}
            </li>
            <li className="flex items-center gap-2">
              <span className="issue-legend issue-legend-resolved" aria-hidden="true" />
              {t('issueMap.resolved')}
            </li>
          </ul>

          <details className="card">
            <summary className="cursor-pointer font-medium">{t('issueMap.table')}</summary>
            {shown.length === 0 ? (
              <p className="mt-3">{t('issueMap.empty')}</p>
            ) : (
              <table className="mt-3 w-full text-left text-sm">
                <thead>
                  <tr>
                    <th scope="col">{t('issueMap.categoryFilter')}</th>
                    <th scope="col">{t('issueMap.stateFilter')}</th>
                    <th scope="col">{t('issueMap.reportedOn')}</th>
                    <th scope="col">{t('issueMap.reportsColumn')}</th>
                    <th scope="col">{t('issueMap.coordinates')}</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((pin, index) => (
                    <tr key={`${pin.lat},${pin.lng},${index}`} className="border-t border-slate-200">
                      <td>{categoryName(pin.category)}</td>
                      <td>{t(pin.resolved ? 'issueMap.resolved' : 'issueMap.open')}</td>
                      <td>{date(pin.reportedOn)}</td>
                      <td className="tabular-nums">{pin.reports}</td>
                      <td className="tabular-nums">
                        {pin.lat}, {pin.lng}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </details>
        </>
      )}
    </section>
  )
}
