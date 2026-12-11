import { useTranslation } from 'react-i18next'
import type { DossierFinding } from '../../api/dossierApi'
import { useLocalized } from '../../i18n/useLocalized'

/** Turns the agent's finding codes into sentences in the current language. */
export function useFindingText() {
  const { t } = useTranslation()
  const { date } = useLocalized()
  return (finding: DossierFinding) =>
    t(`dossiers.finding.${finding.code}`, {
      date: finding.date ? date(finding.date) : '',
      limit: finding.limit ?? 0,
      count: finding.count ?? 0,
      kind: finding.kind ? t(`dossiers.kind.${finding.kind}`) : '',
      defaultValue: finding.code,
    })
}
