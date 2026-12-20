import { useTranslation } from 'react-i18next'
import type { ApplicationSummary, DossierFinding, ItemState, Requirement } from '../../api/dossierApi'
import { useCountUp } from '../../hooks/useCountUp'
import { useFindingText } from './useFindingText'

/** Colour always paired with text and an icon shape (WCAG 1.4.1); every pair has >= 4.5:1 contrast. */
const STATE_STYLES: Record<ItemState, string> = {
  OK: 'bg-green-50 text-green-900 border-green-600',
  WARNING: 'bg-amber-50 text-amber-900 border-amber-500',
  ERROR: 'bg-red-50 text-red-900 border-red-600',
  MISSING: 'bg-slate-100 text-slate-800 border-slate-500',
  EMPTY: 'bg-white text-slate-700 border-slate-300',
}

const STATE_ICON: Record<ItemState, string> = {
  OK: 'M5 12l5 5L20 7',
  WARNING: 'M12 8v5m0 3.5v.5',
  ERROR: 'M7 7l10 10M17 7L7 17',
  MISSING: 'M6 12h12',
  EMPTY: 'M6 12h12',
}

export function StateChip({ state }: { state: ItemState }) {
  const { t } = useTranslation()
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-3 py-0.5 text-sm font-semibold ${STATE_STYLES[state]}`}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true">
        <path d={STATE_ICON[state]} />
      </svg>
      {t(`dossiers.state.${state}`)}
    </span>
  )
}

const FINDING_TONE: Record<DossierFinding['severity'], string> = {
  ERROR: 'text-red-900',
  WARNING: 'text-amber-900',
  INFO: 'text-slate-700',
}

const FINDING_ORDER: Record<DossierFinding['severity'], number> = { ERROR: 0, WARNING: 1, INFO: 2 }

/** The agent's conclusions about one file: problems first, then what it confirmed. */
export function FindingList({ findings }: { findings: DossierFinding[] }) {
  const { t } = useTranslation()
  const text = useFindingText()
  const sorted = [...findings].sort((a, b) => FINDING_ORDER[a.severity] - FINDING_ORDER[b.severity])
  return (
    <ul className="space-y-1 text-sm">
      {sorted.map((finding) => (
        <li key={`${finding.code}-${finding.date ?? ''}`} className={`flex gap-2 ${FINDING_TONE[finding.severity]}`}>
          <span className="sr-only">{t(`dossiers.severity.${finding.severity}`)}: </span>
          <span aria-hidden="true" className="font-bold">
            {finding.severity === 'INFO' ? '✓' : finding.severity === 'WARNING' ? '!' : '×'}
          </span>
          <span>{text(finding)}</span>
        </li>
      ))}
    </ul>
  )
}

/** The rules of a requirement in plain words, one chip each: "issued in the last 3 months", "at most 2 pages". */
export function RequirementRules({ requirement }: { requirement: Requirement }) {
  const { t } = useTranslation()
  const rules = [
    requirement.maxAgeMonths ? t('dossiers.rule.maxAge', { count: requirement.maxAgeMonths }) : null,
    requirement.mustBeValid ? t('dossiers.rule.valid') : null,
    requirement.maxPages ? t('dossiers.rule.maxPages', { count: requirement.maxPages }) : null,
    requirement.nameMustMatch ? t('dossiers.rule.name') : null,
  ].filter((rule): rule is string => rule !== null)
  if (rules.length === 0) return null
  return (
    <ul className="mt-2 flex flex-wrap gap-2" aria-label={t('dossiers.rule.label')}>
      {rules.map((rule) => (
        <li key={rule} className="rounded-full bg-brand-50 px-3 py-0.5 text-sm text-brand-900">
          {rule}
        </li>
      ))}
    </ul>
  )
}

/** How complete an application is: required documents present and without errors. */
export function CompletenessMeter({ summary }: { summary: ApplicationSummary }) {
  const { t } = useTranslation()
  const done = summary.percent === 100 && summary.errorCount === 0
  const shown = useCountUp(summary.percent)
  return (
    <div className="space-y-3">
      <div className="flex items-baseline gap-3">
        {/* The number counts up on screen; assistive technology gets the final value at once. */}
        <span aria-hidden="true" className="font-display text-5xl font-bold text-brand-900 tabular-nums">{shown}%</span>
        <span className="sr-only">{summary.percent}%</span>
        <span className="text-sm text-slate-700">
          {t('dossiers.meter.text', { ok: summary.requiredCount - summary.missingCount - summary.errorCount, total: summary.requiredCount })}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={t('dossiers.meter.label')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={summary.percent}
        className="h-2.5 overflow-hidden rounded-full bg-brand-100"
      >
        <div
          className={`h-full rounded-full ${done ? 'bg-green-700' : 'bg-accent-400'}`}
          style={{ width: `${shown}%` }}
        />
      </div>
      {done && (
        <p className="pop-in flex items-center gap-2 rounded-control bg-green-50 px-3 py-2 font-semibold text-green-900">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true">
            <path className="draw-check" d="M5 12l5 5L20 7" />
          </svg>
          {t('dossiers.meter.complete')}
        </p>
      )}
      <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        <Count label={t('dossiers.state.OK')} value={summary.okCount} />
        <Count label={t('dossiers.state.WARNING')} value={summary.warningCount} />
        <Count label={t('dossiers.state.ERROR')} value={summary.errorCount} />
        <Count label={t('dossiers.state.MISSING')} value={summary.missingCount} />
      </dl>
    </div>
  )
}

function Count({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg bg-slate-50 px-3 py-2">
      <dt className="text-slate-700">{label}</dt>
      <dd className="font-display text-xl font-bold text-brand-900 tabular-nums">{value}</dd>
    </div>
  )
}
