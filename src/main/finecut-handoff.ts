import { app } from 'electron'
import { mkdir, writeFile, stat, readFile } from 'node:fs/promises'
import { verifyCs6IllustratorPdf } from './illustrator-pdf-compatibility.js'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { validateFineCutHandoff, type FineCutHandoffResult } from '../shared/finecut-handoff.js'
import { createIllustratorCutScript } from './illustrator-cut-script.js'
import {
  getIllustratorExportErrorMessage,
  runIllustratorPdfScript
} from './illustrator-export-runner.js'
let pending = false
export async function prepareFineCutJob(request: unknown): Promise<FineCutHandoffResult> {
  if (process.platform !== 'win32')
    return {
      ok: false,
      sentToDevice: false,
      error: 'The Illustrator handoff currently requires Windows.'
    }
  if (!validateFineCutHandoff(request))
    return {
      ok: false,
      sentToDevice: false,
      error: 'Invalid cutting job. Export a single marked layout with artwork and vector cut paths.'
    }
  if (pending)
    return { ok: false, sentToDevice: false, error: 'An Illustrator handoff is already running.' }
  pending = true
  let folderPath: string | undefined
  try {
    folderPath = join(app.getPath('userData'), 'cutting-jobs', randomUUID())
    await mkdir(folderPath, { recursive: true })
    const svgPath = join(folderPath, 'layout.svg'),
      scriptPath = join(folderPath, 'prepare.jsx'),
      statusPath = join(folderPath, 'prepare-status.txt'),
      aiPath = join(folderPath, 'layout.ai'),
      pdfPath = join(folderPath, 'layout-print-cut.pdf')
    await writeFile(svgPath, request.svg, 'utf8')
    await writeFile(
      scriptPath,
      createIllustratorCutScript(
        svgPath,
        aiPath,
        pdfPath,
        request.widthMm,
        request.heightMm,
        statusPath
      ),
      'utf8'
    )
    await runIllustratorPdfScript(scriptPath, join(folderPath, 'run-prepare.ps1'), statusPath)
    if (!(await stat(aiPath)).size || !(await stat(pdfPath)).size)
      throw new Error('verify saved sheet: Illustrator wrote an empty handoff file.')
    await verifyCs6IllustratorPdf(await readFile(pdfPath))
    return { ok: true, sentToDevice: false, aiPath, pdfPath, folderPath }
  } catch (error) {
    if (folderPath)
      await writeFile(
        join(folderPath, 'handoff-error.txt'),
        error instanceof Error
          ? (error as Error & { stderr?: string }).stderr?.trim() || error.message
          : String(error),
        'utf8'
      ).catch(() => undefined)
    return {
      ok: false,
      sentToDevice: false,
      folderPath,
      error: getIllustratorExportErrorMessage(error)
    }
  } finally {
    pending = false
  }
}
