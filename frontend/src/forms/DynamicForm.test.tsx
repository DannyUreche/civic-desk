import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FormSchema } from '../api/types'
import i18n from '../i18n'
import { DynamicForm } from './DynamicForm'
import { ErrorSummary } from './ErrorSummary'
import { fieldId } from './fieldId'

const schema: FormSchema = {
  fields: [
    { name: 'address', type: 'TEXT', required: true, label: { ro: 'Adresa', en: 'Address' } },
    {
      name: 'purpose',
      type: 'SELECT',
      required: false,
      label: { ro: 'Scopul', en: 'Purpose' },
      options: [{ value: 'SALE', label: { ro: 'Vânzare', en: 'Sale' } }],
    },
  ],
}

describe('DynamicForm', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('ro')
  })

  it('renders labelled controls from the schema in the current language', () => {
    render(<DynamicForm schema={schema} values={{}} errors={[]} onChange={vi.fn()} />)
    expect(screen.getByRole('textbox', { name: /Adresa/ })).toBeRequired()
    expect(screen.getByRole('combobox', { name: /Scopul/ })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Vânzare' })).toBeInTheDocument()
  })

  it('reports each change by field name', async () => {
    const onChange = vi.fn()
    render(<DynamicForm schema={schema} values={{}} errors={[]} onChange={onChange} />)
    await userEvent.type(screen.getByRole('textbox', { name: /Adresa/ }), 'S')
    expect(onChange).toHaveBeenCalledWith('address', 'S')
  })

  it('marks an invalid field and links it to its translated error message', () => {
    render(
      <DynamicForm schema={schema} values={{}} errors={[{ field: 'address', code: 'REQUIRED' }]} onChange={vi.fn()} />,
    )
    const input = screen.getByRole('textbox', { name: /Adresa/ })
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(input).toHaveAccessibleDescription('Câmpul este obligatoriu.')
  })

  it('names the limit of an e-mail address that is too long', () => {
    const email: FormSchema = {
      fields: [{ name: 'email', type: 'EMAIL', required: true, label: { ro: 'E-mail', en: 'E-mail' } }],
    }
    render(<DynamicForm schema={email} values={{}} errors={[{ field: 'email', code: 'TOO_LONG' }]} onChange={vi.fn()} />)
    const input = screen.getByRole('textbox', { name: /E-mail/ })
    expect(input).toHaveAccessibleDescription('Introduceți cel mult 254 caractere.')
    expect(input).toHaveAttribute('maxlength', '254')
  })
})

describe('ErrorSummary', () => {
  it('lists every error with a link to its field and takes focus', () => {
    render(
      <ErrorSummary
        errors={[{ field: 'address', code: 'REQUIRED' }]}
        labelOf={() => 'Adresa'}
        targetOf={fieldId}
      />,
    )
    const alert = screen.getByRole('alert')
    expect(alert).toHaveFocus()
    expect(screen.getByText('Formularul are 1 eroare')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Adresa: Câmpul este obligatoriu/ })).toHaveAttribute(
      'href',
      '#field-address',
    )
  })

  it('fills the placeholders of each message', () => {
    render(
      <ErrorSummary
        errors={[{ field: 'email', code: 'TOO_LONG' }]}
        labelOf={() => 'E-mail'}
        targetOf={fieldId}
        paramsOf={() => ({ max: 254 })}
      />,
    )
    expect(screen.getByRole('link', { name: 'E-mail: Introduceți cel mult 254 caractere.' })).toBeInTheDocument()
  })
})
