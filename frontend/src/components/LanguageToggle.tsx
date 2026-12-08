import { useTranslation } from 'react-i18next'

export function LanguageToggle() {
  const { t, i18n } = useTranslation()
  const next = i18n.language === 'ro' ? 'en' : 'ro'

  return (
    <button
      type="button"
      className="btn-secondary"
      onClick={() => void i18n.changeLanguage(next)}
      aria-label={t('language.switchTo')}
      lang={next}
    >
      {t('language.short')}
    </button>
  )
}
