import { describe, expect, it } from 'vitest'
import { departmentsFromToken, homePathFor, rolesFromToken } from './roles'

function fakeToken(payload: object): string {
  // Base64url of the UTF-8 bytes, exactly like Keycloak encodes JWT payloads.
  const encode = (value: object) => {
    const bytes = new TextEncoder().encode(JSON.stringify(value))
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  }
  return `${encode({ alg: 'none' })}.${encode(payload)}.signature`
}

describe('rolesFromToken', () => {
  it('returns known realm roles and ignores Keycloak default roles', () => {
    const token = fakeToken({
      realm_access: { roles: ['CLERK', 'HEAD_OF_DEPARTMENT', 'offline_access', 'default-roles-civicdesk'] },
    })
    expect(rolesFromToken(token)).toEqual(['CLERK', 'HEAD_OF_DEPARTMENT'])
  })

  it('returns no roles for a missing or malformed token', () => {
    expect(rolesFromToken(undefined)).toEqual([])
    expect(rolesFromToken('not-a-jwt')).toEqual([])
  })

  it('reads departments and handles Romanian diacritics in other claims', () => {
    const token = fakeToken({ departments: ['URBANISM'], name: 'Elena Ș.' })
    expect(departmentsFromToken(token)).toEqual(['URBANISM'])
  })
})

describe('homePathFor', () => {
  it.each([
    [['ADMIN'], '/admin'],
    [['CLERK'], '/back-office'],
    [['CLERK', 'HEAD_OF_DEPARTMENT'], '/back-office'],
    [['CITIZEN'], '/citizen'],
    [[], '/'],
  ] as const)('roles %j land on %s', (roles, path) => {
    expect(homePathFor(roles)).toBe(path)
  })
})
