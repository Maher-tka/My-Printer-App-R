export type AppUpdateStatus =
  | 'disabled'
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'installing'
  | 'up-to-date'
  | 'error'

export interface AppUpdateSnapshot {
  enabled: boolean
  status: AppUpdateStatus
  currentVersion: string
  availableVersion?: string
  progress?: number
  message: string
  lastCheckedAt?: string
}

export interface AppUpdateActionResult {
  ok: boolean
  state: AppUpdateSnapshot
  error?: string
}
