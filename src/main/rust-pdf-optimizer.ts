import { spawn } from 'node:child_process'
import { isAbsolute } from 'node:path'
import { PDFArray, PDFDict, PDFDocument, PDFNumber, PDFStream, type PDFObject } from 'pdf-lib'
import {
  GENERATED_PDF_BODY_LIMIT,
  type GeneratedPdfEncodeRequest,
  type PdfPageRebuildRequest
} from '../shared/pdf-files.js'

const MAX_PDF_BYTES = 8 * 1024 * 1024
const MAX_MERGE_BYTES = 16 * 1024 * 1024
const MAX_PAGE_OUTPUT_BYTES = 32 * 1024 * 1024

/** Binary, read-only worker. A missing worker or unsupported PDF uses the existing encoder. */
export async function optimizePdfWithRust(
  workerPath: string,
  input: unknown
): Promise<Uint8Array | null> {
  if (
    !isAbsolute(workerPath) ||
    !(input instanceof Uint8Array) ||
    !input.length ||
    input.length > MAX_PDF_BYTES
  )
    return null
  if (!(await preservesNativePdfPrecision(input))) return null
  const result = await runPdfBinary(workerPath, '--lossless-pdf', input, input.length - 1)
  return result && isPdf(result) ? Uint8Array.from(result) : null
}

export async function rebuildPdfPagesWithRust(
  workerPath: string,
  value: unknown
): Promise<Uint8Array[] | null> {
  if (!value || typeof value !== 'object') return null
  const request = value as PdfPageRebuildRequest
  const validInput = (bytes: unknown): bytes is Uint8Array =>
    bytes instanceof Uint8Array && bytes.length > 0 && bytes.length <= MAX_PDF_BYTES
  let files: Uint8Array[]
  let maxOutput = MAX_PAGE_OUTPUT_BYTES
  let header: object
  if (request.operation === 'merge') {
    if (
      !Array.isArray(request.inputs) ||
      request.inputs.length < 2 ||
      request.inputs.length > 32 ||
      !request.inputs.every((input) => validInput(input?.bytes))
    )
      return null
    files = request.inputs.map(({ bytes }) => bytes)
    if (files.reduce((sum, file) => sum + file.length, 0) > MAX_MERGE_BYTES) return null
    header = { operation: 'merge', sizes: files.map(({ length }) => length) }
  } else if (request.operation === 'split') {
    if (
      !validInput(request.bytes) ||
      typeof request.ranges !== 'string' ||
      request.ranges.length > 8000 ||
      typeof request.every !== 'boolean' ||
      !Number.isSafeInteger(request.maxOutputBytes) ||
      request.maxOutputBytes <= 0
    )
      return null
    files = [request.bytes]
    maxOutput = Math.min(maxOutput, request.maxOutputBytes)
    header = {
      operation: 'split',
      size: request.bytes.length,
      ranges: request.ranges.replace(/\s/gu, ' '),
      every: request.every,
      maxOutputBytes: maxOutput
    }
  } else return null

  for (const file of files) if (!(await preservesNativePdfPrecision(file))) return null

  const input = framePdfRequest(header, files, 16_384)
  if (!input) return null
  const output = await runPdfBinary(workerPath, '--rebuild-pdf', input, maxOutput + 4100)
  if (!output || output.length < 4) return null
  const count = output.readUInt32LE(0)
  if (!count || count > 1024 || (request.operation === 'merge' && count !== 1)) return null
  const result: Uint8Array[] = []
  let offset = 4
  let fileBytes = 0
  for (let index = 0; index < count; index++) {
    if (offset + 4 > output.length) return null
    const size = output.readUInt32LE(offset)
    offset += 4
    fileBytes += size
    if (offset + size > output.length || fileBytes > maxOutput) return null
    const file = output.subarray(offset, offset + size)
    if (!isPdf(file)) return null
    result.push(Uint8Array.from(file))
    offset += size
  }
  return offset === output.length ? result : null
}

/** lopdf reads PDF Real objects as f32. Keep source numbers exact. Stream
 * instructions are copied as bytes and are not parsed by the native writer. */
async function preservesNativePdfPrecision(bytes: Uint8Array): Promise<boolean> {
  try {
    const document = await PDFDocument.load(bytes, {
      updateMetadata: false,
      throwOnInvalidObject: true
    })
    const visited = new Set<PDFObject>()
    const inspect = (value: PDFObject, depth = 0): boolean => {
      if (depth > 96) return false
      if (value instanceof PDFNumber) return Math.fround(value.asNumber()) === value.asNumber()
      if (visited.has(value)) return true
      visited.add(value)
      if (value instanceof PDFArray)
        return value.asArray().every((item) => inspect(item, depth + 1))
      if (value instanceof PDFStream) return inspect(value.dict, depth + 1)
      if (value instanceof PDFDict) return value.values().every((item) => inspect(item, depth + 1))
      return true
    }
    return document.context.enumerateIndirectObjects().every(([, value]) => inspect(value))
  } catch {
    return false
  }
}

export async function encodeGeneratedPdfWithRust(
  workerPath: string,
  value: unknown
): Promise<Uint8Array | null> {
  if (!value || typeof value !== 'object') return null
  const request = value as GeneratedPdfEncodeRequest
  const validNumber = (number: number) => Number.isInteger(number) && number > 0 && number <= 65535
  const validGeneration = (generation: number) =>
    Number.isInteger(generation) && generation >= 0 && generation < 65535
  const validRef = (ref: unknown): ref is [number, number] =>
    Array.isArray(ref) && ref.length === 2 && validNumber(ref[0]) && validGeneration(ref[1])
  if (
    !validRef(request.root) ||
    (request.info !== undefined && !validRef(request.info)) ||
    !(request.body instanceof Uint8Array) ||
    request.body.length > GENERATED_PDF_BODY_LIMIT ||
    typeof request.objectStreams !== 'boolean' ||
    !Array.isArray(request.objects) ||
    !request.objects.length ||
    request.objects.length > 8192
  )
    return null
  let bytes = 0
  for (const object of request.objects) {
    if (
      !Array.isArray(object) ||
      object.length !== 4 ||
      !validNumber(object[0]) ||
      !validGeneration(object[1]) ||
      !Number.isInteger(object[2]) ||
      object[2] <= 0 ||
      object[2] > GENERATED_PDF_BODY_LIMIT ||
      typeof object[3] !== 'boolean'
    )
      return null
    bytes += object[2]
  }
  if (bytes !== request.body.length) return null
  const { root, info, objects, objectStreams } = request
  const input = framePdfRequest({ root, info, objects, objectStreams }, [request.body], 384 * 1024)
  if (!input) return null
  const result = await runPdfBinary(
    workerPath,
    '--encode-generated-pdf',
    input,
    MAX_PAGE_OUTPUT_BYTES
  )
  return result && isPdf(result) ? Uint8Array.from(result) : null
}

function framePdfRequest(header: object, files: Uint8Array[], maxHeader: number): Buffer | null {
  const encoded = Buffer.from(JSON.stringify(header), 'utf8')
  if (encoded.length > maxHeader) return null
  const length = Buffer.alloc(4)
  length.writeUInt32LE(encoded.length)
  return Buffer.concat([length, encoded, ...files])
}

function isPdf(file: Buffer): boolean {
  return file.subarray(0, 5).toString('ascii') === '%PDF-'
}

function runPdfBinary(
  workerPath: string,
  operation: '--lossless-pdf' | '--rebuild-pdf' | '--encode-generated-pdf',
  input: Uint8Array,
  maxOutput: number
): Promise<Buffer | null> {
  if (!isAbsolute(workerPath) || maxOutput <= 0) return Promise.resolve(null)
  return new Promise<Buffer | null>((resolve) => {
    const child = spawn(workerPath, [operation], {
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true
    })
    let done = false
    let length = 0
    const chunks: Buffer[] = []
    const finish = (result: Buffer | null = null) => {
      if (done) return
      done = true
      clearTimeout(timeout)
      if (child.exitCode === null) child.kill()
      resolve(result)
    }
    const timeout = setTimeout(() => finish(), operation === '--lossless-pdf' ? 5000 : 8000)
    child.on('error', () => finish())
    child.stdin.on('error', () => finish())
    child.stdout.on('error', () => finish())
    child.stdout.on('data', (chunk: Buffer) => {
      if (done) return
      length += chunk.length
      if (length > maxOutput) finish()
      else chunks.push(chunk)
    })
    child.on('close', (status) => {
      if (done || status !== 0 || !length) return finish()
      finish(Buffer.concat(chunks, length))
    })
    child.stdin.end(input)
  }).catch(() => null)
}
