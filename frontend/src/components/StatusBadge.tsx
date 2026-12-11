import { useTranslation } from 'react-i18next'
import type { CaseStatus } from '../api/types'

/** Colours paired with text, never colour alone (WCAG 1.4.1). All pairs have >= 4.5:1 contrast. */
const STYLES: Record<CaseStatus, string> = {
  DRAFT: 'bg-slate-100 text-slate-800 border-slate-400',
  SUBMITTED: 'bg-brand-50 text-brand-900 border-brand-200',
  PRE_CHECK: 'bg-brand-50 text-brand-900 border-brand-200',
  IN_REVIEW: 'bg-indigo-50 text-indigo-900 border-indigo-400',
  NEEDS_INFO: 'bg-amber-50 text-amber-900 border-amber-500',
  PENDING_APPROVAL: 'bg-indigo-50 text-indigo-900 border-indigo-400',
  APPROVED: 'bg-green-50 text-green-900 border-green-500',
  REJECTED: 'bg-red-50 text-red-900 border-red-400',
  ISSUED: 'bg-green-50 text-green-900 border-green-500',
}

export function StatusBadge({ status }: { status: CaseStatus }) {
  const { t } = useTranslation()
  return (
    <span className={`inline-block rounded-full border px-3 py-0.5 text-sm font-medium ${STYLES[status]}`}>
      {t(`status.${status}`)}
    </span>
  )
}
