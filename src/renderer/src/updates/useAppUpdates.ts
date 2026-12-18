import { useCallback, useEffect, useState } from 'react'
import type { AppUpdateActionResult, AppUpdateSnapshot } from '../../../shared/update-types'

const unavailableState: AppUpdateSnapshot = {
  enabled: false,
  status: 'disabled',
  currentVersion: '',
  message: 'Automatic updates are available in the full App-R build.'
}

export function useAppUpdates(): {
  state: AppUpdateSnapshot
  isChecking: boolean
  checkForUpdates: () => Promise<AppUpdateActionResult>
  installUpdate: () => Promise<AppUpdateActionResult>
} {
  const [state, setState] = useState<AppUpdateSnapshot>(unavailableState)

  useEffect(() => {
    let active = true
    const updates = window.printerApp?.updates

    if (!updates) return undefined

    let receivedEvent = false
    const unsubscribe = updates.onStateChanged((nextState) => {
      receivedEvent = true
      if (active) {
        setState(nextState)
      }
    })
    void updates
      .getState()
      .then((nextState) => {
        if (active && !receivedEvent) setState(nextState)
      })
      .catch(() => {
        // A failed bridge request must not prevent the workspace from opening.
      })

    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  const checkForUpdates = useCallback(async (): Promise<AppUpdateActionResult> => {
    const updates = window.printerApp?.updates
    if (!updates) return { ok: false, state, error: state.message }
    const result = await updates.check()
    setState(result.state)
    return result
  }, [state])

  const installUpdate = useCallback(async (): Promise<AppUpdateActionResult> => {
    const updates = window.printerApp?.updates
    if (!updates) return { ok: false, state, error: state.message }
    const result = await updates.installUpdate()
    if (!result.ok && result.error) setState({ ...result.state, message: result.error })
    return result
  }, [state])

  return {
    state,
    isChecking: state.status === 'checking',
    checkForUpdates,
    installUpdate
  }
}
