import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import {
  type Appointment,
  bookAppointment,
  cancelAppointment,
  DEPARTMENTS,
  type Department,
  fetchMyAppointments,
  fetchOpenDays,
  fetchSlots,
} from '../api/appointmentApi'
import { fetchMyCases } from '../api/caseApi'
import { ApiError } from '../api/http'
import { formatDateTime, formatDay, formatTime } from '../appointments/time'
import { useAccessToken } from '../auth/useAccessToken'
import { LinesSkeleton } from '../components/Skeleton'
import { MetaList } from '../components/MetaList'
import { useAsync } from '../hooks/useAsync'
import { useLocalized } from '../i18n/useLocalized'

const DAYS_SHOWN = 10

function isDepartment(value: string | null): value is Department {
  return DEPARTMENTS.some((d) => d === value)
}

/** Book a visit at a department's counter (ADR 0029); the server guarantees nobody else gets the same desk. */
export function AppointmentsPage() {
  const { t } = useTranslation()
  const { language, text } = useLocalized()
  const locale = language === 'en' ? 'en-GB' : 'ro-RO'
  const token = useAccessToken()
  const [params] = useSearchParams()

  const [department, setDepartment] = useState<Department>(() => {
    const fromLink = params.get('department')
    return isDepartment(fromLink) ? fromLink : 'TAX'
  })
  const openDays = useAsync((signal) => fetchOpenDays(signal), [])
  const days = openDays.state.status === 'success' ? openDays.state.data.slice(0, DAYS_SHOWN) : []
  const [chosenDay, setDay] = useState<string | null>(null)
  const day = chosenDay ?? days[0] ?? null
  const [startsAt, setStartsAt] = useState<string | null>(null)
  const [caseId, setCaseId] = useState(params.get('case') ?? '')
  const [topic, setTopic] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [booked, setBooked] = useState<Appointment | null>(null)

  const slots = useAsync(
    (signal) => (day === null ? Promise.resolve([]) : fetchSlots(department, day, signal)),
    [department, day],
  )
  const mine = useAsync((signal) => fetchMyAppointments(token, signal), [token])
  const cases = useAsync(
    async (signal) => (await fetchMyCases(token, 0, signal)).items.filter((c) => c.registrationNumber !== null),
    [token],
  )

  const errorText = (e: unknown) => {
    if (e instanceof ApiError && e.errors.length > 0) {
      return t(`errors.${e.errors[0]?.code ?? 'GENERIC'}`, { defaultValue: t('errors.GENERIC') })
    }
    const code = e instanceof ApiError ? e.code : undefined
    return t(`errors.${code ?? 'GENERIC'}`, { defaultValue: t('errors.GENERIC') })
  }

  const book = async () => {
    if (!startsAt) return
    setBusy(true)
    setError(null)
    try {
      const appointment = await bookAppointment(token, {
        department,
        startsAt,
        caseId: caseId || null,
        topic: topic.trim() || null,
      })
      setBooked(appointment)
      setStartsAt(null)
      setTopic('')
      mine.reload()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
      slots.reload()
    }
  }

  const cancel = async (id: string) => {
    setError(null)
    try {
      await cancelAppointment(token, id)
      if (booked?.id === id) setBooked(null)
      mine.reload()
      slots.reload()
    } catch (e) {
      setError(errorText(e))
    }
  }

  const upcoming = mine.state.status === 'success' ? mine.state.data.filter((a) => a.status === 'BOOKED') : []

  return (
    <section className="space-y-6">
      <h1 className="page-title">{t('appointments.title')}</h1>
      <p className="max-w-3xl">{t('appointments.intro')}</p>

      {booked && (
        <div role="status" className="pop-in rounded border-2 border-green-700 bg-green-50 p-4 text-green-900">
          <p className="font-semibold">{t('appointments.booked', { reference: booked.reference })}</p>
          <MetaList
            items={[
              t(`appointments.departments.${booked.department}`),
              formatDateTime(booked.startsAt, locale),
              t('appointments.desk', { desk: booked.desk }),
            ]}
          />
        </div>
      )}
      {error && (
        <p role="alert" className="rounded border-2 border-red-700 bg-red-50 p-3 text-red-800">
          {error}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="card space-y-5 lg:col-span-2">
          <fieldset>
            <legend className="mb-2 font-medium">{t('appointments.department')}</legend>
            <div className="flex flex-wrap gap-4">
              {DEPARTMENTS.map((d) => (
                <label key={d} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="department"
                    checked={department === d}
                    onChange={() => {
                      setDepartment(d)
                      setStartsAt(null)
                    }}
                  />
                  {t(`appointments.departments.${d}`)}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="mb-2 font-medium">{t('appointments.day')}</legend>
            <div className="flex flex-wrap gap-2">
              {days.map((d) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={day === d}
                  className={day === d ? 'btn-primary' : 'btn-secondary'}
                  onClick={() => {
                    setDay(d)
                    setStartsAt(null)
                  }}
                >
                  {formatDay(d, locale)}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset aria-busy={slots.state.status === 'loading'}>
            <legend className="mb-2 font-medium">{t('appointments.time')}</legend>
            {slots.state.status === 'loading' && <LinesSkeleton />}
            {slots.state.status === 'error' && <p role="alert">{t('errors.LOAD_FAILED')}</p>}
            {slots.state.status === 'success' &&
              (slots.state.data.length === 0 ? (
                <p>{t('appointments.noSlots')}</p>
              ) : (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                  {slots.state.data.map((slot) => (
                    <button
                      key={slot.startsAt}
                      type="button"
                      aria-pressed={startsAt === slot.startsAt}
                      disabled={slot.free === 0}
                      className={`${startsAt === slot.startsAt ? 'btn-primary' : 'btn-secondary'} flex flex-col items-center disabled:opacity-50`}
                      onClick={() => setStartsAt(slot.startsAt)}
                    >
                      <span className="font-semibold">{formatTime(slot.startsAt, locale)}</span>
                      <span className="text-xs">
                        {slot.free === 0 ? t('appointments.full') : t('appointments.free', { count: slot.free })}
                      </span>
                    </button>
                  ))}
                </div>
              ))}
          </fieldset>

          <div>
            <label htmlFor="appointment-case" className="mb-1 block font-medium">
              {t('appointments.case')}
            </label>
            <select id="appointment-case" className="input" value={caseId} onChange={(e) => setCaseId(e.target.value)}>
              <option value="">{t('appointments.noCase')}</option>
              {cases.state.status === 'success' &&
                cases.state.data.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.registrationNumber} – {text(c.requestTypeName)}
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label htmlFor="appointment-topic" className="mb-1 block font-medium">
              {t('appointments.topic')}
            </label>
            <textarea
              id="appointment-topic"
              className="input h-20"
              maxLength={300}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
            />
          </div>

          <button type="button" className="btn-primary" disabled={!startsAt || busy} onClick={() => void book()}>
            {startsAt ? t('appointments.bookAt', { time: formatTime(startsAt, locale) }) : t('appointments.pickTime')}
          </button>
        </div>

        <div className="card h-fit space-y-3">
          <h2 className="text-lg font-semibold">{t('appointments.mine')}</h2>
          {mine.state.status === 'loading' && <LinesSkeleton />}
          {mine.state.status === 'success' && upcoming.length === 0 && <p>{t('appointments.none')}</p>}
          <ul className="space-y-3">
            {upcoming.map((a) => (
              <li key={a.id} className="border-t border-slate-200 pt-3">
                <p className="font-medium">{formatDateTime(a.startsAt, locale)}</p>
                <MetaList
                  className="text-sm"
                  items={[
                    t(`appointments.departments.${a.department}`),
                    t('appointments.desk', { desk: a.desk }),
                    <span key="reference" className="font-mono">
                      {a.reference}
                    </span>,
                  ]}
                />
                {a.registrationNumber && <p className="font-mono text-sm">{a.registrationNumber}</p>}
                <button type="button" className="mt-1 text-sm text-brand-900 underline" onClick={() => void cancel(a.id)}>
                  {t('appointments.cancel')}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}
