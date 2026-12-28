import { contextBridge, ipcRenderer } from 'electron'
import type { BookFolder } from '../shared/book-folder.js'
import type { WorkshopAction, WorkshopTask } from '../shared/workshop-tasks.js'
import { createOutputAutosave } from './output-autosave.js'
import type {
  AccountMutationResult,
  AccountSnapshot,
  CreateAccountRequest,
  SignInRequest,
  SubmitAccessRequest,
  AdminAccessAction,
  AccessAdminSnapshot
} from '../shared/account-types.js'
import type { SubscriptionPlanRecord } from '../shared/account-types.js'
import { getSubscriptionToolId } from '../shared/subscription-tools.js'
import type { LicenseActivationResult, LicenseSnapshot } from '../shared/licensing-types.js'
import type { PrintPdfFileRequest, PrintPdfRequest, PrintPdfResult } from '../shared/print-types.js'
import type { UnsavedChangesRequest, UnsavedChangesResult } from '../shared/project-types.js'
import type {
  ExportContext,
  ShopBackupRendererData,
  ShopBackupResult,
  ShopRestoreResult
} from '../shared/release-types.js'
import type { AppUpdateActionResult, AppUpdateSnapshot } from '../shared/update-types.js'

interface ActiveProjectState {
  project: unknown
  isDirty: boolean
  filePath?: string | null
  preflight?: Pick<ExportContext, 'warningsCount' | 'preflightStatus'>
}
let activeProjectState: ActiveProjectState | null = null
let activeToolId: string | undefined

const autosaveOutputSnapshot = createOutputAutosave<ActiveProjectState>((state) =>
  ipcRenderer.invoke('runtime:write-autosave', {
    project: state.project,
    originalFilePath: state.filePath
  })
)

async function autosaveActiveProject(): Promise<void> {
  if (!activeProjectState?.isDirty) return
  // Streaming booklet images must not serialize the entire project for every sheet.
  await autosaveOutputSnapshot(activeProjectState)
}

function getActiveExportContext(): ExportContext | undefined {
  if (!activeProjectState?.project || typeof activeProjectState.project !== 'object')
    return activeToolId ? { toolId: activeToolId, toolType: activeToolId } : undefined
  const project = activeProjectState.project as {
    metadata?: { id?: string; jobName?: string; toolLabel?: string; tool?: string }
    payload?: { job?: { customerName?: string } }
  }
  return {
    toolId: activeToolId ?? project.metadata?.tool,
    toolType: project.metadata?.toolLabel ?? project.metadata?.tool,
    projectId: project.metadata?.id,
    projectName: project.metadata?.jobName,
    customerName: project.payload?.job?.customerName,
    ...activeProjectState.preflight
  }
}

const isAppRPreview = process.argv.includes('--app-r-preview')

contextBridge.exposeInMainWorld('printerApp', {
  isAppRPreview,
  readRustLayout: (): Promise<Uint8Array | null> => ipcRenderer.invoke('layout:rust-wasm'),
  cutterRustPreflight: {
    enabled: process.argv.includes('--app-r-rust-cutter-preflight'),
    check: (request: import('../shared/cutter-overlap-request.js').CutterOverlapRequest) =>
      ipcRenderer.invoke('cutter:rust-overlaps', request)
  },
  bookletShadow: {
    enabled: isAppRPreview && process.argv.includes('--app-r-rust-booklet-shadow'),
    check: (value: { pageCount: number; direction: 'ltr' | 'rtl'; reference: number[][] }) =>
      ipcRenderer.invoke('booklet:rust-shadow', value),
    checkCreep: (value: import('../main/booklet-creep-shadow.js').CreepShadowRequest) =>
      ipcRenderer.invoke('booklet:rust-creep-shadow', value)
  },
  bookletRustExport: {
    enabled: process.argv.includes('--app-r-rust-booklet-export'),
    check: (value: { pageCount: number; direction: 'ltr' | 'rtl'; reference: number[][] }) =>
      ipcRenderer.invoke('booklet:rust-export-preview', value),
    checkCreep: (value: import('../main/booklet-creep-shadow.js').CreepShadowRequest) =>
      ipcRenderer.invoke('booklet:rust-export-creep', value)
  },
  printers: {
    get: () => ipcRenderer.invoke('printers:get'),
    presetTransfer: {
      exportFile: (source: import('../shared/driver-preset-transfer.js').DriverPresetSource) =>
        ipcRenderer.invoke('printers:export-presets', source),
      reviewFile: () => ipcRenderer.invoke('printers:review-presets'),
      importPresets: (reviewId: string, mappings: { source: string; target: string }[]) =>
        ipcRenderer.invoke('printers:import-presets', reviewId, mappings)
    },
    applyTransfer: (
      request: import('../shared/portable-settings.js').PortablePrinterTransferRequest
    ) => ipcRenderer.invoke('printers:apply-transfer', request),
    save: (preferences: import('../shared/printer-preferences.js').PrinterPreferences) =>
      ipcRenderer.invoke('printers:save', preferences),
    capture: (request: import('../shared/printer-preferences.js').CaptureDriverPresetRequest) =>
      ipcRenderer.invoke('printers:capture', request),
    remove: (id: string) => ipcRenderer.invoke('printers:remove', id)
  },
  setActiveTool: (route: string): void => {
    activeToolId = getSubscriptionToolId(route) ? route : undefined
  },
  platform: process.platform,
  pdf: {
    archive: (request: import('../shared/pdf-files.js').PdfArchiveRequest): Promise<string> =>
      ipcRenderer.invoke('pdf:archive', request),
    encodeGenerated: (
      request: import('../shared/pdf-files.js').GeneratedPdfEncodeRequest
    ): Promise<Uint8Array | null> => ipcRenderer.invoke('pdf:rust-encode-generated', request),
    rebuildPages: (
      request: import('../shared/pdf-files.js').PdfPageRebuildRequest
    ): Promise<Uint8Array[] | null> => ipcRenderer.invoke('pdf:rust-pages', request),
    optimizeLossless: (bytes: Uint8Array): Promise<Uint8Array | null> =>
      ipcRenderer.invoke('pdf:rust-lossless', bytes),
    machineMemory: () => ipcRenderer.invoke('pdf:machine-memory'),
    selectFiles: (kind: import('../shared/pdf-files.js').PdfPickerKind) =>
      ipcRenderer.invoke('pdf:select-files', kind),
    readSelectedFile: (id: string, chunked?: boolean) =>
      ipcRenderer.invoke('pdf:read-selected-file', id, chunked),
    officeCapabilities: () => ipcRenderer.invoke('pdf:office-capabilities'),
    convertOffice: (request: import('../shared/pdf-office.js').OfficePdfRequest) =>
      ipcRenderer.invoke('pdf:office-convert', request)
  },
  storageMode: 'local-first',
  account: {
    adminPlan: (plan: SubscriptionPlanRecord): Promise<AccountMutationResult> =>
      ipcRenderer.invoke('account:admin-plan', plan),
    verifyEmail: (request: { email: string; token: string }): Promise<AccountMutationResult> =>
      ipcRenderer.invoke('account:verify-email', request),
    sendRecovery: (email: string): Promise<AccountMutationResult> =>
      ipcRenderer.invoke('account:send-recovery', email),
    completeRecovery: (request: {
      email: string
      token: string
      password: string
    }): Promise<AccountMutationResult> => ipcRenderer.invoke('account:complete-recovery', request),
    signInGoogle: (): Promise<AccountMutationResult> => ipcRenderer.invoke('account:google'),
    cancelGoogle: (): Promise<void> => ipcRenderer.invoke('account:cancel-google'),
    requestAccess: (request: SubmitAccessRequest): Promise<AccountMutationResult> =>
      ipcRenderer.invoke('account:request-access', request),
    adminList: (): Promise<AccessAdminSnapshot> => ipcRenderer.invoke('account:admin-list'),
    adminAction: (action: AdminAccessAction): Promise<AccountMutationResult> =>
      ipcRenderer.invoke('account:admin-action', action),
    getState: (): Promise<AccountSnapshot> => ipcRenderer.invoke('account:get-state'),
    create: (request: CreateAccountRequest): Promise<AccountMutationResult> =>
      ipcRenderer.invoke('account:create', request),
    signIn: (request: SignInRequest): Promise<AccountMutationResult> =>
      ipcRenderer.invoke('account:sign-in', request),
    signOut: (): Promise<AccountMutationResult> => ipcRenderer.invoke('account:sign-out'),
    resetLocal: (): Promise<AccountSnapshot> => ipcRenderer.invoke('account:reset-local')
  },
  license: {
    getState: (): Promise<LicenseSnapshot> => ipcRenderer.invoke('license:get-state'),
    activateSerial: (serialKey: string): Promise<LicenseActivationResult> =>
      ipcRenderer.invoke('license:activate-serial', serialKey),
    resetLocal: (): Promise<LicenseSnapshot> => ipcRenderer.invoke('license:reset-local')
  },
  updates: {
    getState: (): Promise<AppUpdateSnapshot> => ipcRenderer.invoke('updates:get-state'),
    check: (): Promise<AppUpdateActionResult> => ipcRenderer.invoke('updates:check'),
    installUpdate: (): Promise<AppUpdateActionResult> => ipcRenderer.invoke('updates:install'),
    onStateChanged: (callback: (state: AppUpdateSnapshot) => void): (() => void) => {
      const listener = (_event: Electron.IpcRendererEvent, state: AppUpdateSnapshot): void =>
        callback(state)
      ipcRenderer.on('updates:state-changed', listener)

      return () => ipcRenderer.removeListener('updates:state-changed', listener)
    }
  },
  saveFile: async (request: {
    suggestedName: string
    bytes?: Uint8Array
    archiveId?: string
    filters: Array<{ name: string; extensions: string[] }>
  }) => {
    await autosaveActiveProject()
    return ipcRenderer.invoke('booklet:save-file', request, getActiveExportContext())
  },
  printPdf: async (request: PrintPdfRequest): Promise<PrintPdfResult> => {
    await autosaveActiveProject()
    return ipcRenderer.invoke('print:pdf', request, getActiveExportContext())
  },
  printPdfFile: (request: PrintPdfFileRequest): Promise<PrintPdfResult> =>
    ipcRenderer.invoke('print:pdf-file', request, getActiveExportContext()),
  saveProject: (request: { suggestedName: string; filePath?: string | null; project: unknown }) =>
    ipcRenderer.invoke('projects:save', request),
  openProject: (filePath?: string | null) => ipcRenderer.invoke('projects:open', filePath ?? null),
  openImageFile: () => ipcRenderer.invoke('files:open-image'),
  confirmUnsavedChanges: (request: UnsavedChangesRequest): Promise<UnsavedChangesResult> =>
    ipcRenderer.invoke('projects:confirm-unsaved', request),
  setProjectDirty: (dirty: boolean, projectName: string): Promise<void> =>
    ipcRenderer.invoke('projects:set-dirty', { dirty, projectName }),
  setActiveProjectSnapshot: (state: typeof activeProjectState): void => {
    activeProjectState = state
  },
  onSaveBeforeClose: (callback: () => void): (() => void) => {
    const listener = (): void => callback()
    ipcRenderer.on('projects:request-save-before-close', listener)

    return () => ipcRenderer.removeListener('projects:request-save-before-close', listener)
  },
  finishCloseAfterSave: (saved: boolean): Promise<void> =>
    ipcRenderer.invoke('projects:close-after-save', saved),
  listRecentProjects: () => ipcRenderer.invoke('projects:list-recent'),
  selectOutputFolder: () => ipcRenderer.invoke('booklet:select-output-folder'),
  bookFolders: {
    choose: () => ipcRenderer.invoke('books:choose'),
    open: (folder: BookFolder) => ipcRenderer.invoke('books:open', folder),
    addFiles: (folder: BookFolder) => ipcRenderer.invoke('books:add', folder),
    rename: (folder: BookFolder) => ipcRenderer.invoke('books:rename', folder),
    onBook: (callback: (folder: BookFolder) => void) => {
      const next = async () => {
        let folder: BookFolder | null
        while ((folder = await ipcRenderer.invoke('books:next'))) callback(folder)
      }
      ipcRenderer.on('books:pending', next)
      if (process.platform === 'win32') void next()
      return () => ipcRenderer.removeListener('books:pending', next)
    }
  },
  syncWorkshop: (action: WorkshopAction, tasks: WorkshopTask[]) =>
    ipcRenderer.invoke('workshop:sync', action, tasks),
  writeFilesToFolder: async (
    folderPath: string,
    files: Array<{ fileName: string; bytes: Uint8Array }>
  ) => {
    await autosaveActiveProject()
    return ipcRenderer.invoke(
      'booklet:write-files-to-folder',
      folderPath,
      files,
      getActiveExportContext()
    )
  },
  runtime: {
    importStickerVectors: (
      request: import('../shared/sticker-vector-import.js').StickerVectorImportRequest
    ): Promise<import('../shared/sticker-vector-import.js').StickerVectorImportResult> =>
      ipcRenderer.invoke('runtime:import-sticker-vectors', request),
    importAiArtboards: (
      request: import('../shared/eps-import.js').EpsImportRequest
    ): Promise<import('../shared/eps-import.js').EpsImportResult> =>
      ipcRenderer.invoke('runtime:import-ai-artboards', request),
    importEpsArtwork: (
      request: import('../shared/eps-import.js').EpsImportRequest
    ): Promise<import('../shared/eps-import.js').EpsImportResult> =>
      ipcRenderer.invoke('runtime:import-eps-artwork', request),
    exportIllustratorPdfBatch: (
      request: import('../shared/illustrator-pdf-export.js').IllustratorPdfBatchRequest
    ): Promise<import('../shared/illustrator-pdf-export.js').IllustratorPdfBatchResult> =>
      ipcRenderer.invoke('runtime:export-illustrator-pdf-batch', request),
    exportIllustratorPdf: (
      request: import('../shared/illustrator-pdf-export.js').IllustratorPdfExportRequest
    ): Promise<import('../shared/illustrator-pdf-export.js').IllustratorPdfExportResult> =>
      ipcRenderer.invoke('runtime:export-illustrator-pdf', request),
    getHealth: () => ipcRenderer.invoke('runtime:get-health'),
    openAppDataFolder: () => ipcRenderer.invoke('runtime:open-app-data'),
    clearTemporaryCache: () => ipcRenderer.invoke('runtime:clear-cache'),
    exportDiagnosticReport: (context: unknown) =>
      ipcRenderer.invoke('runtime:export-diagnostics', context),
    listExports: () => ipcRenderer.invoke('runtime:list-exports'),
    openPath: (filePath: string) => ipcRenderer.invoke('runtime:open-path', filePath),
    prepareFineCutJob: (
      request: import('../shared/finecut-handoff.js').FineCutHandoffRequest
    ): Promise<import('../shared/finecut-handoff.js').FineCutHandoffResult> =>
      ipcRenderer.invoke('runtime:prepare-finecut-job', request),
    openInIllustrator: (filePath: string): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke('runtime:open-in-illustrator', filePath),
    openParentFolder: (filePath: string) =>
      ipcRenderer.invoke('runtime:open-parent-folder', filePath),
    writeAutosave: (request: unknown) => ipcRenderer.invoke('runtime:write-autosave', request),
    listAutosaves: () => ipcRenderer.invoke('runtime:list-autosaves'),
    readAutosave: (filePath: string) => ipcRenderer.invoke('runtime:read-autosave', filePath),
    discardAutosave: (filePath: string) => ipcRenderer.invoke('runtime:discard-autosave', filePath),
    openAutosaveFolder: () => ipcRenderer.invoke('runtime:open-autosaves'),
    createQualityFixtures: (label: string) =>
      ipcRenderer.invoke('runtime:create-quality-fixtures', label),
    createShopBackup: (data: ShopBackupRendererData): Promise<ShopBackupResult> =>
      ipcRenderer.invoke('runtime:create-shop-backup', data),
    createAutomaticBackup: (data: ShopBackupRendererData): Promise<ShopBackupResult> =>
      ipcRenderer.invoke('runtime:create-auto-backup', data),
    restoreShopBackup: (): Promise<ShopRestoreResult> =>
      ipcRenderer.invoke('runtime:restore-shop-backup'),
    openBackupFolder: (): Promise<string> => ipcRenderer.invoke('runtime:open-backups')
  }
})
