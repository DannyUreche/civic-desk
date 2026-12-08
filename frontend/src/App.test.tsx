import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AuthContextProps } from 'react-oidc-context'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from './App'
import i18n from './i18n'

const authState: Partial<AuthContextProps> = {}

vi.mock('react-oidc-context', () => ({
  useAuth: () => authState,
}))

function fakeToken(roles: string[]): string {
  const payload = btoa(JSON.stringify({ realm_access: { roles } }))
  return `e30.${payload}.sig`
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

describe('App', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('ro')
    Object.assign(authState, {
      isLoading: false,
      isAuthenticated: false,
      user: undefined,
      error: undefined,
      signinRedirect: vi.fn(),
      signoutRedirect: vi.fn(),
    })
  })

  it('shows the public home page in Romanian with a login button', () => {
    renderAt('/')
    expect(screen.getByRole('heading', { level: 1, name: 'Bine ați venit la CivicDesk' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Autentificare' })).toBeInTheDocument()
  })

  it('switches the UI to English', async () => {
    renderAt('/')
    await userEvent.click(screen.getByRole('button', { name: 'Switch to English' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Welcome to CivicDesk' })).toBeInTheDocument()
    expect(document.documentElement.lang).toBe('en')
  })

  it('asks anonymous users to log in on protected pages', () => {
    renderAt('/back-office')
    expect(screen.getByRole('heading', { name: /autentificați/i })).toBeInTheDocument()
  })

  it('denies a citizen access to the back office', () => {
    Object.assign(authState, { isAuthenticated: true, user: { access_token: fakeToken(['CITIZEN']) } })
    renderAt('/back-office')
    expect(screen.getByRole('heading', { name: 'Acces interzis' })).toBeInTheDocument()
  })

  it('shows the back office and its menu entry to a clerk', () => {
    Object.assign(authState, { isAuthenticated: true, user: { access_token: fakeToken(['CLERK']) } })
    renderAt('/back-office')
    expect(screen.getByRole('heading', { level: 1, name: 'Back office' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Administrare' })).not.toBeInTheDocument()
  })
})
