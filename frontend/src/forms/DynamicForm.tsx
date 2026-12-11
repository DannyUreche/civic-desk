import { lazy, Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import type { FieldError } from '../api/http'
import type { FieldDefinition, FormData, FormSchema, FormValue, GeoPoint } from '../api/types'
import { useLocalized } from '../i18n/useLocalized'
import { fieldId } from './fieldId'
import { isGeoPoint } from './validateForm'
import { LinesSkeleton } from '../components/Skeleton'

// Leaflet is large and touches `window`: load it only for forms that have a map.
const LocationPicker = lazy(() => import('./LocationPicker').then((m) => ({ default: m.LocationPicker })))

interface Props {
  schema: FormSchema
  values: FormData
  errors: FieldError[]
  onChange: (name: string, value: FormValue) => void
}

/** Renders any request type's form from its schema (see docs/adr/0004). */
export function DynamicForm({ schema, values, errors, onChange }: Props) {
  return (
    <div className="space-y-5">
      {schema.fields.map((field) => (
        <Field
          key={field.name}
          field={field}
          value={values[field.name] ?? null}
          error={errors.find((e) => e.field === field.name)?.code}
          onChange={(value) => onChange(field.name, value)}
        />
      ))}
    </div>
  )
}

interface FieldProps {
  field: FieldDefinition
  value: FormValue
  error: string | undefined
  onChange: (value: FormValue) => void
}

function Field({ field, value, error, onChange }: FieldProps) {
  const { t } = useTranslation()
  const { text } = useLocalized()
  const id = fieldId(field.name)
  const helpId = field.help ? `${id}-help` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [helpId, errorId].filter(Boolean).join(' ') || undefined
  const common = {
    id,
    name: field.name,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy,
    'aria-required': field.required || undefined,
  }
  const label = (
    <>
      {text(field.label)}
      {field.required ? (
        <span className="text-red-800" aria-hidden="true">
          {' '}*
        </span>
      ) : (
        <span className="text-sm font-normal text-slate-600"> ({t('form.optional')})</span>
      )}
    </>
  )

  let control: React.ReactNode
  switch (field.type) {
    case 'TEXTAREA':
      control = (
        <textarea
          {...common}
          className="input min-h-28"
          value={typeof value === 'string' ? value : ''}
          maxLength={field.maxLength ?? undefined}
          onChange={(e) => onChange(e.target.value)}
        />
      )
      break
    case 'NUMBER':
      control = (
        <input
          {...common}
          type="number"
          className="input w-48"
          value={typeof value === 'number' ? value : ''}
          min={field.min ?? undefined}
          max={field.max ?? undefined}
          onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
        />
      )
      break
    case 'DATE':
      control = (
        <input
          {...common}
          type="date"
          className="input w-56"
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value)}
        />
      )
      break
    case 'SELECT':
      control = (
        <select
          {...common}
          className="input"
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">{t('form.choose')}</option>
          {(field.options ?? []).map((option) => (
            <option key={option.value} value={option.value}>
              {text(option.label)}
            </option>
          ))}
        </select>
      )
      break
    case 'CHECKBOX':
      return (
        <div>
          <div className="flex items-start gap-2">
            <input
              {...common}
              type="checkbox"
              className="mt-1 h-5 w-5"
              checked={value === true}
              onChange={(e) => onChange(e.target.checked)}
            />
            <label htmlFor={id} className="font-medium">
              {label}
            </label>
          </div>
          <FieldMessages helpId={helpId} help={text(field.help)} errorId={errorId} error={error} field={field} />
        </div>
      )
    case 'LOCATION':
      return (
        <fieldset aria-describedby={describedBy}>
          <legend className="mb-1 font-medium">{label}</legend>
          <Suspense fallback={<LinesSkeleton />}>
            <LocationPicker
              id={id}
              value={isGeoPoint(value) ? value : null}
              onChange={(point: GeoPoint | null) => onChange(point)}
              describedBy={describedBy}
              invalid={Boolean(error)}
            />
          </Suspense>
          <FieldMessages helpId={helpId} help={text(field.help)} errorId={errorId} error={error} field={field} />
        </fieldset>
      )
    default:
      control = (
        <input
          {...common}
          type={field.type === 'EMAIL' ? 'email' : field.type === 'PHONE' ? 'tel' : 'text'}
          className="input"
          value={typeof value === 'string' ? value : ''}
          maxLength={field.maxLength ?? undefined}
          autoComplete={field.type === 'EMAIL' ? 'email' : field.type === 'PHONE' ? 'tel' : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
      )
  }

  return (
    <div>
      <label htmlFor={id} className="mb-1 block font-medium">
        {label}
      </label>
      {control}
      <FieldMessages helpId={helpId} help={text(field.help)} errorId={errorId} error={error} field={field} />
    </div>
  )
}

function FieldMessages(props: {
  helpId: string | undefined
  help: string
  errorId: string | undefined
  error: string | undefined
  field: FieldDefinition
}) {
  const { t } = useTranslation()
  return (
    <>
      {props.helpId && (
        <p id={props.helpId} className="mt-1 text-sm text-slate-600">
          {props.help}
        </p>
      )}
      {props.errorId && props.error && (
        <p id={props.errorId} className="mt-1 text-sm font-medium text-red-800">
          {t(`errors.${props.error}`, {
            defaultValue: t('errors.GENERIC'),
            min: props.field.minLength ?? props.field.min,
            max: props.field.maxLength ?? props.field.max,
          })}
        </p>
      )}
    </>
  )
}
