import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as appointmentApi from '../api/appointmentApi'
import { ApiError } from '../api/http'
import i18n from '../i18n'
import { AppointmentsPage } from './AppointmentsPage'

vi.mock('react-oidc-context', () => ({ useAuth: () => ({ user: { access_token: 'token' } }) }))
vi.mock('../api/caseApi', () => ({ fetchMyCases: vi.fn(() => Promise.resolve({ items: [] })) }))
vi.mock('../api/appointmentApi', async (original) => ({
  ...(await original<typeof import('../api/appointmentApi')>()),
  fetchOpenDays: vi.fn(),
  fetchSlots: vi.fn(),
  fetchMyAppointments: vi.fn(),
  bookAppointment: vi.fn(),
  cancelAppointment: vi.fn(),
}))

const ten = '2026-12-21T08:00:00Z'
const halfPast = '2026-12-21T08:30:00Z'

describe('AppointmentsPage', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    await i18n.changeLanguage('en')
    vi.mocked(appointmentApi.fetchSlots).mockResolvedValue([
      { startsAt: ten, free: 2 },
      { startsAt: halfPast, free: 0 },
    ])
    vi.mocked(appointmentApi.fetchMyAppointments).mockResolvedValue([])
    vi.mocked(appointmentApi.fetchOpenDays).mockResolvedValue(['2026-12-21', '2026-12-22', '2026-12-28'])
  })

  it('offers only the days the server opens, so a public holiday is never shown', async () => {
    render(<MemoryRouter><AppointmentsPage /></MemoryRouter>)

    expect(await screen.findByRole('button', { name: 'Mon 21 Dec' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Mon 28 Dec' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /25 Dec/ })).not.toBeInTheDocument()
    // The slots are requested by an effect of the render that shows the days: wait for it.
    await waitFor(() => expect(appointmentApi.fetchSlots).toHaveBeenCalledWith('TAX', '2026-12-21', expect.anything()))
  })

  it('books a free slot in Romanian time and shows the code', async () => {
    vi.mocked(appointmentApi.bookAppointment).mockResolvedValue({
      id: 'a-1',
      reference: 'P-K7M2QX',
      department: 'URBANISM',
      startsAt: ten,
      desk: 1,
      caseId: null,
      registrationNumber: null,
      topic: null,
      status: 'BOOKED',
    })
    render(
      <MemoryRouter initialEntries={['/appointments?department=URBANISM']}>
        <AppointmentsPage />
      </MemoryRouter>,
    )

    expect(screen.getByRole('radio', { name: 'Urbanism' })).toBeChecked()
    fireEvent.click(await screen.findByRole('button', { name: /10:00/ }))
    expect(screen.getByRole('button', { name: /10:30/ })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Book me at 10:00' }))

    expect(await screen.findByText('Your appointment is booked. Its code: P-K7M2QX')).toBeInTheDocument()
    expect(appointmentApi.bookAppointment).toHaveBeenCalledWith('token', {
      department: 'URBANISM',
      startsAt: ten,
      caseId: null,
      topic: null,
    })
  })

  it('explains a slot taken by someone else in the meantime', async () => {
    vi.mocked(appointmentApi.bookAppointment).mockRejectedValue(new ApiError(409, 'full', 'SLOT_FULL', []))
    render(
      <MemoryRouter>
        <AppointmentsPage />
      </MemoryRouter>,
    )

    fireEvent.click(await screen.findByRole('button', { name: /10:00/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Book me at 10:00' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Every desk is booked at this time')
    await waitFor(() => expect(appointmentApi.fetchSlots).toHaveBeenCalledTimes(2))
  })
})
