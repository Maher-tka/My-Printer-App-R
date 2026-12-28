import { isBookPricing, type BookPricing } from './job-validation.js'
import type { BackInstruction } from './book-folder.js'

const taskTypes = ['hardcover', 'softcover', 'cutter', 'card'] as const
const openStatuses = [
  'draft',
  'waiting-customer-approval',
  'ready-to-print',
  'printing',
  'printed'
] as const
export type WorkshopType = (typeof taskTypes)[number]
export interface WorkshopTask {
  id: string
  tool: WorkshopType
  status: (typeof openStatuses)[number]
  customerName: string
  phoneNumber: string
  jobTitle: string
  notes: string
  quantity: number
  bookPricing?: BookPricing
  backInstruction?: BackInstruction
  total: number
  paid: number
  deadline?: string
}

export interface WorkshopPC {
  id: string
  name: string
  updatedAt: string
  tasks: WorkshopTask[]
}

export interface WorkshopState {
  name: string
  folder?: string
  peers: WorkshopPC[]
  skipped?: number
  problem?: 'offline' | 'publish' | 'disconnect'
}

export type WorkshopAction = 'sync' | 'connect' | 'disconnect'
export type WorkshopSync = (action: WorkshopAction, tasks: WorkshopTask[]) => Promise<WorkshopState>

export function isWorkshopType(tool: string): tool is WorkshopType {
  return taskTypes.some((value) => value === tool)
}

// Use the same allowlist on both sides of IPC and for untrusted network files.
export function parseTasks(value: unknown): WorkshopTask[] {
  if (!Array.isArray(value) || value.length > 1000) throw new Error('Invalid task list')
  const ids = new Set<string>()
  return value.map((row) => {
    const text = (field: unknown, length: number): field is string =>
      typeof field === 'string' && field.length <= length
    if (
      !row ||
      !text(row.id, 500) ||
      !row.id ||
      ids.has(row.id) ||
      !isWorkshopType(row.tool) ||
      !openStatuses.includes(row.status) ||
      !text(row.customerName, 10000) ||
      !text(row.phoneNumber, 1000) ||
      !text(row.jobTitle, 10000) ||
      !text(row.notes, 100000) ||
      !Number.isSafeInteger(row.quantity) ||
      row.quantity < 1 ||
      !Number.isFinite(row.total) ||
      !Number.isFinite(row.paid) ||
      (row.bookPricing !== undefined && !isBookPricing(row.bookPricing)) ||
      (row.backInstruction !== undefined &&
        !['none', 'back', 'resume'].includes(row.backInstruction)) ||
      (row.deadline !== undefined &&
        (!text(row.deadline, 10) || !/^\d{4}-\d{2}-\d{2}$/.test(row.deadline)))
    ) {
      throw new Error('Invalid workshop task')
    }
    ids.add(row.id)
    const {
      id,
      tool,
      status,
      customerName,
      phoneNumber,
      jobTitle,
      notes,
      quantity,
      deadline,
      total,
      paid
    } = row
    const bookPricing = row.bookPricing && {
      pages: row.bookPricing.pages,
      pageRate: row.bookPricing.pageRate,
      coverRate: row.bookPricing.coverRate
    }
    return {
      id,
      tool,
      status,
      customerName,
      phoneNumber,
      jobTitle,
      notes,
      quantity,
      deadline,
      total,
      paid,
      bookPricing,
      backInstruction: row.backInstruction
    }
  })
}
