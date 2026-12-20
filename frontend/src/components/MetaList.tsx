import type { ReactNode } from 'react'

/**
 * A few facts about one thing (where, when, how far, who) on one line. Each fact is a list item, set apart by space
 * and a thin rule, instead of being joined into one string with " · ". Empty facts are left out.
 */
export function MetaList({ items, className = '' }: { items: ReactNode[]; className?: string }) {
  const shown = items.filter((item) => item !== null && item !== undefined && item !== false && item !== '')
  return (
    <ul className={`flex flex-wrap items-center gap-x-3 gap-y-1 ${className}`}>
      {shown.map((item, index) => (
        <li key={index} className="border-slate-300 not-first:border-l not-first:pl-3">
          {item}
        </li>
      ))}
    </ul>
  )
}
