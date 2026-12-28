import type { BookPricing } from '../../../shared/job-validation'
import type { JobQuote } from './jobTypes'

export const PRICE_KEY = 'my-printer-app.book-rates.v1'
export const defaultRates = { hardcover: 12, page: 0.2 }

export function readRates(): typeof defaultRates {
  try {
    const rates = JSON.parse(localStorage.getItem(PRICE_KEY) ?? 'null')
    if (
      Number.isFinite(rates?.hardcover) &&
      rates.hardcover >= 0 &&
      Number.isFinite(rates?.page) &&
      rates.page >= 0
    )
      return rates
  } catch {
    /* Local preferences are optional. */
  }
  return defaultRates
}

// Dinars have three fractional digits. Multiply whole millimes, including for multi-copy orders.
export function bookAmounts(pricing: BookPricing, quantity: number) {
  const cover = Math.round(pricing.coverRate * 1000) * quantity
  const pages = Math.round(pricing.pageRate * 1000) * pricing.pages * quantity
  return { cover: cover / 1000, pages: pages / 1000, total: (cover + pages) / 1000 }
}

export function bookQuote(pricing: BookPricing, quantity: number, paid: number): JobQuote {
  const unit = bookAmounts(pricing, 1)
  const finalPrice = bookAmounts(pricing, quantity).total
  return {
    quantity,
    bindingCost: unit.cover,
    printCost: unit.pages,
    materialCost: 0,
    designCost: 0,
    finishingCost: 0,
    discount: 0,
    finalPrice,
    depositPaid: paid,
    remainingAmount: Math.max(0, Math.round((finalPrice - paid) * 1000) / 1000)
  }
}

export function dinars(amount: number): string {
  return amount.toFixed(3).replace(/0$/, '').replace(/\.00$/, '') + ' DT'
}

export function paymentLabel(total: number, paid: number): string {
  if (total <= 0) return 'Unpriced'
  if (paid >= total) return 'Paid'
  return paid > 0 ? 'Deposit' : 'Unpaid'
}
