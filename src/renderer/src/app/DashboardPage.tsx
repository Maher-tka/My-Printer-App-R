import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  ChevronDown,
  FileImage,
  FileText,
  LockKeyhole,
  MousePointerSquareDashed,
  Search
} from 'lucide-react'
import { useLanguage } from '@/i18n/useLanguage'
import { ActiveProduction } from '@/app/dashboard/ProductionOverview'
import { WorkshopTasks } from '@/app/dashboard/WorkshopTasks'
import { localDateKey } from '@/jobs/jobWorkflow'
import { RecentFiles } from '@/app/dashboard/RecentFiles'
import { ToolIllustration } from '@/app/dashboard/ToolIllustration'
import { TaskFinder } from '@/assistant/ProductionTaskFinder'
import { PdfFilePickerInput } from '@/components/file-input/PdfFilePickerInput'
import { Button } from '@/components/ui/button'
import { getToolAccessState } from '@/licensing/tool-access'
import { workspaces } from '@/lib/workspaces'
import { useJobStore } from '@/jobs/useJobStore'
import { useToolDropTargets, type ToolDropTargetsProps } from '@/tools/shared/useToolDropTargets'
import type { AppRoute } from '@/types/navigation'
import type { PrinterAppProjectResult } from '@/types/projects'
import type { LicenseSnapshot } from '../../../shared/licensing-types'
import './dashboard/dashboard.css'

interface DashboardPageProps extends ToolDropTargetsProps {
  licenseState: LicenseSnapshot | null
  isLicenseLoading: boolean
  onNavigate: (route: AppRoute) => void
  onOpenProject: (filePath?: string | null) => Promise<PrinterAppProjectResult>
  onImportBookletPdf: (files: File[]) => void
  onOpenImageFile: () => void
  onOpenJob: (jobId: string) => void
}

export function DashboardPage({
  licenseState,
  isLicenseLoading,
  onNavigate,
  onOpenProject,
  onImportBookletPdf,
  onOpenImageFile,
  onOpenJob,
  onDropToolFiles,
  fileDropBusy
}: DashboardPageProps): JSX.Element {
  const { t } = useLanguage()
  const { jobs, saveJob } = useJobStore()
  const [today, setToday] = useState(() => localDateKey(new Date()))
  useEffect(() => {
    const update = (): void => setToday(localDateKey(new Date()))
    const timer = window.setInterval(update, 30_000)
    window.addEventListener('focus', update)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', update)
    }
  }, [])
  const { dragRoute, dropProps } = useToolDropTargets({ onDropToolFiles, fileDropBusy })
  const pdfInputRef = useRef<HTMLInputElement>(null)
  const tools = workspaces.map((tool) => ({
    ...tool,
    ...getToolAccessState(tool, licenseState, isLicenseLoading)
  }))
  const imports = [
    {
      route: 'booklet-montage',
      label: 'Import PDF',
      icon: FileText,
      run: () => pdfInputRef.current?.click()
    },
    { route: 'cutter-montage', label: 'Import artwork', icon: FileImage, run: onOpenImageFile }
  ] as const
  return (
    <div className="production-dashboard">
      <div className="dashboard-column">
        <section className="dashboard-toolkit" aria-labelledby="production-toolkit-title">
          <div className="dashboard-heading">
            <h2 id="production-toolkit-title">{t('Production tools')}</h2>
            {onDropToolFiles && (
              <span className="dashboard-drop-hint">
                <MousePointerSquareDashed aria-hidden="true" className="size-4" />
                {t(
                  fileDropBusy ? 'Wait for the current import to finish.' : 'Drop files on a tool'
                )}
              </span>
            )}
          </div>
          <div className="dashboard-tools">
            {tools.map((tool) => {
              const drop = dropProps(tool.route, tool.isLicenseLocked || tool.isCheckingLicense)
              const dragging = dragRoute === tool.route
              const label = tool.isCheckingLicense
                ? 'Checking access'
                : tool.isLicenseLocked
                  ? 'View locked tool'
                  : 'Open workspace'
              return (
                <button
                  key={tool.route}
                  type="button"
                  className="dashboard-tool"
                  disabled={tool.isCheckingLicense}
                  aria-label={t(label) + ' — ' + t(tool.label)}
                  title={
                    tool.licenseReason
                      ? t(tool.licenseReason)
                      : (drop['aria-description'] ?? t(tool.description))
                  }
                  onClick={() => onNavigate(tool.route)}
                  data-dragging={dragging || undefined}
                  {...drop}
                >
                  {tool.isLicenseLocked && (
                    <LockKeyhole className="absolute end-3 top-3 size-4" aria-hidden="true" />
                  )}
                  {dragging ? (
                    <span className="dashboard-drop-formats">{drop['aria-description']}</span>
                  ) : (
                    <ToolIllustration route={tool.route} />
                  )}
                  <span>{t(tool.label)}</span>
                </button>
              )
            })}
          </div>
        </section>
        <WorkshopTasks
          jobs={jobs}
          today={today}
          onSave={saveJob}
          onOpenJob={onOpenJob}
          onOpenBook={(job) =>
            job.localProjectPath
              ? void onOpenProject(job.localProjectPath)
              : onNavigate('hardcover-cover')
          }
        />
        <RecentFiles jobs={jobs} onOpenProject={onOpenProject} onNavigate={onNavigate} />
      </div>
      <div className="dashboard-column">
        <section
          className="ui-glass-surface dashboard-panel dashboard-start"
          aria-labelledby="production-actions-title"
        >
          <div className="dashboard-heading">
            <h2 id="production-actions-title">{t('Start production')}</h2>
          </div>
          {imports.map(({ route, label, icon: Icon, run }) => {
            const tool = tools.find((tool) => tool.route === route)!
            return (
              <Button
                type="button"
                key={route}
                size="lg"
                variant={
                  route === 'booklet-montage' && !tool.isLicenseLocked ? 'default' : 'outline'
                }
                disabled={tool.isCheckingLicense || fileDropBusy}
                title={tool.licenseReason ? t(tool.licenseReason) : t(tool.label)}
                onClick={tool.isLicenseLocked ? () => onNavigate(route) : run}
                className="w-full justify-start px-4"
              >
                <Icon aria-hidden="true" />
                <span>{t(label)}</span>
                <span className="ms-auto truncate text-xs font-normal">{t(tool.label)}</span>
                {tool.isLicenseLocked ? (
                  <LockKeyhole aria-label={t('View locked tool')} />
                ) : (
                  <ArrowRight aria-hidden="true" />
                )}
              </Button>
            )
          })}
          <details className="dashboard-guide">
            <summary>
              <Search className="size-4" aria-hidden="true" />
              {t('Find the right tool')}
              <ChevronDown aria-hidden="true" className="ms-auto size-4" />
            </summary>
            <TaskFinder onNavigate={onNavigate} />
          </details>
          <PdfFilePickerInput ref={pdfInputRef} onFilesSelected={onImportBookletPdf} />
        </section>
        <ActiveProduction
          today={today}
          jobs={jobs}
          onOpenJobs={() => onNavigate('jobs')}
          onOpenJob={onOpenJob}
        />
      </div>
    </div>
  )
}
