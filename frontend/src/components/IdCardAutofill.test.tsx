import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as documentApi from '../api/documentApi'
import type { FieldDefinition } from '../api/types'
import { canAutofill } from '../forms/idCardFields'
import i18n from '../i18n'
import { IdCardAutofill } from './IdCardAutofill'

vi.mock('react-oidc-context', () => ({
  useAuth: () => ({ user: { access_token: 'token', profile: { name: 'Ion Popescu' } } }),
}))
vi.mock('../api/documentApi', () => ({ readIdCard: vi.fn() }))

const field = (name: string, en: string): FieldDefinition => ({ name, type: 'TEXT', label: { ro: en, en }, required: true })
const fields = [field('cnp', 'Personal number'), field('address', 'Address'), field('purpose', 'Purpose')]

const card: documentApi.IdCardData = {
  lastName: 'Popescu',
  firstName: 'Ion',
  cnp: '1960101330019',
  birthDate: '1996-01-01',
  address: 'Str. Marasti 5, Suceava',
  expiresOn: '2031-05-12',
  expired: false,
}

describe('IdCardAutofill', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    await i18n.changeLanguage('en')
  })

  it('fills the empty fields it can read and keeps what the citizen typed', async () => {
    vi.mocked(documentApi.readIdCard).mockResolvedValue(card)
    const onFill = vi.fn()
    render(<IdCardAutofill fields={fields} values={{ address: 'My own address' }} onFill={onFill} />)

    await userEvent.upload(screen.getByLabelText(/Choose or drop your identity card/), new File(['x'], 'card.png', { type: 'image/png' }))

    expect(await screen.findByText('Filled in: Personal number. Please check them.')).toBeInTheDocument()
    expect(onFill).toHaveBeenCalledWith({ cnp: '1960101330019' })
  })

  it('warns about an expired card and someone else’s card', async () => {
    vi.mocked(documentApi.readIdCard).mockResolvedValue({ ...card, lastName: 'Ionescu', expired: true, expiresOn: '2025-01-01' })
    render(<IdCardAutofill fields={fields} values={{}} onFill={vi.fn()} />)

    await userEvent.upload(screen.getByLabelText(/Choose or drop your identity card/), new File(['x'], 'card.png', { type: 'image/png' }))

    expect(await screen.findByText(/expired on 1 Jan 2025/)).toBeInTheDocument()
    expect(screen.getByText(/not the name of your account/)).toBeInTheDocument()
  })

  it('is offered only to forms with a field the card can fill', () => {
    expect(canAutofill(fields)).toBe(true)
    expect(canAutofill([field('purpose', 'Purpose')])).toBe(false)
  })
})
