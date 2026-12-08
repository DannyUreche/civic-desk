import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import en from './en.json'
import ro from './ro.json'

export const LANGUAGES = ['ro', 'en'] as const
export type Language = (typeof LANGUAGES)[number]

const STORAGE_KEY = 'civicdesk.language'

function initialLanguage(): Language {
  const stored = window.localStorage.getItem(STORAGE_KEY)
  return stored === 'en' || stored === 'ro' ? stored : 'ro'
}

void i18n.use(initReactI18next).init({
  resources: { ro: { translation: ro }, en: { translation: en } },
  lng: initialLanguage(),
  fallbackLng: 'ro',
  interpolation: { escapeValue: false }, // React already escapes output
})

// Keep <html lang> in sync so screen readers use the right pronunciation (WCAG 3.1.1).
document.documentElement.lang = i18n.language
i18n.on('languageChanged', (lng) => {
  document.documentElement.lang = lng
  window.localStorage.setItem(STORAGE_KEY, lng)
})

export default i18n
