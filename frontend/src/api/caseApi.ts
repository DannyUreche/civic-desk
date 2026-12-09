import { config } from '../config'
import { request } from './http'
import type { CaseDetail, CaseSummary, FormData, Page, RequestType, SubmitResult } from './types'

export { ApiError } from './http'

export interface Me {
  id: string
  username: string
  fullName: string | null
  email: string | null
  roles: string[]
  departments: string[]
}

const api = config.caseApiUrl

export function fetchMe(token: string, signal?: AbortSignal): Promise<Me> {
  return request<Me>(api, '/api/me', { token, signal })
}

// --- Public catalog (no login) ---

export function fetchRequestTypes(signal?: AbortSignal): Promise<RequestType[]> {
  return request<RequestType[]>(api, '/api/public/request-types', { signal })
}

export function fetchRequestType(code: string, signal?: AbortSignal): Promise<RequestType> {
  return request<RequestType>(api, `/api/public/request-types/${encodeURIComponent(code)}`, { signal })
}

// --- Citizen cases ---

export function createCase(token: string, requestTypeCode: string, formData: FormData): Promise<CaseDetail> {
  return request<CaseDetail>(api, '/api/cases', { method: 'POST', token, body: { requestTypeCode, formData } })
}

export function updateCaseFormData(token: string, id: string, formData: FormData): Promise<CaseDetail> {
  return request<CaseDetail>(api, `/api/cases/${id}/form-data`, { method: 'PUT', token, body: { formData } })
}

export function payCase(token: string, id: string, simulateDecline: boolean): Promise<CaseDetail> {
  return request<CaseDetail>(api, `/api/cases/${id}/payment`, { method: 'POST', token, body: { simulateDecline } })
}

export function submitCase(token: string, id: string): Promise<SubmitResult> {
  return request<SubmitResult>(api, `/api/cases/${id}/submit`, { method: 'POST', token })
}

export function fetchMyCases(token: string, page = 0, signal?: AbortSignal): Promise<Page<CaseSummary>> {
  return request<Page<CaseSummary>>(api, `/api/cases?page=${page}&size=20`, { token, signal })
}

export function fetchMyCase(token: string, id: string, signal?: AbortSignal): Promise<CaseDetail> {
  return request<CaseDetail>(api, `/api/cases/${id}`, { token, signal })
}

/** Answer to a clerk's NEEDS_INFO request; new documents are uploaded to document-service first. */
export function respondToInfoRequest(token: string, id: string, message: string): Promise<CaseDetail> {
  return request<CaseDetail>(api, `/api/cases/${id}/info-response`, { method: 'POST', token, body: { message } })
}

// --- Admin ---

export type RequestTypeInput = Omit<RequestType, 'version'> & { version?: number }

export function fetchAllRequestTypes(token: string, signal?: AbortSignal): Promise<RequestType[]> {
  return request<RequestType[]>(api, '/api/admin/request-types', { token, signal })
}

export function saveRequestType(token: string, input: RequestTypeInput, isNew: boolean): Promise<RequestType> {
  return isNew
    ? request<RequestType>(api, '/api/admin/request-types', { method: 'POST', token, body: input })
    : request<RequestType>(api, `/api/admin/request-types/${encodeURIComponent(input.code)}`, {
        method: 'PUT',
        token,
        body: input,
      })
}
