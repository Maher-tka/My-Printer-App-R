import { isWorkshopType, type WorkshopPC, type WorkshopTask } from '../../../shared/workshop-tasks'
import { localDateKey } from './jobWorkflow'
import type { PrinterJob } from './jobTypes'

export type TaskGroup = 'books' | 'cutter' | 'card'
export type TaskRow = WorkshopTask & { pc?: Pick<WorkshopPC, 'name' | 'id' | 'updatedAt'> }
export const groupLabels = { books: 'Books', cutter: 'Cutting', card: 'Business cards' }
export const taskLabels = {
  hardcover: 'Hardcover',
  softcover: 'Softcover',
  cutter: 'Cutting',
  card: 'Business cards'
}
export function taskGroup({ tool }: WorkshopTask): TaskGroup {
  return tool === 'hardcover' || tool === 'softcover' ? 'books' : tool
}

export function localTasks(jobs: PrinterJob[]): WorkshopTask[] {
  return jobs.flatMap(
    ({
      id,
      tool,
      status,
      customerName,
      phoneNumber,
      jobTitle,
      notes,
      quote,
      deadline,
      bookPricing,
      backInstruction
    }) => {
      if (!isWorkshopType(tool) || status === 'delivered' || status === 'canceled') return []
      return [
        {
          id,
          tool,
          status,
          customerName,
          phoneNumber,
          jobTitle,
          notes,
          bookPricing,
          backInstruction,
          total: quote.finalPrice,
          paid: quote.depositPaid,
          quantity: Math.max(1, Math.floor(quote.quantity)),
          deadline: deadline || undefined
        }
      ]
    }
  )
}

export function workshopRows(local: WorkshopTask[], peers: WorkshopPC[]): TaskRow[] {
  const rows: TaskRow[] = [...local]
  for (const { tasks, ...pc } of peers) {
    for (const task of tasks) rows.push({ ...task, pc })
  }
  // ISO calendar keys sort chronologically. Keep undated jobs last and the newest ties first.
  return rows.sort((a, b) => (a.deadline || 'z').localeCompare(b.deadline || 'z'))
}

export function nextDay(today: string): string {
  const tomorrow = new Date(today + 'T12:00:00')
  tomorrow.setDate(tomorrow.getDate() + 1)
  return localDateKey(tomorrow)
}

export function taskPriority(deadline: string | undefined, today: string) {
  if (!deadline) return 'Flexible'
  if (deadline < today) return 'Overdue'
  if (deadline === today) return 'Today'
  return deadline === nextDay(today) ? 'Tomorrow' : 'Choose date'
}
