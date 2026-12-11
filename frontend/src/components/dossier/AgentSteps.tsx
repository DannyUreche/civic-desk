import { useTranslation } from 'react-i18next'
import type { Requirement } from '../../api/dossierApi'
import { agentStepKeys } from './agentStepKeys'

/**
 * The check in progress, step by step. Steps before `current` are done; the current one spins.
 * The live region announces only the current step, not the whole list each time.
 */
export function AgentSteps({ requirement, current }: { requirement: Requirement; current: number }) {
  const { t } = useTranslation()
  const keys = agentStepKeys(requirement)
  const now = keys[Math.min(current, keys.length - 1)]
  return (
    <div className="mt-3 rounded-lg border border-brand-200 bg-white p-3">
      <p role="status" className="sr-only">
        {now && t(`agentSteps.${now}`, { kind: t(`dossiers.kind.${requirement.kind}`) })}
      </p>
      <ol aria-hidden="true" className="space-y-1.5 text-sm">
        {keys.map((key, index) => {
          const done = index < current
          const active = index === current
          return (
            <li
              key={key}
              className={`pop-in flex items-center gap-2 ${done ? 'text-slate-700' : active ? 'font-semibold text-brand-900' : 'text-slate-500'}`}
              style={{ animationDelay: `${index * 60}ms` }}
            >
              <span className="flex size-5 items-center justify-center">
                {done ? (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" className="text-green-700">
                    <path d="M5 12l5 5L20 7" />
                  </svg>
                ) : active ? (
                  <span className="size-4 animate-spin rounded-full border-2 border-brand-200 border-t-brand-900" />
                ) : (
                  <span className="size-2 rounded-full bg-slate-300" />
                )}
              </span>
              {t(`agentSteps.${key}`, { kind: t(`dossiers.kind.${requirement.kind}`) })}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
