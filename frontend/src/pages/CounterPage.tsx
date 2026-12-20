import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { fetchCounterDay } from '../api/appointmentApi'
import { cityToday, formatTime } from '../appointments/time'
import { useAccessToken } from '../auth/useAccessToken'
import { LinesSkeleton } from '../components/Skeleton'
import { useAsync } from '../hooks/useAsync'
import { useLocalized } from '../i18n/useLocalized'

/** The day at the counters of the clerk's departments (ADR 0029). */
export function CounterPage() {
  const { t } = useTranslation()
  const { language } = useLocalized()
  const locale = language === 'en' ? 'en-GB' : 'ro-RO'
  const token = useAccessToken()
  const [day, setDay] = useState(cityToday())
  const { state } = useAsync((signal) => fetchCounterDay(token, day, signal), [token, day])

  return (
    <section className="space-y-6">
      <h1 className="page-title">{t('counter.title')}</h1>
      <p className="max-w-3xl">{t('counter.intro')}</p>
      <div>
        <label htmlFor="counter-day" className="mb-1 block font-medium">
          {t('counter.day')}
        </label>
        <input id="counter-day" type="date" className="input w-auto" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} />
      </div>

      <div className="card overflow-x-auto">
        {state.status === 'loading' && <LinesSkeleton />}
        {state.status === 'error' && <p role="alert">{t('errors.LOAD_FAILED')}</p>}
        {state.status === 'success' &&
          (state.data.length === 0 ? (
            <p>{t('counter.none')}</p>
          ) : (
            <table className="w-full text-left">
              <caption className="sr-only">{t('counter.title')}</caption>
              <thead>
                <tr className="border-b border-slate-200">
                  <th scope="col" className="py-2 pr-4">{t('counter.time')}</th>
                  <th scope="col" className="py-2 pr-4">{t('counter.desk')}</th>
                  <th scope="col" className="py-2 pr-4">{t('counter.citizen')}</th>
                  <th scope="col" className="py-2 pr-4">{t('counter.topic')}</th>
                  <th scope="col" className="py-2">{t('counter.reference')}</th>
                </tr>
              </thead>
              <tbody>
                {state.data.map((a) => (
                  <tr key={a.id} className="border-b border-slate-100 align-top">
                    <td className="py-2 pr-4 font-semibold">{formatTime(a.startsAt, locale)}</td>
                    <td className="py-2 pr-4">
                      <span className="block">{t(`appointments.departments.${a.department}`)}</span>
                      <span className="block text-sm text-slate-700">{t('appointments.desk', { desk: a.desk })}</span>
                    </td>
                    <td className="py-2 pr-4">{a.citizenName}</td>
                    <td className="py-2 pr-4">
                      {a.topic ?? '—'}
                      {a.caseId && a.registrationNumber && (
                        <>
                          {' '}
                          <Link to={`/back-office/cases/${a.caseId}`} className="font-mono text-brand-900 underline">
                            {a.registrationNumber}
                          </Link>
                        </>
                      )}
                    </td>
                    <td className="py-2 font-mono">{a.reference}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ))}
      </div>
    </section>
  )
}
