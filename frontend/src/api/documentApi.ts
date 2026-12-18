import { config } from '../config'
import { request } from './http'
import type { Certificate, PreCheckReport, StoredDocument } from './types'

const api = config.documentApiUrl

export function fetchCaseDocuments(token: string, caseId: string, signal?: AbortSignal): Promise<StoredDocument[]> {
  return request<StoredDocument[]>(api, `/api/documents?caseId=${caseId}`, { token, signal })
}

export function uploadDocument(token: string, caseId: string, documentType: string, file: File): Promise<StoredDocument> {
  const body = new FormData()
  body.append('caseId', caseId)
  body.append('documentType', documentType)
  body.append('file', file)
  return request<StoredDocument>(api, '/api/documents', { method: 'POST', token, body })
}

export function deleteDocument(token: string, id: string): Promise<void> {
  return request<void>(api, `/api/documents/${id}`, { method: 'DELETE', token })
}

/** Clerks and heads of department: documents of a case in their department (read-only). */
export function fetchStaffDocuments(token: string, caseId: string, signal?: AbortSignal): Promise<StoredDocument[]> {
  return request<StoredDocument[]>(api, `/api/staff/documents?caseId=${caseId}`, { token, signal })
}

/** Automatic pre-check of the case's documents, for clerks (ADR 0013). */
export function fetchPreCheck(token: string, caseId: string, signal?: AbortSignal): Promise<PreCheckReport> {
  return request<PreCheckReport>(api, `/api/staff/documents/pre-check?caseId=${caseId}`, { token, signal })
}

/** The certificate of the citizen's approved case; 404 (ApiError) while it is being issued. */
export function fetchCertificate(token: string, caseId: string, signal?: AbortSignal): Promise<Certificate> {
  return request<Certificate>(api, `/api/certificates?caseId=${caseId}`, { token, signal })
}

export async function downloadCertificate(token: string, certificate: Certificate): Promise<void> {
  await saveFrom(`${api}/api/certificates/${certificate.id}/content`, token, `${certificate.certificateNumber}.pdf`)
}

/** Downloads with the bearer token (a plain link cannot send it) and opens the browser's save dialog. */
export async function downloadDocument(token: string, document: StoredDocument, asStaff = false): Promise<void> {
  const base = asStaff ? '/api/staff/documents' : '/api/documents'
  await saveFrom(`${api}${base}/${document.id}/content`, token, document.fileName)
}

async function saveFrom(url: string, token: string, fileName: string): Promise<void> {
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const objectUrl = URL.createObjectURL(await response.blob())
  const link = window.document.createElement('a')
  link.href = objectUrl
  link.download = fileName
  link.click()
  URL.revokeObjectURL(objectUrl)
}

/** What document-service read from an identity card (ADR 0027); any field may be missing. */
export interface IdCardData {
  lastName: string | null
  firstName: string | null
  cnp: string | null
  birthDate: string | null
  address: string | null
  expiresOn: string | null
  expired: boolean
}

/** Reads an identity card for form auto-fill. The file is not stored. */
export async function readIdCard(token: string, file: File): Promise<IdCardData> {
  const body = new FormData()
  body.append('file', file)
  return (await request<{ data: IdCardData }>(api, '/api/documents/read-id', { method: 'POST', token, body })).data
}

/** One point the clerk should check (ADR 0028); codes are MISSING_DOCUMENT, PRECHECK_PENDING or a pre-check finding. */
export interface CopilotPoint {
  code: string
  document: string | null
  field: string | null
  fileName: string | null
}

/** The clerk's copilot: points found by rules; summary and draft only when the model wrote them. */
export interface CopilotResponse {
  summary: string | null
  draft: string | null
  points: CopilotPoint[]
  source: 'model' | 'rules'
}

export function fetchCopilot(token: string, caseId: string, language: string, signal?: AbortSignal): Promise<CopilotResponse> {
  return request<CopilotResponse>(api, `/api/staff/copilot?caseId=${caseId}&language=${language}`, { token, signal })
}
