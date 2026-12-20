import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { ApiError } from '../api/http'
import { ASSISTANT_MAX_LENGTH, type AssistantReply, askAssistant } from '../api/publicApi'
import type { RequestType } from '../api/types'
import { useLocalized } from '../i18n/useLocalized'

/**
 * Asks the public assistant which service fits a situation (ADR 0020). The suggested codes are shown with the
 * catalog's own names, so a link always leads to a real service.
 */
export function ServiceAssistant({ services }: { services: RequestType[] }) {
  const { t, i18n } = useTranslation()
  const { text } = useLocalized()
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reply, setReply] = useState<AssistantReply | null>(null)

  const submit = async () => {
    setBusy(true)
    setError(null)
    setReply(null)
    try {
      setReply(await askAssistant(question, i18n.language === 'en' ? 'en' : 'ro'))
    } catch (e) {
      setError(e instanceof ApiError ? (e.errors[0]?.code ?? e.code ?? 'GENERIC') : 'GENERIC')
    } finally {
      setBusy(false)
    }
  }

  const suggested = (reply?.services ?? [])
    .map((code) => services.find((s) => s.code === code))
    .filter((s): s is RequestType => s !== undefined)

  return (
    <section aria-labelledby="assistant-title" className="card space-y-4">
      <div className="space-y-1">
        <h2 id="assistant-title" className="section-title">{t('assistant.title')}</h2>
        <p className="text-slate-700">{t('assistant.intro')}</p>
      </div>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <label htmlFor="assistant-question" className="block font-medium">
          {t('assistant.question')}
        </label>
        <textarea
          id="assistant-question"
          className="input w-full"
          rows={3}
          required
          maxLength={ASSISTANT_MAX_LENGTH}
          aria-describedby="assistant-hint"
          placeholder={t('assistant.placeholder')}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
        />
        <p id="assistant-hint" className="text-sm text-slate-700">{t('assistant.hint')}</p>
        <button type="submit" className="btn-primary" disabled={busy || question.trim() === ''}>
          {busy ? t('assistant.thinking') : t('assistant.ask')}
        </button>
      </form>

      <div aria-live="polite" className="space-y-3">
        {error && (
          <p role="alert" className="text-red-800">
            {t(`errors.${error}`, { defaultValue: t('errors.GENERIC') })}
          </p>
        )}
        {reply && (
          <>
            <p>{reply.answer ?? (suggested.length > 0 ? t('assistant.matches') : t('assistant.noMatch'))}</p>
            {suggested.length > 0 && (
              <ul className="grid gap-3 md:grid-cols-3">
                {suggested.map((s) => (
                  <li key={s.code} className="flex flex-col gap-2 rounded-surface border border-slate-200 p-4">
                    <h3 className="font-semibold text-brand-900">{text(s.name)}</h3>
                    <Link to={`/citizen/new/${s.code}`} className="btn-secondary self-start">
                      {t('services.start')}
                      <span className="sr-only">: {text(s.name)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {reply.source === 'MODEL' && <p className="text-sm text-slate-700">{t('assistant.modelNote')}</p>}
          </>
        )}
      </div>
    </section>
  )
}
