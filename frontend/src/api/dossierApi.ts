import { config } from '../config'
import { request } from './http'

/** Kinds of document a dossier may ask for; the agent recognizes the same set (ADR 0018). */
export const DOSSIER_KINDS = [
  'ID_CARD',
  'CV',
  'DIPLOMA',
  'MEDICAL_CERTIFICATE',
  'CRIMINAL_RECORD',
  'BANK_STATEMENT',
  'LANGUAGE_CERTIFICATE',
  'DRIVING_LICENCE',
  'RECOMMENDATION_LETTER',
  'OTHER',
] as const
export type DossierKind = (typeof DOSSIER_KINDS)[number]

export interface RequirementInput {
  name: string
  kind: DossierKind
  required: boolean
  maxAgeMonths: number | null
  mustBeValid: boolean
  maxPages: number | null
  nameMustMatch: boolean
  instructions: string | null
}

export interface DossierInput {
  organization: string
  title: string
  description: string | null
  deadline: string | null
  requirements: RequirementInput[]
}

export interface Requirement extends RequirementInput {
  id: string
  position: number
}

export interface PublicDossier {
  code: string
  organization: string
  title: string
  description: string | null
  deadline: string | null
  open: boolean
  requirements: Requirement[]
}

export type DossierStatus = 'DRAFT' | 'PUBLISHED' | 'CLOSED'

export interface EmployerDossier {
  id: string
  code: string
  organization: string
  title: string
  description: string | null
  deadline: string | null
  status: DossierStatus
  createdAt: string
  publishedAt: string | null
  requirements: Requirement[]
  submittedCount: number
  inProgressCount: number
}

export type FindingSeverity = 'ERROR' | 'WARNING' | 'INFO'

/** One conclusion of the agent: a stable code the UI translates, with the facts behind it. */
export interface DossierFinding {
  code: string
  severity: FindingSeverity
  date: string | null
  limit: number | null
  count: number | null
  kind: string | null
}

export type CheckState = 'OK' | 'WARNING' | 'ERROR'
export type ItemState = CheckState | 'MISSING' | 'EMPTY'

export interface ApplicationFile {
  id: string
  fileName: string
  contentType: string
  sizeBytes: number
  uploadedAt: string
  checkStatus: CheckState
  detectedKind: string | null
  classifier: string
  findings: DossierFinding[]
}

export interface ApplicationItem {
  requirement: Requirement
  file: ApplicationFile | null
  state: ItemState
}

export interface ApplicationSummary {
  requiredCount: number
  okCount: number
  warningCount: number
  errorCount: number
  missingCount: number
  percent: number
  canSubmit: boolean
}

export interface DossierHeader {
  code: string
  organization: string
  title: string
  deadline: string | null
  open: boolean
}

export type ApplicationStatus = 'DRAFT' | 'SUBMITTED'

export interface DossierApplication {
  id: string
  status: ApplicationStatus
  applicantName: string
  createdAt: string
  submittedAt: string | null
  dossier: DossierHeader
  items: ApplicationItem[]
  summary: ApplicationSummary
}

export interface ApplicationListItem {
  id: string
  status: ApplicationStatus
  applicantName: string
  submittedAt: string | null
  dossier: DossierHeader
  summary: ApplicationSummary
}

const api = config.documentApiUrl

// --- anyone ---

export function fetchPublicDossiers(signal?: AbortSignal): Promise<PublicDossier[]> {
  return request<PublicDossier[]>(api, '/api/public/dossiers', { signal })
}

export function fetchPublicDossier(code: string, signal?: AbortSignal): Promise<PublicDossier> {
  return request<PublicDossier>(api, `/api/public/dossiers/${encodeURIComponent(code)}`, { signal })
}

// --- organizations (EMPLOYER) ---

export function fetchMyDossiers(token: string, signal?: AbortSignal): Promise<EmployerDossier[]> {
  return request<EmployerDossier[]>(api, '/api/employer/dossiers', { token, signal })
}

export function fetchMyDossier(token: string, id: string, signal?: AbortSignal): Promise<EmployerDossier> {
  return request<EmployerDossier>(api, `/api/employer/dossiers/${id}`, { token, signal })
}

export function createDossier(token: string, input: DossierInput): Promise<EmployerDossier> {
  return request<EmployerDossier>(api, '/api/employer/dossiers', { method: 'POST', token, body: input })
}

export function updateDossier(token: string, id: string, input: DossierInput): Promise<EmployerDossier> {
  return request<EmployerDossier>(api, `/api/employer/dossiers/${id}`, { method: 'PUT', token, body: input })
}

export function publishDossier(token: string, id: string): Promise<EmployerDossier> {
  return request<EmployerDossier>(api, `/api/employer/dossiers/${id}/publish`, { method: 'POST', token })
}

export function closeDossier(token: string, id: string): Promise<EmployerDossier> {
  return request<EmployerDossier>(api, `/api/employer/dossiers/${id}/close`, { method: 'POST', token })
}

export function fetchDossierApplications(token: string, id: string, signal?: AbortSignal): Promise<ApplicationListItem[]> {
  return request<ApplicationListItem[]>(api, `/api/employer/dossiers/${id}/applications`, { token, signal })
}

export function fetchSubmittedApplication(token: string, id: string, signal?: AbortSignal): Promise<DossierApplication> {
  return request<DossierApplication>(api, `/api/employer/applications/${id}`, { token, signal })
}

// --- candidates (CITIZEN) ---

export function fetchMyApplications(token: string, signal?: AbortSignal): Promise<ApplicationListItem[]> {
  return request<ApplicationListItem[]>(api, '/api/dossier-applications', { token, signal })
}

export function startApplication(token: string, code: string): Promise<DossierApplication> {
  return request<DossierApplication>(api, '/api/dossier-applications', { method: 'POST', token, body: { code } })
}

export function fetchApplication(token: string, id: string, signal?: AbortSignal): Promise<DossierApplication> {
  return request<DossierApplication>(api, `/api/dossier-applications/${id}`, { token, signal })
}

export function uploadApplicationFile(token: string, id: string, requirementId: string, file: File): Promise<DossierApplication> {
  const body = new FormData()
  body.append('requirementId', requirementId)
  body.append('file', file)
  return request<DossierApplication>(api, `/api/dossier-applications/${id}/files`, { method: 'POST', token, body })
}

export function deleteApplicationFile(token: string, id: string, fileId: string): Promise<DossierApplication> {
  return request<DossierApplication>(api, `/api/dossier-applications/${id}/files/${fileId}`, { method: 'DELETE', token })
}

export function submitApplication(token: string, id: string): Promise<DossierApplication> {
  return request<DossierApplication>(api, `/api/dossier-applications/${id}/submit`, { method: 'POST', token })
}

/** Downloads a file of an application: the candidate's own, or (asEmployer) one sent to the organization. */
export async function downloadApplicationFile(
  token: string,
  applicationId: string,
  file: ApplicationFile,
  asEmployer = false,
): Promise<void> {
  const base = asEmployer ? '/api/employer/applications' : '/api/dossier-applications'
  const response = await fetch(`${api}${base}/${applicationId}/files/${file.id}/content`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const objectUrl = URL.createObjectURL(await response.blob())
  const link = window.document.createElement('a')
  link.href = objectUrl
  link.download = file.fileName
  link.click()
  URL.revokeObjectURL(objectUrl)
}
