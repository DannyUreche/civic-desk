import { useTranslation } from 'react-i18next'
import type { SlaState } from '../api/types'

/** Text plus colour, never colour alone (WCAG 1.4.1). */
const STYLES: Record<SlaState, string> = {
  ON_TRACK: 'bg-green-50 text-green-900 border-green-500',
  DUE_SOON: 'bg-amber-50 text-amber-900 border-amber-500',
  OVERDUE: 'bg-red-50 text-red-900 border-red-500',
  PAUSED: 'bg-slate-100 text-slate-800 border-slate-400',
  CLOSED: 'bg-slate-100 text-slate-800 border-slate-400',
}

export function SlaBadge({ state }: { state: SlaState }) {
  const { t } = useTranslation()
  return (
    <span className={`inline-block rounded-full border px-2 py-0.5 text-xs font-semibold ${STYLES[state]}`}>
      {t(`sla.${state}`)}
    </span>
  )
}
