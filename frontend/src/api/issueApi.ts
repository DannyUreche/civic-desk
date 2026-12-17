import { config } from '../config'
import { request } from './http'
import type { CaseStatus } from './types'

/** An open report of the same problem near the citizen's point (ADR 0024). Never who filed it. */
export interface NearbyIssue {
  id: string
  category: string
  distanceMeters: number
  reportedOn: string
  supporters: number
  supportedByMe: boolean
  mine: boolean
}

export interface SimilarIssue {
  id: string
  registrationNumber: string
  status: CaseStatus
  distanceMeters: number
  supporters: number
}

/** Beside an issue report in the back office: its supporters and similar open reports around it. */
export interface StaffIssueContext {
  supporters: number
  nearby: SimilarIssue[]
}

export function fetchNearbyIssues(
  token: string,
  point: { lat: number; lng: number },
  category: string,
  signal?: AbortSignal,
): Promise<NearbyIssue[]> {
  const query = new URLSearchParams({ lat: String(point.lat), lng: String(point.lng), category })
  return request<NearbyIssue[]>(config.caseApiUrl, `/api/cases/nearby-issues?${query}`, { token, signal })
}

export function supportIssue(token: string, id: string): Promise<{ supporters: number }> {
  return request<{ supporters: number }>(config.caseApiUrl, `/api/cases/${id}/support`, { method: 'POST', token })
}

export function fetchIssueContext(token: string, id: string, signal?: AbortSignal): Promise<StaffIssueContext> {
  return request<StaffIssueContext>(config.caseApiUrl, `/api/back-office/cases/${id}/nearby-issues`, { token, signal })
}
