import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as backOfficeApi from '../api/backOfficeApi'
import { ApiError } from '../api/http'
import type { BackOfficeCase, RequestType } from '../api/types'
import i18n from '../i18n'
import { BackOfficeCasePage } from './BackOfficeCasePage'

vi.mock('react-oidc-context', () => ({ useAuth: () => ({ user: { access_token: 'token' } }) }))
vi.mock('../api/backOfficeApi')
vi.mock('../api/documentApi', () => ({
  fetchStaffDocuments: vi.fn(() => Promise.resolve([])),
  fetchPreCheck: vi.fn(() => new Promise(() => {})),
  fetchCopilot: vi.fn(() => new Promise(() => {})), // the copilot panel stays loading here
  downloadDocument: vi.fn(),
}))
vi.mock('../api/caseApi', () => ({
  fetchRequestType: vi.fn(() =>
    Promise.resolve({
      code: 'URBANISM_CERTIFICATE',
      formSchema: { fields: [{ name: 'address', type: 'TEXT', required: true, label: { ro: 'Adresa', en: 'Address' } }] },
      requiredDocuments: [],
    } as unknown as RequestType),
  ),
}))

function caseWith(overrides: Partial<BackOfficeCase>): BackOfficeCase {
  return {
    id: 'case-1',
    registrationNumber: 'CD-2026-000042',
    requestTypeCode: 'URBANISM_CERTIFICATE',
    requestTypeName: { ro: 'Certificat de urbanism', en: 'Urban planning certificate' },
    department: 'URBANISM',
    status: 'IN_REVIEW',
    applicantName: 'Ion Popescu',
    applicantEmail: 'ion@example.ro',
    formData: { address: 'Str. Mare 1' },
    feeAmount: 50,
    paymentReference: 'SIM-1',
    paidAt: '2026-12-01T10:00:00Z',
    submittedAt: '2026-12-01T10:00:00Z',
    slaDueAt: '2026-12-31T10:00:00Z',
    slaState: 'ON_TRACK',
    requiresApproval: true,
    assigneeName: null,
    proposedByName: null,
    proposedDecision: null,
    decisionReason: null,
    timeline: [],
    allowedActions: [],
    version: 1,
    ...overrides,
  }
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/back-office/cases/case-1']}>
      <Routes>
        <Route path="/back-office/cases/:id" element={<BackOfficeCasePage />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('BackOfficeCasePage', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    await i18n.changeLanguage('ro')
  })

  it('offers only the actions the API allows', async () => {
    vi.mocked(backOfficeApi.fetchBackOfficeCase).mockResolvedValue(caseWith({ allowedActions: ['CLAIM'] }))
    renderPage()

    expect(await screen.findByRole('button', { name: 'Preia cererea' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Trimite spre aprobare' })).not.toBeInTheDocument()
    expect(screen.getByText('În termen')).toBeInTheDocument()
    expect(screen.getByText('Str. Mare 1')).toBeInTheDocument()
  })

  it('shows the clerk proposal to a head of department and confirms it', async () => {
    const pending = caseWith({
      status: 'PENDING_APPROVAL',
      proposedByName: 'Maria Ionescu',
      proposedDecision: 'REJECT',
      decisionReason: 'Zonă protejată.',
      allowedActions: ['CONFIRM', 'RETURN'],
    })
    vi.mocked(backOfficeApi.fetchBackOfficeCase).mockResolvedValue(pending)
    vi.mocked(backOfficeApi.approveCase).mockResolvedValue({ ...pending, status: 'REJECTED', allowedActions: [] })
    renderPage()

    expect(await screen.findByText('Maria Ionescu propune: Respingere')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Aprobă propunerea' }))
    expect(backOfficeApi.approveCase).toHaveBeenCalledWith('token', 'case-1', 'CONFIRM', '')
  })

  it('translates a business rule refused by the server', async () => {
    vi.mocked(backOfficeApi.fetchBackOfficeCase).mockResolvedValue(caseWith({ allowedActions: ['CLAIM'] }))
    vi.mocked(backOfficeApi.claimCase).mockRejectedValue(new ApiError(409, 'conflict', 'ALREADY_ASSIGNED', []))
    renderPage()

    await userEvent.click(await screen.findByRole('button', { name: 'Preia cererea' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Cererea a fost deja preluată de alt funcționar.')
  })
})
