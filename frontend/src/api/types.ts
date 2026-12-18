/** Types mirroring the case-service and document-service APIs. */

export interface LocalizedText {
  ro: string
  en: string
}

export type FieldType =
  | 'TEXT'
  | 'TEXTAREA'
  | 'NUMBER'
  | 'DATE'
  | 'SELECT'
  | 'CHECKBOX'
  | 'EMAIL'
  | 'PHONE'
  | 'LOCATION'

export interface FieldOption {
  value: string
  label: LocalizedText
}

export interface FieldDefinition {
  name: string
  type: FieldType
  label: LocalizedText
  help?: LocalizedText | null
  required: boolean
  minLength?: number | null
  maxLength?: number | null
  pattern?: string | null
  min?: number | null
  max?: number | null
  options?: FieldOption[]
}

export interface FormSchema {
  fields: FieldDefinition[]
}

export interface RequiredDocument {
  code: string
  label: LocalizedText
  required: boolean
  acceptedTypes: string[]
  maxSizeMb: number
}

export interface RequestType {
  code: string
  name: LocalizedText
  description: LocalizedText
  department: string
  slaDays: number
  fee: number
  processKey: string
  /** Adds the head-of-department approval step to the workflow. */
  requiresApproval: boolean
  formSchema: FormSchema
  requiredDocuments: RequiredDocument[]
  active: boolean
  version: number
}

export interface GeoPoint {
  lat: number
  lng: number
}

export type FormValue = string | number | boolean | GeoPoint | null
export type FormData = Record<string, FormValue>

export type CaseStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'PRE_CHECK'
  | 'IN_REVIEW'
  | 'NEEDS_INFO'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'ISSUED'

export interface TimelineEntry {
  type: string
  /** false for internal steps (assignment, proposals, SLA breach), shown only in the back office */
  visibleToApplicant: boolean
  fromStatus: CaseStatus | null
  toStatus: CaseStatus | null
  actorName: string
  message: string | null
  createdAt: string
}

export interface CaseSummary {
  id: string
  registrationNumber: string | null
  requestTypeCode: string
  requestTypeName: LocalizedText
  status: CaseStatus
  createdAt: string
  submittedAt: string | null
  slaDueAt: string | null
}

export interface CaseDetail extends CaseSummary {
  department: string
  formData: FormData
  feeAmount: number
  paymentReference: string | null
  paidAt: string | null
  /** Shown to the citizen only when the case was rejected. */
  decisionReason: string | null
  timeline: TimelineEntry[]
  version: number
}

// --- Back office (phase 3) ---

export type SlaState = 'ON_TRACK' | 'DUE_SOON' | 'OVERDUE' | 'PAUSED' | 'CLOSED'
export type QueueScope = 'UNASSIGNED' | 'MINE' | 'APPROVALS' | 'ALL'
export type BackOfficeAction = 'CLAIM' | 'RELEASE' | 'REQUEST_INFO' | 'DECIDE' | 'CONFIRM' | 'RETURN'
export type Decision = 'APPROVE' | 'REJECT'

export interface QueueItem {
  id: string
  registrationNumber: string
  requestTypeCode: string
  requestTypeName: LocalizedText
  department: string
  status: CaseStatus
  applicantName: string
  submittedAt: string
  slaDueAt: string | null
  slaState: SlaState
  assigneeName: string | null
}

export interface BackOfficeCase extends Omit<QueueItem, 'assigneeName'> {
  applicantEmail: string | null
  formData: FormData
  feeAmount: number
  paymentReference: string | null
  paidAt: string | null
  requiresApproval: boolean
  assigneeName: string | null
  proposedByName: string | null
  proposedDecision: Decision | null
  decisionReason: string | null
  timeline: TimelineEntry[]
  allowedActions: BackOfficeAction[]
  version: number
}

export interface AuditEntry {
  id: number
  occurredAt: string
  actorId: string
  actorName: string
  actorRoles: string
  action: string
  entityType: string
  entityId: string
  details: string
  prevHash: string
  hash: string
}

export interface AuditVerification {
  valid: boolean
  checkedEntries: number
  firstBrokenId: number | null
  /** First published daily anchor that no longer matches the chain (ADR 0031). */
  firstBrokenAnchor: string | null
}

export interface SubmitResult {
  id: string
  registrationNumber: string
  accessCode: string
  slaDueAt: string
}

export interface Page<T> {
  items: T[]
  page: number
  size: number
  totalItems: number
  totalPages: number
}

export interface StoredDocument {
  id: string
  caseId: string
  documentType: string
  fileName: string
  contentType: string
  sizeBytes: number
  locked: boolean
  uploadedAt: string
}

/** One observation of the automatic document pre-check (ADR 0013); codes are translated as preCheck.findings.<code>. */
export interface PreCheckFinding {
  code: string
  severity: 'INFO' | 'WARNING'
  field: string | null
}

export interface DocumentPreCheck {
  documentId: string
  fileName: string
  declaredType: string
  status: 'PENDING' | 'COMPLETED' | 'FAILED'
  detectedType: string | null
  typeConfidence: number | null
  classifier: string | null
  summary: string | null
  expiresOn: string | null
  findings: PreCheckFinding[]
}

export interface PreCheckReport {
  status: 'PENDING' | 'OK' | 'NEEDS_ATTENTION'
  warningCount: number
  documents: DocumentPreCheck[]
}

/** Certificate of an approved case (ADR 0014). */
export interface Certificate {
  id: string
  certificateNumber: string
  registrationNumber: string
  issuedAt: string
  sha256: string
  verificationCode: string
}
