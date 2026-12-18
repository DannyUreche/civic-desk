import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DEPARTMENTS } from '../api/appointmentApi'
import {
  AUDIT_ANCHORS,
  fetchAuditAnchors,
  fetchOpenData,
  type MonthlyRequests,
  OPEN_DATA_CSV,
  OPEN_DATA_JSON,
} from '../api/publicApi'
import { LinesSkeleton } from '../components/Skeleton'
import { config } from '../config'
import { useAsync } from '../hooks/useAsync'
import { useLocalized } from '../i18n/useLocalized'

const ANCHORS_SHOWN = 14

interface MonthTotals {
  month: string
  submitted: number
  approved: number
  rejected: number
  open: number
  /** Weighted by resolved requests; null when nothing was resolved. */
  onTimePercent: number | null
}

/** Sums the services of each month; the on-time share is weighted by the requests resolved in each group. */
function byMonth(rows: MonthlyRequests[]): MonthTotals[] {
  const months = new Map<string, MonthTotals & { resolved: number; onTime: number }>()
  for (const row of rows) {
    const m = months.get(row.month) ?? {
      month: row.month,
      submitted: 0,
      approved: 0,
      rejected: 0,
      open: 0,
      onTimePercent: null,
      resolved: 0,
      onTime: 0,
    }
    const resolved = row.submitted - row.open
    m.submitted += row.submitted
    m.approved += row.approved
    m.rejected += row.rejected
    m.open += row.open
    m.resolved += resolved
    m.onTime += row.onTimePercent === null ? 0 : (row.onTimePercent * resolved) / 100
    months.set(row.month, m)
  }
  return [...months.values()]
    .map(({ resolved, onTime, ...m }) => ({ ...m, onTimePercent: resolved > 0 ? Math.round((onTime * 100) / resolved) : null }))
    .sort((a, b) => b.month.localeCompare(a.month))
}

/** Open data on requests and the daily anchors of the audit chain (ADR 0031). Public. */
export function TransparencyPage() {
  const { t } = useTranslation()
  const { language, date } = useLocalized()
  const locale = language === 'en' ? 'en-GB' : 'ro-RO'
  const [department, setDepartment] = useState<string>('')
  const data = useAsync((signal) => fetchOpenData(signal), [])
  const anchors = useAsync((signal) => fetchAuditAnchors(signal), [])

  const monthName = (month: string) =>
    new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T12:00:00Z`))

  return (
    <section className="space-y-8">
      <div className="space-y-3">
        <p className="eyebrow">{t('transparency.eyebrow')}</p>
        <h1 className="page-title">{t('transparency.title')}</h1>
        <p className="max-w-3xl">{t('transparency.intro')}</p>
      </div>

      <div className="card space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="section-title">{t('transparency.requests')}</h2>
          <div>
            <label htmlFor="transparency-department" className="mb-1 block font-medium">
              {t('appointments.department')}
            </label>
            <select
              id="transparency-department"
              className="input w-auto"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
            >
              <option value="">{t('transparency.allDepartments')}</option>
              {DEPARTMENTS.map((d) => (
                <option key={d} value={d}>
                  {t(`appointments.departments.${d}`)}
                </option>
              ))}
            </select>
          </div>
        </div>
        {data.state.status === 'loading' && <LinesSkeleton />}
        {data.state.status === 'error' && <p role="alert">{t('errors.LOAD_FAILED')}</p>}
        {data.state.status === 'success' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <caption className="sr-only">{t('transparency.requests')}</caption>
              <thead>
                <tr className="border-b border-slate-200">
                  <th scope="col" className="py-2 pr-4">{t('transparency.month')}</th>
                  <th scope="col" className="py-2 pr-4 text-right">{t('transparency.submitted')}</th>
                  <th scope="col" className="py-2 pr-4 text-right">{t('transparency.approved')}</th>
                  <th scope="col" className="py-2 pr-4 text-right">{t('transparency.rejected')}</th>
                  <th scope="col" className="py-2 pr-4 text-right">{t('transparency.open')}</th>
                  <th scope="col" className="py-2 text-right">{t('transparency.onTime')}</th>
                </tr>
              </thead>
              <tbody>
                {byMonth(data.state.data.filter((r) => !department || r.department === department)).map((m) => (
                  <tr key={m.month} className="border-b border-slate-100">
                    <th scope="row" className="py-2 pr-4 font-medium capitalize">{monthName(m.month)}</th>
                    <td className="py-2 pr-4 text-right tabular-nums">{m.submitted}</td>
                    <td className="py-2 pr-4 text-right tabular-nums">{m.approved}</td>
                    <td className="py-2 pr-4 text-right tabular-nums">{m.rejected}</td>
                    <td className="py-2 pr-4 text-right tabular-nums">{m.open}</td>
                    <td className="py-2 text-right tabular-nums">{m.onTimePercent === null ? '—' : `${m.onTimePercent}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="flex flex-wrap gap-4">
          <a className="btn-secondary" href={`${config.caseApiUrl}${OPEN_DATA_CSV}`}>
            {t('transparency.downloadCsv')}
          </a>
          <a className="btn-secondary" href={`${config.caseApiUrl}${OPEN_DATA_JSON}`}>
            {t('transparency.downloadJson')}
          </a>
        </p>
        <p className="text-sm text-slate-600">{t('transparency.licence')}</p>
      </div>

      <div className="card space-y-4">
        <h2 className="section-title">{t('transparency.anchors')}</h2>
        <p className="max-w-3xl">{t('transparency.anchorsIntro')}</p>
        {anchors.state.status === 'loading' && <LinesSkeleton />}
        {anchors.state.status === 'error' && <p role="alert">{t('errors.LOAD_FAILED')}</p>}
        {anchors.state.status === 'success' &&
          (anchors.state.data.length === 0 ? (
            <p>{t('transparency.noAnchors')}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <caption className="sr-only">{t('transparency.anchors')}</caption>
                <thead>
                  <tr className="border-b border-slate-200">
                    <th scope="col" className="py-2 pr-4">{t('transparency.day')}</th>
                    <th scope="col" className="py-2 pr-4 text-right">{t('transparency.entries')}</th>
                    <th scope="col" className="py-2">{t('transparency.hash')}</th>
                  </tr>
                </thead>
                <tbody>
                  {anchors.state.data.slice(0, ANCHORS_SHOWN).map((a) => (
                    <tr key={a.day} className="border-b border-slate-100 align-top">
                      <th scope="row" className="py-2 pr-4 font-medium whitespace-nowrap">{date(`${a.day}T12:00:00Z`)}</th>
                      <td className="py-2 pr-4 text-right tabular-nums">{a.entries}</td>
                      <td className="py-2 font-mono text-xs break-all">{a.lastHash}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        <p>
          <a className="btn-secondary" href={`${config.caseApiUrl}${AUDIT_ANCHORS}`}>
            {t('transparency.downloadAnchors')}
          </a>
        </p>
      </div>
    </section>
  )
}
