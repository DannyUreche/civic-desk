import { config } from '../config'
import { request } from './http'

/** In-app notification from notification-service; texts come in both languages (ADR 0012). */
export interface AppNotification {
  id: string
  eventType: string
  caseId: string
  registrationNumber: string | null
  titleRo: string
  titleEn: string
  bodyRo: string
  bodyEn: string
  /** App route, e.g. /citizen/cases/{id}. */
  link: string
  createdAt: string
  read: boolean
}

const api = config.notificationApiUrl
const base = '/api/notifications'

/** Fired after the read state changes, so the bell refreshes without waiting for its next poll. */
export const NOTIFICATIONS_CHANGED = 'civicdesk:notifications-changed'

export function fetchNotifications(token: string, unreadOnly: boolean, signal?: AbortSignal): Promise<AppNotification[]> {
  return request<AppNotification[]>(api, `${base}?unreadOnly=${unreadOnly}`, { token, signal })
}

export async function fetchUnreadCount(token: string, signal?: AbortSignal): Promise<number> {
  return (await request<{ count: number }>(api, `${base}/unread-count`, { token, signal })).count
}

export async function markRead(token: string, id: string): Promise<void> {
  await request<void>(api, `${base}/${id}/read`, { method: 'POST', token })
  window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED))
}

export async function markAllRead(token: string): Promise<void> {
  await request<void>(api, `${base}/read-all`, { method: 'POST', token })
  window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED))
}
