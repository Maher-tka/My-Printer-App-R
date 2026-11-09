import { relative, resolve } from 'node:path'
import { mkdirSync, realpathSync } from 'node:fs'
import { APP_R_PRODUCT_NAME } from '../shared/app-identity.js'

declare const __APP_R_PACKAGED_PREVIEW__: boolean
declare const __APP_R_FULL_BUILD__: boolean

export const APP_R_PREVIEW_TITLE = `${APP_R_PRODUCT_NAME} - Development Preview`
export const APP_R_TITLE = APP_R_PRODUCT_NAME
export const APP_R_APP_ID = 'com.mahertka.myprinterapp.r'

export function isAppRPackagedPreview(isPackaged: boolean): boolean {
  return (
    isPackaged && typeof __APP_R_PACKAGED_PREVIEW__ !== 'undefined' && __APP_R_PACKAGED_PREVIEW__
  )
}

export function isAppRFullBuild(isPackaged: boolean): boolean {
  return isPackaged && typeof __APP_R_FULL_BUILD__ !== 'undefined' && __APP_R_FULL_BUILD__
}

interface IsolationApp {
  readonly isPackaged: boolean
  getAppPath(): string
  setName(name: string): void
  setPath(name: 'userData' | 'sessionData', path: string): void
}

export function configureFullAppIsolation(app: IsolationApp, appData: string): void {
  const directory = ensureLocalDirectory(realpathSync(appData), 'My Printer App-R')
  app.setName(APP_R_TITLE)
  app.setPath('userData', directory)
  app.setPath('sessionData', directory)
}

/** Configure only the copied development app. Run before Electron is ready. */
export function configureDevelopmentIsolation(
  app: IsolationApp,
  createDirectory: (path: string) => void,
  environment: NodeJS.ProcessEnv
): string {
  if (app.isPackaged) throw new Error('App-R packaging is not yet supported.')
  const appRoot = app.getAppPath()
  if (!appRoot || !appRoot.trim()) throw new Error('App-R project path is unavailable.')
  const dataDirectory = resolve(appRoot, 'tmp', 'app-r-user-data')
  createDirectory(dataDirectory)
  setPreviewDataPaths(app, dataDirectory, environment)
  return dataDirectory
}

/** A folder beside the executable keeps each extracted preview self-contained. */
export function configurePackagedPreviewIsolation(
  app: IsolationApp,
  installDirectory: string,
  environment: NodeJS.ProcessEnv
): string {
  const dataDirectory = ensureLocalDirectory(realpathSync(installDirectory), 'app-r-data')
  setPreviewDataPaths(app, dataDirectory, environment)
  return dataDirectory
}

export function ensureLocalDirectory(parent: string, name: string): string {
  const expected = resolve(parent, name)
  mkdirSync(expected, { recursive: true })
  if (relative(expected, realpathSync(expected)))
    throw new Error('App-R storage directory is redirected.')
  return expected
}

function setPreviewDataPaths(
  app: IsolationApp,
  dataDirectory: string,
  environment: NodeJS.ProcessEnv
): void {
  app.setName('My Printer App-R Development')
  app.setPath('userData', dataDirectory)
  app.setPath('sessionData', dataDirectory)
  environment.PRINTER_ACCOUNT_MODE = 'local-test'
}
