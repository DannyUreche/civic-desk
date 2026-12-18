import { describe, expect, it } from 'vitest'
import { cityToday, formatTime, workingDays } from './time'

describe('appointment time helpers', () => {
  it('skips weekends', () => {
    // 2026-12-18 is a Friday.
    expect(workingDays('2026-12-18', 3)).toEqual(['2026-12-18', '2026-12-21', '2026-12-22'])
  })

  it('uses Romanian time, not the browser zone', () => {
    expect(cityToday(new Date('2026-12-18T22:30:00Z'))).toBe('2026-12-19')
    expect(formatTime('2026-12-21T08:00:00Z', 'ro-RO')).toBe('10:00')
  })
})
