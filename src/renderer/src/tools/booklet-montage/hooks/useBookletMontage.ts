import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePerformanceSettings } from '@/performance/usePerformanceSettings'
import { printPdf as sendPdfToPrint } from '@/print/printPdf'
import {
  deserializeBookletProjectPayload,
  type BookletProjectPayload
} from '@/projects/projectFiles'
import type { PrintPdfResult } from '../../../../../shared/print-types'
import type { PrinterProjectFile } from '@/types/projects'
import type {
  BookletPage,
  BookletSource,
  ExportImageFormat,
  ExportProgress,
  ImportProgress,
  SheetBoardPosition,
  SheetBoardState,
  SheetSettings
} from '../types'
import {
  blanksNeededForBooklet,
  createBlankPage,
  createStableId,
  generateBookletSheets,
  isBookletPageCount
} from '../lib/bookletImposition'
import { downloadBlob } from '../lib/download'
import {
  assertNotCanceled,
  createCanceledError,
  isCanceledError,
  releasePageThumbnail,
  releasePageThumbnails
} from '../lib/memoryCleanup'
import {
  DEFAULT_SHEET_SETTINGS,
  normalizeSheetSettings,
  validatePrintSettings
} from '../lib/printSizes'
import {
  applyImportPageOrder,
  normalizeCurrentOrder,
  reorderPagesByDrag,
  resetToOriginalOrder,
  type ResetBlankMode
} from '../lib/pageOrdering'
import { syncRenderQueueConcurrency } from '../lib/renderQueue'
import { clearPagePreviewCache } from '../lib/pagePreviewRenderer'
import {
  addEmptySheetToBoard,
  createInitialSheetBoardState,
  duplicateEmptySheetInBoard,
  flattenBookletSides,
  getEmptySheetsForExport,
  rememberSheetBoardColor,
  removeEmptySheetFromBoard,
  resetSheetBoardLayout,
  syncSheetBoardWithBookletSides,
  updateEmptySheetColor,
  updateSheetBoardPosition
} from '../lib/sheetLayoutState'
import { getSolidFillHex } from '../lib/colorUtils'
import { calculateSheetCount } from '../lib/creepCompensation'
import {
  getRustCreepRequest,
  isUnmodifiedSheetBoard,
  selectRustPreviewCreep,
  selectRustPreviewSheets
} from '../lib/rustPreviewExport'

const idleImportProgress: ImportProgress = {
  phase: 'idle',
  current: 0,
  total: 0,
  message: 'No import running'
}

const idleExportProgress: ExportProgress = {
  phase: 'idle',
  current: 0,
  total: 0,
  message: 'No export running'
}

export const defaultSheetSettings: SheetSettings = {
  ...DEFAULT_SHEET_SETTINGS
}

export function useBookletMontage(initialProject?: PrinterProjectFile<BookletProjectPayload>) {
  const { settings: performanceSettings } = usePerformanceSettings()
  const [initialState] = useState(() =>
    initialProject ? deserializeBookletProjectPayload(initialProject.payload) : null
  )
  const [pages, setPages] = useState<BookletPage[]>(() => initialState?.pages ?? [])
  const [sources, setSources] = useState<BookletSource[]>(() => initialState?.sources ?? [])
  const [settings, setSettings] = useState<SheetSettings>(() =>
    normalizeSheetSettings(initialState?.settings ?? defaultSheetSettings)
  )
  const [sheetBoardState, setSheetBoardState] = useState<SheetBoardState>(
    () => initialState?.sheetBoardState ?? createInitialSheetBoardState()
  )
  const [importProgress, setImportProgress] = useState<ImportProgress>(idleImportProgress)
  const [exportProgress, setExportProgress] = useState<ExportProgress>(idleExportProgress)
  const [error, setError] = useState<string | null>(null)
  const importAbortControllerRef = useRef<AbortController | null>(null)
  const exportAbortControllerRef = useRef<AbortController | null>(null)
  const pagesRef = useRef<BookletPage[]>([])

  const blanksNeeded = blanksNeededForBooklet(pages.length)
  const pageCountIsValid = isBookletPageCount(pages.length)

  useEffect(() => {
    pagesRef.current = pages
  }, [pages])

  useEffect(() => {
    syncRenderQueueConcurrency()
  }, [performanceSettings.preset])

  useEffect(() => {
    return () => {
      importAbortControllerRef.current?.abort()
      importAbortControllerRef.current = null
      exportAbortControllerRef.current?.abort()
      releasePageThumbnails(pagesRef.current)
      void clearPagePreviewCache()
    }
  }, [])

  const sheets = useMemo(() => {
    if (!pageCountIsValid) {
      return []
    }

    return generateBookletSheets(pages, settings.readingDirection)
  }, [pageCountIsValid, pages, settings.readingDirection])
  const sheetSides = useMemo(() => flattenBookletSides(sheets), [sheets])
  useEffect(() => {
    const shadow = window.printerApp?.bookletShadow
    if (!shadow?.enabled || !pageCountIsValid || pages.length > 512) return
    let current = true
    const reference = sheets.map((sheet) => [
      sheet.front.left.pageNumber,
      sheet.front.right.pageNumber,
      sheet.back.left.pageNumber,
      sheet.back.right.pageNumber
    ])
    const timer = window.setTimeout(() => {
      void (async () => {
        const result = await shadow.check({
          pageCount: pages.length,
          direction: settings.readingDirection,
          reference
        })
        if (!current) return
        if (result.status === 'fallback' || result.status === 'invalid')
          console.warn('[booklet:rust-shadow]', result.status, result.warning)
        const creepResult = await shadow.checkCreep(
          getRustCreepRequest(settings.creep, sheets.length)
        )
        if (!current) return
        if (creepResult.status === 'fallback' || creepResult.status === 'invalid')
          console.warn('[booklet:rust-creep-shadow]', creepResult.status, creepResult.warning)
      })().catch((error: unknown) => {
        if (current) console.warn('[booklet:rust-shadow] unavailable', error)
      })
    }, 300)
    return () => {
      current = false
      window.clearTimeout(timer)
    }
  }, [sheets, pages.length, pageCountIsValid, settings.readingDirection, settings.creep])
  const emptySheetsForExport = useMemo(
    () => getEmptySheetsForExport(sheetBoardState),
    [sheetBoardState]
  )

  useEffect(() => {
    setSheetBoardState((current) => syncSheetBoardWithBookletSides(sheetSides, current))
  }, [sheetSides])

  const appendImportResult = useCallback(
    (nextSources: BookletSource[], nextPages: BookletPage[]): void => {
      const batchId = createStableId('batch')
      setSources((current) => [...current, ...nextSources])
      setPages((current) =>
        normalizeCurrentOrder([
          ...current,
          ...applyImportPageOrder(nextPages, {
            batchId,
            batchStartIndex: getNextOriginalOrderIndex(current)
          })
        ])
      )
    },
    []
  )

  const importPdfFiles = useCallback(
    async (files: File[]): Promise<void> => {
      if (files.length === 0) {
        return
      }

      setError(null)
      importAbortControllerRef.current?.abort()
      const abortController = new AbortController()
      importAbortControllerRef.current = abortController

      try {
        const { importPdfFile } = await import('../lib/pdfImport')

        for (const file of files) {
          const result = await importPdfFile(file, setImportProgress, {
            signal: abortController.signal
          })

          if (
            importAbortControllerRef.current !== abortController ||
            abortController.signal.aborted
          ) {
            releasePageThumbnails(result.pages)
            assertNotCanceled(abortController.signal)
            return
          }

          appendImportResult(result.sources, result.pages)
        }
      } catch (importError) {
        if (importAbortControllerRef.current !== abortController) {
          return
        }

        const canceled = isCanceledError(importError)
        setImportProgress({
          phase: canceled ? 'canceled' : 'error',
          current: 0,
          total: 0,
          message: canceled ? 'PDF import canceled.' : getErrorMessage(importError)
        })
        setError(canceled ? 'PDF import canceled.' : getErrorMessage(importError))
      } finally {
        if (importAbortControllerRef.current === abortController) {
          importAbortControllerRef.current = null
        }
      }
    },
    [appendImportResult]
  )

  const importImages = useCallback(
    async (files: File[]): Promise<void> => {
      if (files.length === 0) {
        return
      }

      setError(null)
      importAbortControllerRef.current?.abort()
      const abortController = new AbortController()
      importAbortControllerRef.current = abortController

      try {
        const { importImageFiles } = await import('../lib/imageImport')
        const result = await importImageFiles(files, setImportProgress, {
          signal: abortController.signal
        })

        if (
          importAbortControllerRef.current !== abortController ||
          abortController.signal.aborted
        ) {
          releasePageThumbnails(result.pages)
          assertNotCanceled(abortController.signal)
          return
        }

        appendImportResult(result.sources, result.pages)
      } catch (importError) {
        if (importAbortControllerRef.current !== abortController) {
          return
        }

        const canceled = isCanceledError(importError)
        setImportProgress({
          phase: canceled ? 'canceled' : 'error',
          current: 0,
          total: 0,
          message: canceled ? 'Image import canceled.' : getErrorMessage(importError)
        })
        setError(canceled ? 'Image import canceled.' : getErrorMessage(importError))
      } finally {
        if (importAbortControllerRef.current === abortController) {
          importAbortControllerRef.current = null
        }
      }
    },
    [appendImportResult]
  )

  const cancelImport = useCallback((): void => {
    importAbortControllerRef.current?.abort()
  }, [])

  const addBlankPage = useCallback((afterPageId?: string | null): void => {
    setPages((current) => {
      const insertAfterIndex = afterPageId
        ? current.findIndex((page) => page.id === afterPageId)
        : -1
      const insertIndex = insertAfterIndex >= 0 ? insertAfterIndex + 1 : current.length
      const nextPages = [...current]

      nextPages.splice(insertIndex, 0, createManualBlankPage(current))

      return normalizeCurrentOrder(nextPages)
    })
  }, [])

  const autoAddBlankPages = useCallback((): void => {
    setPages((current) => {
      const needed = blanksNeededForBooklet(current.length)
      const existingBlankCount = current.filter((page) => page.kind === 'blank').length
      const blanks = Array.from({ length: needed }, (_, index) =>
        createBlankPage(existingBlankCount + index + 1)
      )

      return normalizeCurrentOrder([...current, ...blanks])
    })
  }, [])

  const movePage = useCallback((pageId: string, direction: -1 | 1): void => {
    setPages((current) => {
      const index = current.findIndex((page) => page.id === pageId)
      const targetIndex = index + direction

      if (index < 0 || targetIndex < 0 || targetIndex >= current.length) {
        return current
      }

      const nextPages = [...current]
      const [page] = nextPages.splice(index, 1)
      nextPages.splice(targetIndex, 0, page)

      return normalizeCurrentOrder(nextPages)
    })
  }, [])

  const reorderPages = useCallback((activeId: string, overId: string | null): void => {
    setError(null)
    setPages((current) => reorderPagesByDrag(current, activeId, overId))
  }, [])

  const resetPageOrder = useCallback((blankMode: ResetBlankMode): void => {
    setError(null)
    setPages((current) => resetToOriginalOrder(current, blankMode))
  }, [])

  const setBlankPageColor = useCallback((pageId: string, colorHex: string): void => {
    const normalized = getSolidFillHex(colorHex)

    setPages((current) =>
      current.map((page) =>
        page.id === pageId && page.sourceType === 'blank'
          ? {
              ...page,
              colorHex: normalized
            }
          : page
      )
    )
    setSheetBoardState((current) => rememberSheetBoardColor(current, normalized))
  }, [])

  const deletePage = useCallback((pageId: string): void => {
    setPages((current) => {
      const removedPage = current.find((page) => page.id === pageId)

      if (!removedPage) {
        return current
      }

      const nextPages = current.filter((page) => page.id !== pageId)
      const activeSourceIds = new Set(
        nextPages.flatMap((page) => (page.sourceId ? [page.sourceId] : []))
      )

      releasePageThumbnail(removedPage)
      setSources((currentSources) =>
        currentSources.filter((source) => activeSourceIds.has(source.id))
      )

      return normalizeCurrentOrder(nextPages)
    })
  }, [])

  const deleteSource = useCallback((sourceId: string): void => {
    setPages((current) => {
      const removedPages = current.filter((page) => page.sourceId === sourceId)

      if (removedPages.length === 0) return current

      releasePageThumbnails(removedPages)
      return normalizeCurrentOrder(current.filter((page) => page.sourceId !== sourceId))
    })
    setSources((current) => current.filter((source) => source.id !== sourceId))
    setError(null)
    void clearPagePreviewCache()
  }, [])

  const clearProject = useCallback((): void => {
    importAbortControllerRef.current?.abort()
    importAbortControllerRef.current = null
    exportAbortControllerRef.current?.abort()
    setPages((current) => {
      releasePageThumbnails(current)
      return []
    })
    setSources([])
    setSheetBoardState(createInitialSheetBoardState())
    setImportProgress(idleImportProgress)
    setExportProgress(idleExportProgress)
    setError(null)
    void clearPagePreviewCache()
  }, [])

  const updateSettings = useCallback((nextSettings: Partial<SheetSettings>): void => {
    setSettings((current) => normalizeSheetSettings({ ...current, ...nextSettings }))
  }, [])

  const addEmptySheet = useCallback((): void => {
    setError(null)
    setSheetBoardState((current) => addEmptySheetToBoard(current))
  }, [])

  const resetSheetLayout = useCallback((): void => {
    setSheetBoardState((current) => resetSheetBoardLayout(current))
  }, [])

  const moveSheetBoardItem = useCallback((itemId: string, position: SheetBoardPosition): void => {
    setSheetBoardState((current) => updateSheetBoardPosition(current, itemId, position))
  }, [])

  const setEmptySheetColor = useCallback((itemId: string, colorHex: string): void => {
    setSheetBoardState((current) => updateEmptySheetColor(current, itemId, colorHex))
  }, [])

  const deleteSheetBoardItem = useCallback((itemId: string): void => {
    setSheetBoardState((current) => {
      const item = current.items.find((candidate) => candidate.id === itemId)

      if (!item) {
        return current
      }

      if (item.kind === 'booklet-side') {
        setError(
          'This sheet is generated from the booklet order. Delete or rearrange source pages before export changes are allowed.'
        )
        return current
      }

      setError(null)
      return removeEmptySheetFromBoard(current, itemId)
    })
  }, [])

  const duplicateSheetBoardItem = useCallback((itemId: string): void => {
    setSheetBoardState((current) => {
      const item = current.items.find((candidate) => candidate.id === itemId)

      if (!item) {
        return current
      }

      if (item.kind === 'booklet-side') {
        setError(
          'Duplicating imposed booklet sheets is blocked for now so the export order stays correct.'
        )
        return current
      }

      setError(null)
      return duplicateEmptySheetInBoard(current, itemId)
    })
  }, [])

  const createBookletPdfBlob = useCallback(
    async (abortController: AbortController, allowRustPreview = false): Promise<Blob> => {
      const { exportBookletPdf } = await import('../lib/exportPdf')
      let exportSheets = sheets
      let creepShiftsMm: [number, number][] | undefined
      const worker = window.printerApp?.bookletRustExport
      if (allowRustPreview && worker?.enabled && isUnmodifiedSheetBoard(sheets, sheetBoardState)) {
        exportSheets = await selectRustPreviewSheets(
          sheets,
          settings.readingDirection,
          worker,
          abortController.signal
        )
        if (exportSheets !== sheets) {
          creepShiftsMm = await selectRustPreviewCreep(
            settings.creep,
            sheets.length,
            worker,
            abortController.signal
          )
        }
      }
      return exportBookletPdf(exportSheets, sources, settings, setExportProgress, {
        signal: abortController.signal,
        emptySheets: emptySheetsForExport,
        creepShiftsMm
      })
    },
    [emptySheetsForExport, settings, sheetBoardState, sheets, sources]
  )

  const exportPdf = useCallback(async (): Promise<void> => {
    if (exportAbortControllerRef.current) return
    const exportPageCount = sheets.length * 2 + emptySheetsForExport.length
    const readinessError = getExportReadinessError(
      pages.length,
      pageCountIsValid,
      settings,
      emptySheetsForExport.length
    )

    if (readinessError) {
      setError(readinessError)
      return
    }

    setError(null)
    const abortController = new AbortController()
    exportAbortControllerRef.current = abortController
    setExportProgress({
      phase: 'preparing-pages',
      current: 0,
      total: exportPageCount,
      message: 'Preparing PDF export'
    })

    try {
      const blob = await createBookletPdfBlob(abortController, true)
      assertNotCanceled(abortController.signal)
      setExportProgress({
        phase: 'saving-file',
        current: exportPageCount,
        total: exportPageCount,
        message: 'Saving PDF file'
      })

      if (window.printerApp?.saveFile) {
        const bytes = await blobToUint8Array(blob)
        assertNotCanceled(abortController.signal)
        const result = await window.printerApp.saveFile({
          suggestedName: 'booklet-montage.pdf',
          bytes,
          filters: [{ name: 'PDF', extensions: ['pdf'] }]
        })

        if (result.canceled) {
          throw createCanceledError('File save canceled.')
        }

        if (!result.ok) {
          throw new Error(result.error ?? 'Export failed while saving the PDF file.')
        }
      } else {
        downloadBlob(blob, 'booklet-montage.pdf')
      }

      setExportProgress({
        phase: 'done',
        current: exportPageCount,
        total: exportPageCount,
        message: 'PDF export done'
      })
    } catch (exportError) {
      const canceled = isCanceledError(exportError)
      setExportProgress({
        phase: canceled ? 'canceled' : 'error',
        current: 0,
        total: 0,
        message: canceled ? 'Export canceled.' : getErrorMessage(exportError)
      })
      setError(canceled ? null : getErrorMessage(exportError))
    } finally {
      if (exportAbortControllerRef.current === abortController) {
        exportAbortControllerRef.current = null
      }
    }
  }, [
    createBookletPdfBlob,
    emptySheetsForExport.length,
    pageCountIsValid,
    pages.length,
    settings,
    sheets.length
  ])

  const printPdf = useCallback(
    async (jobTitle: string): Promise<PrintPdfResult> => {
      if (exportAbortControllerRef.current)
        return { ok: false, error: 'An export is already running.' }
      const exportPageCount = sheets.length * 2 + emptySheetsForExport.length
      const readinessError = getExportReadinessError(
        pages.length,
        pageCountIsValid,
        settings,
        emptySheetsForExport.length
      )

      if (readinessError) {
        setError(readinessError)
        return { ok: false, error: readinessError }
      }

      setError(null)
      const abortController = new AbortController()
      exportAbortControllerRef.current = abortController
      setExportProgress({
        phase: 'preparing-pages',
        current: 0,
        total: exportPageCount,
        message: 'Preparing PDF for print'
      })

      try {
        const blob = await createBookletPdfBlob(abortController)
        assertNotCanceled(abortController.signal)
        setExportProgress({
          phase: 'saving-file',
          current: exportPageCount,
          total: exportPageCount,
          message: 'Opening printer dialog'
        })

        const bytes = await blobToUint8Array(blob)
        assertNotCanceled(abortController.signal)
        const result = await sendPdfToPrint({
          bytes,
          suggestedName: 'booklet-montage.pdf',
          jobTitle,
          silent: false
        })

        setExportProgress({
          phase: result.ok ? 'done' : result.canceled ? 'canceled' : 'error',
          current: result.ok ? exportPageCount : 0,
          total: result.ok ? exportPageCount : 0,
          message: result.ok
            ? 'PDF sent to printer'
            : result.canceled
              ? 'Print canceled.'
              : (result.error ?? 'Printing failed.')
        })

        if (!result.ok) {
          setError(result.canceled ? 'Print canceled.' : (result.error ?? 'Printing failed.'))
        }

        return result
      } catch (printError) {
        const canceled = isCanceledError(printError)
        const message = canceled ? 'Print canceled.' : getErrorMessage(printError)
        setExportProgress({
          phase: canceled ? 'canceled' : 'error',
          current: 0,
          total: 0,
          message
        })
        setError(message)
        return { ok: false, canceled, error: message }
      } finally {
        if (exportAbortControllerRef.current === abortController) {
          exportAbortControllerRef.current = null
        }
      }
    },
    [
      createBookletPdfBlob,
      emptySheetsForExport.length,
      pageCountIsValid,
      pages.length,
      settings,
      sheets.length
    ]
  )

  const exportImages = useCallback(
    async (format: ExportImageFormat): Promise<void> => {
      if (exportAbortControllerRef.current) return
      const exportPageCount = sheets.length * 2 + emptySheetsForExport.length
      const readinessError = getExportReadinessError(
        pages.length,
        pageCountIsValid,
        settings,
        emptySheetsForExport.length
      )

      if (readinessError) {
        setError(readinessError)
        return
      }

      setError(null)
      const abortController = new AbortController()
      exportAbortControllerRef.current = abortController
      setExportProgress({
        phase: 'preparing-pages',
        current: 0,
        total: exportPageCount,
        message: 'Preparing image export'
      })

      try {
        let outputFolder: string | null = null
        let exportedImageCount = 0
        const desktopApi = window.printerApp
        const writeFilesToFolder = desktopApi?.writeFilesToFolder

        if (desktopApi) {
          const folder = await desktopApi.selectOutputFolder()

          if (folder.canceled) {
            throw createCanceledError('File save canceled.')
          }

          if (!folder.ok || !folder.folderPath) {
            throw new Error(folder.error ?? 'Export failed while choosing the output folder.')
          }

          outputFolder = folder.folderPath
        }
        assertNotCanceled(abortController.signal)

        const { exportBookletImages, getBookletImageExportFolderName } =
          await import('../lib/exportImages')
        const exportFolderName = getBookletImageExportFolderName(sources, settings)

        await exportBookletImages(sheets, sources, settings, format, setExportProgress, {
          signal: abortController.signal,
          emptySheets: emptySheetsForExport,
          onImage: async (image) => {
            if (abortController.signal.aborted) {
              throw createCanceledError('Export canceled.')
            }

            exportedImageCount += 1
            const outputFileName = `${exportFolderName}/${image.fileName}`

            setExportProgress({
              phase: 'saving-file',
              current: exportedImageCount,
              total: exportPageCount,
              message: `Saving ${outputFileName}`
            })

            if (outputFolder && writeFilesToFolder) {
              const bytes = await blobToUint8Array(image.blob)
              assertNotCanceled(abortController.signal)
              const result = await writeFilesToFolder(outputFolder, [
                {
                  fileName: outputFileName,
                  bytes
                }
              ])

              if (!result.ok) {
                throw new Error(result.error ?? 'Export failed while saving image sheets.')
              }

              return
            }

            downloadBlob(image.blob, `${exportFolderName}_${image.fileName}`)
            await waitForDownloadTick()
          }
        })
        assertNotCanceled(abortController.signal)

        setExportProgress({
          phase: 'done',
          current: exportedImageCount,
          total: exportPageCount,
          message: `${exportedImageCount} image sheets exported`
        })
      } catch (exportError) {
        const canceled = isCanceledError(exportError)
        setExportProgress({
          phase: canceled ? 'canceled' : 'error',
          current: 0,
          total: 0,
          message: canceled ? 'Export canceled.' : getErrorMessage(exportError)
        })
        setError(canceled ? null : getErrorMessage(exportError))
      } finally {
        if (exportAbortControllerRef.current === abortController) {
          exportAbortControllerRef.current = null
        }
      }
    },
    [emptySheetsForExport, pageCountIsValid, pages.length, settings, sheets, sources]
  )

  const cancelExport = useCallback((): void => {
    exportAbortControllerRef.current?.abort()
  }, [])

  return {
    pages,
    sources,
    settings,
    sheets,
    sheetBoardState,
    emptySheetsForExport,
    blanksNeeded,
    pageCountIsValid,
    importProgress,
    exportProgress,
    error,
    importPdfFiles,
    importImages,
    cancelImport,
    addBlankPage,
    autoAddBlankPages,
    movePage,
    reorderPages,
    resetPageOrder,
    setBlankPageColor,
    deletePage,
    deleteSource,
    clearProject,
    updateSettings,
    addEmptySheet,
    resetSheetLayout,
    moveSheetBoardItem,
    setEmptySheetColor,
    deleteSheetBoardItem,
    duplicateSheetBoardItem,
    exportPdf,
    printPdf,
    exportImages,
    cancelExport
  }
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.'
}

function getExportReadinessError(
  pageCount: number,
  pageCountIsValid: boolean,
  settings: SheetSettings,
  emptySheetCount: number
): string | null {
  if (pageCount === 0 && emptySheetCount === 0) {
    return 'No pages or empty sheets are available to export.'
  }

  if (pageCount > 0 && !pageCountIsValid) {
    return 'Page count must be divisible by 4 before exporting. Use Auto add blank pages.'
  }

  const settingsErrors = validatePrintSettings(settings, calculateSheetCount(pageCount))

  return settingsErrors[0] ?? null
}

function createManualBlankPage(currentPages: BookletPage[]): BookletPage {
  const sequence = currentPages.filter((page) => page.sourceType === 'blank').length + 1
  const blankPage = createBlankPage(sequence)

  return {
    ...blankPage,
    importBatchId: createStableId('blank-batch'),
    importBatchIndex: sequence - 1,
    originalOrderIndex: Number.MAX_SAFE_INTEGER - currentPages.length,
    currentOrderIndex: currentPages.length
  }
}

function getNextOriginalOrderIndex(pages: BookletPage[]): number {
  let next = 0
  for (const { originalOrderIndex } of pages) {
    if (Number.isFinite(originalOrderIndex) && originalOrderIndex < Number.MAX_SAFE_INTEGER / 2) {
      next = Math.max(next, originalOrderIndex + 1)
    }
  }
  return next
}

async function blobToUint8Array(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer())
}

function waitForDownloadTick(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 120)
  })
}
