import { config } from '../config'
import { request } from './http'

const api = config.caseApiUrl

export const DEPARTMENTS = ['TAX', 'URBANISM', 'PUBLIC_WORKS'] as const
export type Department = (typeof DEPARTMENTS)[number]

/** A half-hour slot at a department's counters and how many desks are still free (ADR 0029). */
export interface Slot {
  startsAt: string
  free: number
}

export interface Appointment {
  id: string
  reference: string
  department: Department
  startsAt: string
  desk: number
  caseId: string | null
  registrationNumber: string | null
  topic: string | null
  status: 'BOOKED' | 'CANCELLED'
}

export interface CounterAppointment {
  id: string
  reference: string
  department: Department
  startsAt: string
  desk: number
  citizenName: string
  caseId: string | null
  registrationNumber: string | null
  topic: string | null
}

export interface BookingRequest {
  department: Department
  startsAt: string
  caseId: string | null
  topic: string | null
}

/** The days with a bookable slot, from today: the server leaves out weekends and public holidays. */
export function fetchOpenDays(signal?: AbortSignal): Promise<string[]> {
  return request<string[]>(api, '/api/public/appointments/days', { signal })
}

export function fetchSlots(department: Department, date: string, signal?: AbortSignal): Promise<Slot[]> {
  return request<Slot[]>(api, `/api/public/appointments/slots?department=${department}&date=${date}`, { signal })
}

export function fetchMyAppointments(token: string, signal?: AbortSignal): Promise<Appointment[]> {
  return request<Appointment[]>(api, '/api/appointments', { token, signal })
}

export function bookAppointment(token: string, booking: BookingRequest): Promise<Appointment> {
  return request<Appointment>(api, '/api/appointments', { method: 'POST', token, body: booking })
}

export function cancelAppointment(token: string, id: string): Promise<Appointment> {
  return request<Appointment>(api, `/api/appointments/${id}/cancel`, { method: 'POST', token })
}

export function fetchCounterDay(token: string, date: string, signal?: AbortSignal): Promise<CounterAppointment[]> {
  return request<CounterAppointment[]>(api, `/api/back-office/appointments?date=${date}`, { token, signal })
}
