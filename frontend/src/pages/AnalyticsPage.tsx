import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { ANALYTICS_PERIODS, type AnalyticsPeriod, fetchProcessReport, type PhaseStats } from '../api/analyticsApi'
import { useAccessToken } from '../auth/useAccessToken'
import { PageSkeleton } from '../components/Skeleton'
import { MetaList } from '../components/MetaList'
import { useAsync } from '../hooks/useAsync'

/** The slowest phase by median, if any takes an hour or more: the one a head should look at first. */
function bottleneck(phases: PhaseStats[]): PhaseStats | null {
  return phases.reduce<PhaseStats | null>(
    (slowest, p) => (p.medianHours !== null && p.medianHours >= 1 && (slowest?.medianHours ?? 0) < p.medianHours ? p : slowest),
    null,
  )
}

/** Where requests spend their time (ADR 0032), for heads of department. */
export function AnalyticsPage() {
  const { t } = useTranslation()
  const token = useAccessToken()
  const [days, setDays] = useState<AnalyticsPeriod>(90)
  const { state } = useAsync((signal) => fetchProcessReport(token, days, signal), [token, days])

  const duration = (hours: number | null) =>
    hours === null
      ? '—'
      : hours < 1
        ? t('analytics.underHour')
        : hours < 48
        ? t('analytics.hours', { value: Math.round(hours) })
        : t('analytics.days', { count: Math.round(hours / 24) })

  return (
    <section className="space-y-6">
      <div className="space-y-2">
        <h1 className="page-title">{t('analytics.title')}</h1>
        <p className="max-w-3xl">{t('analytics.intro')}</p>
      </div>
      <fieldset>
        <legend className="mb-2 font-medium">{t('analytics.period')}</legend>
        <div className="flex flex-wrap gap-2">
          {ANALYTICS_PERIODS.map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={days === p}
              className={days === p ? 'btn-primary' : 'btn-secondary'}
              onClick={() => setDays(p)}
            >
              {t('analytics.lastDays', { count: p })}
            </button>
          ))}
        </div>
      </fieldset>

      {state.status === 'loading' && <PageSkeleton />}
      {state.status === 'error' && <p role="alert">{t('errors.LOAD_FAILED')}</p>}
      {state.status === 'success' &&
        (() => {
          const report = state.data
          const slowest = bottleneck(report.phases)
          const scale = Math.max(...report.phases.map((p) => p.medianHours ?? 0), 1)
          return (
            <>
              <dl className="grid gap-4 sm:grid-cols-3">
                {[
                  [t('analytics.submitted'), String(report.submitted)],
                  [t('analytics.decided'), String(report.decided)],
                  [
                    t('analytics.medianToDecision'),
                    report.medianDaysToDecision === null
                      ? '—'
                      : report.medianDaysToDecision < 1
                        ? t('analytics.underDay')
                        : t('analytics.daysShort', { value: report.medianDaysToDecision }),
                  ],
                ].map(([label, value]) => (
                  <div key={label} className="card">
                    <dt className="text-sm text-slate-700">{label}</dt>
                    <dd className="font-display text-3xl font-bold text-brand-900 tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>

              <div className="card space-y-4">
                <h2 className="section-title">{t('analytics.phases')}</h2>
                {slowest && (
                  <p className="font-medium">
                    {t('analytics.bottleneck', { phase: t(`analytics.phase.${slowest.phase}`), time: duration(slowest.medianHours) })}
                  </p>
                )}
                {report.phases.length === 0 ? (
                  <p>{t('analytics.empty')}</p>
                ) : (
                  <ul className="space-y-3" aria-label={t('analytics.phases')}>
                    {report.phases.map((p) => (
                      <li key={p.phase} className="grid items-center gap-x-4 gap-y-1 sm:grid-cols-[17rem_1fr_6rem]">
                        <span className="font-medium">
                          {t(`analytics.phase.${p.phase}`)}
                          {slowest?.phase === p.phase && (
                            <span className="ml-2 rounded whitespace-nowrap bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900">
                              {t('analytics.slowest')}
                            </span>
                          )}
                        </span>
                        <span className="h-3 rounded-full bg-slate-100" aria-hidden="true">
                          <span
                            className="block h-3 rounded-full bg-[var(--color-chart-1)]"
                            style={{ width: `${Math.max(2, ((p.medianHours ?? 0) / scale) * 100)}%` }}
                          />
                        </span>
                        <span className="tabular-nums sm:text-right">{duration(p.medianHours)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <caption className="sr-only">{t('analytics.phases')}</caption>
                    <thead>
                      <tr className="border-b border-slate-200">
                        <th scope="col" className="py-2 pr-4">{t('analytics.phaseColumn')}</th>
                        <th scope="col" className="py-2 pr-4 text-right">{t('analytics.median')}</th>
                        <th scope="col" className="py-2 pr-4 text-right">{t('analytics.p90')}</th>
                        <th scope="col" className="py-2 pr-4 text-right">{t('analytics.finished')}</th>
                        <th scope="col" className="py-2 pr-4 text-right">{t('analytics.current')}</th>
                        <th scope="col" className="py-2 text-right">{t('analytics.oldest')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.phases.map((p) => (
                        <tr key={p.phase} className="border-b border-slate-100">
                          <th scope="row" className="py-2 pr-4 font-medium">{t(`analytics.phase.${p.phase}`)}</th>
                          <td className="py-2 pr-4 text-right tabular-nums">{duration(p.medianHours)}</td>
                          <td className="py-2 pr-4 text-right tabular-nums">{duration(p.p90Hours)}</td>
                          <td className="py-2 pr-4 text-right tabular-nums">{p.finished}</td>
                          <td className="py-2 pr-4 text-right tabular-nums">{p.current}</td>
                          <td className="py-2 text-right tabular-nums">{duration(p.oldestCurrentHours)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="grid gap-6 lg:grid-cols-2">
                <div className="card space-y-3">
                  <h2 className="section-title">{t('analytics.stuck')}</h2>
                  {report.stuck.length === 0 ? (
                    <p>{t('analytics.nothingStuck')}</p>
                  ) : (
                    <ul className="space-y-2">
                      {report.stuck.map((s) => (
                        <li key={s.caseId} className="border-t border-slate-200 pt-2">
                          <MetaList
                            items={[
                              <Link key="case" to={`/back-office/cases/${s.caseId}`} className="font-mono text-brand-900 underline">
                                {s.registrationNumber}
                              </Link>,
                              t(`analytics.phase.${s.phase}`),
                              duration(s.hours),
                              s.assigneeName && <span className="text-slate-600">{s.assigneeName}</span>,
                            ]}
                          />
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="card space-y-3">
                  <h2 className="section-title">{t('analytics.byType')}</h2>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <caption className="sr-only">{t('analytics.byType')}</caption>
                      <thead>
                        <tr className="border-b border-slate-200">
                          <th scope="col" className="py-2 pr-4">{t('analytics.type')}</th>
                          <th scope="col" className="py-2 pr-4 text-right">{t('analytics.submitted')}</th>
                          <th scope="col" className="py-2 pr-4 text-right">{t('analytics.medianDays')}</th>
                          <th scope="col" className="py-2 text-right">{t('transparency.onTime')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {report.types.map((ty) => (
                          <tr key={ty.requestType} className="border-b border-slate-100">
                            <th scope="row" className="py-2 pr-4 font-mono text-xs font-medium">{ty.requestType}</th>
                            <td className="py-2 pr-4 text-right tabular-nums">{ty.submitted}</td>
                            <td className="py-2 pr-4 text-right tabular-nums">{ty.medianDays === null ? '—' : ty.medianDays < 1 ? t('analytics.underDay') : ty.medianDays}</td>
                            <td className="py-2 text-right tabular-nums">
                              {ty.onTimePercent === null ? '—' : `${Math.round(ty.onTimePercent)}%`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </>
          )
        })()}
    </section>
  )
}
