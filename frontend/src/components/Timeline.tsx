import { useTranslation } from 'react-i18next'
import type { TimelineEntry } from '../api/types'
import { useLocalized } from '../i18n/useLocalized'
import { Avatar } from './Avatar'
import { MetaList } from './MetaList'

type Tone = 'brand' | 'good' | 'bad' | 'wait'

/** Icon and tone per event; the event name is always written next to it, so colour is never the only cue. */
const EVENT_LOOK: Record<string, { icon: string; tone: Tone }> = {
  CREATED: { icon: 'M12 5v14M5 12h14', tone: 'brand' },
  PAYMENT_COMPLETED: { icon: 'M3 7h18v10H3zM3 11h18', tone: 'brand' },
  SUBMITTED: { icon: 'M4 12l16-8-6 16-2-6z', tone: 'brand' },
  PRE_CHECK_COMPLETED: { icon: 'M12 3l1.8 4.6L18 9.4l-4.2 1.8L12 16l-1.8-4.8L6 9.4l4.2-1.8z', tone: 'brand' },
  ASSIGNED: { icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 20a7 7 0 0 1 14 0', tone: 'brand' },
  RELEASED: { icon: 'M5 12h14', tone: 'brand' },
  INFO_REQUESTED: { icon: 'M9 9a3 3 0 1 1 4 2.8c-.6.3-1 .9-1 1.6V14M12 18v.5', tone: 'wait' },
  INFO_PROVIDED: { icon: 'M4 5h16v11H8l-4 4z', tone: 'brand' },
  DECISION_PROPOSED: { icon: 'M5 5h14v14H5zM9 12l2 2 4-4', tone: 'wait' },
  APPROVED: { icon: 'M5 12l5 5L20 7', tone: 'good' },
  REJECTED: { icon: 'M7 7l10 10M17 7L7 17', tone: 'bad' },
  RETURNED_FOR_REVIEW: { icon: 'M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3', tone: 'wait' },
  SLA_BREACHED: { icon: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', tone: 'bad' },
}

const TONE_CLASS: Record<Tone, string> = {
  brand: 'bg-brand-100 text-brand-900',
  good: 'bg-green-50 text-green-900',
  bad: 'bg-red-50 text-red-900',
  wait: 'bg-amber-50 text-amber-900',
}

export function Timeline({ entries }: { entries: TimelineEntry[] }) {
  const { t } = useTranslation()
  const { dateTime } = useLocalized()

  return (
    <ol className="relative space-y-6 border-l-2 border-slate-200 pl-8">
      {entries.map((entry, index) => {
        const look = EVENT_LOOK[entry.type] ?? { icon: 'M12 8v8M8 12h8', tone: 'brand' as const }
        return (
          <li key={`${entry.createdAt}-${index}`} className="relative">
            <span
              aria-hidden="true"
              className={`absolute top-0 -left-[49px] flex size-8 items-center justify-center rounded-full ring-2 ring-white ${TONE_CLASS[look.tone]}`}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d={look.icon} />
              </svg>
            </span>
            <p className="font-medium">
              {t(`timeline.${entry.type}`, { defaultValue: entry.type })}
              {!entry.visibleToApplicant && (
                <span className="ml-2 rounded bg-slate-200 px-1.5 py-0.5 text-xs font-normal text-slate-800">
                  {t('timeline.internal')}
                </span>
              )}
            </p>
            <MetaList
              className="mt-1 text-sm text-slate-700"
              items={[
                <span key="actor" className="flex items-center gap-2">
                  <Avatar name={entry.actorName} size="sm" />
                  {entry.actorName}
                </span>,
                <time key="at" dateTime={entry.createdAt}>
                  {dateTime(entry.createdAt)}
                </time>,
              ]}
            />
            {entry.message && <p className="mt-2 rounded-lg bg-slate-50 p-3 text-sm">{entry.message}</p>}
          </li>
        )
      })}
    </ol>
  )
}
