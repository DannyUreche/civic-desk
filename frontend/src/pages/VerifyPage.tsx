import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router'
import { ApiError } from '../api/http'
import { sha256Hex, verifyCertificate } from '../api/publicApi'
import { config } from '../config'
import { useAsync } from '../hooks/useAsync'
import { useLocalized } from '../i18n/useLocalized'
import { PageSkeleton } from '../components/Skeleton'

/** Public: checks a certificate from the code printed under its QR code, and optionally the file itself. */
export function VerifyPage() {
  const { code = '' } = useParams()
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [input, setInput] = useState(code)

  return (
    <section className="space-y-6">
      <h1 className="page-title">{t('verify.title')}</h1>
      <p className="max-w-2xl">{t('verify.intro')}</p>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (input.trim()) void navigate(`/verify/${encodeURIComponent(input.trim().toUpperCase())}`)
        }}
      >
        <div>
          <label htmlFor="verify-code" className="mb-1 block font-medium">
            {t('verify.code')}
          </label>
          <input
            id="verify-code"
            className="input w-72 font-mono uppercase"
            autoComplete="off"
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
        </div>
        <button type="submit" className="btn-primary">
          {t('verify.submit')}
        </button>
      </form>
      {code && <VerificationResult key={code} code={code} />}
    </section>
  )
}

function VerificationResult({ code }: { code: string }) {
  const { t } = useTranslation()
  const { language, dateTime } = useLocalized()
  const { state } = useAsync((signal) => verifyCertificate(code, signal), [code])
  const [fileCheck, setFileCheck] = useState<'match' | 'mismatch' | null>(null)

  if (state.status === 'loading') return <PageSkeleton />
  if (state.status === 'error') {
    const notFound = state.error instanceof ApiError && state.error.status === 404
    return (
      <p role="alert" className="rounded border-2 border-red-400 bg-red-50 p-4 font-medium text-red-900">
        {notFound ? t('verify.notFound') : t('errors.LOAD_FAILED')}
      </p>
    )
  }

  const c = state.data
  return (
    <div className="card max-w-2xl space-y-4">
      <p className="rounded bg-green-50 p-3 font-semibold text-green-900" role="status">
        ✓ {t('verify.valid')}
      </p>
      <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-[max-content_1fr]">
        <dt className="font-medium">{t('verify.document')}</dt>
        <dd>{language === 'en' ? c.requestTypeNameEn : c.requestTypeNameRo}</dd>
        <dt className="font-medium">{t('verify.number')}</dt>
        <dd className="font-mono">{c.certificateNumber}</dd>
        <dt className="font-medium">{t('case.registrationNumber')}</dt>
        <dd className="font-mono">{c.registrationNumber}</dd>
        <dt className="font-medium">{t('verify.holder')}</dt>
        <dd>{c.holderInitials}</dd>
        <dt className="font-medium">{t('verify.issuedAt')}</dt>
        <dd>{dateTime(c.issuedAt)}</dd>
        {c.signerSubject && c.signerFingerprint && (
          <>
            <dt className="font-medium">{t('verify.signedBy')}</dt>
            <dd>
              {c.signerSubject}
              <span className="block font-mono text-xs break-all text-slate-600">
                {t('verify.fingerprint')}: {c.signerFingerprint}
              </span>
            </dd>
          </>
        )}
      </dl>
      {c.signerSubject && (
        <p className="text-sm text-slate-700">
          {t('verify.signatureHint')}{' '}
          <a className="text-brand-900 underline" href={`${config.documentApiUrl}/api/public/certificates/signing-certificate`}>
            {t('verify.signingCertificate')}
          </a>
        </p>
      )}

      <div className="border-t border-slate-200 pt-3">
        <label htmlFor="verify-file" className="mb-1 block font-medium">
          {t('verify.fileLabel')}
        </label>
        <p className="mb-2 text-sm text-slate-600">{t('verify.fileHint')}</p>
        <input
          id="verify-file"
          type="file"
          accept="application/pdf"
          onChange={(e) => {
            const file = e.target.files?.[0]
            setFileCheck(null)
            if (file) void sha256Hex(file).then((hash) => setFileCheck(hash === c.sha256 ? 'match' : 'mismatch'))
          }}
        />
        <div aria-live="polite">
          {fileCheck === 'match' && <p className="mt-2 font-medium text-green-900">✓ {t('verify.fileMatch')}</p>}
          {fileCheck === 'mismatch' && <p className="mt-2 font-medium text-red-800">✗ {t('verify.fileMismatch')}</p>}
        </div>
      </div>
    </div>
  )
}
