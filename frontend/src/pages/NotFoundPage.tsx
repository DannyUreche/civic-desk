import { useTranslation } from 'react-i18next'

export function NotFoundPage() {
  const { t } = useTranslation()
  return <h1 className="page-title">{t('notFound.title')}</h1>
}
