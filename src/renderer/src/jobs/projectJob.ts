import type { PrinterJob, PrinterJobTool } from './jobTypes'

export function createProjectPrinterJob(input: {
  id: string
  tool: PrinterJobTool
  title: string
  filePath: string
  createdAt: string
  existing?: PrinterJob
}): PrinterJob {
  if (input.existing) {
    return {
      ...input.existing,
      localProjectPath: input.filePath,
      updatedAt: new Date().toISOString()
    }
  }
  return {
    id: input.id,
    tool: input.tool,
    customerName: '',
    phoneNumber: '',
    jobTitle: input.title,
    createdAt: input.createdAt,
    updatedAt: new Date().toISOString(),
    status: 'draft',
    notes: '',
    localProjectPath: input.filePath,
    exportPaths: [],
    quote: {
      materialCost: 0,
      printCost: 0,
      finishingCost: 0,
      designCost: 0,
      cuttingCost: 0,
      bindingCost: 0,
      designFee: 0,
      quantity: 1,
      discount: 0,
      finalPrice: 0,
      depositPaid: 0,
      remainingAmount: 0
    }
  }
}
