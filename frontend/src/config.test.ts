import { afterEach, describe, expect, it, vi } from 'vitest'

async function loadConfig() {
  vi.resetModules()
  return (await import('./config')).config
}

describe('config', () => {
  afterEach(() => {
    delete window.__CIVICDESK_CONFIG__
  })

  it('prefers the values written by the container at start-up', async () => {
    window.__CIVICDESK_CONFIG__ = { caseApiUrl: 'http://case.civicdesk.localhost:8090' }

    const config = await loadConfig()

    expect(config.caseApiUrl).toBe('http://case.civicdesk.localhost:8090')
    expect(config.oidcClientId).toBe('civicdesk-frontend')
  })

  it('ignores empty runtime values and keeps the local defaults', async () => {
    window.__CIVICDESK_CONFIG__ = { caseApiUrl: '' }

    const config = await loadConfig()

    expect(config.caseApiUrl).toBe('http://localhost:8081')
  })
})
