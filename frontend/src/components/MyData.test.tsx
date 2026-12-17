import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as accountApi from '../api/accountApi'
import i18n from '../i18n'
import { MyData } from './MyData'

const auth = { user: { access_token: 'token' }, removeUser: vi.fn(), signinRedirect: vi.fn() }
const config = vi.hoisted(() => ({ demoPassword: '' }))
vi.mock('../config', () => ({ config }))
vi.mock('react-oidc-context', () => ({ useAuth: () => auth }))
vi.mock('../api/accountApi', () => ({ exportMyData: vi.fn(), eraseMyAccount: vi.fn() }))

describe('MyData', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    config.demoPassword = ''
    await i18n.changeLanguage('en')
  })

  it('downloads one file with the data of every service', async () => {
    vi.mocked(accountApi.exportMyData).mockResolvedValue({ cases: [], documents: [], notifications: [] })
    const createObjectURL = vi.fn(() => 'blob:x')
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    render(<MyData canErase />)

    await userEvent.click(screen.getByRole('button', { name: 'Download my data (JSON)' }))

    expect(accountApi.exportMyData).toHaveBeenCalledWith('token')
    expect(createObjectURL).toHaveBeenCalledOnce()
    expect(click).toHaveBeenCalledOnce()
  })

  it('erases the app data first, then sends the citizen to Keycloak to delete the login', async () => {
    vi.mocked(accountApi.eraseMyAccount).mockResolvedValue({ draftsDeleted: 1, requestsKept: 2 })
    render(<MyData canErase />)

    await userEvent.click(screen.getByRole('button', { name: 'Delete my account…' }))
    const confirm = screen.getByRole('button', { name: 'Delete my data and continue' })
    expect(confirm).toBeDisabled()
    await userEvent.click(screen.getByLabelText('I understand that this cannot be undone.'))
    await userEvent.click(confirm)

    expect(accountApi.eraseMyAccount).toHaveBeenCalledWith('token')
    expect(auth.removeUser).toHaveBeenCalledOnce()
    expect(auth.signinRedirect).toHaveBeenCalledWith({ extraQueryParams: { kc_action: 'delete_account' } })
  })

  it('offers no erasure in the public demo, whose accounts are shared', () => {
    config.demoPassword = 'public'
    render(<MyData canErase />)

    expect(screen.getByRole('button', { name: 'Download my data (JSON)' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete my account…' })).not.toBeInTheDocument()
  })
})
