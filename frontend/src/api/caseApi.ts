import { config } from '../config'

export interface Me {
  id: string
  username: string
  fullName: string | null
  email: string | null
  roles: string[]
  departments: string[]
}

export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

async function getJson<T>(path: string, accessToken: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${config.caseApiUrl}${path}`, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    signal,
  })
  if (!response.ok) {
    throw new ApiError(response.status, `HTTP ${response.status}`)
  }
  return (await response.json()) as T
}

export function fetchMe(accessToken: string, signal?: AbortSignal): Promise<Me> {
  return getJson<Me>('/api/me', accessToken, signal)
}
