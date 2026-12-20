import { describe, expect, it } from 'vitest'
import type { FieldDefinition, FormSchema } from '../api/types'
import { cleanFormData, messageParams, validateForm } from './validateForm'

const label = { ro: 'x', en: 'x' }

function schemaOf(...fields: Partial<FieldDefinition>[]): FormSchema {
  return {
    fields: fields.map((f, i) => ({ name: `f${i}`, type: 'TEXT', label, required: false, ...f })),
  }
}

function codeFor(field: Partial<FieldDefinition>, value: unknown): string | undefined {
  return validateForm(schemaOf({ name: 'f', ...field }), { f: value as never })[0]?.code
}

describe('validateForm', () => {
  it('reports missing required values and accepts missing optional ones', () => {
    expect(codeFor({ required: true }, '  ')).toBe('REQUIRED')
    expect(codeFor({ required: true, type: 'CHECKBOX' }, false)).toBe('REQUIRED')
    expect(codeFor({ required: false }, undefined)).toBeUndefined()
  })

  it('checks text length and pattern', () => {
    expect(codeFor({ minLength: 3 }, 'ab')).toBe('TOO_SHORT')
    expect(codeFor({ maxLength: 3 }, 'abcd')).toBe('TOO_LONG')
    expect(codeFor({ pattern: '[0-9]{13}' }, '123')).toBe('PATTERN')
    expect(codeFor({ pattern: '[0-9]{13}' }, '1234567890123')).toBeUndefined()
  })

  it('checks email, phone, number, date and option values', () => {
    expect(codeFor({ type: 'EMAIL' }, 'not-an-email')).toBe('INVALID_EMAIL')
    expect(codeFor({ type: 'EMAIL' }, 'ion@example.ro')).toBeUndefined()
    expect(codeFor({ type: 'EMAIL' }, `${'a'.repeat(250)}@example.ro`)).toBe('TOO_LONG')
    expect(codeFor({ type: 'PHONE' }, '12')).toBe('INVALID_PHONE')
    expect(codeFor({ type: 'PHONE' }, '0'.repeat(40))).toBe('TOO_LONG')
    expect(codeFor({ type: 'NUMBER', min: 1, max: 5 }, 9)).toBe('OUT_OF_RANGE')
    expect(codeFor({ type: 'NUMBER' }, 'abc')).toBe('NOT_A_NUMBER')
    expect(codeFor({ type: 'DATE' }, '2026-13-45')).toBe('INVALID_DATE')
    expect(codeFor({ type: 'DATE' }, '2026-12-09')).toBeUndefined()
    expect(codeFor({ type: 'SELECT', options: [{ value: 'A', label }] }, 'B')).toBe('INVALID_OPTION')
  })

  it('checks that a location is inside valid coordinates', () => {
    expect(codeFor({ type: 'LOCATION' }, { lat: 47.65, lng: 26.25 })).toBeUndefined()
    expect(codeFor({ type: 'LOCATION' }, { lat: 120, lng: 26 })).toBe('INVALID_LOCATION')
    expect(codeFor({ type: 'LOCATION' }, 'Suceava')).toBe('INVALID_LOCATION')
  })

  it('gives each field the limits its messages name', () => {
    const field = (f: Partial<FieldDefinition>): FieldDefinition => ({ name: 'f', type: 'TEXT', label, required: false, ...f })
    expect(messageParams(field({ type: 'EMAIL' }))).toEqual({ max: 254 })
    expect(messageParams(field({ type: 'EMAIL', maxLength: 100 }))).toEqual({ max: 100 })
    expect(messageParams(field({ type: 'PHONE', maxLength: 64 }))).toEqual({ max: 32 })
    expect(messageParams(field({ minLength: 2, maxLength: 9 }))).toEqual({ min: 2, max: 9 })
    expect(messageParams(field({ type: 'NUMBER', min: 1, max: 5 }))).toEqual({ min: 1, max: 5 })
    expect(messageParams(undefined)).toEqual({})
  })
})

describe('cleanFormData', () => {
  it('trims text and drops empty values', () => {
    const schema = schemaOf({ name: 'a' }, { name: 'b' }, { name: 'c', type: 'NUMBER' })
    expect(cleanFormData(schema, { a: '  Str. Mare 1 ', b: '   ', c: 0, extra: 'x' })).toEqual({
      a: 'Str. Mare 1',
      c: 0,
    })
  })
})
