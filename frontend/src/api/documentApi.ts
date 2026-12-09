import { config } from '../config'
import { request } from './http'
import type { StoredDocument } from './types'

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

/** Downloads with the bearer token (a plain link cannot send it) and opens the browser's save dialog. */
export async function downloadDocument(token: string, document: StoredDocument): Promise<void> {
  const response = await fetch(`${api}/api/documents/${document.id}/content`, {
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
