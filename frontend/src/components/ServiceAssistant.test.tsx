import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/http'
import * as publicApi from '../api/publicApi'
import type { RequestType } from '../api/types'
import i18n from '../i18n'
import { ServiceAssistant } from './ServiceAssistant'

vi.mock('../api/publicApi', async (importOriginal) => ({
  ...(await importOriginal<typeof publicApi>()),
  askAssistant: vi.fn(),
}))

const urbanism: RequestType = {
  code: 'URBANISM_CERTIFICATE',
  name: { ro: 'Certificat de urbanism', en: 'Urban planning certificate' },
  description: { ro: '', en: '' },
  department: 'URBANISM',
  slaDays: 30,
  fee: 50,
  processKey: 'civicCase',
  requiresApproval: true,
  formSchema: { fields: [] },
  requiredDocuments: [],
  active: true,
  version: 1,
}

async function ask(question: string) {
  render(<MemoryRouter><ServiceAssistant services={[urbanism]} /></MemoryRouter>)
  await userEvent.type(screen.getByLabelText('Your situation'), question)
  await userEvent.click(screen.getByRole('button', { name: 'Ask the assistant' }))
}

describe('ServiceAssistant', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    await i18n.changeLanguage('en')
  })

  it('shows the model answer and links to the suggested service', async () => {
    vi.mocked(publicApi.askAssistant).mockResolvedValue({
      answer: 'You need an urban planning certificate.',
      services: ['URBANISM_CERTIFICATE', 'UNKNOWN'],
      source: 'MODEL',
    })
    await ask('I want to build a house')

    expect(publicApi.askAssistant).toHaveBeenCalledWith('I want to build a house', 'en')
    expect(await screen.findByText('You need an urban planning certificate.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Urban planning certificate/ })).toHaveAttribute('href', '/citizen/new/URBANISM_CERTIFICATE')
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    expect(screen.getByText(/AI-generated answer/)).toBeInTheDocument()
  })

  it('words the reply itself when keyword rules found nothing', async () => {
    vi.mocked(publicApi.askAssistant).mockResolvedValue({ answer: null, services: [], source: 'RULES' })
    await ask('What is the capital of France?')

    expect(await screen.findByText(/No service seems to fit/)).toBeInTheDocument()
    expect(screen.queryByText(/AI-generated answer/)).not.toBeInTheDocument()
  })

  it('translates a rejected question', async () => {
    vi.mocked(publicApi.askAssistant).mockRejectedValue(
      new ApiError(429, 'x', 'TOO_MANY_ATTEMPTS'),
    )
    await ask('help')

    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })
})
