import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as publicApi from '../api/publicApi'
import i18n from '../i18n'
import { TransparencyPage } from './TransparencyPage'

vi.mock('../api/publicApi', async (original) => ({
  ...(await original<typeof import('../api/publicApi')>()),
  fetchOpenData: vi.fn(),
  fetchAuditAnchors: vi.fn(),
}))

const row = (department: string, submitted: number, open: number, onTimePercent: number | null) => ({
  month: '2026-11',
  department,
  requestType: `${department}_TYPE`,
  submitted,
  approved: submitted - open,
  rejected: 0,
  open,
  medianDays: 2,
  onTimePercent,
})

describe('TransparencyPage', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
    vi.mocked(publicApi.fetchOpenData).mockResolvedValue([row('TAX', 10, 0, 100), row('URBANISM', 6, 2, 50)])
    vi.mocked(publicApi.fetchAuditAnchors).mockResolvedValue([
      { day: '2026-12-17', lastEntryId: 42, lastHash: 'ab'.repeat(32), entries: 42, anchoredAt: '2026-12-18T00:01:00Z' },
    ])
  })

  it('sums services per month, weighting the on-time share by resolved requests', async () => {
    render(<TransparencyPage />)

    const november = (await screen.findByRole('rowheader', { name: /november 2026/i })).closest('tr')!
    // 10 + 6 submitted; on time: (10 * 100% + 4 * 50%) / 14 resolved = 86%.
    expect(within(november).getAllByRole('cell').map((c) => c.textContent)).toEqual(['16', '14', '0', '2', '86%'])
    expect(screen.getByText('ab'.repeat(32))).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Download CSV' })).toHaveAttribute(
      'href',
      expect.stringContaining('/api/public/open-data/requests.csv'),
    )
  })

  it('filters by department', async () => {
    render(<TransparencyPage />)
    await screen.findByRole('rowheader', { name: /november 2026/i })

    await userEvent.selectOptions(screen.getByLabelText('Department'), 'URBANISM')

    const november = screen.getByRole('rowheader', { name: /november 2026/i }).closest('tr')!
    expect(within(november).getAllByRole('cell').map((c) => c.textContent)).toEqual(['6', '4', '0', '2', '50%'])
  })
})
