import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as documentApi from '../api/documentApi'
import type { RequestType } from '../api/types'
import i18n from '../i18n'
import { PreCheckPanel } from './PreCheckPanel'

vi.mock('react-oidc-context', () => ({ useAuth: () => ({ user: { access_token: 'token' } }) }))
vi.mock('../api/documentApi', () => ({ fetchPreCheck: vi.fn() }))

const type = {
  code: 'TAX_CERTIFICATE',
  formSchema: { fields: [{ name: 'cnp', type: 'TEXT', required: true, label: { ro: 'CNP', en: 'Personal number' } }] },
  requiredDocuments: [{ code: 'ID_CARD', label: { ro: 'Carte de identitate', en: 'Identity card' } }],
} as unknown as RequestType

describe('PreCheckPanel', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    await i18n.changeLanguage('en')
  })

  it('lists warnings and confirmations with translated field names', async () => {
    vi.mocked(documentApi.fetchPreCheck).mockResolvedValue({
      status: 'NEEDS_ATTENTION',
      warningCount: 1,
      documents: [
        {
          documentId: 'd-1',
          fileName: 'buletin.png',
          declaredType: 'ID_CARD',
          status: 'COMPLETED',
          detectedType: 'ID_CARD',
          typeConfidence: 0.9,
          classifier: 'heuristic',
          summary: null,
          expiresOn: '2026-05-12',
          findings: [
            { code: 'TYPE_MATCH', severity: 'INFO', field: null },
            { code: 'NUMBER_NOT_FOUND', severity: 'WARNING', field: 'cnp' },
          ],
        },
      ],
    })

    render(<PreCheckPanel caseId="case-1" type={type} />)

    expect(await screen.findByText('1 point to check')).toBeInTheDocument()
    expect(screen.getByText('Looks like: Identity card (90% confidence)')).toBeInTheDocument()
    expect(screen.getByText('Valid until 12 May 2026')).toBeInTheDocument()
    expect(screen.getByText('"Personal number" from the form was not found in the document.')).toBeInTheDocument()
    expect(screen.getByText('The document type matches the declared one.')).toBeInTheDocument()
    expect(documentApi.fetchPreCheck).toHaveBeenCalledWith('token', 'case-1', expect.anything())
  })
})
