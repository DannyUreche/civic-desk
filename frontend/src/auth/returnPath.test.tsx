import { act, render, screen } from '@testing-library/react'
import type { User } from 'oidc-client-ts'
import { BrowserRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
import { oidcConfig } from './oidcConfig'
import { returnPath } from './returnPath'

const origin = 'http://localhost:5180'

describe('returnPath', () => {
  it('keeps a page of this site, with its query and fragment', () => {
    expect(returnPath('/citizen/new/TAX_CERTIFICATE?step=2#documents', origin)).toBe(
      '/citizen/new/TAX_CERTIFICATE?step=2#documents',
    )
  })

  it('sends anything else to the home page', () => {
    const otherSites = ['//evil.example/login', '/\\evil.example', 'https://evil.example/']
    const resolvingToOtherSites = ['/.//evil.example', '/a/..//evil.example', '/./\\evil.example']
    for (const state of [...otherSites, ...resolvingToOtherSites, 'citizen', '', 42, null, undefined]) {
      expect(returnPath(state, origin)).toBe('/')
    }
  })
})

describe('onSigninCallback', () => {
  afterEach(() => window.history.replaceState({}, '', '/'))

  it('shows the page that started the login and drops the code from the address', () => {
    window.history.replaceState({}, '', '/?code=abc&state=xyz')
    render(
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<p>home page</p>} />
          <Route path="/citizen" element={<p>my requests</p>} />
        </Routes>
      </BrowserRouter>,
    )
    expect(screen.getByText('home page')).toBeInTheDocument()

    act(() => {
      void oidcConfig.onSigninCallback?.({ state: '/citizen' } as User)
    })

    expect(screen.getByText('my requests')).toBeInTheDocument()
    expect(window.location.pathname + window.location.search).toBe('/citizen')
  })
})
