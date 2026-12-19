import { act, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LIVE_EVENT, parseFrame } from '../api/liveApi'
import i18n from '../i18n'
import { useLiveReload } from '../hooks/useLiveReload'
import { LiveUpdates } from './LiveUpdates'

vi.mock('react-oidc-context', () => ({ useAuth: () => ({ user: { access_token: 'token' } }) }))

const event = {
  notificationId: 'n-1',
  eventType: 'CASE_INFO_REQUESTED',
  caseId: 'case-1',
  registrationNumber: 'CD-2026-000042',
  link: '/citizen/cases/case-1',
}

/** A fetch whose body streams the given SSE text, then stays open until aborted. */
function streamingFetch(text: string) {
  return vi.fn((_url: string, init: RequestInit) => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(text))
        init.signal?.addEventListener('abort', () => controller.error(new DOMException('aborted', 'AbortError')))
      },
    })
    return Promise.resolve(new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }))
  })
}

describe('parseFrame', () => {
  it('reads named events and ignores comments', () => {
    expect(parseFrame('event: notification\ndata: {"a":1}')).toEqual({ event: 'notification', data: '{"a":1}' })
    expect(parseFrame(': heartbeat')).toBeNull()
  })
})

describe('LiveUpdates', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('announces a pushed notification and tells the pages about it', async () => {
    const fetchMock = streamingFetch(`retry: 5000\n: connected\n\nevent: notification\ndata: ${JSON.stringify(event)}\n\n`)
    vi.stubGlobal('fetch', fetchMock)
    const seen: string[] = []
    const listener = (e: Event) => seen.push((e as CustomEvent<typeof event>).detail.caseId)
    window.addEventListener(LIVE_EVENT, listener)

    render(
      <MemoryRouter>
        <LiveUpdates />
      </MemoryRouter>,
    )

    expect(await screen.findByText('News on CD-2026-000042')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open' })).toHaveAttribute('href', '/citizen/cases/case-1')
    expect(seen).toEqual(['case-1'])
    expect(fetchMock.mock.calls[0]?.[1].headers).toMatchObject({ Authorization: 'Bearer token' })
    window.removeEventListener(LIVE_EVENT, listener)
  })

  it('waits before reconnecting when a stream ends at once, instead of looping', async () => {
    vi.useFakeTimers()
    const fetchMock = vi.fn(() =>
      Promise.resolve(new Response('retry: 5000\n: connected\n\n', { status: 200, headers: { 'Content-Type': 'text/event-stream' } })),
    )
    vi.stubGlobal('fetch', fetchMock)
    try {
      const { unmount } = render(
        <MemoryRouter>
          <LiveUpdates />
        </MemoryRouter>,
      )
      await vi.advanceTimersByTimeAsync(1_000)
      expect(fetchMock).toHaveBeenCalledTimes(1)

      await vi.advanceTimersByTimeAsync(1_500)
      expect(fetchMock).toHaveBeenCalledTimes(2)
      unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  it('reloads a page only for its own case', () => {
    const reload = vi.fn()
    function Page() {
      useLiveReload('case-1', reload)
      return null
    }
    render(<Page />)

    act(() => {
      window.dispatchEvent(new CustomEvent(LIVE_EVENT, { detail: { ...event, caseId: 'case-2' } }))
      window.dispatchEvent(new CustomEvent(LIVE_EVENT, { detail: event }))
    })

    expect(reload).toHaveBeenCalledTimes(1)
  })
})
