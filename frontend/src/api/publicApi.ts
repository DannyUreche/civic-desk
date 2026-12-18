import { config } from '../config'
import { request } from './http'
import type { CaseStatus, LocalizedText } from './types'

/** Progress of a case as shown to anyone holding its registration number and access code. */
export interface PublicCaseStatus {
  registrationNumber: string
  requestTypeName: LocalizedText
  status: CaseStatus
  submittedAt: string | null
  slaDueAt: string | null
  closedAt: string | null
  steps: { type: string; status: CaseStatus | null; at: string }[]
}

/** Public data of an issued certificate (ADR 0014). */
export interface CertificateVerification {
  certificateNumber: string
  registrationNumber: string
  requestTypeNameRo: string
  requestTypeNameEn: string
  holderInitials: string
  issuedAt: string
  sha256: string
  /** Who signed the PDF (ADR 0030); null for certificates issued before signing. */
  signerSubject: string | null
  signerFingerprint: string | null
}

/** POST so the access code stays out of URLs and logs. */
export function trackCase(registrationNumber: string, accessCode: string): Promise<PublicCaseStatus> {
  return request<PublicCaseStatus>(config.caseApiUrl, '/api/public/cases/track', {
    method: 'POST',
    body: { registrationNumber, accessCode },
  })
}

export function verifyCertificate(code: string, signal?: AbortSignal): Promise<CertificateVerification> {
  return request<CertificateVerification>(
    config.documentApiUrl,
    `/api/public/certificates/${encodeURIComponent(code.trim())}`,
    { signal },
  )
}

/** SHA-256 of a file, computed in the browser: the file never leaves the user's computer. */
export async function sha256Hex(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Totals for the home page (no personal data). */
export interface PublicStats {
  submittedTotal: number
  resolvedTotal: number
  averageResolutionDays: number | null
  serviceCount: number
}

export function fetchPublicStats(signal?: AbortSignal): Promise<PublicStats> {
  return request<PublicStats>(config.caseApiUrl, '/api/public/stats', { signal })
}

/** Reply of the public assistant (ADR 0020): prose from the model, or null when keyword rules answered. */
export interface AssistantReply {
  answer: string | null
  services: string[]
  source: 'MODEL' | 'RULES'
}

export const ASSISTANT_MAX_LENGTH = 500

export function askAssistant(question: string, language: string): Promise<AssistantReply> {
  return request<AssistantReply>(config.documentApiUrl, '/api/public/assistant', {
    method: 'POST',
    body: { question, language },
  })
}

/** A reported issue on the public map: no description, address or reporter; coordinates rounded to ~10 m. */
export interface IssuePin {
  category: string
  lat: number
  lng: number
  resolved: boolean
  reportedOn: string
  /** The report plus the citizens who supported it (ADR 0024). */
  reports: number
}

export function fetchIssueMap(signal?: AbortSignal): Promise<IssuePin[]> {
  return request<IssuePin[]>(config.caseApiUrl, '/api/public/issue-map', { signal })
}
