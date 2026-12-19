import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AuthContextProps } from 'react-oidc-context'
import { MemoryRouter } from 'react-router'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from './App'
import i18n from './i18n'

const authState: Partial<AuthContextProps> = {}

vi.mock('react-oidc-context', () => ({
  useAuth: () => authState,
}))

vi.mock('./api/caseApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./api/caseApi')>()),
  fetchRequestTypes: vi.fn(() =>
    Promise.resolve([
      {
        code: 'URBANISM_CERTIFICATE',
        name: { ro: 'Certificat de urbanism', en: 'Urban planning certificate' },
        description: { ro: 'Pentru construcții', en: 'For building works' },
        department: 'URBANISM',
        slaDays: 30,
        fee: 50,
        processKey: 'civicCase',
        requiresApproval: true,
        formSchema: { fields: [] },
        requiredDocuments: [],
        active: true,
        version: 0,
      },
    ]),
  ),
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
  // Pages are loaded lazily (App.tsx). Load the ones opened here up front: their first transform, slow on a
  // busy machine, must not count against findBy's one-second wait.
  beforeAll(async () => {
    await Promise.all([
      import('./pages/BackOfficeQueuePage'),
      import('./pages/ServicesCatalogPage'),
      import('./pages/TrackPage'),
    ])
  }, 30_000)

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
    await userEvent.click(screen.getByRole('button', { name: 'English' }))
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

  it('shows the back office and its menu entry to a clerk', async () => {
    Object.assign(authState, { isAuthenticated: true, user: { access_token: fakeToken(['CLERK']) } })
    renderAt('/back-office')
    expect(await screen.findByRole('heading', { level: 1, name: 'Back office' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Administrare' })).not.toBeInTheDocument()
  })

  it('titles every page after its heading', async () => {
    renderAt('/track')
    await waitFor(() => expect(document.title).toBe('Verifică stadiul unei cereri · CivicDesk'))
  })

  it('moves the focus to the new page after a navigation', async () => {
    renderAt('/')
    await userEvent.click(screen.getByRole('link', { name: 'Verifică o cerere' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Verifică stadiul unei cereri' })).toBeInTheDocument()
    expect(screen.getByRole('main')).toHaveFocus()
  })

  it('lists the public services from the request types, without login', async () => {
    renderAt('/services')
    expect(await screen.findByRole('heading', { level: 2, name: 'Certificat de urbanism' })).toBeInTheDocument()
    expect(screen.getByText('30 de zile')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Depune cererea: Certificat de urbanism' })).toHaveAttribute(
      'href',
      '/citizen/new/URBANISM_CERTIFICATE',
    )
  })
})
