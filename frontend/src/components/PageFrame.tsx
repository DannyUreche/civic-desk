import { Component, Suspense, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { PageSkeleton } from './Skeleton'

/**
 * Shown instead of a page that could not be loaded or rendered. Pages are separate chunks: one fails to load
 * when the browser is offline, or when a new version was deployed while the tab was open (its chunk names
 * changed); a reload fetches the current version.
 */
function PageLoadFailed() {
  const { t } = useTranslation()
  return (
    <div role="alert" className="card space-y-4">
      <p>{t('errors.PAGE_LOAD_FAILED')}</p>
      <button type="button" className="btn-primary" onClick={() => window.location.reload()}>
        {t('common.reload')}
      </button>
    </div>
  )
}

class PageErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override componentDidCatch(error: unknown) {
    console.error(error)
  }

  override render() {
    return this.state.failed ? <PageLoadFailed /> : this.props.children
  }
}

/**
 * Wraps the current page: a skeleton while its chunk loads, a message with a reload button if it fails. The
 * layout keys it by path, so the next navigation starts over.
 */
export function PageFrame({ children }: { children: ReactNode }) {
  return (
    <PageErrorBoundary>
      <Suspense fallback={<PageSkeleton />}>{children}</Suspense>
    </PageErrorBoundary>
  )
}
