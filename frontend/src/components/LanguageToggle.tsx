import { useTranslation } from 'react-i18next'

/**
 * Shows the other language by its own name ("English" on the Romanian UI, "Română" on the English UI).
 * The visible text is the accessible name (WCAG 2.5.3 Label in Name), and `lang` makes screen readers
 * pronounce it in that language.
 */
export function LanguageToggle() {
  const { t, i18n } = useTranslation()
  const next = i18n.language === 'ro' ? 'en' : 'ro'

  return (
    <button type="button" className="btn-secondary" onClick={() => void i18n.changeLanguage(next)} lang={next}>
      {t('language.other')}
    </button>
  )
}
