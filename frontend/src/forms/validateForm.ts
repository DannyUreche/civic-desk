import type { FieldError } from '../api/http'
import type { FieldDefinition, FormData, FormSchema, FormValue, GeoPoint } from '../api/types'

/**
 * Client-side mirror of case-service's FormDataValidator, for instant feedback.
 * The server validates again on submission; the error codes are the same.
 */
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const PHONE = /^\+?[0-9 ]{9,15}$/
/**
 * Longest e-mail address SMTP allows and longest phone value, as on the server: checked before the patterns (the
 * e-mail pattern slows down on long near-misses), whatever limit the field sets.
 */
const BUILT_IN_MAX_LENGTH: Partial<Record<FieldDefinition['type'], number>> = { EMAIL: 254, PHONE: 32 }

/** The most characters a value of this field may have: its own limit, or the built-in one if that is smaller. */
export function maxLengthOf(field: FieldDefinition): number | undefined {
  const limits = [field.maxLength, BUILT_IN_MAX_LENGTH[field.type]].filter((limit): limit is number => limit != null)
  return limits.length > 0 ? Math.min(...limits) : undefined
}

/** Values for the {{min}} and {{max}} of this field's error messages (TOO_SHORT, TOO_LONG, OUT_OF_RANGE). */
export function messageParams(field: FieldDefinition | undefined): { min?: number; max?: number } {
  if (!field) return {}
  return { min: field.minLength ?? field.min ?? undefined, max: maxLengthOf(field) ?? field.max ?? undefined }
}

export function isGeoPoint(value: unknown): value is GeoPoint {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as GeoPoint).lat === 'number' &&
    typeof (value as GeoPoint).lng === 'number'
  )
}

function isEmpty(value: FormValue | undefined, field: FieldDefinition): boolean {
  if (value === undefined || value === null) return true
  if (typeof value === 'string') return value.trim() === ''
  return field.type === 'CHECKBOX' && value === false
}

function validateField(field: FieldDefinition, value: FormValue | undefined): string | null {
  if (isEmpty(value, field)) return field.required ? 'REQUIRED' : null

  switch (field.type) {
    case 'TEXT':
    case 'TEXTAREA':
    case 'EMAIL':
    case 'PHONE': {
      if (typeof value !== 'string') return 'NOT_A_STRING'
      const text = value.trim()
      const builtInMax = BUILT_IN_MAX_LENGTH[field.type]
      if (builtInMax != null && text.length > builtInMax) return 'TOO_LONG'
      if (field.type === 'EMAIL' && !EMAIL.test(text)) return 'INVALID_EMAIL'
      if (field.type === 'PHONE' && !PHONE.test(text)) return 'INVALID_PHONE'
      if (field.minLength != null && text.length < field.minLength) return 'TOO_SHORT'
      if (field.maxLength != null && text.length > field.maxLength) return 'TOO_LONG'
      if (field.pattern && !new RegExp(`^(?:${field.pattern})$`).test(text)) return 'PATTERN'
      return null
    }
    case 'NUMBER': {
      if (typeof value !== 'number' || Number.isNaN(value)) return 'NOT_A_NUMBER'
      if ((field.min != null && value < field.min) || (field.max != null && value > field.max)) return 'OUT_OF_RANGE'
      return null
    }
    case 'DATE':
      return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value))
        ? null
        : 'INVALID_DATE'
    case 'SELECT':
      return typeof value === 'string' && (field.options ?? []).some((o) => o.value === value) ? null : 'INVALID_OPTION'
    case 'CHECKBOX':
      return typeof value === 'boolean' ? null : 'NOT_A_BOOLEAN'
    case 'LOCATION':
      return isGeoPoint(value) && Math.abs(value.lat) <= 90 && Math.abs(value.lng) <= 180 ? null : 'INVALID_LOCATION'
  }
}

export function validateForm(schema: FormSchema, data: FormData): FieldError[] {
  return schema.fields.flatMap((field) => {
    const code = validateField(field, data[field.name])
    return code ? [{ field: field.name, code }] : []
  })
}

/** Drops empty optional values so the payload stays small and clean. */
export function cleanFormData(schema: FormSchema, data: FormData): FormData {
  const result: FormData = {}
  for (const field of schema.fields) {
    const value = data[field.name]
    if (value === undefined || value === null) continue
    if (typeof value === 'string' && value.trim() === '') continue
    result[field.name] = typeof value === 'string' ? value.trim() : value
  }
  return result
}
