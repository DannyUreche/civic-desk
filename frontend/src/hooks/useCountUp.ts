import { useEffect, useRef, useState } from 'react'
import { useReducedMotion } from './useReducedMotion'

/** Counts from the previous value to the new one; jumps straight there when motion is reduced. */
export function useCountUp(target: number, durationMs = 700): number {
  const reduced = useReducedMotion()
  const [value, setValue] = useState(reduced ? target : 0)
  const from = useRef(reduced ? target : 0)

  useEffect(() => {
    if (reduced || typeof requestAnimationFrame !== 'function') {
      from.current = target
      return
    }
    const start = performance.now()
    const origin = from.current
    let frame = 0
    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / durationMs)
      const eased = 1 - (1 - progress) ** 3
      setValue(Math.round(origin + (target - origin) * eased))
      if (progress < 1) frame = requestAnimationFrame(step)
      else from.current = target
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [target, durationMs, reduced])

  return reduced || typeof requestAnimationFrame !== 'function' ? target : value
}
