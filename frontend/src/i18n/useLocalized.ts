import { useTranslation } from 'react-i18next'
import type { LocalizedText } from '../api/types'

/** Picks the text for the current UI language and formats dates/amounts for it. */
export function useLocalized() {
  const { i18n } = useTranslation()
  const language = i18n.language === 'en' ? 'en' : 'ro'
  const locale = language === 'en' ? 'en-GB' : 'ro-RO'

  return {
    language,
    text: (value: LocalizedText | null | undefined): string => (value ? value[language] || value.ro : ''),
    date: (iso: string | null | undefined): string =>
      iso ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(iso)) : '',
    dateTime: (iso: string | null | undefined): string =>
      iso ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)) : '',
    money: (amount: number): string =>
      new Intl.NumberFormat(locale, { style: 'currency', currency: 'RON' }).format(amount),
  }
}
