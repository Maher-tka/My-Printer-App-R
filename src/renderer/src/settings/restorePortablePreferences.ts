import { parsePortableSettings, type PortableSettings } from '../../../shared/portable-settings'

export const PREVIOUS_PREFERENCES_KEY = 'my-printer-app.portable-preferences-backup.v1'
const KEYS = {
  language: 'my-printer-app.language.v1',
  theme: 'my-printer-app.appearance.v1',
  performance: 'my-printer-app.performance-preset'
} as const

type PreferenceStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/** Undo the latest successful import without applying any printer settings. */
export function undoPortablePreferences(storage: PreferenceStorage):
  | {
      ok: true
      language: 'en' | 'fr' | 'ar'
      theme: 'light' | 'dark' | 'system'
      performancePreset?: 'low-end' | 'balanced' | 'high-quality'
    }
  | { ok: false; error: string } {
  let values: Record<string, string | null>
  try {
    const backup = JSON.parse(storage.getItem(PREVIOUS_PREFERENCES_KEY) ?? 'null')
    if (!backup || backup.version !== 1 || !backup.values || typeof backup.values !== 'object')
      throw new Error()
    values = backup.values
    const valid = (value: unknown, allowed: string[]) =>
      value === null || (typeof value === 'string' && allowed.includes(value))
    if (
      !valid(values[KEYS.language], ['en', 'fr', 'ar']) ||
      !valid(values[KEYS.theme], ['light', 'dark', 'system']) ||
      (Object.prototype.hasOwnProperty.call(values, KEYS.performance) &&
        !valid(values[KEYS.performance], ['low-end', 'balanced', 'high-quality']))
    )
      throw new Error()
  } catch {
    return { ok: false, error: 'No valid previous preferences were found.' }
  }
  const keys = [
    KEYS.language,
    KEYS.theme,
    ...(Object.prototype.hasOwnProperty.call(values, KEYS.performance) ? [KEYS.performance] : [])
  ]
  const current: Record<string, string | null> = {}
  try {
    for (const key of keys) current[key] = storage.getItem(key)
    for (const key of keys) {
      if (values[key] === null) storage.removeItem(key)
      else storage.setItem(key, values[key])
    }
  } catch {
    for (const key of keys) {
      if (!(key in current)) continue
      try {
        if (current[key] === null) storage.removeItem(key)
        else storage.setItem(key, current[key])
      } catch {
        /* Keep the saved backup available for a retry. */
      }
    }
    return { ok: false, error: 'Could not recover previous preferences. The backup was kept.' }
  }
  try {
    storage.removeItem(PREVIOUS_PREFERENCES_KEY)
  } catch {
    /* Recovery succeeded; backup can remain. */
  }
  return {
    ok: true,
    language: (values[KEYS.language] ?? 'en') as 'en' | 'fr' | 'ar',
    theme: (values[KEYS.theme] ?? 'system') as 'light' | 'dark' | 'system',
    ...(Object.prototype.hasOwnProperty.call(values, KEYS.performance)
      ? {
          performancePreset: (values[KEYS.performance] ?? 'balanced') as
            | 'low-end'
            | 'balanced'
            | 'high-quality'
        }
      : {})
  }
}

/** Back up and apply only UI preferences; printer settings are never written. */
export function restorePortablePreferences(
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
  input: PortableSettings,
  options: { includePerformance?: boolean } = {}
): { ok: true } | { ok: false; error: string } {
  let preferences: PortableSettings['preferences']
  try {
    preferences = parsePortableSettings(JSON.stringify(input)).preferences
  } catch {
    return { ok: false, error: 'The settings file is invalid.' }
  }
  // Performance mode belongs to the destination PC unless explicitly selected.
  const performancePreset =
    options.includePerformance === true ? preferences.performancePreset : undefined
  const keys = [KEYS.language, KEYS.theme, ...(performancePreset ? [KEYS.performance] : [])]
  const previous: Record<string, string | null> = {}
  let previousBackup: string | null
  try {
    for (const key of keys) previous[key] = storage.getItem(key)
    previousBackup = storage.getItem(PREVIOUS_PREFERENCES_KEY)
    storage.setItem(PREVIOUS_PREFERENCES_KEY, JSON.stringify({ version: 1, values: previous }))
  } catch {
    return { ok: false, error: 'Could not back up current preferences. Nothing was changed.' }
  }
  try {
    storage.setItem(KEYS.language, preferences.language)
    storage.setItem(KEYS.theme, preferences.theme)
    if (performancePreset) storage.setItem(KEYS.performance, performancePreset)
    return { ok: true }
  } catch {
    let restored = true
    for (const key of keys) {
      try {
        const value = previous[key]
        if (value === null) storage.removeItem(key)
        else storage.setItem(key, value)
      } catch {
        restored = false
      }
    }
    if (restored) {
      try {
        if (previousBackup === null) storage.removeItem(PREVIOUS_PREFERENCES_KEY)
        else storage.setItem(PREVIOUS_PREFERENCES_KEY, previousBackup)
      } catch {
        return {
          ok: false,
          error: 'Preferences were recovered, but the earlier undo backup could not be restored.'
        }
      }
    }
    return {
      ok: false,
      error: restored
        ? 'Preferences could not be restored; previous values were recovered.'
        : 'Preferences could not be fully recovered. The previous values remain in the local backup.'
    }
  }
}
