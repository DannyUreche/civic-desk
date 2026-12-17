import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as publicApi from '../api/publicApi'
import i18n from '../i18n'
import { IssueMapPage } from './IssueMapPage'

vi.mock('../api/publicApi', async (importOriginal) => ({
  ...(await importOriginal<typeof publicApi>()),
  fetchIssueMap: vi.fn(),
}))

// Leaflet needs a real layout engine; the test checks the page around it.
vi.mock('../components/IssueMap', () => ({
  IssueMap: ({ pins }: { pins: publicApi.IssuePin[] }) => <div data-testid="map">{pins.length} pins</div>,
}))

const pins: publicApi.IssuePin[] = [
  { category: 'POTHOLE', lat: 47.6412, lng: 26.2457, resolved: false, reportedOn: '2026-12-01', reports: 1 },
  { category: 'LIGHTING', lat: 47.65, lng: 26.25, resolved: true, reportedOn: '2026-11-20', reports: 1 },
  { category: 'POTHOLE', lat: 47.66, lng: 26.26, resolved: true, reportedOn: '2026-10-02', reports: 1 },
]

describe('IssueMapPage', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    await i18n.changeLanguage('en')
  })

  it('shows the reported issues and filters them', async () => {
    vi.mocked(publicApi.fetchIssueMap).mockResolvedValue(pins)
    render(<MemoryRouter><IssueMapPage /></MemoryRouter>)

    expect(await screen.findByText('3 issues shown, 1 open')).toBeInTheDocument()
    expect(screen.getByTestId('map')).toHaveTextContent('3 pins')

    await userEvent.selectOptions(screen.getByLabelText('Category'), 'POTHOLE')
    await userEvent.selectOptions(screen.getByLabelText('State'), 'RESOLVED')

    expect(screen.getByText('1 issue shown, 0 open')).toBeInTheDocument()
    const rows = within(screen.getByRole('table')).getAllByRole('row')
    expect(rows).toHaveLength(2)
    expect(rows[1]).toHaveTextContent('Pothole')
    expect(rows[1]).toHaveTextContent('Solved')
  })

  it('says so when the map cannot be loaded', async () => {
    vi.mocked(publicApi.fetchIssueMap).mockRejectedValue(new Error('down'))
    render(<MemoryRouter><IssueMapPage /></MemoryRouter>)

    expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded')
  })
})
