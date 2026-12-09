import { config } from '../config'
import { request } from './http'
import type { PreCheckReport, StoredDocument } from './types'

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

/** Downloads with the bearer token (a plain link cannot send it) and opens the browser's save dialog. */
export async function downloadDocument(token: string, document: StoredDocument, asStaff = false): Promise<void> {
  const base = asStaff ? '/api/staff/documents' : '/api/documents'
  const response = await fetch(`${api}${base}/${document.id}/content`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const url = URL.createObjectURL(await response.blob())
  const link = window.document.createElement('a')
  link.href = url
  link.download = document.fileName
  link.click()
  URL.revokeObjectURL(url)
}
