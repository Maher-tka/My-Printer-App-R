import { useState } from 'react'
import { ArrowUpRight, FileQuestion, FolderOpen, RefreshCw } from 'lucide-react'
import { useLanguage } from '@/i18n/useLanguage'
import { ActionButton } from '@/components/ui/action-button'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { workspaces } from '@/lib/workspaces'
import { RecentExportsCard } from '@/app/RecentExportsCard'
import type { AppRoute } from '@/types/navigation'
import type { PrinterJob } from '@/jobs/jobTypes'
import type { PrinterAppProjectResult } from '@/types/projects'
import { ProjectPreview } from './ProjectPreview'
import { useDashboardProjects } from './useDashboardProjects'

interface RecentFilesProps {
  jobs: PrinterJob[]
  onOpenProject: (filePath?: string | null) => Promise<PrinterAppProjectResult>
  onNavigate: (route: AppRoute) => void
}

export function RecentFiles({ jobs, onOpenProject, onNavigate }: RecentFilesProps): JSX.Element {
  const { t, language, direction } = useLanguage()
  const { projects, loading, error, refresh } = useDashboardProjects()
  const [openError, setOpenError] = useState<string | null>(null)
  const [openingPath, setOpeningPath] = useState<string | null>(null)
  const [tab, setTab] = useState('projects')
  const dateFormat = new Intl.DateTimeFormat(language, { month: 'short', day: 'numeric' })
  const openProject = async (path?: string): Promise<void> => {
    if (openingPath !== null) return
    setOpeningPath(path ?? 'browse')
    setOpenError(null)
    try {
      const result = await onOpenProject(path)
      if (!result.ok && !result.canceled)
        setOpenError(result.error ?? 'Could not open that project.')
    } catch {
      setOpenError('Could not open that project.')
    } finally {
      setOpeningPath(null)
    }
  }

  return (
    <Tabs
      dir={direction}
      value={tab}
      onValueChange={setTab}
      className="dashboard-panel dashboard-history ui-glass-surface"
    >
      <div className="dashboard-heading">
        <TabsList aria-label={t('Recent files')} className="h-auto flex-wrap">
          <TabsTrigger value="projects">{t('Recent projects')}</TabsTrigger>
          <TabsTrigger value="exports">{t('Recent exports')}</TabsTrigger>
        </TabsList>
        <div className="flex items-center gap-1">
          {tab === 'projects' ? (
            <>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={loading}
                onClick={() => void refresh()}
                aria-label={t('Refresh recent projects')}
                title={t('Refresh recent projects')}
              >
                <RefreshCw
                  aria-hidden="true"
                  className={loading ? 'motion-safe:animate-spin' : ''}
                />
              </Button>
              <ActionButton
                action="open"
                size="sm"
                isBusy={openingPath === 'browse'}
                busyLabel="Opening…"
                disabled={openingPath !== null}
                onClick={() => void openProject()}
              >
                {t('Open project')}
              </ActionButton>
            </>
          ) : (
            <Button type="button" size="sm" variant="ghost" onClick={() => onNavigate('exports')}>
              {t('View all')} <ArrowUpRight aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>
      <TabsContent value="projects" aria-busy={loading}>
        {openError && (
          <p role="alert" className="dashboard-error">
            {t(openError)}
          </p>
        )}
        {error && (
          <p role="alert" className="dashboard-error">
            {t(error)}
          </p>
        )}
        {projects.length ? (
          projects.slice(0, 5).map((project) => {
            const missing = project.status === 'Missing'
            const job = jobs.find(
              (job) => job.id === project.id || job.localProjectPath === project.filePath
            )
            const date = new Date(project.updatedAt)
            const tool = workspaces.find((tool) => tool.route === project.toolId)
            return (
              <button
                type="button"
                key={project.filePath}
                className="dashboard-file-row"
                title={project.filePath}
                onClick={() => void openProject(missing ? undefined : project.filePath)}
                disabled={openingPath !== null}
                aria-busy={openingPath === project.filePath}
              >
                {missing ? (
                  <FileQuestion
                    className="size-10 shrink-0 p-2 text-destructive"
                    aria-hidden="true"
                  />
                ) : (
                  <ProjectPreview thumbnail={job?.thumbnailPreview} tool={project.toolId} />
                )}
                <span className="min-w-0 flex-1">
                  <strong className="block truncate" dir="auto">
                    {project.jobName}
                  </strong>
                  <span className="block truncate text-xs text-muted-foreground">
                    {t(tool?.label ?? project.tool)}
                    {project.summary && (
                      <>
                        {' '}
                        · <bdi>{project.summary}</bdi>
                      </>
                    )}
                  </span>
                </span>
                {missing ? (
                  <span className="text-xs text-destructive">
                    {t('File missing')} · {t('Browse')}
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground">
                    {openingPath === project.filePath
                      ? t('Opening…')
                      : Number.isNaN(date.getTime())
                        ? t('Unknown date')
                        : dateFormat.format(date)}
                  </span>
                )}
                <ArrowUpRight className="size-4 shrink-0" aria-hidden="true" />
              </button>
            )
          })
        ) : loading ? (
          <p role="status" className="py-6 text-center">
            {t('Loading recent files…')}
          </p>
        ) : (
          !error && (
            <div className="dashboard-empty">
              <FolderOpen aria-hidden="true" />
              <h3>{t('No saved projects yet')}</h3>
              <p>{t('Save a project from any production workspace to return to it here.')}</p>
            </div>
          )
        )}
      </TabsContent>
      <TabsContent value="exports">
        <RecentExportsCard />
      </TabsContent>
    </Tabs>
  )
}
