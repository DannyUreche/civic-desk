import { config } from '../config'
import { request } from './http'

/** What case-service removed and kept when the citizen erased their account (ADR 0023). */
export interface ErasureResult {
  draftsDeleted: number
  requestsKept: number
}

/** Each service exports what it holds about the signed-in user; the page puts the three in one file. */
export async function exportMyData(token: string): Promise<Record<string, unknown>> {
  const [cases, documents, notifications] = await Promise.all([
    request<Record<string, unknown>>(config.caseApiUrl, '/api/me/export', { token }),
    request<Record<string, unknown>>(config.documentApiUrl, '/api/me/export', { token }),
    request<Record<string, unknown>>(config.notificationApiUrl, '/api/me/export', { token }),
  ])
  return { ...cases, ...documents, ...notifications }
}

export function eraseMyAccount(token: string): Promise<ErasureResult> {
  return request<ErasureResult>(config.caseApiUrl, '/api/me/erasure', { method: 'POST', token })
}
