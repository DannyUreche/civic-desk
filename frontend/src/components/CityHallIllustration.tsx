/** Decorative line drawing of a city hall with a document and a check mark (navy, white and amber). */
export function CityHallIllustration() {
  return (
    <svg viewBox="0 0 320 240" className="h-auto w-full" aria-hidden="true" focusable="false">
      <circle cx="250" cy="58" r="30" fill="var(--color-accent-400)" opacity="0.9" />
      <g fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <path d="M40 210h220" />
        <path d="M60 96L150 50l90 46" />
        <path d="M64 96h172v14H64z" />
        <path d="M150 50V30M150 30l18 6-18 6" />
        <path d="M80 110v84M108 110v84M136 110v84M164 110v84M192 110v84M220 110v84" />
        <path d="M70 194h160v16H70z" />
        <circle cx="150" cy="76" r="8" />
      </g>
      <g className="pop-in" style={{ animationDelay: '250ms' }}>
        <rect x="212" y="120" width="72" height="92" rx="8" fill="#fff" />
        <path d="M226 140h44M226 154h44M226 168h28" stroke="#b8c7de" strokeWidth="4" strokeLinecap="round" />
        <circle cx="276" cy="200" r="18" fill="var(--color-accent-400)" />
        <path className="draw-check" d="M268 200l6 6 10-12" fill="none" stroke="#12305a" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  )
}
