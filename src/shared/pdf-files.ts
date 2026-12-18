export const PDF_PICKER_TYPES = {
  pdf: { extensions: ['pdf'], multiple: false },
  merge: { extensions: ['pdf'], multiple: true },
  images: { extensions: ['jpg', 'jpeg', 'png'], multiple: true },
  word: { extensions: ['doc', 'docx'], multiple: false },
  powerpoint: { extensions: ['ppt', 'pptx'], multiple: false },
  excel: { extensions: ['xls', 'xlsx'], multiple: false }
} as const
export type PdfPickerKind = keyof typeof PDF_PICKER_TYPES
export function pdfPickerOptions(kind: PdfPickerKind): {
  title: string
  properties: Array<'openFile' | 'multiSelections'>
  filters: Array<{ name: string; extensions: string[] }>
} {
  if (!Object.prototype.hasOwnProperty.call(PDF_PICKER_TYPES, kind))
    throw new Error('Unsupported PDF import type.')
  const config = PDF_PICKER_TYPES[kind]
  return {
    title: 'Import files',
    properties: config.multiple ? ['openFile', 'multiSelections'] : ['openFile'],
    filters: [{ name: 'Supported files', extensions: [...config.extensions] }]
  }
}

export type PdfPageRebuildRequest =
  | { operation: 'merge'; inputs: { bytes: Uint8Array }[] }
  | {
      operation: 'split'
      bytes: Uint8Array
      ranges: string
      every: boolean
      maxOutputBytes: number
    }

export const GENERATED_PDF_BODY_LIMIT = 6 * 1024 * 1024

// Classic ZIP offsets are 32-bit. Reserve the sentinel value for ZIP64.
export const MAX_ARCHIVE_BYTES = 0xffff_fffe
export const ARCHIVE_CHUNK_BYTES = 1024 * 1024

export type PdfArchiveRequest =
  | { action: 'start' }
  | { action: 'append'; id: string; chunk: Uint8Array }
  | { action: 'finish'; id: string; size: number }
  | { action: 'discard'; id: string }

export type PdfArchiveBridge = (request: PdfArchiveRequest) => Promise<string>

export interface GeneratedPdfEncodeRequest {
  root: [number, number]
  info?: [number, number]
  objects: [number, number, number, boolean][]
  objectStreams: boolean
  body: Uint8Array
}
export interface PdfSelectedFile {
  id: string
  name: string
  size: number
  lastModified: number
}
export type PdfSelectedFilesResult =
  | { ok: true; files: PdfSelectedFile[] }
  | { ok: false; canceled?: boolean; error?: string }
export const PDF_READ_CHUNK_BYTES = 4 * 1024 * 1024
export type PdfReadFileResult =
  | { ok: true; bytes: Uint8Array; nextId?: string }
  | { ok: false; error: string }
