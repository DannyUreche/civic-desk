import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as documentApi from '../api/documentApi'
import type { RequestType } from '../api/types'
import i18n from '../i18n'
import { CopilotPanel } from './CopilotPanel'

vi.mock('react-oidc-context', () => ({ useAuth: () => ({ user: { access_token: 'token' } }) }))
vi.mock('../api/documentApi', () => ({ fetchCopilot: vi.fn() }))

const type = {
  code: 'TAX_CERTIFICATE',
  formSchema: { fields: [{ name: 'cnp', type: 'TEXT', required: true, label: { ro: 'CNP', en: 'Personal number' } }] },
  requiredDocuments: [
    { code: 'ID_CARD', label: { ro: 'Carte de identitate', en: 'Identity card' } },
    { code: 'DEED', label: { ro: 'Act de proprietate', en: 'Property deed' } },
  ],
} as unknown as RequestType

describe('CopilotPanel', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    await i18n.changeLanguage('en')
  })

  it('words rule points itself and builds the draft from them', async () => {
    vi.mocked(documentApi.fetchCopilot).mockResolvedValue({
      summary: null,
      draft: null,
      source: 'rules',
      points: [
        { code: 'MISSING_DOCUMENT', document: 'DEED', field: null, fileName: null },
        { code: 'NUMBER_NOT_FOUND', document: 'ID_CARD', field: 'cnp', fileName: 'buletin.png' },
      ],
    })
    const onUseDraft = vi.fn()

    render(<CopilotPanel caseId="c-1" type={type} onUseDraft={onUseDraft} />)

    expect(await screen.findByText(/Property deed: the required document is missing/)).toBeInTheDocument()
    expect(screen.getByText(/"Personal number" from the form was not found/)).toBeInTheDocument()
    expect(documentApi.fetchCopilot).toHaveBeenCalledWith('token', 'c-1', 'en', expect.anything())
    fireEvent.click(screen.getByRole('button', { name: /request-information box/ }))
    const draft = onUseDraft.mock.calls[0]?.[0] as string
    expect(draft).toContain('- Property deed: the required document is missing.')
    expect(draft).toContain('Thank you!')
  })

  it("uses the model's summary and draft when there is one", async () => {
    vi.mocked(documentApi.fetchCopilot).mockResolvedValue({
      summary: 'Tax certificate for a sale; the deed is missing.',
      draft: 'Hello, please upload the property deed.',
      source: 'model',
      points: [{ code: 'MISSING_DOCUMENT', document: 'DEED', field: null, fileName: null }],
    })
    const onUseDraft = vi.fn()

    render(<CopilotPanel caseId="c-1" type={type} onUseDraft={onUseDraft} />)

    expect(await screen.findByText('Tax certificate for a sale; the deed is missing.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /request-information box/ }))
    expect(onUseDraft).toHaveBeenCalledWith('Hello, please upload the property deed.')
  })

  it('says when there is nothing to check and offers no draft', async () => {
    vi.mocked(documentApi.fetchCopilot).mockResolvedValue({ summary: null, draft: null, source: 'rules', points: [] })

    render(<CopilotPanel caseId="c-1" type={type} onUseDraft={vi.fn()} />)

    expect(await screen.findByText('Nothing else to check was found.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /request-information box/ })).not.toBeInTheDocument()
  })
})
