/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_DEV_UNLOCK_ALL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

import type {
  AccountMutationResult,
  AccountSnapshot,
  CreateAccountRequest,
  SignInRequest,
  SubmitAccessRequest,
  AdminAccessAction,
  AccessAdminSnapshot
} from '../../shared/account-types'
import type {
  PrinterAppProjectResult,
  PrinterAppRecentProjectsResult,
  PrinterProjectFile
} from '@/types/projects'
import type { LicenseActivationResult, LicenseSnapshot } from '../../shared/licensing-types'
import type { PrintPdfFileRequest, PrintPdfRequest, PrintPdfResult } from '../../shared/print-types'
import type { UnsavedChangesRequest, UnsavedChangesResult } from '../../shared/project-types'
import type {
  AppHealthSnapshot,
  AutosaveEntry,
  AutosaveWriteRequest,
  DiagnosticContext,
  ExportContext,
  ExportHistoryEntry,
  ShopBackupRendererData,
  ShopBackupResult,
  ShopRestoreResult
} from '../../shared/release-types'
import type { AppUpdateActionResult, AppUpdateSnapshot } from '../../shared/update-types'

declare global {
  interface PrinterAppFileFilter {
    name: string
    extensions: string[]
  }

  type PrinterAppSaveFileRequest = {
    suggestedName: string
    filters: PrinterAppFileFilter[]
  } & ({ bytes: Uint8Array } | { archiveId: string })

  interface PrinterAppWriteFileRequest {
    fileName: string
    bytes: Uint8Array
  }

  interface PrinterAppSaveResult {
    ok: boolean
    canceled?: boolean
    filePath?: string
    error?: string
  }

  interface PrinterAppFolderResult {
    ok: boolean
    canceled?: boolean
    folderPath?: string
    error?: string
  }

  interface PrinterAppWriteFilesResult {
    ok: boolean
    filePaths?: string[]
    error?: string
  }

  interface PrinterAppOpenedImageFile {
    fileName: string
    filePath: string
    mimeType: string
    bytes: Uint8Array | number[] | ArrayBuffer
  }

  interface PrinterAppOpenImageResult {
    ok: boolean
    canceled?: boolean
    files?: PrinterAppOpenedImageFile[]
    error?: string
  }

  interface Window {
    printerApp?: {
      isAppRPreview?: boolean
      readRustLayout?: () => Promise<Uint8Array | null>
      cutterRustPreflight?: {
        enabled: boolean
        check: (
          request: import('../../shared/cutter-overlap-request').CutterOverlapRequest
        ) => Promise<{ pairs?: [number, number][] }>
      }
      bookletRustExport?: {
        enabled: boolean
        check: (value: {
          pageCount: number
          direction: 'ltr' | 'rtl'
          reference: number[][]
        }) => Promise<{ status: string; positions?: number[][]; warning?: string }>
        checkCreep: (
          value: import('../../main/booklet-creep-shadow').CreepShadowRequest
        ) => Promise<{ status: string; shiftsMm?: [number, number][]; warning?: string }>
      }
      bookletShadow?: {
        enabled: boolean
        check: (value: {
          pageCount: number
          direction: 'ltr' | 'rtl'
          reference: number[][]
        }) => Promise<{ status: string; warning?: string }>
        checkCreep: (
          value: import('../../main/booklet-creep-shadow').CreepShadowRequest
        ) => Promise<{ status: string; warning?: string }>
      }
      pdf: {
        archive?: import('../../shared/pdf-files').PdfArchiveBridge
        encodeGenerated?: (
          request: import('../../shared/pdf-files').GeneratedPdfEncodeRequest
        ) => Promise<Uint8Array | null>
        rebuildPages?: (
          request: import('../../shared/pdf-files').PdfPageRebuildRequest
        ) => Promise<Uint8Array[] | null>
        optimizeLossless?: (bytes: Uint8Array) => Promise<Uint8Array | null>
        machineMemory: () => Promise<import('../../shared/pdf-memory').PdfMachineMemory>
        selectFiles: (
          kind: import('../../shared/pdf-files').PdfPickerKind
        ) => Promise<import('../../shared/pdf-files').PdfSelectedFilesResult>
        readSelectedFile: (
          id: string,
          chunked?: boolean
        ) => Promise<import('../../shared/pdf-files').PdfReadFileResult>
        officeCapabilities: () => Promise<import('../../shared/pdf-office').OfficePdfCapabilities>
        convertOffice: (
          request: import('../../shared/pdf-office').OfficePdfRequest
        ) => Promise<import('../../shared/pdf-office').OfficePdfResult>
      }
      printers: import('../../shared/printer-preferences').PrinterPreferencesApi
      platform: string
      storageMode: 'local-first'
      account: {
        verifyEmail: (request: { email: string; token: string }) => Promise<AccountMutationResult>
        sendRecovery: (email: string) => Promise<AccountMutationResult>
        completeRecovery: (request: {
          email: string
          token: string
          password: string
        }) => Promise<AccountMutationResult>
        signInGoogle: () => Promise<AccountMutationResult>
        cancelGoogle: () => Promise<void>
        requestAccess: (request: SubmitAccessRequest) => Promise<AccountMutationResult>
        adminPlan: (
          plan: import('../../shared/account-types').SubscriptionPlanRecord
        ) => Promise<AccountMutationResult>
        adminList: () => Promise<AccessAdminSnapshot>
        adminAction: (action: AdminAccessAction) => Promise<AccountMutationResult>
        getState: () => Promise<AccountSnapshot>
        create: (request: CreateAccountRequest) => Promise<AccountMutationResult>
        signIn: (request: SignInRequest) => Promise<AccountMutationResult>
        signOut: () => Promise<AccountMutationResult>
        resetLocal: () => Promise<AccountSnapshot>
      }
      license: {
        getState: () => Promise<LicenseSnapshot>
        activateSerial: (serialKey: string) => Promise<LicenseActivationResult>
        resetLocal: () => Promise<LicenseSnapshot>
      }
      updates: {
        getState: () => Promise<AppUpdateSnapshot>
        check: () => Promise<AppUpdateActionResult>
        installUpdate: () => Promise<AppUpdateActionResult>
        onStateChanged: (callback: (state: AppUpdateSnapshot) => void) => () => void
      }
      saveFile: (request: PrinterAppSaveFileRequest) => Promise<PrinterAppSaveResult>
      printPdf: (request: PrintPdfRequest) => Promise<PrintPdfResult>
      printPdfFile: (request: PrintPdfFileRequest) => Promise<PrintPdfResult>
      saveProject: (request: {
        suggestedName: string
        filePath?: string | null
        project: PrinterProjectFile
      }) => Promise<PrinterAppProjectResult>
      openProject: (filePath?: string | null) => Promise<PrinterAppProjectResult>
      openImageFile: () => Promise<PrinterAppOpenImageResult>
      confirmUnsavedChanges: (request: UnsavedChangesRequest) => Promise<UnsavedChangesResult>
      setProjectDirty: (dirty: boolean, projectName: string) => Promise<void>
      setActiveProjectSnapshot: (
        state: {
          project: PrinterProjectFile
          isDirty: boolean
          filePath?: string | null
          preflight?: Pick<ExportContext, 'warningsCount' | 'preflightStatus'>
        } | null
      ) => void
      setActiveTool: (route: string) => void
      onSaveBeforeClose: (callback: () => void) => () => void
      finishCloseAfterSave: (saved: boolean) => Promise<void>
      listRecentProjects: () => Promise<PrinterAppRecentProjectsResult>
      selectOutputFolder: () => Promise<PrinterAppFolderResult>
      bookFolders?: import('../../shared/book-folder').BookFolderApi
      syncWorkshop?: import('../../shared/workshop-tasks').WorkshopSync
      writeFilesToFolder: (
        folderPath: string,
        files: PrinterAppWriteFileRequest[]
      ) => Promise<PrinterAppWriteFilesResult>
      runtime: {
        importStickerVectors: (
          request: import('../../shared/sticker-vector-import').StickerVectorImportRequest
        ) => Promise<import('../../shared/sticker-vector-import').StickerVectorImportResult>
        importAiArtboards: (
          request: import('../../shared/eps-import').EpsImportRequest
        ) => Promise<import('../../shared/eps-import').EpsImportResult>
        importEpsArtwork: (
          request: import('../../shared/eps-import').EpsImportRequest
        ) => Promise<import('../../shared/eps-import').EpsImportResult>
        exportIllustratorPdfBatch: (
          request: import('../../shared/illustrator-pdf-export').IllustratorPdfBatchRequest
        ) => Promise<import('../../shared/illustrator-pdf-export').IllustratorPdfBatchResult>
        exportIllustratorPdf: (
          request: import('../../shared/illustrator-pdf-export').IllustratorPdfExportRequest
        ) => Promise<import('../../shared/illustrator-pdf-export').IllustratorPdfExportResult>
        getHealth: () => Promise<AppHealthSnapshot>
        openAppDataFolder: () => Promise<string>
        clearTemporaryCache: () => Promise<{ ok: boolean; message?: string; error?: string }>
        exportDiagnosticReport: (context: DiagnosticContext) => Promise<PrinterAppSaveResult>
        listExports: () => Promise<ExportHistoryEntry[]>
        openPath: (filePath: string) => Promise<string>
        prepareFineCutJob: (
          request: import('../../shared/finecut-handoff').FineCutHandoffRequest
        ) => Promise<import('../../shared/finecut-handoff').FineCutHandoffResult>
        openInIllustrator: (filePath: string) => Promise<{ ok: boolean; error?: string }>
        openParentFolder: (filePath: string) => Promise<void>
        writeAutosave: (
          request: AutosaveWriteRequest
        ) => Promise<{ ok: boolean; entry?: AutosaveEntry; error?: string }>
        listAutosaves: () => Promise<AutosaveEntry[]>
        readAutosave: (filePath: string) => Promise<{
          ok: boolean
          project?: PrinterProjectFile
          entry?: AutosaveEntry
          error?: string
        }>
        discardAutosave: (filePath: string) => Promise<{ ok: boolean; error?: string }>
        openAutosaveFolder: () => Promise<string>
        createQualityFixtures: (label: string) => Promise<{
          ok: boolean
          folderPath?: string
          files?: string[]
          error?: string
        }>
        createShopBackup: (data: ShopBackupRendererData) => Promise<ShopBackupResult>
        createAutomaticBackup: (data: ShopBackupRendererData) => Promise<ShopBackupResult>
        restoreShopBackup: () => Promise<ShopRestoreResult>
        openBackupFolder: () => Promise<string>
      }
    }
  }
}

export {}
