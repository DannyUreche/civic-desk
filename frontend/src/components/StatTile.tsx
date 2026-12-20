import { useCountUp } from '../hooks/useCountUp'

type Tone = 'neutral' | 'alert' | 'good'

const TONE: Record<Tone, string> = {
  neutral: 'bg-brand-100 text-brand-900',
  alert: 'bg-red-50 text-red-900',
  good: 'bg-green-50 text-green-900',
}

/** A label and one number. The tone colours only the icon badge; the label always says what it means. */
export function StatTile({ label, value, icon, tone = 'neutral', suffix }: { label: string; value: number; icon: string; tone?: Tone; suffix?: string }) {
  const shown = useCountUp(value)
  return (
    <div className="card flex items-center gap-4">
      <span aria-hidden="true" className={`flex size-11 shrink-0 items-center justify-center rounded-control ${TONE[tone]}`}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d={icon} />
        </svg>
      </span>
      <div>
        <p className="font-display text-3xl font-bold text-brand-900 tabular-nums">
          <span aria-hidden="true">{shown}</span>
          <span className="sr-only">{value}</span>
          {suffix && <span className="ml-1 text-base font-semibold">{suffix}</span>}
        </p>
        <p className="text-sm text-slate-700">{label}</p>
      </div>
    </div>
  )
}
