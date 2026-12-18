import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as analyticsApi from '../api/analyticsApi'
import i18n from '../i18n'
import { AnalyticsPage } from './AnalyticsPage'

vi.mock('react-oidc-context', () => ({ useAuth: () => ({ user: { access_token: 'token' } }) }))
vi.mock('../api/analyticsApi', async (original) => ({
  ...(await original<typeof import('../api/analyticsApi')>()),
  fetchProcessReport: vi.fn(),
}))

describe('AnalyticsPage', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
    vi.mocked(analyticsApi.fetchProcessReport).mockResolvedValue({
      days: 90,
      submitted: 40,
      decided: 30,
      medianDaysToDecision: 3.5,
      phases: [
        { phase: 'PRE_CHECK', finished: 40, medianHours: 0.1, p90Hours: 0.2, current: 0, oldestCurrentHours: null },
        { phase: 'QUEUE', finished: 35, medianHours: 60, p90Hours: 120, current: 5, oldestCurrentHours: 200 },
        { phase: 'CLERK', finished: 30, medianHours: 6, p90Hours: 20, current: 2, oldestCurrentHours: 10 },
      ],
      types: [{ requestType: 'TAX_CERTIFICATE', submitted: 40, decided: 30, medianDays: 3.5, onTimePercent: 90 }],
      stuck: [
        { caseId: 'c-1', registrationNumber: 'CD-2026-000001', requestType: 'TAX_CERTIFICATE', phase: 'QUEUE', hours: 200, assigneeName: null },
      ],
    })
  })

  it('names the slowest phase and links the request waiting longest', async () => {
    render(
      <MemoryRouter>
        <AnalyticsPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText('Slowest phase: In the department queue (3 days median).')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'CD-2026-000001' })).toHaveAttribute('href', '/back-office/cases/c-1')
    expect(screen.getByText('3.5 days')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Last 30 days' }))
    expect(analyticsApi.fetchProcessReport).toHaveBeenLastCalledWith('token', 30, expect.anything())
  })
})
