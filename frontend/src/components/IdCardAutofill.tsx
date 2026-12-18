import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from 'react-oidc-context'
import { type IdCardData, readIdCard } from '../api/documentApi'
import { ApiError } from '../api/http'
import type { FieldDefinition } from '../api/types'
import { useAccessToken } from '../auth/useAccessToken'
import { FROM_CARD } from '../forms/idCardFields'
import { useLocalized } from '../i18n/useLocalized'
import { FileDropZone } from './FileDropZone'

type Result = { filled: FieldDefinition[]; card: IdCardData; otherName: boolean }

/**
 * "Fill in from my identity card" (ADR 0027): the card is read by document-service, not stored, and the values go
 * into the form for the citizen to check. Empty fields are filled; what the citizen already typed is kept.
 */
export function IdCardAutofill({
  fields,
  values,
  onFill,
}: {
  fields: FieldDefinition[]
  values: Record<string, unknown>
  onFill: (patch: Record<string, string>) => void
}) {
  const { t } = useTranslation()
  const { text, date } = useLocalized()
  const token = useAccessToken()
  const accountName = useAuth().user?.profile.name ?? ''
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<Result | null>(null)

  const read = async (file: File) => {
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      const card = await readIdCard(token, file)
      const patch: Record<string, string> = {}
      const filled: FieldDefinition[] = []
      for (const field of fields) {
        const value = FROM_CARD[field.name]?.(card)
        const current = values[field.name]
        if (value && (current === undefined || current === null || current === '')) {
          patch[field.name] = value
          filled.push(field)
        }
      }
      onFill(patch)
      setResult({ filled, card, otherName: differentPerson(card, accountName) })
    } catch (e) {
      const code = e instanceof ApiError ? (e.errors[0]?.code ?? e.code) : undefined
      setError(t(`errors.${code ?? 'GENERIC'}`, { defaultValue: t('errors.GENERIC') }))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card space-y-3 border-brand-200" aria-labelledby="autofill-title">
      <div>
        <h2 id="autofill-title" className="section-title">
          {t('autofill.title')}
        </h2>
        <p className="text-sm text-slate-700">{t('autofill.intro')}</p>
      </div>
      <FileDropZone accept="image/png,image/jpeg,application/pdf" disabled={busy} label={busy ? t('autofill.reading') : t('autofill.choose')} onFile={(file) => void read(file)} />
      <div role="status" aria-live="polite" className="space-y-2">
        {result && result.filled.length > 0 && (
          <p className="font-medium text-green-800">
            {t('autofill.filled', { fields: result.filled.map((f) => text(f.label)).join(', ') })}
          </p>
        )}
        {result && result.filled.length === 0 && <p>{t('autofill.nothing')}</p>}
        {result?.card.expired && result.card.expiresOn && (
          <p className="text-red-800">{t('autofill.expired', { date: date(result.card.expiresOn) })}</p>
        )}
        {result?.otherName && <p className="text-red-800">{t('autofill.otherName')}</p>}
      </div>
      {error && (
        <p role="alert" className="text-red-800">
          {error}
        </p>
      )}
    </section>
  )
}

/** The card belongs to someone else when its last name is not part of the account's name (case and accents ignored). */
function differentPerson(card: IdCardData, accountName: string): boolean {
  if (!card.lastName || !accountName) return false
  const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase()
  return !fold(accountName).split(/[\s-]+/).includes(fold(card.lastName).split(/[\s-]+/)[0] ?? '')
}
