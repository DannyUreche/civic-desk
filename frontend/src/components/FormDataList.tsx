import { useTranslation } from 'react-i18next'
import type { FormData, FormValue, RequestType } from '../api/types'
import { isGeoPoint } from '../forms/validateForm'
import { useLocalized } from '../i18n/useLocalized'

/** Read-only view of submitted form data, labelled from the request type's schema. */
export function FormDataList({ type, formData }: { type: RequestType; formData: FormData }) {
  const { t } = useTranslation()
  const { text } = useLocalized()

  const show = (value: FormValue | undefined, name: string) => {
    if (value === undefined || value === null || value === '') return '—'
    if (typeof value === 'boolean') return value ? t('common.yes') : t('common.no')
    if (isGeoPoint(value)) return `${value.lat}, ${value.lng}`
    const option = type.formSchema.fields.find((f) => f.name === name)?.options?.find((o) => o.value === value)
    return option ? text(option.label) : String(value)
  }

  return (
    <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
      {type.formSchema.fields.map((field) => (
        <div key={field.name} className="contents">
          <dt className="font-medium">{text(field.label)}</dt>
          <dd className="whitespace-pre-line">{show(formData[field.name], field.name)}</dd>
        </div>
      ))}
    </dl>
  )
}
