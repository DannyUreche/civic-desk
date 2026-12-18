import { config } from '../config'
import { request } from './http'

export const ANALYTICS_PERIODS = [30, 90, 365] as const
export type AnalyticsPeriod = (typeof ANALYTICS_PERIODS)[number]
export type Phase = 'PRE_CHECK' | 'QUEUE' | 'CLERK' | 'CITIZEN' | 'APPROVAL'

/** Time spent in one phase of the process (ADR 0032); hours are null until a span of it finished. */
export interface PhaseStats {
  phase: Phase
  finished: number
  medianHours: number | null
  p90Hours: number | null
  current: number
  oldestCurrentHours: number | null
}

export interface TypeStats {
  requestType: string
  submitted: number
  decided: number
  medianDays: number | null
  onTimePercent: number | null
}

export interface StuckCase {
  caseId: string
  registrationNumber: string
  requestType: string
  phase: Phase
  hours: number
  assigneeName: string | null
}

export interface ProcessReport {
  days: number
  submitted: number
  decided: number
  medianDaysToDecision: number | null
  phases: PhaseStats[]
  types: TypeStats[]
  stuck: StuckCase[]
}

export function fetchProcessReport(token: string, days: AnalyticsPeriod, signal?: AbortSignal): Promise<ProcessReport> {
  return request<ProcessReport>(config.caseApiUrl, `/api/back-office/analytics?days=${days}`, { token, signal })
}
