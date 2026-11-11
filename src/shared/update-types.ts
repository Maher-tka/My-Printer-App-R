export type AppUpdateStatus =
  | 'disabled'
  | 'idle'
  | 'checking'
  | 'available'
  | 'up-to-date'
  | 'error'

export interface AppUpdateSnapshot {
  enabled: boolean
  status: AppUpdateStatus
  currentVersion: string
  availableVersion?: string
  message: string
  lastCheckedAt?: string
}

export interface AppUpdateActionResult {
  ok: boolean
  state: AppUpdateSnapshot
  error?: string
}
