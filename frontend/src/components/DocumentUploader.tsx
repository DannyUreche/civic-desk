import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ApiError } from '../api/http'
import { deleteDocument, downloadDocument, uploadDocument } from '../api/documentApi'
import type { RequiredDocument, StoredDocument } from '../api/types'
import { useLocalized } from '../i18n/useLocalized'

interface Props {
  token: string
  caseId: string
  requirement: RequiredDocument
  documents: StoredDocument[]
  onChanged: () => void
  missing: boolean
}

const EXTENSIONS: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg,.jpeg',
  'image/png': '.png',
}

function formatSize(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** Upload area for one required document type. */
export function DocumentUploader({ token, caseId, requirement, documents, onChanged, missing }: Props) {
  const { t } = useTranslation()
  const { text } = useLocalized()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputId = `doc-${requirement.code}`
  const hintId = `${inputId}-hint`
  const errorId = `${inputId}-error`

  const onFile = async (file: File | undefined) => {
    if (!file) return
    setError(null)
    if (file.size > requirement.maxSizeMb * 1024 * 1024) {
      setError(t('errors.FILE_TOO_LARGE'))
      return
    }
    setBusy(true)
    try {
      await uploadDocument(token, caseId, requirement.code, file)
      onChanged()
    } catch (e) {
      const code = e instanceof ApiError ? (e.errors[0]?.code ?? e.code) : undefined
      setError(t(`errors.${code ?? 'UPLOAD_FAILED'}`, { defaultValue: t('errors.UPLOAD_FAILED') }))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (doc: StoredDocument) => {
    setBusy(true)
    try {
      await deleteDocument(token, doc.id)
      onChanged()
    } catch {
      setError(t('errors.GENERIC'))
    } finally {
      setBusy(false)
    }
  }

  const accept = requirement.acceptedTypes.map((type) => `${type},${EXTENSIONS[type] ?? ''}`).join(',')
  const message = error ?? (missing ? t('errors.MISSING_DOCUMENT') : null)

  return (
    <div className={`card ${missing ? 'border-red-700' : ''}`} id={`documents.${requirement.code}`}>
      <h3 className="font-semibold">
        {text(requirement.label)}
        {!requirement.required && (
          <span className="text-sm font-normal text-slate-600"> ({t('form.optional')})</span>
        )}
      </h3>
      <p id={hintId} className="text-sm text-slate-600">
        {t('documents.hint', {
          types: requirement.acceptedTypes.map((type) => t(`documents.type.${type}`)).join(', '),
          size: requirement.maxSizeMb,
        })}
      </p>

      {documents.length > 0 && (
        <ul className="mt-3 space-y-2">
          {documents.map((doc) => (
            <li key={doc.id} className="flex flex-wrap items-center gap-3">
              <button type="button" className="text-brand-900 underline" onClick={() => void downloadDocument(token, doc)}>
                {doc.fileName}
              </button>
              <span className="text-sm text-slate-600">{formatSize(doc.sizeBytes)}</span>
              {!doc.locked && (
                <button
                  type="button"
                  className="text-sm text-red-800 underline"
                  onClick={() => void remove(doc)}
                  disabled={busy}
                >
                  {t('documents.remove')}
                  <span className="sr-only"> {doc.fileName}</span>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3">
        <label htmlFor={inputId} className="btn-secondary inline-block cursor-pointer">
          {documents.length > 0 ? t('documents.addAnother') : t('documents.choose')}
          <span className="sr-only"> – {text(requirement.label)}</span>
        </label>
        <input
          id={inputId}
          type="file"
          className="sr-only"
          accept={accept}
          disabled={busy}
          aria-describedby={message ? `${hintId} ${errorId}` : hintId}
          onChange={(e) => {
            void onFile(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        {busy && (
          <span role="status" className="ml-3 text-sm">
            {t('documents.uploading')}
          </span>
        )}
      </div>
      {message && (
        <p id={errorId} role="alert" className="mt-2 text-sm font-medium text-red-800">
          {message}
        </p>
      )}
    </div>
  )
}
