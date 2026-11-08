import { readFile, stat } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import {
  parsePortableSettings,
  planPortableRestore,
  previewPortableSettings
} from '../src/shared/portable-settings.js'

const MAX_FILE_BYTES = 2_000_000

async function readLimited(file: string): Promise<string> {
  const info = await stat(file)
  if (!info.isFile() || info.size > MAX_FILE_BYTES)
    throw new Error('Input file is too large or invalid.')
  const bytes = await readFile(file)
  // The file may have grown between the stat and read.
  if (bytes.length > MAX_FILE_BYTES) throw new Error('Input file is too large or invalid.')
  return bytes.toString('utf8')
}

/** Inspect an explicit transfer file and inventory; never write or contact a printer. */
export async function inspectPortableSettings(
  settingsPath: string,
  inventoryPath: string,
  mappingPath?: string
) {
  const settings = parsePortableSettings(await readLimited(settingsPath))
  const inventory: unknown = JSON.parse(await readLimited(inventoryPath))
  if (
    !Array.isArray(inventory) ||
    inventory.length > 200 ||
    inventory.some(
      (name: unknown) =>
        typeof name !== 'string' ||
        !name.trim() ||
        name.length > 512 ||
        /[\x00-\x1f\x7f]/.test(name)
    ) ||
    new Set(inventory).size !== inventory.length
  ) {
    throw new Error('Printer inventory must be an array of unique printer names.')
  }
  const mappingValue: unknown = mappingPath ? JSON.parse(await readLimited(mappingPath)) : {}
  if (!mappingValue || typeof mappingValue !== 'object' || Array.isArray(mappingValue)) {
    throw new Error('Printer mappings must be an object.')
  }
  const mappings: Record<string, string | null> = Object.create(null)
  for (const [source, target] of Object.entries(mappingValue)) {
    if (target !== null && typeof target !== 'string') throw new Error('Invalid printer mapping.')
    mappings[source] = target
  }
  return {
    preview: previewPortableSettings(settings, inventory as string[]),
    plan: planPortableRestore(settings, inventory as string[], mappings)
  }
}

async function main(): Promise<void> {
  const [settingsPath, inventoryPath, mappingPath] = process.argv.slice(2)
  if (!settingsPath || !inventoryPath || process.argv.length > 5) {
    throw new Error(
      'Usage: tsx scripts/inspect-portable-settings.ts <portable.json> <printers.json> [mappings.json]'
    )
  }
  const result = await inspectPortableSettings(settingsPath, inventoryPath, mappingPath)
  console.log(JSON.stringify(result, null, 2))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Preview failed.')
    process.exitCode = 1
  })
}
