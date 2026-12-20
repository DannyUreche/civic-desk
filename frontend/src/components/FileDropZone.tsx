import { useId, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

interface Props {
  accept: string
  disabled?: boolean
  /** Visible text of the zone, e.g. "Upload the CV". */
  label: string
  /** Extra text for screen readers only, to tell apart several zones on one page. */
  srSuffix?: string
  describedBy?: string
  onFile: (file: File) => void
  children?: ReactNode
}

/**
 * Drop a file here or choose one. The native file input stays in the tab order (visually hidden) and the
 * zone is its label, so keyboard and screen-reader users get the usual file picker; drag and drop is extra.
 */
export function FileDropZone({ accept, disabled = false, label, srSuffix, describedBy, onFile, children }: Props) {
  const { t } = useTranslation()
  const inputId = useId()
  const [over, setOver] = useState(false)

  return (
    <div
      onDragOver={(event) => {
        if (disabled) return
        event.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault()
        setOver(false)
        const file = event.dataTransfer.files[0]
        if (!disabled && file) onFile(file)
      }}
    >
      <input
        id={inputId}
        type="file"
        accept={accept}
        className="peer sr-only"
        disabled={disabled}
        aria-describedby={describedBy}
        onChange={(event) => {
          const file = event.target.files?.[0]
          if (file) onFile(file)
          event.target.value = ''
        }}
      />
      <label
        htmlFor={inputId}
        className={`flex min-h-20 cursor-pointer flex-wrap items-center gap-4 rounded-control border-2 border-dashed px-4 py-3 transition-colors
          peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent-500
          ${over ? 'border-brand-700 bg-brand-100' : 'border-slate-400 bg-white hover:border-brand-700 hover:bg-brand-50'}
          ${disabled ? 'cursor-not-allowed opacity-60' : ''}`}
      >
        <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-control bg-brand-100 text-brand-900">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 16V4m0 0L7 9m5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
          </svg>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-brand-900">
            {label}
            {srSuffix && <span className="sr-only"> – {srSuffix}</span>}
          </span>
          <span className="block text-sm text-slate-700">{t('upload.dropHint')}</span>
        </span>
        {children}
      </label>
    </div>
  )
}

/** Thumbnail of a picked image, or a document icon for a PDF. */
export function FilePreview({ file }: { file: { name: string; type: string; url?: string } }) {
  if (file.url && file.type.startsWith('image/')) {
    return <img src={file.url} alt="" className="size-14 shrink-0 rounded-lg border border-slate-200 object-cover" />
  }
  return (
    <span aria-hidden="true" className="flex size-14 shrink-0 flex-col items-center justify-center rounded-lg border border-slate-200 bg-white text-xs font-bold text-red-800">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 3h8l5 5v13H6zM14 3v5h5" />
      </svg>
      PDF
    </span>
  )
}
