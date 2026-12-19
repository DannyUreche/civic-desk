import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import { DemoAccountsPanel, DemoBanner } from './DemoAccess'

const demo = vi.hoisted(() => ({
  config: { demoPassword: '' },
  auth: { isAuthenticated: false, signinRedirect: vi.fn(() => Promise.resolve()) },
}))
vi.mock('../config', () => ({ config: demo.config }))
vi.mock('react-oidc-context', () => ({ useAuth: () => demo.auth }))

describe('public demo access', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    demo.config.demoPassword = 'demo-4f2a'
    demo.auth.isAuthenticated = false
    await i18n.changeLanguage('en')
  })

  it('shows nothing outside the public demo', () => {
    demo.config.demoPassword = ''
    const { container } = render(<><DemoBanner /><DemoAccountsPanel /></>)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows the shared password and signs in with the username filled in', async () => {
    render(<><DemoBanner /><DemoAccountsPanel /></>)

    expect(screen.getByText(/the data is wiped every night/)).toBeInTheDocument()
    expect(screen.getByText('demo-4f2a')).toBeInTheDocument()
    expect(screen.queryByText('admin')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Sign in as a clerk' }))
    // Back to this page after the login.
    expect(demo.auth.signinRedirect).toHaveBeenCalledWith({ login_hint: 'clerk.taxe', state: '/' })
  })

  it('keeps the banner but hides the accounts once signed in', () => {
    demo.auth.isAuthenticated = true
    render(<><DemoBanner /><DemoAccountsPanel /></>)

    expect(screen.getByText(/Do not upload real documents/)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Try the demo' })).not.toBeInTheDocument()
  })
})
