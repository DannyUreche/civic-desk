import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as dossierApi from '../api/dossierApi'
import type { ApplicationItem, DossierApplication, Requirement } from '../api/dossierApi'
import i18n from '../i18n'
import { ApplicationPage } from './ApplicationPage'

vi.mock('react-oidc-context', () => ({ useAuth: () => ({ user: { access_token: 'token' } }) }))
vi.mock('../api/dossierApi', async (importOriginal) => ({
  ...(await importOriginal<typeof dossierApi>()),
  fetchApplication: vi.fn(),
  uploadApplicationFile: vi.fn(),
}))

function requirement(id: string, name: string, extra: Partial<Requirement> = {}): Requirement {
  return {
    id, position: 1, name, kind: 'OTHER', required: true, maxAgeMonths: null, mustBeValid: false,
    maxPages: null, nameMustMatch: false, instructions: null, ...extra,
  }
}

const medical: ApplicationItem = {
  requirement: requirement('r-1', 'Adeverință medicală', { kind: 'MEDICAL_CERTIFICATE', maxAgeMonths: 3 }),
  state: 'ERROR',
  file: {
    id: 'f-1', fileName: 'adeverinta.pdf', contentType: 'application/pdf', sizeBytes: 1000,
    uploadedAt: '2026-12-10T10:00:00Z', checkStatus: 'ERROR', detectedKind: 'MEDICAL_CERTIFICATE', classifier: 'heuristic',
    findings: [
      { code: 'KIND_MATCH', severity: 'INFO', date: null, limit: null, count: null, kind: 'MEDICAL_CERTIFICATE' },
      { code: 'TOO_OLD', severity: 'ERROR', date: '2026-07-12', limit: 3, count: null, kind: null },
    ],
  },
}

const application: DossierApplication = {
  id: 'a-1',
  status: 'DRAFT',
  applicantName: 'Ion Popescu',
  createdAt: '2026-12-10T09:00:00Z',
  submittedAt: null,
  dossier: { code: 'D-ABC234', organization: 'Nordic Services SRL', title: 'Operator call-center', deadline: null, open: true },
  items: [medical, { requirement: requirement('r-2', 'Cazier judiciar'), state: 'MISSING', file: null }],
  summary: { requiredCount: 2, okCount: 0, warningCount: 0, errorCount: 1, missingCount: 1, percent: 0, canSubmit: false },
}

function renderPage() {
  render(
    <MemoryRouter initialEntries={['/citizen/dossiers/a-1']}>
      <Routes>
        <Route path="/citizen/dossiers/:id" element={<ApplicationPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('ApplicationPage', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    await i18n.changeLanguage('ro')
  })

  it('explains in plain words what the candidate still has to do', async () => {
    vi.mocked(dossierApi.fetchApplication).mockResolvedValue(application)
    render(
      <MemoryRouter initialEntries={['/citizen/dossiers/a-1']}>
        <Routes>
          <Route path="/citizen/dossiers/:id" element={<ApplicationPage />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Dosarul tău: Operator call-center')
    // The agent's message lists the problem with its date and the missing document.
    const todo = screen.getByRole('heading', { name: 'Mesaj de la agent' }).closest('section')!
    expect(todo).toHaveTextContent('Ca dosarul să fie bun, mai ai 2 lucruri de făcut:')
    expect(todo).toHaveTextContent('Adeverință medicală: Emis pe 12 iul. 2026: are peste 3 luni. Cere unul nou.')
    expect(todo).toHaveTextContent('Cazier judiciar: lipsește.')
    // The row shows the verdict as text, not colour alone, and the rule in words.
    const row = within(screen.getByRole('heading', { level: 3, name: 'Adeverință medicală' }).closest('li')!)
    expect(row.getByText('Nu respectă cerința')).toBeInTheDocument()
    expect(row.getByText('emis în ultimele 3 luni')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Trimite dosarul angajatorului' })).toBeDisabled()
  })

  it('shows the agent working step by step, then its verdict', async () => {
    vi.mocked(dossierApi.fetchApplication).mockResolvedValue(application)
    let answer: (a: DossierApplication) => void = () => {}
    vi.mocked(dossierApi.uploadApplicationFile).mockReturnValue(new Promise((resolve) => (answer = resolve)))
    renderPage()

    const input = await screen.findByLabelText(/Încarcă.*Cazier judiciar/)
    await userEvent.upload(input, new File(['%PDF-1.4'], 'cazier.pdf', { type: 'application/pdf' }))

    // While the server checks the file, the steps are announced one at a time.
    expect(await screen.findByText('Citesc documentul', { selector: '[role=status]' })).toBeInTheDocument()

    const checked: ApplicationItem = {
      requirement: application.items[1]!.requirement,
      state: 'OK',
      file: { ...medical.file!, id: 'f-2', fileName: 'cazier.pdf', checkStatus: 'OK', findings: [] },
    }
    answer({ ...application, items: [medical, checked] })

    const row = within((await screen.findByText('cazier.pdf', {}, { timeout: 3000 })).closest('li')!)
    expect(row.getByText('Corect')).toBeInTheDocument()
  })
})
