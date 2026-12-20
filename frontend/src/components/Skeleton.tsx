import { useTranslation } from 'react-i18next'

/** Announces loading once to screen readers; the grey blocks themselves are decoration. */
function LoadingStatus() {
  const { t } = useTranslation()
  return (
    <p role="status" className="sr-only">
      {t('common.loading')}
    </p>
  )
}

/** A few lines of text that are still loading. */
export function LinesSkeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="space-y-3">
      <LoadingStatus />
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} aria-hidden="true" className="skeleton h-4" style={{ width: `${90 - i * 15}%` }} />
      ))}
    </div>
  )
}

/** A grid or list of cards that is still loading. */
export function CardsSkeleton({ count = 3, grid = true }: { count?: number; grid?: boolean }) {
  return (
    <div>
      <LoadingStatus />
      <div aria-hidden="true" className={grid ? 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3' : 'space-y-3'}>
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="card space-y-3">
            <div className="skeleton h-5 w-2/3" />
            <div className="skeleton h-4 w-full" />
            <div className="skeleton h-4 w-5/6" />
          </div>
        ))}
      </div>
    </div>
  )
}

/** Rows of a ruled list (the service catalogue) that are still loading. */
export function RowsSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div>
      <LoadingStatus />
      <div aria-hidden="true" className="divide-y divide-slate-300 border-y border-slate-300">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="space-y-3 py-6">
            <div className="skeleton h-7 w-1/3" />
            <div className="skeleton h-4 w-2/3" />
            <div className="skeleton h-4 w-1/2" />
          </div>
        ))}
      </div>
    </div>
  )
}

/** Table rows that are still loading. */
export function TableSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="card space-y-4">
      <LoadingStatus />
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} aria-hidden="true" className="flex gap-4">
          <div className="skeleton h-4 w-28" />
          <div className="skeleton h-4 flex-1" />
          <div className="skeleton h-4 w-24" />
        </div>
      ))}
    </div>
  )
}

/** A whole page: title, intro and content cards. */
export function PageSkeleton() {
  return (
    <div className="space-y-6">
      <LoadingStatus />
      <div aria-hidden="true" className="space-y-3">
        <div className="skeleton h-4 w-32" />
        <div className="skeleton h-9 w-2/3 max-w-xl" />
        <div className="skeleton h-4 w-1/2 max-w-md" />
      </div>
      <div aria-hidden="true" className="flex flex-wrap gap-6">
        <div className="card min-w-0 flex-[999_1_30rem] space-y-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="skeleton h-16" />
          ))}
        </div>
        <div className="card flex-[1_1_18rem] space-y-3">
          <div className="skeleton h-10 w-24" />
          <div className="skeleton h-3" />
          <div className="skeleton h-20" />
        </div>
      </div>
    </div>
  )
}
