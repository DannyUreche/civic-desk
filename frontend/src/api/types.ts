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
  timeline: TimelineEntry[]
  version: number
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
