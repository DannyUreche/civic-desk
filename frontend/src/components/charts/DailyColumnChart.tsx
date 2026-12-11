import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

export interface DayValue {
  date: string
  count: number
}

const HEIGHT = 200
const PAD = { top: 22, right: 8, bottom: 28, left: 32 }
const MAX_BAR = 24
const RADIUS = 4

function niceMax(value: number): number {
  if (value <= 4) return 4
  const step = 10 ** Math.floor(Math.log10(value))
  const nice = [1, 2, 2.5, 5, 10].map((m) => m * step).find((n) => n >= value) ?? value
  return Math.ceil(nice)
}

/** A column whose top corners are rounded and whose base is square (it grows from the baseline). */
function columnPath(x: number, y: number, width: number, height: number): string {
  const r = Math.min(RADIUS, width / 2, height)
  const bottom = y + height
  return `M${x},${bottom} V${y + r} Q${x},${y} ${x + r},${y} H${x + width - r} Q${x + width},${y} ${x + width},${y + r} V${bottom} Z`
}

/**
 * One series per day, as columns. Hovering a column shows its day and value; the same values are in a
 * table below the chart (collapsed), so nothing depends on hovering or on seeing the chart.
 */
export function DailyColumnChart({ title, data, locale }: { title: string; data: DayValue[]; locale: string }) {
  const { t } = useTranslation()
  const wrapRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(560)
  const [hover, setHover] = useState<number | null>(null)
  const titleId = useId()

  useEffect(() => {
    const element = wrapRef.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.max(280, Math.floor(entry.contentRect.width)))
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const dayLabel = (iso: string, long = false) =>
    new Intl.DateTimeFormat(locale, long ? { weekday: 'long', day: 'numeric', month: 'long' } : { day: 'numeric', month: 'short' }).format(
      new Date(`${iso}T12:00:00`),
    )

  const max = niceMax(Math.max(0, ...data.map((d) => d.count)))
  const plotW = width - PAD.left - PAD.right
  const plotH = HEIGHT - PAD.top - PAD.bottom
  const slot = plotW / Math.max(1, data.length)
  const barW = Math.min(MAX_BAR, slot - 2)
  const y = (value: number) => PAD.top + plotH - (value / max) * plotH
  const ticks = [0, max / 2, max]
  const peak = data.reduce((best, d, i) => (d.count > (data[best]?.count ?? -1) ? i : best), 0)
  const labelEvery = slot < 34 ? 3 : slot < 48 ? 2 : 1
  const hovered = hover === null ? null : data[hover]

  return (
    <figure className="space-y-2">
      <figcaption id={titleId} className="font-semibold">{title}</figcaption>
      <div ref={wrapRef} className="relative" onPointerLeave={() => setHover(null)}>
        <svg width={width} height={HEIGHT} role="img" aria-labelledby={titleId} className="block max-w-full">
          {ticks.map((tick) => (
            <g key={tick}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} stroke="var(--color-slate-200)" strokeWidth="1" />
              <text x={PAD.left - 6} y={y(tick)} dy="0.32em" textAnchor="end" fontSize="12" fill="var(--color-slate-700)">
                {Number.isInteger(tick) ? tick : tick.toFixed(1)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const x = PAD.left + i * slot + (slot - barW) / 2
            const h = Math.max(0, PAD.top + plotH - y(d.count))
            return (
              <g key={d.date}>
                {/* The hit area is the whole slot, taller and wider than the column. */}
                <rect x={PAD.left + i * slot} y={PAD.top} width={slot} height={plotH} fill="transparent" onPointerMove={() => setHover(i)} />
                {h > 0 && (
                  <path
                    d={columnPath(x, y(d.count), barW, h)}
                    fill="var(--color-chart-1)"
                    opacity={hover === null || hover === i ? 1 : 0.55}
                    pointerEvents="none"
                  />
                )}
                {(i === peak || i === data.length - 1) && d.count > 0 && (
                  <text x={x + barW / 2} y={y(d.count) - 6} textAnchor="middle" fontSize="12" fontWeight="600" fill="var(--color-slate-900)">
                    {d.count}
                  </text>
                )}
                {i % labelEvery === (data.length - 1) % labelEvery && (
                  <text x={x + barW / 2} y={HEIGHT - 8} textAnchor="middle" fontSize="12" fill="var(--color-slate-700)">
                    {dayLabel(d.date)}
                  </text>
                )}
              </g>
            )
          })}
        </svg>
        {hovered && hover !== null && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 z-10 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm shadow-lg"
            style={{ left: Math.min(PAD.left + hover * slot + slot / 2, width - 150), transform: 'translateX(-50%)' }}
          >
            <strong className="block font-display text-lg">{hovered.count}</strong>
            <span className="text-slate-700">{dayLabel(hovered.date, true)}</span>
          </div>
        )}
      </div>
      <details className="text-sm">
        <summary className="inline-flex min-h-11 cursor-pointer items-center rounded-lg px-2 text-brand-900 underline focus-visible:outline-3 focus-visible:outline-accent-500">
          {t('dashboard.showTable')}
        </summary>
        <table className="mt-2 w-full max-w-sm text-left">
          <caption className="sr-only">{title}</caption>
          <thead>
            <tr className="border-b border-slate-300">
              <th scope="col" className="py-1">{t('dashboard.day')}</th>
              <th scope="col" className="py-1 text-right">{t('dashboard.count')}</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.date} className="border-b border-slate-200">
                <td className="py-1">{dayLabel(d.date, true)}</td>
                <td className="py-1 text-right tabular-nums">{d.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  )
}
