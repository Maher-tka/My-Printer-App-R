import { bookQuote, readRates } from '@/jobs/bookPricing'
import type { PrinterJob } from '@/jobs/jobTypes'
import type { HardcoverProjectState, QuoteSummary } from '../types'
import { sourceBookPages } from './spineEstimate'

const pagesFor = (state: HardcoverProjectState) =>
  state.setup.interiorPages ?? sourceBookPages(state.sourcePdf)

/** An artwork-only save must not reset a task that the operator updated on Home. */
export function hardcoverJob(
  state: HardcoverProjectState,
  baseline: HardcoverProjectState,
  quote: QuoteSummary,
  id: string,
  filePath: string | null,
  existing?: PrinterJob
): PrinterJob {
  const now = new Date().toISOString()
  const job = state.job
  const previous = baseline.job
  const pages = pagesFor(state)
  const pageEdit = pages !== pagesFor(baseline)
  const interiorPages = existing && !pageEdit ? (existing.interiorPages ?? pages) : pages
  const quantity =
    existing && job.quote.quantity === previous.quote.quantity
      ? existing.quote.quantity
      : Math.max(1, Math.floor(quote.quantity))
  const depositPaid =
    existing && job.quote.depositPaid === previous.quote.depositPaid
      ? existing.quote.depositPaid
      : quote.depositPaid
  const totalEdit = job.quote.totalPrice !== previous.quote.totalPrice
  let pricing = existing?.bookPricing
  if (totalEdit) pricing = undefined
  else if (pricing && pageEdit && pages) pricing = { ...pricing, pages }
  else if (
    !pricing &&
    !existing?.quote.finalPrice &&
    !quote.finalPrice &&
    (!existing || (pageEdit && pages))
  ) {
    const rates = readRates()
    pricing = { pages: pages ?? 0, coverRate: rates.hardcover, pageRate: rates.page }
  }
  const finalPrice = existing && !totalEdit ? existing.quote.finalPrice : quote.finalPrice
  return {
    ...existing,
    id,
    tool: existing?.tool === 'softcover' ? 'softcover' : 'hardcover',
    customerName:
      existing && job.customerName === previous.customerName
        ? existing.customerName
        : job.customerName,
    phoneNumber:
      existing && job.phoneNumber === previous.phoneNumber ? existing.phoneNumber : job.phoneNumber,
    jobTitle:
      existing && job.jobTitle === previous.jobTitle
        ? existing.jobTitle
        : job.jobTitle.trim() || state.content.front.studentName.trim() || 'Hardcover',
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    status: existing && job.status === previous.status ? existing.status : job.status,
    notes: existing && job.notes === previous.notes ? existing.notes : job.notes,
    localProjectPath: filePath ?? existing?.localProjectPath,
    exportPaths: existing?.exportPaths ?? [],
    bookPricing: pricing,
    interiorPages,
    quote: pricing
      ? bookQuote(pricing, quantity, depositPaid)
      : {
          ...(existing && !totalEdit ? existing.quote : job.quote),
          quantity,
          depositPaid,
          finalPrice,
          remainingAmount: Math.max(0, finalPrice - depositPaid)
        }
  }
}
