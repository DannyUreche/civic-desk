import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { ApiError } from '../api/http'
import { type PublicCaseStatus, trackCase } from '../api/publicApi'
import { StatusBadge } from '../components/StatusBadge'
import { useLocalized } from '../i18n/useLocalized'

/** Public: status of a request from its registration number and access code, without an account. */
export function TrackPage() {
  const { t } = useTranslation()
  const { text, date, dateTime } = useLocalized()
  const [params] = useSearchParams()
  // The command palette (Ctrl+K) opens this page with the number already filled in.
  const [number, setNumber] = useState(() => params.get('number') ?? '')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<PublicCaseStatus | null>(null)

  const submit = async () => {
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      setResult(await trackCase(number, code))
    } catch (e) {
      setError(e instanceof ApiError && e.code ? e.code : 'GENERIC')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="space-y-6">
      <h1 className="page-title">{t('track.title')}</h1>
      <p className="max-w-2xl">{t('track.intro')}</p>

      <form
        className="card max-w-xl space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <div>
          <label htmlFor="track-number" className="mb-1 block font-medium">
            {t('track.number')}
          </label>
          <input
            id="track-number"
            className="input w-full font-mono"
            placeholder="CD-2026-000001"
            autoComplete="off"
            required
            value={number}
            onChange={(e) => setNumber(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="track-code" className="mb-1 block font-medium">
            {t('track.code')}
          </label>
          <input
            id="track-code"
            className="input w-full font-mono uppercase"
            autoComplete="off"
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </div>
        <button type="submit" className="btn-primary" disabled={busy}>
          {busy ? t('common.loading') : t('track.submit')}
        </button>
      </form>

      <div aria-live="polite">
        {error && (
          <p role="alert" className="text-red-800">
            {error === 'NOT_FOUND' ? t('track.notFound') : t(`errors.${error}`, { defaultValue: t('errors.GENERIC') })}
          </p>
        )}
        {result && (
          <div className="card max-w-xl space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-xl font-semibold">{text(result.requestTypeName)}</h2>
              <StatusBadge status={result.status} />
            </div>
            <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-[max-content_1fr]">
              <dt className="font-medium">{t('case.registrationNumber')}</dt>
              <dd className="font-mono">{result.registrationNumber}</dd>
              <dt className="font-medium">{t('case.submittedAt')}</dt>
              <dd>{date(result.submittedAt)}</dd>
              {!result.closedAt && result.slaDueAt && (
                <>
                  <dt className="font-medium">{t('case.dueDate')}</dt>
                  <dd>{date(result.slaDueAt)}</dd>
                </>
              )}
            </dl>
            <ol className="space-y-1 border-l-2 border-slate-300 pl-4">
              {result.steps.map((step) => (
                <li key={`${step.type}-${step.at}`} className="flex flex-wrap items-baseline gap-x-3">
                  <span>{t(`timeline.${step.type}`, { defaultValue: step.type })}</span>
                  <time dateTime={step.at} className="text-sm text-slate-600">
                    {dateTime(step.at)}
                  </time>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </section>
  )
}
