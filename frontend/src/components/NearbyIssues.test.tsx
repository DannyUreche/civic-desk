import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as issueApi from '../api/issueApi'
import i18n from '../i18n'
import { NearbyIssues } from './NearbyIssues'
import { SimilarIssuesPanel } from './SimilarIssuesPanel'

vi.mock('react-oidc-context', () => ({ useAuth: () => ({ user: { access_token: 'token' } }) }))
vi.mock('../api/issueApi', () => ({ fetchNearbyIssues: vi.fn(), supportIssue: vi.fn(), fetchIssueContext: vi.fn() }))

const location = { lat: 47.6412, lng: 26.2457 }

const issue = (id: string, extra: Partial<issueApi.NearbyIssue> = {}): issueApi.NearbyIssue => ({
  id,
  category: 'POTHOLE',
  distanceMeters: 12,
  reportedOn: '2026-12-01',
  supporters: 2,
  supportedByMe: false,
  mine: false,
  ...extra,
})

describe('NearbyIssues', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    await i18n.changeLanguage('en')
  })

  it('offers to support an open report nearby instead of filing a duplicate', async () => {
    vi.mocked(issueApi.fetchNearbyIssues).mockResolvedValue([issue('a'), issue('b', { mine: true })])
    vi.mocked(issueApi.supportIssue).mockResolvedValue({ supporters: 3 })

    render(
      <MemoryRouter>
        <NearbyIssues location={location} category="POTHOLE" />
      </MemoryRouter>,
    )

    expect(await screen.findByRole('heading', { name: 'There are already 2 open reports of this nearby' })).toBeInTheDocument()
    expect(screen.getByText('Your own report')).toBeInTheDocument()
    expect(vi.mocked(issueApi.fetchNearbyIssues)).toHaveBeenCalledWith('token', location, 'POTHOLE', expect.any(AbortSignal))

    await userEvent.click(screen.getByRole('button', { name: 'Support this report' }))

    expect(await screen.findByRole('status')).toHaveTextContent('The report now has 3 supporters besides its author.')
    expect(vi.mocked(issueApi.supportIssue)).toHaveBeenCalledWith('token', 'a')
  })

  it('asks nothing until both the place and the category are known', () => {
    render(
      <MemoryRouter>
        <NearbyIssues location={location} category={null} />
      </MemoryRouter>,
    )

    expect(vi.mocked(issueApi.fetchNearbyIssues)).not.toHaveBeenCalled()
    expect(screen.queryByRole('heading')).not.toBeInTheDocument()
  })
})

describe('SimilarIssuesPanel', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    await i18n.changeLanguage('en')
  })

  it('shows the supporters and links the similar reports', async () => {
    vi.mocked(issueApi.fetchIssueContext).mockResolvedValue({
      supporters: 4,
      nearby: [{ id: 'c-2', registrationNumber: 'CD-2026-000042', status: 'IN_REVIEW', distanceMeters: 8, supporters: 0 }],
    })

    render(
      <MemoryRouter>
        <SimilarIssuesPanel caseId="c-1" />
      </MemoryRouter>,
    )

    expect(await screen.findByText('4 more citizens support this report.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'CD-2026-000042' })).toHaveAttribute('href', '/back-office/cases/c-2')
  })
})
