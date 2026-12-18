/** Counter hours are Romanian time whatever the browser's zone (ADR 0029). */
export const CITY_TIME_ZONE = 'Europe/Bucharest'

/** Today's date in Romania as YYYY-MM-DD. */
export function cityToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: CITY_TIME_ZONE }).format(now)
}

/** The next `count` working days from `from` (YYYY-MM-DD, included), as YYYY-MM-DD. */
export function workingDays(from: string, count: number): string[] {
  const days: string[] = []
  const day = new Date(`${from}T12:00:00Z`)
  while (days.length < count) {
    const weekday = day.getUTCDay()
    if (weekday !== 0 && weekday !== 6) days.push(day.toISOString().slice(0, 10))
    day.setUTCDate(day.getUTCDate() + 1)
  }
  return days
}

export function formatTime(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { timeZone: CITY_TIME_ZONE, hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
}

export function formatDay(day: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(
    new Date(`${day}T12:00:00Z`),
  )
}

export function formatDateTime(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { timeZone: CITY_TIME_ZONE, dateStyle: 'full', timeStyle: 'short' }).format(new Date(iso))
}
