import { useTranslation } from 'react-i18next'
import type { TimelineEntry } from '../api/types'
import { useLocalized } from '../i18n/useLocalized'

export function Timeline({ entries }: { entries: TimelineEntry[] }) {
  const { t } = useTranslation()
  const { dateTime } = useLocalized()

  return (
    <ol className="relative space-y-6 border-l-2 border-slate-300 pl-6">
      {entries.map((entry, index) => (
        <li key={`${entry.createdAt}-${index}`} className="relative">
          <span
            className="absolute -left-[33px] top-1 h-4 w-4 rounded-full border-2 border-white bg-brand-900"
            aria-hidden="true"
          />
          <p className="font-medium">
            {t(`timeline.${entry.type}`, { defaultValue: entry.type })}
            {!entry.visibleToApplicant && (
              <span className="ml-2 rounded bg-slate-200 px-1.5 py-0.5 text-xs font-normal text-slate-800">
                {t('timeline.internal')}
              </span>
            )}
          </p>
          <p className="text-sm text-slate-600">
            <time dateTime={entry.createdAt}>{dateTime(entry.createdAt)}</time> · {entry.actorName}
          </p>
          {entry.message && <p className="mt-1 text-sm">{entry.message}</p>}
        </li>
      ))}
    </ol>
  )
}
