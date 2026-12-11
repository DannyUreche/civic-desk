import { config } from '../config'
import { request } from './http'
import type {
  AuditEntry,
  AuditVerification,
  BackOfficeCase,
  Decision,
  Page,
  QueueItem,
  QueueScope,
} from './types'

const api = config.caseApiUrl
const base = '/api/back-office/cases'

export function fetchQueue(token: string, scope: QueueScope, page = 0, signal?: AbortSignal): Promise<Page<QueueItem>> {
  return request<Page<QueueItem>>(api, `${base}?scope=${scope}&page=${page}&size=20`, { token, signal })
}

export function fetchBackOfficeCase(token: string, id: string, signal?: AbortSignal): Promise<BackOfficeCase> {
  return request<BackOfficeCase>(api, `${base}/${id}`, { token, signal })
}

export function claimCase(token: string, id: string): Promise<BackOfficeCase> {
  return request<BackOfficeCase>(api, `${base}/${id}/claim`, { method: 'POST', token })
}

export function releaseCase(token: string, id: string): Promise<BackOfficeCase> {
  return request<BackOfficeCase>(api, `${base}/${id}/release`, { method: 'POST', token })
}

export function requestInfo(token: string, id: string, message: string): Promise<BackOfficeCase> {
  return request<BackOfficeCase>(api, `${base}/${id}/request-info`, { method: 'POST', token, body: { message } })
}

export function decideCase(token: string, id: string, decision: Decision, reason: string): Promise<BackOfficeCase> {
  return request<BackOfficeCase>(api, `${base}/${id}/decision`, { method: 'POST', token, body: { decision, reason } })
}

export function approveCase(
  token: string,
  id: string,
  decision: 'CONFIRM' | 'RETURN',
  comment: string,
): Promise<BackOfficeCase> {
  return request<BackOfficeCase>(api, `${base}/${id}/approval`, { method: 'POST', token, body: { decision, comment } })
}

// --- Audit (ADMIN) ---

export function fetchAudit(
  token: string,
  filter: { entityId?: string; page?: number },
  signal?: AbortSignal,
): Promise<{ items: AuditEntry[]; page: number; size: number }> {
  const params = new URLSearchParams({ page: String(filter.page ?? 0), size: '50' })
  if (filter.entityId) params.set('entityId', filter.entityId)
  return request(api, `/api/admin/audit?${params.toString()}`, { token, signal })
}

export function verifyAudit(token: string): Promise<AuditVerification> {
  return request<AuditVerification>(api, '/api/admin/audit/verify', { token })
}

/** The clerk's dashboard: counts for the token's departments and submissions per day (oldest first). */
export interface DashboardStats {
  unassigned: number
  mine: number
  overdue: number
  awaitingApproval: number
  resolvedLast7Days: number
  submittedPerDay: { date: string; count: number }[]
}

export function fetchDashboard(token: string, signal?: AbortSignal): Promise<DashboardStats> {
  return request<DashboardStats>(api, '/api/back-office/stats', { token, signal })
}
