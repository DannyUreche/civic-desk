import { describe, expect, it } from 'vitest'
import type { CaseStatus } from '../api/types'
import en from './en.json'
import ro from './ro.json'

type Tree = { [key: string]: string | Tree }

/** Flattens nested keys; plural suffixes are dropped because the languages have different plural forms. */
function keysOf(tree: Tree, prefix = ''): string[] {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'string'
      ? [`${prefix}${key.replace(/_(zero|one|two|few|many|other)$/, '')}`]
      : keysOf(value, `${prefix}${key}.`),
  )
}

describe('translations', () => {
  it('have the same keys in Romanian and English', () => {
    expect([...new Set(keysOf(ro))].sort()).toEqual([...new Set(keysOf(en))].sort())
  })

  it('name every case status', () => {
    const statuses: CaseStatus[] = [
      'DRAFT', 'SUBMITTED', 'PRE_CHECK', 'IN_REVIEW', 'NEEDS_INFO',
      'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'ISSUED',
    ]
    for (const status of statuses) {
      expect(ro.status).toHaveProperty(status)
      expect(en.status).toHaveProperty(status)
    }
  })
})
