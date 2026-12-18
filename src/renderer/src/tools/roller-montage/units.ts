import { createContext, useState } from 'react'

const key = 'my-printer-app.roller-unit'
export type Unit = 'cm' | 'mm'
export const RollUnit = createContext<Unit>('cm')

// Only the display unit changes. All geometry and history remain in mm.
export function measure(mm: number, unit: Unit) {
  return unit === 'cm' ? Number((mm / 10).toFixed(3)) : Number(mm.toFixed(2))
}

export function useRollUnitPreference() {
  const [unit, setUnit] = useState<Unit>(() => {
    try {
      return localStorage.getItem(key) === 'mm' ? 'mm' : 'cm'
    } catch {
      return 'cm'
    }
  })
  return {
    unit,
    chooseUnit(next: Unit) {
      setUnit(next)
      try {
        localStorage.setItem(key, next)
      } catch {
        /* Use the session preference. */
      }
    }
  }
}
