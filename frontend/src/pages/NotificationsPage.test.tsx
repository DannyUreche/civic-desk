import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as notificationApi from '../api/notificationApi'
import type { AppNotification } from '../api/notificationApi'
import i18n from '../i18n'
import { NotificationsPage } from './NotificationsPage'

vi.mock('react-oidc-context', () => ({ useAuth: () => ({ user: { access_token: 'token' } }) }))
vi.mock('../api/notificationApi', async (importOriginal) => ({
  ...(await importOriginal<typeof notificationApi>()),
  fetchNotifications: vi.fn(),
  markRead: vi.fn(() => Promise.resolve()),
  markAllRead: vi.fn(() => Promise.resolve()),
}))

const unread: AppNotification = {
  id: 'n-1',
  eventType: 'CASE_INFO_REQUESTED',
  caseId: 'case-1',
  registrationNumber: 'CD-2026-000042',
  titleRo: 'Cererea CD-2026-000042 necesită completări',
  titleEn: 'Request CD-2026-000042 needs more information',
  bodyRo: 'Vă rugăm să trimiteți completările.',
  bodyEn: 'Please send the requested information.',
  link: '/citizen/cases/case-1',
  createdAt: '2026-12-09T10:00:00Z',
  read: false,
}

describe('NotificationsPage', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    await i18n.changeLanguage('ro')
  })

  it('shows notifications in the current language and marks one as read', async () => {
    vi.mocked(notificationApi.fetchNotifications).mockResolvedValue([unread, { ...unread, id: 'n-2', read: true }])
    render(
      <MemoryRouter>
        <NotificationsPage />
      </MemoryRouter>,
    )

    const items = await screen.findAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(within(items[0]!).getByRole('heading')).toHaveTextContent('Necitită: Cererea CD-2026-000042 necesită completări')
    expect(within(items[0]!).getByRole('link', { name: 'Deschide cererea' })).toHaveAttribute('href', '/citizen/cases/case-1')
    // Read notifications have no "mark as read" button.
    expect(within(items[1]!).queryByRole('button')).not.toBeInTheDocument()

    await userEvent.click(within(items[0]!).getByRole('button', { name: 'Marchează ca citită' }))
    expect(notificationApi.markRead).toHaveBeenCalledWith('token', 'n-1')
  })

  it('says so when there is nothing to show', async () => {
    vi.mocked(notificationApi.fetchNotifications).mockResolvedValue([])
    render(
      <MemoryRouter>
        <NotificationsPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText('Nu aveți notificări.')).toBeInTheDocument()
  })
})
