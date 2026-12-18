import { config } from '../config'

/** A new notification for the signed-in user, pushed by notification-service (ADR 0026). */
export interface LiveEvent {
  notificationId: string
  eventType: string
  caseId: string
  registrationNumber: string | null
  link: string
}

/** Window event carrying a {@link LiveEvent}; pages listen to it to reload what changed. */
export const LIVE_EVENT = 'civicdesk:live'

/**
 * Reads the Server-Sent Events stream with fetch (EventSource cannot send the Authorization header). Resolves when
 * the server ends the stream (the token expired) and rejects on network errors; the caller reconnects.
 */
export async function readLiveStream(token: string, onEvent: (event: LiveEvent) => void, signal: AbortSignal): Promise<void> {
  const response = await fetch(`${config.notificationApiUrl}/api/live`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
    signal,
  })
  if (!response.ok || !response.body) throw new Error(`Live stream refused: ${response.status}`)

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) return
    buffer += value
    let end: number
    while ((end = buffer.indexOf('\n\n')) >= 0) {
      const frame = parseFrame(buffer.slice(0, end))
      buffer = buffer.slice(end + 2)
      if (frame?.event === 'notification') onEvent(JSON.parse(frame.data) as LiveEvent)
    }
  }
}

/** One SSE frame; comments (heartbeats) and fields other than event/data are ignored. */
export function parseFrame(frame: string): { event: string; data: string } | null {
  let event = 'message'
  const data: string[] = []
  for (const line of frame.split('\n')) {
    if (line.startsWith('event:')) event = line.slice(6).trim()
    else if (line.startsWith('data:')) data.push(line.slice(5).trimStart())
  }
  return data.length > 0 ? { event, data: data.join('\n') } : null
}
