import assert from 'node:assert/strict'
import { calculateQuote, createDefaultHardcoverProject } from '../hooks/useHardcoverProject'
import { hardcoverJob } from './bookJob'

const project = createDefaultHardcoverProject()
project.setup.interiorPages = 120
project.job.quote.quantity = 2
const first = hardcoverJob(project, project, calculateQuote(project.job.quote), 'test', null)
assert.equal(first.quote.finalPrice, 72)
const updated = {
  ...first,
  customerName: 'Sample',
  deadline: '2026-12-31',
  notes: 'Rush',
  status: 'delivered' as const,
  quote: { ...first.quote, depositPaid: 10 }
}
const again = hardcoverJob(
  project,
  project,
  calculateQuote(project.job.quote),
  'test',
  'test.json',
  updated
)
assert.equal(again.quote.remainingAmount, 62)
assert.equal(again.localProjectPath, 'test.json')
assert.equal(again.status, 'delivered')
assert.equal(again.customerName, 'Sample')
assert.equal(again.deadline, '2026-12-31')
assert.equal(again.notes, 'Rush')

const direct = calculateQuote({
  materialCost: 100,
  printCost: 50,
  finishingCost: 25,
  designCost: 25,
  quantity: 3,
  discount: 100,
  depositPaid: 80,
  totalPrice: 250
})

assert.equal(direct.finalPrice, 250, 'direct Total overrides the legacy itemized calculation')
assert.equal(direct.subtotal, 250, 'direct Total is also the displayed subtotal')
assert.equal(direct.remaining, 170, 'Remaining is Total minus Deposit')

const legacy = calculateQuote({
  materialCost: 10,
  printCost: 20,
  finishingCost: 5,
  designCost: 5,
  quantity: 2,
  discount: 10,
  depositPaid: 20
})

assert.equal(legacy.finalPrice, 70, 'older projects retain their itemized price calculation')
assert.equal(legacy.remaining, 50, 'older project deposits remain compatible')

console.log('Hardcover quote tests passed.')
