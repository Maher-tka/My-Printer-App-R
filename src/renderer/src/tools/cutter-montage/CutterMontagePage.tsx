import { useDroppedToolFiles } from '../shared/useDroppedToolFiles'
import type { ToolFileDropProps } from '../shared/toolFileDrop'
import { useLanguage } from '@/i18n/useLanguage'
import { ToolHeader } from '../shared/ToolHeader'
import { ProjectFileActions } from '@/projects/ProjectFileActions'
import { StickerLibraryRail } from './components/StickerLibraryRail'
import { StickerQuantities } from './components/StickerQuantities'
import { AIStickerMaker } from './components/AIStickerMaker'
import { PngWhiteContourMaker } from './components/PngWhiteContourMaker'
import type { PngContourImport, PngContourInput } from './lib/pngContourHandoff'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { badgeVariants } from '@/components/ui/badge'
import { WorkflowHint } from '@/components/ui/workflow-hint'
import { Card, CardContent } from '@/components/ui/card'
import { createProjectPrinterJob } from '@/jobs/projectJob'
import { useJobStore } from '@/jobs/useJobStore'
import { getCutterProjectStateKey } from '@/projects/projectDirtyState'
import {
  createCutterProjectFile,
  getSuggestedProjectFileName,
  type CutterProjectPayload
} from '@/projects/projectFiles'
import type { AppRoute } from '@/types/navigation'
import type {
  ActiveProjectSession,
  OpenedPrinterProject,
  PrinterAppProjectResult,
  ProjectMetadata
} from '@/types/projects'
import type { UnsavedChangesAction } from '../../../../shared/project-types'
import { APP_R_PRODUCT_NAME } from '../../../../shared/app-identity'
import { CutterToolbar } from './components/CutterToolbar'
import { CutlineInspector } from './components/CutlineInspector'
import { ExportCutterPanel } from './components/ExportCutterPanel'
import { LayerVisibilityControls } from './components/LayerVisibilityControls'
import { MontageArtboard } from './components/MontageArtboard'
import { PieceEditor } from './components/PieceEditor'
import { PieceLibrary } from './components/PieceLibrary'
import { PdfPageImportDialog } from './components/PdfPageImportDialog'
import { PreflightPanel } from './components/PreflightPanel'
import { SheetUsageStats } from './components/SheetUsageStats'
import { useCutterProject } from './hooks/useCutterProject'
import { DEFAULT_CUTTER_SHEET } from './lib/cutterLayout'
import { TARGET_CUTTER_LABEL, TARGET_CUTTER_PROFILE } from './lib/cutterDeviceProfile'
import { getDefaultCutterExportSettings } from './lib/exportPresets'
import { resizeFinishedStickerWidth } from './lib/stickerCutterAdapter'
import { getCutlineInspectorState } from './lib/cutlineValidation'
import {
  getProductionPlacementSignature,
  getProductionSheetLayoutGroups
} from './lib/productionSheetGroups'
import {
  getPlacedSheetIndex,
  getProductionSheetCount,
  getProductionSheetProjects
} from './lib/productionSheets'
import { canRepairPlacements } from './lib/repairPlacements'
import type { CutterProject } from './types'

interface PendingCutterImageImport {
  id: number
  files: File[]
}

interface CutterMontagePageProps extends ToolFileDropProps {
  onNavigate: (route: AppRoute) => void
  openedProject?: OpenedPrinterProject<CutterProjectPayload> | null
  onOpenProject: (filePath?: string | null) => Promise<PrinterAppProjectResult>
  onProjectSessionChange: (session: ActiveProjectSession | null) => void
  onConfirmUnsavedChanges: (action: UnsavedChangesAction) => Promise<boolean>
  initialImageImport?: PendingCutterImageImport | null
  onInitialImageImportConsumed?: (requestId: number) => void
}

export function CutterMontagePage({
  droppedFileImport,
  onDroppedFileImportConsumed,
  onNavigate,
  openedProject,
  onOpenProject,
  onProjectSessionChange,
  onConfirmUnsavedChanges,
  initialImageImport,
  onInitialImageImportConsumed
}: CutterMontagePageProps): JSX.Element {
  const { t } = useLanguage()

  const cutter = useCutterProject(openedProject?.project)
  const { jobs, saveJob } = useJobStore()
  const [projectFilePath, setProjectFilePath] = useState<string | null>(
    openedProject?.filePath ?? null
  )
  const [projectMetadata, setProjectMetadata] = useState<ProjectMetadata | null>(
    openedProject?.project.metadata ?? null
  )
  const [projectIsBusy, setProjectIsBusy] = useState(false)
  const [projectMessage, setProjectMessage] = useState<string | null>(
    openedProject ? `Opened ${openedProject.project.metadata.jobName}` : null
  )
  useDroppedToolFiles(
    { droppedFileImport, onDroppedFileImportConsumed },
    projectIsBusy || cutter.isPdfImportBusy || cutter.fineCutBusy || cutter.printBusy,
    cutter.importDesignFiles
  )
  const consumedImageImportIdsRef = useRef(new Set<number>())
  const [step, setStep] = useState<'prepare' | 'cut' | 'quantity' | 'layout'>(() =>
    openedProject?.project.payload.mode === 'montage-sheet' ? 'layout' : 'prepare'
  )
  const cutlinesReady = useMemo(
    () =>
      cutter.pieces.every((piece) => {
        const state = getCutlineInspectorState(piece)
        return state.vectorSafe && !state.issues.some((issue) => issue.severity === 'error')
      }),
    [cutter.pieces]
  )
  const [stickerMakerOpen, setStickerMakerOpen] = useState(false)
  const [pngContourOpen, setPngContourOpen] = useState(false)
  const [pngContourClearSignal, setPngContourClearSignal] = useState(0)
  const [pngContourState, setPngContourState] = useState({ busy: false, hasContent: false })
  const [pngContourImport, setPngContourImport] = useState<PngContourImport | null>(null)
  const pngContourTrigger = useRef<HTMLElement | null>(null)
  const openPngContours = (stickers?: PngContourInput[]) => {
    pngContourTrigger.current = stickers
      ? document.querySelector<HTMLElement>('[data-open-png-contours]')
      : (document.activeElement as HTMLElement | null)
    if (stickers?.length) setPngContourImport({ id: crypto.randomUUID(), stickers })
    setPngContourOpen(true)
  }
  const closePngContours = () => {
    setPngContourOpen(false)
    requestAnimationFrame(() => pngContourTrigger.current?.focus())
  }
  const changeStep = (next: typeof step) => {
    setStep(next)
    setPanel(null)
    cutter.setMode(next === 'layout' ? 'montage-sheet' : 'piece-editor')
  }
  const [panel, setPanel] = useState<'designs' | 'view' | 'export' | 'checks' | null>(null)
  const [printPreview, setPrintPreview] = useState(false)
  const editorWorkspaceRef = useRef<HTMLDivElement>(null)
  const productionSheetRefs = useRef<Array<HTMLDivElement | null>>([])
  const [previewSheetIndex, setPreviewSheetIndex] = useState(0)
  const productionSheetCount = useMemo(
    () => getProductionSheetCount(cutter.placedPieces),
    [cutter.placedPieces]
  )
  const productionSheetLayoutGroups = useMemo(
    () =>
      getProductionSheetLayoutGroups({
        sheet: cutter.sheet,
        sources: cutter.sources,
        pieces: cutter.pieces,
        placedPieces: cutter.placedPieces,
        layers: cutter.layers,
        exportSettings: cutter.exportSettings
      }),
    [
      cutter.exportSettings,
      cutter.layers,
      cutter.pieces,
      cutter.placedPieces,
      cutter.sheet,
      cutter.sources
    ]
  )
  const productionLayoutCount = productionSheetLayoutGroups.length
  useEffect(() => {
    setPreviewSheetIndex((current) => Math.min(current, productionLayoutCount - 1))
  }, [productionLayoutCount])
  const productionLayouts = useMemo(() => {
    const sheets = getProductionSheetProjects({
      sheet: cutter.sheet,
      placedPieces: cutter.placedPieces
    })
    return productionSheetLayoutGroups.map((group, layoutIndex) => {
      const sheet = sheets[group.templateSheetIndex]

      return {
        ...group,
        layoutIndex,
        placedPieces: sheet.placedPieces,
        settings: sheet.sheet
      }
    })
  }, [cutter.placedPieces, cutter.sheet, productionSheetLayoutGroups])
  const selectProductionSheet = useCallback(
    (layoutIndex: number, scrollIntoView = false): void => {
      const boundedIndex = Math.min(Math.max(layoutIndex, 0), productionLayoutCount - 1)
      setPreviewSheetIndex(boundedIndex)

      if (scrollIntoView) {
        requestAnimationFrame(() => {
          productionSheetRefs.current[boundedIndex]?.scrollIntoView({
            behavior: 'smooth',
            block: 'start'
          })
        })
      }
    },
    [productionLayoutCount]
  )
  const blockingCheckCount = cutter.preflight.issues.filter(
    (issue) => issue.severity === 'error'
  ).length
  const warningCheckCount = cutter.preflight.issues.filter(
    (issue) => issue.severity === 'warning'
  ).length
  const placementRepairAvailable =
    !projectIsBusy &&
    !cutter.fineCutBusy &&
    !cutter.printBusy &&
    !cutter.isPdfImportBusy &&
    canRepairPlacements(cutter.placedPieces, cutter.preflight)

  function locatePreflightPieces(ids: string[]): void {
    const affected = new Set(ids)
    const first = cutter.placedPieces.find((piece) => affected.has(piece.id))
    if (!first) return
    const physicalSheet = getPlacedSheetIndex(first)
    const layout = productionLayouts.find((item) => item.sheetIndices.includes(physicalSheet))
    if (!layout) return
    const signatures = new Set(
      cutter.placedPieces
        .filter((piece) => affected.has(piece.id) && getPlacedSheetIndex(piece) === physicalSheet)
        .map(getProductionPlacementSignature)
    )
    cutter.selectPlacedPieces(
      layout.placedPieces
        .filter((piece) =>
          layout.templateSheetIndex === physicalSheet
            ? affected.has(piece.id)
            : signatures.has(getProductionPlacementSignature(piece))
        )
        .map(({ id }) => id)
    )
    setPrintPreview(false)
    selectProductionSheet(layout.layoutIndex)
    requestAnimationFrame(() => {
      const canvas = productionSheetRefs.current[layout.layoutIndex]?.querySelector<HTMLElement>(
        '[data-production-sheet-canvas]'
      )
      canvas?.scrollIntoView({ block: 'nearest' })
      canvas?.focus({ preventScroll: true })
    })
  }

  function editPreflightCutline(ids: string[]): void {
    const placed = cutter.placedPieces.find(({ id }) => ids.includes(id))
    if (!placed) return
    cutter.editPiece(placed.presetId)
    changeStep('cut')
    requestAnimationFrame(() => editorWorkspaceRef.current?.focus())
  }

  useEffect(() => {
    if (!initialImageImport || consumedImageImportIdsRef.current.has(initialImageImport.id)) {
      return
    }

    consumedImageImportIdsRef.current.add(initialImageImport.id)
    void cutter
      .importDesignFiles(initialImageImport.files)
      .finally(() => onInitialImageImportConsumed?.(initialImageImport.id))
  }, [cutter.importDesignFiles, initialImageImport, onInitialImageImportConsumed])

  const projectStateKey = useMemo(
    () =>
      getCutterProjectStateKey({
        sources: cutter.sources,
        pieces: cutter.pieces,
        placedPieces: cutter.placedPieces,
        sheet: cutter.sheet,
        layers: cutter.layers,
        exportSettings: cutter.exportSettings
      }),
    [
      cutter.exportSettings,
      cutter.layers,
      cutter.pieces,
      cutter.placedPieces,
      cutter.sheet,
      cutter.sources
    ]
  )
  const [savedProjectStateKey, setSavedProjectStateKey] = useState(projectStateKey)
  const isDirty = projectStateKey !== savedProjectStateKey
  const projectName =
    projectMetadata?.jobName ??
    cutter.pieces[0]?.displayName ??
    cutter.sources[0]?.displayName ??
    'Untitled Cutter Project'
  const cutterProject = useMemo<CutterProject>(
    () => ({
      sheet: cutter.sheet,
      sources: cutter.sources,
      pieces: cutter.pieces,
      placedPieces: cutter.placedPieces,
      layers: cutter.layers,
      exportSettings: cutter.exportSettings,
      productionInfo: {
        jobName: projectName,
        appName: APP_R_PRODUCT_NAME,
        targetCutterProfileId: TARGET_CUTTER_PROFILE.id,
        targetCutterLabel: TARGET_CUTTER_LABEL,
        integrationMode: TARGET_CUTTER_PROFILE.integrationMode
      }
    }),
    [
      cutter.exportSettings,
      cutter.layers,
      cutter.pieces,
      cutter.placedPieces,
      cutter.sheet,
      cutter.sources,
      projectName
    ]
  )
  const createProjectSnapshot = useCallback(
    () =>
      createCutterProjectFile({
        mode: cutter.mode,
        activePieceId: cutter.activePieceId,
        selectedPlacedIds: cutter.selectedPlacedIds,
        selectedEditorObjects: cutter.selectedEditorObjects,
        keyObject: cutter.keyObject,
        sheet: cutter.sheet,
        sources: cutter.sources,
        pieces: cutter.pieces,
        placedPieces: cutter.placedPieces,
        layers: cutter.layers,
        exportSettings: cutter.exportSettings,
        existingMetadata: projectMetadata
      }),
    [
      cutter.activePieceId,
      cutter.exportSettings,
      cutter.keyObject,
      cutter.layers,
      cutter.mode,
      cutter.pieces,
      cutter.placedPieces,
      cutter.selectedEditorObjects,
      cutter.selectedPlacedIds,
      cutter.sheet,
      cutter.sources,
      projectMetadata
    ]
  )

  const saveProject = useCallback(
    async (saveAs: boolean): Promise<boolean> => {
      if (!window.printerApp?.saveProject) {
        setProjectMessage('Project saving is only available in the desktop app.')
        return false
      }

      const stateKeyAtSave = projectStateKey
      setProjectIsBusy(true)
      setProjectMessage('Saving project...')

      try {
        const project = createProjectSnapshot()
        const result = await window.printerApp.saveProject({
          suggestedName: getSuggestedProjectFileName(
            project.metadata.jobName,
            project.metadata.tool
          ),
          filePath: saveAs ? null : projectFilePath,
          project
        })

        if (result.canceled) {
          setProjectMessage('Save canceled.')
          return false
        }

        if (!result.ok || !result.filePath) {
          throw new Error(result.error ?? 'Could not save this cutter project.')
        }

        setProjectFilePath(result.filePath)
        setProjectMetadata(project.metadata)
        saveJob(
          createProjectPrinterJob({
            existing: jobs.find((item) => item.id === project.metadata.id),
            id: project.metadata.id,
            tool: 'cutter',
            title: project.metadata.jobName,
            filePath: result.filePath,
            createdAt: project.metadata.createdAt
          })
        )
        setSavedProjectStateKey(stateKeyAtSave)
        setProjectMessage(`Saved ${project.metadata.jobName}`)
        return true
      } catch (error) {
        setProjectMessage(getProjectErrorMessage(error))
        return false
      } finally {
        setProjectIsBusy(false)
      }
    },
    [createProjectSnapshot, jobs, projectFilePath, projectStateKey, saveJob]
  )

  const openProject = async (): Promise<void> => {
    setProjectIsBusy(true)
    setProjectMessage('Choose a project to open...')
    const result = await onOpenProject()

    if (result.canceled) {
      setProjectMessage(null)
    } else if (!result.ok) {
      setProjectMessage(result.error ?? 'Could not open that project.')
    }

    setProjectIsBusy(false)
  }

  const startNewProject = async (): Promise<void> => {
    if (!(await onConfirmUnsavedChanges('new-project'))) {
      return
    }

    setSavedProjectStateKey(getEmptyCutterProjectStateKey())
    cutter.clearProject()
    setStep('prepare')
    setPanel(null)
    setProjectFilePath(null)
    setProjectMetadata(null)
    setProjectMessage('Started a new cutter project.')
  }

  const editPieceAndFocus = useCallback(
    (pieceId: string): void => {
      cutter.editPiece(pieceId)
      if (step === 'layout') cutter.setMode('montage-sheet')
      setPanel(null)
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          editorWorkspaceRef.current?.focus({ preventScroll: true })
          editorWorkspaceRef.current?.scrollIntoView({
            behavior: 'smooth',
            block: 'start'
          })
        })
      })
    },
    [cutter.editPiece, step]
  )

  useEffect(() => {
    onProjectSessionChange({
      isDirty,
      projectName,
      filePath: projectFilePath,
      snapshot: createProjectSnapshot(),
      preflight: {
        warningsCount: cutter.preflight.issues.length,
        preflightStatus: cutter.preflight.canExport
          ? cutter.preflight.issues.length
            ? 'warnings'
            : 'passed'
          : 'errors'
      },
      save: () => saveProject(false)
    })
  }, [
    createProjectSnapshot,
    cutter.preflight.canExport,
    cutter.preflight.issues.length,
    isDirty,
    onProjectSessionChange,
    projectFilePath,
    projectName,
    saveProject
  ])

  useEffect(() => () => onProjectSessionChange(null), [onProjectSessionChange])

  const printCutPdf = (cutter.exportSettings.mode ?? 'print-cut') === 'print-cut'
  const cutterPdfLabel = printCutPdf
    ? window.printerApp?.isAppRPreview === true
      ? 'Export PDF proof'
      : 'Export Illustrator PDF'
    : 'Export PDF'

  return (
    // Let the page scroll on short displays instead of squeezing the work canvas.
    <div className="workspace-shell cutter-workspace mx-auto flex w-full min-w-0 max-w-none flex-col overflow-hidden lg:h-full lg:min-h-[680px]">
      <Card className="flex min-h-0 flex-1 flex-col overflow-hidden border-0 bg-transparent shadow-none">
        <ToolHeader
          title={t('Cutter Montage')}
          backDisabled={pngContourOpen && pngContourState.busy}
          projectName={projectName}
          backLabel={
            pngContourOpen
              ? t(stickerMakerOpen ? 'AI Sticker Maker' : 'Cutter Montage')
              : stickerMakerOpen
                ? t('Cutter Montage')
                : t('All tools')
          }
          onBack={() =>
            pngContourOpen
              ? closePngContours()
              : stickerMakerOpen
                ? setStickerMakerOpen(false)
                : onNavigate('dashboard')
          }
          print={{
            disabled: pngContourOpen || stickerMakerOpen || !cutter.canExport || projectIsBusy,
            isBusy: cutter.printBusy,
            onPrint: () => {
              setProjectMessage(null)
              void cutter.handlePrintPdf(
                productionLayouts[previewSheetIndex]?.templateSheetIndex ?? 0
              )
            }
          }}
          exportPdf={{
            label: cutterPdfLabel,
            disabled: pngContourOpen || stickerMakerOpen || !cutter.canExport || projectIsBusy,
            isBusy: cutter.fineCutBusy && !cutter.printBusy,
            onExport: () => {
              setProjectMessage(null)
              void cutter.handleExportPdf(
                productionLayouts[previewSheetIndex]?.templateSheetIndex ?? 0
              )
            }
          }}
          actions={
            <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
              <ProjectFileActions
                filePath={projectFilePath}
                isBusy={
                  projectIsBusy || cutter.fineCutBusy || (pngContourOpen && pngContourState.busy)
                }
                isDirty={isDirty}
                message={null}
                onNew={() => void startNewProject()}
                onClear={() => {
                  if (pngContourOpen) {
                    setPngContourImport(null)
                    setPngContourClearSignal((value) => value + 1)
                    return
                  }
                  cutter.clearProject(true)
                  setStep('prepare')
                  setPanel(null)
                  setProjectMessage(null)
                }}
                clearDisabled={
                  pngContourOpen
                    ? pngContourState.busy || !pngContourState.hasContent
                    : stickerMakerOpen ||
                      cutter.isPdfImportBusy ||
                      cutter.printBusy ||
                      (cutter.sources.length === 0 &&
                        cutter.pieces.length === 0 &&
                        cutter.placedPieces.length === 0)
                }
                onOpen={() => void openProject()}
                onSave={() => void saveProject(false)}
                onSaveAs={() => void saveProject(true)}
              />
            </div>
          }
        />
        <CardContent className="flex min-h-0 flex-1 flex-col gap-2 p-2">
          <div className={pngContourOpen ? 'flex min-h-0 flex-1' : 'hidden'}>
            <PngWhiteContourMaker
              active={pngContourOpen}
              incoming={pngContourImport}
              clearSignal={pngContourClearSignal}
              onStateChange={setPngContourState}
              onSend={(results, offsetMm) => {
                cutter.addStickerResults(results, offsetMm)
                setStep('layout')
              }}
            />
          </div>
          <div
            className={
              stickerMakerOpen && !pngContourOpen ? 'flex min-h-0 min-w-0 flex-1' : 'hidden'
            }
          >
            <AIStickerMaker
              onSend={(results, offsetMm) => {
                cutter.addStickerResults(results, offsetMm)
                setStep('layout')
              }}
              onClose={() => setStickerMakerOpen(false)}
              onOpenPngContours={openPngContours}
            />
          </div>
          {!stickerMakerOpen && !pngContourOpen && (
            <Tabs
              value={step}
              onValueChange={(value) => changeStep(value as typeof step)}
              className="flex min-h-0 flex-1 flex-col gap-2"
            >
              <TabsList
                className="flex h-auto min-h-9 w-full shrink-0 justify-start overflow-x-auto"
                aria-label={t('Cutter workflow steps')}
              >
                <TabsTrigger className="min-w-max flex-1" value="prepare">
                  {t('1. Prepare artwork')}
                </TabsTrigger>
                <TabsTrigger className="min-w-max flex-1" value="cut">
                  {t('2. Cut lines')}
                </TabsTrigger>
                <TabsTrigger className="min-w-max flex-1" value="quantity">
                  {t('3. Quantities')}
                </TabsTrigger>
                <TabsTrigger className="min-w-max flex-1" value="layout">
                  {t('4. Layout & export')}
                </TabsTrigger>
              </TabsList>
              <WorkflowHint className="shrink-0 px-1">
                {!cutter.pieces.length
                  ? 'Start by importing artwork.'
                  : step === 'prepare'
                    ? 'Review your artwork, then continue to cut lines.'
                    : step === 'cut'
                      ? cutlinesReady
                        ? 'Your cut lines are ready. Continue to quantities.'
                        : 'Select each design and create or fix its cut line before continuing.'
                      : step === 'quantity'
                        ? 'Set the copies you need, then continue to arrange the sheet.'
                        : !cutter.placedPieces.length
                          ? 'Arrange copies to create your production layout.'
                          : blockingCheckCount > 0
                            ? 'Open Checks to resolve the layout issues before exporting.'
                            : warningCheckCount > 0
                              ? 'Review the warnings in Checks before export.'
                              : 'Review the sheet preview, then export your production PDF.'}
              </WorkflowHint>
              {cutter.error && (
                <div
                  role="alert"
                  className="min-w-0 break-words rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm font-medium text-destructive"
                >
                  {t(cutter.error)}
                </div>
              )}

              <div
                className="flex shrink-0 flex-wrap items-center gap-2 border-b pb-1"
                aria-label={t('Workspace panels')}
              >
                {step === 'layout' && (
                  <CutterToolbar
                    hideModeSwitcher
                    mode={cutter.mode}
                    settings={cutter.sheet}
                    warnings={cutter.warnings}
                    hasPieces={cutter.pieces.length > 0}
                    hasLayout={cutter.placedPieces.length > 0}
                    onModeChange={(mode) => changeStep(mode === 'piece-editor' ? 'cut' : 'layout')}
                    onSettingsChange={cutter.updateSheet}
                    onAutoArrange={cutter.runAutoArrange}
                    onUndoAutoArrange={cutter.undoAutoArrange}
                    onCreateTestProject={import.meta.env.DEV ? cutter.createTestMontage : undefined}
                  />
                )}
                {(step === 'layout' ? (['view', 'export', 'checks'] as const) : []).map((item) => (
                  <Button
                    key={item}
                    size="sm"
                    variant={
                      item === 'checks' && cutter.placedPieces.length > 0 && blockingCheckCount > 0
                        ? 'default'
                        : panel === item
                          ? 'selected'
                          : 'ghost'
                    }
                    aria-expanded={panel === item}
                    aria-controls="cutter-workspace-panel"
                    aria-label={
                      item === 'checks'
                        ? `${t('Checks')} · ${blockingCheckCount} ${t(blockingCheckCount === 1 ? 'error' : 'errors')}, ${warningCheckCount} ${t(warningCheckCount === 1 ? 'warning' : 'warnings')}`
                        : undefined
                    }
                    onClick={() => setPanel(panel === item ? null : item)}
                  >
                    {t(
                      {
                        view: 'View',
                        export: 'Export',
                        checks: 'Checks'
                      }[item]
                    )}
                    {item === 'checks' && (blockingCheckCount > 0 || warningCheckCount > 0) && (
                      <span
                        className={badgeVariants({
                          variant: blockingCheckCount ? 'secondary' : 'warning',
                          className: 'px-1.5 py-0'
                        })}
                        aria-hidden="true"
                      >
                        {blockingCheckCount || warningCheckCount}
                      </span>
                    )}
                  </Button>
                ))}

                <span
                  className="ms-auto min-w-0 max-w-full flex-1 basis-44 break-words text-end text-xs text-muted-foreground"
                  role="status"
                  aria-live="polite"
                >
                  {t(projectMessage ?? cutter.status)}
                </span>
              </div>
              <TabsContent
                value={step}
                className="relative mt-0 grid min-h-0 flex-1 grid-cols-[200px_minmax(0,1fr)] gap-3"
              >
                <StickerLibraryRail
                  pieces={cutter.pieces}
                  activeId={cutter.activePieceId}
                  onSelect={editPieceAndFocus}
                  onImport={(files) => void cutter.importDesignFiles(files)}
                  onDuplicate={cutter.duplicatePiece}
                  onDelete={cutter.deletePiece}
                  onManage={() => setPanel('designs')}
                  onOpenStickerMaker={() => setStickerMakerOpen(true)}
                  onOpenPngContours={() => openPngContours()}
                  showProductionControls={step === 'layout'}
                  onQuantity={cutter.updatePieceQuantity}
                  onTargetLength={cutter.updatePieceTargetLength}
                  onFinishedWidthChange={(id, widthMm) => {
                    const piece = cutter.pieces.find((item) => item.id === id)
                    if (piece) cutter.updatePiece(resizeFinishedStickerWidth(piece, widthMm))
                  }}
                />
                <div className="relative flex min-h-0 min-w-0 gap-3">
                  {panel && (
                    <aside
                      id="cutter-workspace-panel"
                      aria-label={t(
                        { designs: 'Designs', view: 'View', export: 'Export', checks: 'Checks' }[
                          panel
                        ]
                      )}
                      className="order-last flex w-[280px] shrink-0 flex-col overflow-hidden rounded-[var(--ui-radius-lg)] border bg-card/80 2xl:w-[304px]"
                    >
                      <div className="flex shrink-0 items-center justify-between border-b px-3 py-2">
                        <strong className="text-sm">
                          {t(
                            {
                              designs: 'Designs',
                              view: 'View',
                              export: 'Export',
                              checks: 'Checks'
                            }[panel]
                          )}
                        </strong>
                        <Button
                          type="button"
                          size="icon-sm"
                          variant="ghost"
                          aria-label={t('Close workspace panel')}
                          onClick={() => setPanel(null)}
                        >
                          <X />
                        </Button>
                      </div>
                      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
                        {panel === 'designs' && (
                          <>
                            <PieceLibrary
                              pieces={cutter.pieces}
                              activePieceId={cutter.activePieceId}
                              onImport={cutter.importDesignFiles}
                              onEditPiece={editPieceAndFocus}
                              onDuplicatePiece={cutter.duplicatePiece}
                              onDeletePiece={cutter.deletePiece}
                              onAddToSheet={cutter.addPieceToSheet}
                              onAddSelectedToSheet={cutter.addPiecesToSheet}
                              onAutoArrangeSelected={cutter.runAutoArrangeForPieces}
                              onDeleteUnusedPieces={cutter.deleteUnusedPieces}
                              onPieceQuantityChange={cutter.updatePieceQuantity}
                              onPieceTargetLengthChange={cutter.updatePieceTargetLength}
                              onPieceRotationAllowedChange={cutter.updatePieceRotationAllowed}
                              onRename={cutter.renamePiece}
                            />
                          </>
                        )}
                        {panel === 'view' && (
                          <>
                            <LayerVisibilityControls
                              layers={cutter.layers}
                              settings={cutter.sheet}
                              onLayerChange={(patch) =>
                                cutter.setLayers((current) => ({ ...current, ...patch }))
                              }
                              onSettingsChange={cutter.updateSheet}
                            />
                            {cutter.mode === 'montage-sheet' && (
                              <label className="flex items-center gap-2 p-2 text-sm">
                                <input
                                  type="checkbox"
                                  checked={printPreview}
                                  onChange={(e) => setPrintPreview(e.target.checked)}
                                />
                                {t('Print preview (hide editing overlays)')}
                              </label>
                            )}
                          </>
                        )}
                        {panel === 'export' && (
                          <>
                            <ExportCutterPanel
                              fineCutBusy={cutter.fineCutBusy}
                              layoutNumber={previewSheetIndex + 1}
                              repeatCount={productionLayouts[previewSheetIndex]?.repeatCount ?? 1}
                              layoutCount={productionLayoutCount}
                              onExportAllSheetPdfs={() => {
                                setProjectMessage(null)
                                void cutter.handleExportAllSheetPdfs()
                              }}
                              onPrepareFineCut={() =>
                                void cutter.prepareFineCut(
                                  productionLayouts[previewSheetIndex]?.templateSheetIndex ?? 0
                                )
                              }
                              canExport={cutter.canExport}
                              settings={cutter.exportSettings}
                              sheet={cutter.sheet}
                              onModeChange={cutter.setExportMode}
                              onSettingsChange={cutter.setExportSettings}
                              onSheetChange={cutter.updateSheet}
                              onPresetChange={cutter.applyExportPreset}
                              onExportSvg={cutter.handleExportSvg}
                              onExportEps={cutter.handleExportEps}
                              onBatchExport={cutter.handleBatchExport}
                            />
                          </>
                        )}
                        {panel === 'checks' && (
                          <>
                            <PreflightPanel
                              report={cutter.preflight}
                              canRepair={placementRepairAvailable}
                              onRepair={() => {
                                setProjectMessage(null)
                                return cutter.fixPlacementIssues()
                              }}
                              onLocate={locatePreflightPieces}
                              onEditCutline={editPreflightCutline}
                            />
                            <SheetUsageStats project={cutterProject} />
                            {cutter.activePiece && (
                              <details className="rounded-md border p-3">
                                <summary className="cursor-pointer text-sm font-medium">
                                  {t('Inspect selected cut line')}
                                </summary>
                                <div className="pt-3">
                                  <CutlineInspector
                                    piece={cutter.activePiece}
                                    onPieceChange={cutter.updatePiece}
                                  />
                                </div>
                              </details>
                            )}
                          </>
                        )}
                      </div>
                    </aside>
                  )}

                  <div
                    ref={editorWorkspaceRef}
                    tabIndex={-1}
                    className="min-h-0 min-w-0 flex-1 outline-none"
                  >
                    {step === 'quantity' ? (
                      <StickerQuantities
                        pieces={cutter.pieces}
                        onQuantity={cutter.updatePieceQuantity}
                        onTargetLength={cutter.updatePieceTargetLength}
                        onEdit={(id) => {
                          editPieceAndFocus(id)
                          changeStep('cut')
                        }}
                      />
                    ) : step !== 'layout' ? (
                      <PieceEditor
                        inspectorHidden={panel === 'designs'}
                        stage={step === 'prepare' ? 'prepare' : 'cut'}
                        onBackgroundApply={cutter.applyArtworkEdit}
                        piece={cutter.activePiece}
                        onPieceChange={cutter.updatePiece}
                        onSave={cutter.markPieceSaved}
                        onDuplicate={() =>
                          cutter.activePiece && cutter.duplicatePiece(cutter.activePiece.id)
                        }
                      />
                    ) : (
                      <div className="flex h-full min-h-0 min-w-0 flex-col">
                        {productionLayoutCount > 1 && (
                          <div className="mb-2 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 px-2 py-1">
                            <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
                              <strong>
                                {t('Layout')} {previewSheetIndex + 1} / {productionLayoutCount}
                              </strong>
                              <span className="text-xs text-muted-foreground">
                                {productionSheetCount} {t('physical sheets')}
                              </span>
                            </div>
                            <div className="flex items-center gap-1">
                              <Button
                                type="button"
                                size="icon"
                                variant="outline"
                                disabled={previewSheetIndex === 0}
                                onClick={() => selectProductionSheet(previewSheetIndex - 1, true)}
                                aria-label={t('Select previous production layout')}
                              >
                                <ChevronLeft />
                              </Button>
                              <Button
                                type="button"
                                size="icon"
                                variant="outline"
                                disabled={previewSheetIndex >= productionLayoutCount - 1}
                                onClick={() => selectProductionSheet(previewSheetIndex + 1, true)}
                                aria-label={t('Select next production layout')}
                              >
                                <ChevronRight />
                              </Button>
                            </div>
                          </div>
                        )}
                        <div className="min-h-0 flex-1" data-production-sheet-stack="false">
                          {productionLayouts
                            .filter((layout) => layout.layoutIndex === previewSheetIndex)
                            .map((productionLayout) => {
                              const sheetPieceIds = new Set(
                                productionLayout.placedPieces.map((piece) => piece.id)
                              )
                              const selectedPieceIds = cutter.selectedPlacedIds.filter((pieceId) =>
                                sheetPieceIds.has(pieceId)
                              )
                              const active = previewSheetIndex === productionLayout.layoutIndex

                              return (
                                <div
                                  key={productionLayout.layoutIndex}
                                  ref={(node) => {
                                    productionSheetRefs.current[productionLayout.layoutIndex] = node
                                  }}
                                  className="h-full min-h-0"
                                >
                                  <MontageArtboard
                                    settings={productionLayout.settings}
                                    pieces={cutter.pieces}
                                    placedPieces={productionLayout.placedPieces}
                                    totalPlacedCount={cutter.placedPieces.length}
                                    selectedPieceIds={selectedPieceIds}
                                    layers={cutter.layers}
                                    onHeightChange={cutter.resizeSheetHeight}
                                    allowHeightResize={productionLayout.layoutIndex === 0}
                                    cleanArtworkPreview={printPreview}
                                    sheetNumber={productionLayout.layoutIndex + 1}
                                    sheetCount={productionLayoutCount}
                                    repeatCount={productionLayout.repeatCount}
                                    physicalSheetNumbers={productionLayout.sheetIndices.map(
                                      (sheetIndex) => sheetIndex + 1
                                    )}
                                    active={active}
                                    onActivate={() =>
                                      selectProductionSheet(productionLayout.layoutIndex, false)
                                    }
                                    onSelectPiece={cutter.selectPlacedPiece}
                                    onMovePiece={cutter.movePlacedPiece}
                                    onResizePiece={cutter.resizePlacedPiece}
                                    onDuplicatePieces={cutter.duplicatePlacedPieces}
                                    onDeletePieces={cutter.deletePlacedPieces}
                                    onRotatePiece={cutter.rotatePlacedPiece}
                                    onToggleLock={cutter.togglePlacedLock}
                                    onNudgeSelected={cutter.nudgeSelected}
                                    onUndoLayout={cutter.undoAutoArrange}
                                    layoutError={cutter.error}
                                    outOfBoundsPieceIds={[
                                      ...cutter.preflight.outOfBoundsIds,
                                      ...cutter.preflight.safeAreaOutOfBoundsIds
                                    ]}
                                    overlapPieceIds={cutter.preflight.overlapIds}
                                    onAlignSelected={cutter.alignSelected}
                                  />
                                </div>
                              )
                            })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </TabsContent>
              <div className="flex shrink-0 justify-between gap-2 pt-1">
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={step === 'prepare'}
                  onClick={() =>
                    changeStep(
                      step === 'cut' ? 'prepare' : step === 'quantity' ? 'cut' : 'quantity'
                    )
                  }
                >
                  {t('Previous step')}
                </Button>
                {step !== 'layout' && (
                  <Button
                    size="sm"
                    variant={step === 'cut' && !cutlinesReady ? 'outline' : 'default'}
                    disabled={!cutter.pieces.length}
                    onClick={() => {
                      if (step === 'quantity') cutter.runAutoArrange()
                      changeStep(
                        step === 'prepare' ? 'cut' : step === 'cut' ? 'quantity' : 'layout'
                      )
                    }}
                  >
                    {step === 'prepare'
                      ? 'Next: cut lines'
                      : step === 'cut'
                        ? 'Next: quantities'
                        : 'Next: layout & export'}
                  </Button>
                )}
              </div>
            </Tabs>
          )}
        </CardContent>
      </Card>
      {cutter.pdfImportSession && (
        <PdfPageImportDialog
          session={cutter.pdfImportSession}
          busy={cutter.isPdfImportBusy}
          onLoadMore={cutter.loadMorePdfPages}
          onCancel={cutter.cancelPdfImport}
          onImport={cutter.importSelectedPdfPages}
        />
      )}
    </div>
  )
}

function getProjectErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong with the project file.'
}

function getEmptyCutterProjectStateKey(): string {
  return getCutterProjectStateKey({
    sources: [],
    pieces: [],
    placedPieces: [],
    sheet: DEFAULT_CUTTER_SHEET,
    layers: { artwork: true, cutlines: true },
    exportSettings: getDefaultCutterExportSettings()
  })
}
