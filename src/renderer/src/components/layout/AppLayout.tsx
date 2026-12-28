import { WorkshopProvider } from '@/jobs/WorkshopProvider'
import { useLanguage } from '@/i18n/useLanguage'
import { Sidebar } from '@/components/layout/Sidebar'
import { TopBar } from '@/components/layout/TopBar'
import { CommandCenter } from '@/components/command-center/CommandCenter'
import { useEffect, useRef, useState } from 'react'
import type { AppRoute, PageMeta } from '@/types/navigation'
import type { AccountProfile } from '../../../../shared/account-types'
import type { FileDropTool } from '@/tools/shared/toolFileDrop'

interface AppLayoutProps {
  activeRoute: AppRoute
  pageMeta: PageMeta
  children: React.ReactNode
  onNavigate: (route: AppRoute) => void
  onDropToolFiles?: (route: FileDropTool, files: File[]) => void
  fileDropBusy?: boolean
  isDeveloperMode?: boolean
  account?: AccountProfile | null
  onSignOut: () => void
  onOpenProject: () => void
  onOpenImageFile: () => void
  onImportArtwork?: (() => void) | null
  onOpenJob: (jobId: string) => void
}

export function AppLayout({
  activeRoute,
  pageMeta,
  children,
  onNavigate,
  onDropToolFiles,
  fileDropBusy,
  account,
  onSignOut,
  onOpenProject,
  onOpenImageFile,
  onImportArtwork,
  onOpenJob,
  isDeveloperMode = false
}: AppLayoutProps): JSX.Element {
  const { t, language } = useLanguage()
  const isAppRPreview = window.printerApp?.isAppRPreview === true

  const [commandCenterOpen, setCommandCenterOpen] = useState(false)

  const mainRef = useRef<HTMLElement>(null)
  useEffect(() => {
    document.title = t(pageMeta.title) + ' — My Printer App-R'
    mainRef.current?.scrollTo({ top: 0 })
  }, [activeRoute, pageMeta.title, language])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (document.querySelector('dialog[open]')) return
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        if (event.repeat) return
        setCommandCenterOpen((open) => !open)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  return (
    <div className="desktop-atmosphere" data-route={activeRoute}>
      <div
        className="application-frame flex h-full max-w-full overflow-hidden text-foreground"
        data-route={activeRoute}
      >
        <a
          href="#main-content"
          onClick={(event) => {
            event.preventDefault()
            mainRef.current?.focus()
          }}
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[110] focus:rounded-lg focus:bg-card focus:p-3 focus:text-foreground focus:shadow-lg"
        >
          {t('Skip to workspace')}
        </a>
        <Sidebar
          activeRoute={activeRoute}
          onNavigate={onNavigate}
          onDropToolFiles={onDropToolFiles}
          fileDropBusy={fileDropBusy}
        />
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <TopBar
            isDashboard={activeRoute === 'dashboard'}
            activeRoute={activeRoute}
            onNavigate={onNavigate}
            pageMeta={pageMeta}
            account={account}
            onSignOut={onSignOut}
            isDeveloperMode={isDeveloperMode}
            onOpenCommandCenter={() => setCommandCenterOpen(true)}
            onImportArtwork={onImportArtwork ?? null}
          />
          {isAppRPreview && (
            <p className="flex shrink-0 flex-wrap items-baseline gap-x-2 border-b border-[var(--ui-divider)] bg-muted px-4 py-1.5 text-xs text-muted-foreground lg:px-6">
              <strong className="font-semibold text-foreground">{t('App-R preview')}</strong>
              <span>{t('Printing is disabled. Export a PDF to the App-R preview folder.')}</span>
            </p>
          )}
          <main
            id="main-content"
            ref={mainRef}
            tabIndex={-1}
            aria-label={t(pageMeta.title)}
            className={`app-canvas min-h-0 min-w-0 flex-1 overflow-auto ${activeRoute === 'cutter-montage' ? 'p-2 lg:p-3' : 'px-4 py-4 lg:px-6 lg:py-5'}`}
          >
            <div
              className={`relative z-[1] ${activeRoute === 'dashboard' ? 'flex min-h-full flex-col' : ''} ${activeRoute === 'cutter-montage' || activeRoute === 'roller-montage' ? 'lg:h-full' : ''}`}
            >
              <WorkshopProvider>{children}</WorkshopProvider>
            </div>
          </main>
        </div>
        <CommandCenter
          open={commandCenterOpen}
          activeRoute={activeRoute}
          onOpenChange={setCommandCenterOpen}
          onNavigate={onNavigate}
          onOpenProject={onOpenProject}
          onOpenImageFile={onOpenImageFile}
          isDeveloperMode={isDeveloperMode}
          onOpenJob={onOpenJob}
        />
      </div>
    </div>
  )
}
