import { render, screen } from '@testing-library/react'
import { lazy, type ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../i18n'
import { PageFrame } from './PageFrame'

describe('PageFrame', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })
  afterEach(() => vi.restoreAllMocks())

  it('shows a skeleton while the page chunk loads, then the page', async () => {
    let resolve: (module: { default: () => ReactElement }) => void = () => {}
    const Page = lazy(() => new Promise<{ default: () => ReactElement }>((done) => (resolve = done)))
    render(
      <PageFrame>
        <Page />
      </PageFrame>,
    )
    expect(screen.getByRole('status')).toHaveTextContent('Loading...')

    resolve({ default: () => <h1>Track a request</h1> })
    expect(await screen.findByRole('heading', { name: 'Track a request' })).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('offers a reload when the page chunk cannot be fetched (offline, or a new version deployed)', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const Page = lazy(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module')))
    render(
      <PageFrame>
        <Page />
      </PageFrame>,
    )
    expect(await screen.findByRole('alert')).toHaveTextContent('This page could not be loaded.')
    expect(screen.getByRole('button', { name: 'Reload the page' })).toBeInTheDocument()
    expect(logged).toHaveBeenCalled()
  })

  it('keeps the rest of the app when a page fails to render', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    function Broken(): ReactElement {
      throw new Error('render failed')
    }
    render(
      <>
        <nav>Menu</nav>
        <PageFrame>
          <Broken />
        </PageFrame>
      </>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('This page could not be loaded.')
    expect(screen.getByRole('navigation')).toHaveTextContent('Menu')
  })
})
