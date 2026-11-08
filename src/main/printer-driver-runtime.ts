import { app } from 'electron'
import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { isAppRFullBuild } from './app-r-isolation.js'
const execute = promisify(execFile)
export function printerScriptPath(name: string): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'fast-print', name)
    : join(app.getAppPath(), 'scripts', name)
}
export async function runPrinterScript(name: string, parameters: string[]): Promise<string> {
  if (!isAppRFullBuild(app.isPackaged))
    throw new Error('Printer integration requires the full App-R build.')
  const result = await execute(
    join(
      process.env.SystemRoot || 'C:\\Windows',
      'System32',
      'WindowsPowerShell',
      'v1.0',
      'powershell.exe'
    ),
    [
      '-NoProfile',
      '-STA',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      printerScriptPath(name),
      ...parameters
    ],
    { windowsHide: true, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }
  )
  return result.stdout.trim()
}
