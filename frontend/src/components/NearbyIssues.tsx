import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { fetchNearbyIssues, type NearbyIssue, supportIssue } from '../api/issueApi'
import type { GeoPoint } from '../api/types'
import { useAccessToken } from '../auth/useAccessToken'
import { useLocalized } from '../i18n/useLocalized'
import { MetaList } from './MetaList'

/** Waits for the citizen to stop moving the pin before asking the server. */
const DEBOUNCE_MS = 400

/**
 * While a citizen fills in an issue report: open reports of the same category within 30 m (ADR 0024). Supporting
 * one tells the city hall that more people care, instead of filing a duplicate that a clerk would have to match.
 */
export function NearbyIssues({ location, category }: { location: GeoPoint | null; category: string | null }) {
  const { t } = useTranslation()
  const { date } = useLocalized()
  const token = useAccessToken()
  const [found, setFound] = useState<{ key: string; issues: NearbyIssue[] }>({ key: '', issues: [] })
  const [supported, setSupported] = useState<{ id: string; supporters: number } | null>(null)
  const [failed, setFailed] = useState(false)

  // Results are kept with the query they answer, so a moved pin never shows the old place's reports.
  const key = location && category ? `${location.lat},${location.lng},${category}` : ''
  const issues = key !== '' && found.key === key ? found.issues : []

  useEffect(() => {
    if (!location || !category) return
    const queried = `${location.lat},${location.lng},${category}`
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      fetchNearbyIssues(token, location, category, controller.signal)
        .then((result) => setFound({ key: queried, issues: result }))
        // Only a hint: the report can be filed without it.
        .catch(() => undefined)
    }, DEBOUNCE_MS)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [token, location, category])

  const support = async (id: string) => {
    setFailed(false)
    try {
      const result = await supportIssue(token, id)
      setSupported({ id, supporters: result.supporters })
    } catch {
      setFailed(true)
    }
  }

  if (supported) {
    return (
      <div role="status" className="card space-y-3 border-green-600">
        <h2 className="section-title">{t('nearby.thanksTitle')}</h2>
        <p>{t('nearby.thanks', { count: supported.supporters })}</p>
        <div className="flex flex-wrap gap-3">
          <Link to="/issues" className="btn-secondary">
            {t('nearby.seeMap')}
          </Link>
          <Link to="/citizen" className="btn-secondary">
            {t('nav.citizen')}
          </Link>
        </div>
      </div>
    )
  }

  if (issues.length === 0) return null

  return (
    <section className="card space-y-3 border-accent-400" aria-labelledby="nearby-title">
      <h2 id="nearby-title" className="section-title">
        {t('nearby.title', { count: issues.length })}
      </h2>
      <p>{t('nearby.intro')}</p>
      <ul className="space-y-3">
        {issues.map((issue) => (
          <li key={issue.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3">
            <div className="space-y-1">
              <p className="font-medium">
                {t(`issueMap.category.${issue.category}`, { defaultValue: t('issueMap.category.OTHER') })}
              </p>
              <MetaList
                className="text-sm text-slate-600"
                items={[
                  t('nearby.distance', { meters: issue.distanceMeters }),
                  t('nearby.reportedOn', { date: date(issue.reportedOn) }),
                  t('nearby.supporters', { count: issue.supporters }),
                ]}
              />
            </div>
            {issue.mine ? (
              <span className="text-sm">{t('nearby.mine')}</span>
            ) : issue.supportedByMe ? (
              <span className="text-sm">{t('nearby.alreadySupported')}</span>
            ) : (
              <button type="button" className="btn-primary" onClick={() => void support(issue.id)}>
                {t('nearby.support')}
              </button>
            )}
          </li>
        ))}
      </ul>
      <p className="text-sm text-slate-600">{t('nearby.different')}</p>
      {failed && (
        <p role="alert" className="text-red-800">
          {t('errors.GENERIC')}
        </p>
      )}
    </section>
  )
}
