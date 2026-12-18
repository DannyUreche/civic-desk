import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/http'
import * as publicApi from '../api/publicApi'
import i18n from '../i18n'
import { TrackPage } from './TrackPage'
import { VerifyPage } from './VerifyPage'

vi.mock('../api/publicApi', async (importOriginal) => ({
  ...(await importOriginal<typeof publicApi>()),
  trackCase: vi.fn(),
  verifyCertificate: vi.fn(),
}))

describe('public pages', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    await i18n.changeLanguage('en')
  })

  it('tracks a request with number and access code', async () => {
    vi.mocked(publicApi.trackCase).mockResolvedValue({
      registrationNumber: 'CD-2026-000042',
      requestTypeName: { ro: 'Certificat fiscal', en: 'Tax certificate' },
      status: 'IN_REVIEW',
      submittedAt: '2026-12-01T10:00:00Z',
      slaDueAt: '2026-12-31T10:00:00Z',
      closedAt: null,
      steps: [{ type: 'SUBMITTED', status: 'SUBMITTED', at: '2026-12-01T10:00:00Z' }],
    })
    render(<MemoryRouter><TrackPage /></MemoryRouter>)

    await userEvent.type(screen.getByLabelText('Registration number'), 'CD-2026-000042')
    await userEvent.type(screen.getByLabelText('Access code'), 'ABCD2345')
    await userEvent.click(screen.getByRole('button', { name: 'Check' }))

    expect(publicApi.trackCase).toHaveBeenCalledWith('CD-2026-000042', 'ABCD2345')
    expect(await screen.findByText('Tax certificate')).toBeInTheDocument()
    expect(screen.getByText('Request submitted')).toBeInTheDocument()
  })

  it('does not say whether the number or the code was wrong', async () => {
    vi.mocked(publicApi.trackCase).mockRejectedValue(new ApiError(404, 'x', 'NOT_FOUND'))
    render(<MemoryRouter><TrackPage /></MemoryRouter>)

    await userEvent.type(screen.getByLabelText('Registration number'), 'CD-2026-000042')
    await userEvent.type(screen.getByLabelText('Access code'), 'WRONG')
    await userEvent.click(screen.getByRole('button', { name: 'Check' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('No request matches this number and code')
  })

  it('verifies a certificate and compares the file fingerprint in the browser', async () => {
    const file = new File(['%PDF-1.7 certificate'], 'c.pdf', { type: 'application/pdf' })
    vi.mocked(publicApi.verifyCertificate).mockResolvedValue({
      certificateNumber: 'CERT-2026-000042',
      registrationNumber: 'CD-2026-000042',
      requestTypeNameRo: 'Certificat fiscal',
      requestTypeNameEn: 'Tax certificate',
      holderInitials: 'I. P.',
      issuedAt: '2026-12-09T10:00:00Z',
      sha256: await publicApi.sha256Hex(file),
      signerSubject: 'CivicDesk certificate signing',
      signerFingerprint: 'ab'.repeat(32),
    })
    render(
      <MemoryRouter initialEntries={['/verify/K7QM2XPRT9WD']}>
        <Routes>
          <Route path="/verify/:code" element={<VerifyPage />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByText('✓ Authentic certificate, issued through CivicDesk.')).toBeInTheDocument()
    expect(screen.getByText('I. P.')).toBeInTheDocument()
    expect(screen.getByText('CivicDesk certificate signing')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /signing certificate/ })).toHaveAttribute(
      'href',
      expect.stringContaining('/api/public/certificates/signing-certificate'),
    )

    await userEvent.upload(screen.getByLabelText('Also check the PDF file (optional)'), file)
    expect(await screen.findByText('✓ The file is identical to the issued certificate.')).toBeInTheDocument()

    await userEvent.upload(
      screen.getByLabelText('Also check the PDF file (optional)'),
      new File(['%PDF-1.7 forged'], 'f.pdf', { type: 'application/pdf' }),
    )
    expect(await screen.findByText(/The file differs/)).toBeInTheDocument()
  })

  it('warns when the code does not exist', async () => {
    vi.mocked(publicApi.verifyCertificate).mockRejectedValue(new ApiError(404, 'x', 'NOT_FOUND'))
    render(
      <MemoryRouter initialEntries={['/verify/NOPE']}>
        <Routes>
          <Route path="/verify/:code" element={<VerifyPage />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByRole('alert')).toHaveTextContent('The document may be forged')
  })
})
