import { useTranslation } from 'react-i18next'

interface Props {
  titleKey: string
  textKey: string
}

/** Temporary page for areas built in later phases. */
export function PlaceholderPage({ titleKey, textKey }: Props) {
  const { t } = useTranslation()
  return (
    <section className="space-y-2">
      <h1 className="text-2xl font-semibold">{t(titleKey)}</h1>
      <p>{t(textKey)}</p>
    </section>
  )
}
