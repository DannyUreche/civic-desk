import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { FieldError } from '../api/http'

interface Props {
  errors: FieldError[]
  /** Visible name of each field, by field name. */
  labelOf: (field: string) => string
  /** Element id to jump to, by field name. */
  targetOf: (field: string) => string
  /** Values for the messages' placeholders, such as {{max}} in TOO_LONG, by field name. */
  paramsOf?: (field: string) => Record<string, unknown>
}

/**
 * List of all problems at the top of a form, focused when it appears, with links to each field
 * (WCAG 3.3.1 Error Identification, GOV.UK-style error summary).
 */
export function ErrorSummary({ errors, labelOf, targetOf, paramsOf }: Props) {
  const { t } = useTranslation()
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (errors.length > 0) ref.current?.focus()
  }, [errors])

  if (errors.length === 0) return null

  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="alert"
      aria-labelledby="error-summary-title"
      className="mb-6 rounded border-2 border-red-700 bg-red-50 p-4"
    >
      <h2 id="error-summary-title" className="font-semibold text-red-800">
        {t('errors.summaryTitle', { count: errors.length })}
      </h2>
      <ul className="mt-2 list-disc pl-6">
        {errors.map((error) => (
          <li key={`${error.field}-${error.code}`}>
            <a href={`#${targetOf(error.field)}`} className="text-red-800 underline">
              {labelOf(error.field)}:{' '}
              {t(`errors.${error.code}`, { defaultValue: t('errors.GENERIC'), ...paramsOf?.(error.field) })}
            </a>
          </li>
        ))}
      </ul>
    </div>
  )
}
