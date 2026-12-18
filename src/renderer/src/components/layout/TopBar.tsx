import { ActionButton } from '@/components/ui/action-button'
import { useLanguage } from '@/i18n/useLanguage'
import { BriefcaseBusiness, ChevronDown, History, LogOut, Search, Settings } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { ThemeToggle } from '@/appearance/ThemeToggle'
import { LanguageSwitcher } from '@/i18n/LanguageSwitcher'
import type { AppRoute, PageMeta } from '@/types/navigation'
import type { AccountProfile } from '../../../../shared/account-types'

interface TopBarProps {
  pageMeta: PageMeta
  isDeveloperMode?: boolean
  account?: AccountProfile | null
  onSignOut: () => void
  onOpenCommandCenter: () => void
  onImportArtwork: (() => void) | null
  activeRoute: AppRoute
  onNavigate: (route: AppRoute) => void
  isDashboard?: boolean
}

export function TopBar({
  pageMeta,
  isDeveloperMode = false,
  account,
  onSignOut,
  onOpenCommandCenter,
  onImportArtwork,
  activeRoute,
  onNavigate,
  isDashboard = false
}: TopBarProps): JSX.Element {
  const { t } = useLanguage()

  const [accountMenuOpen, setAccountMenuOpen] = useState(false)
  const accountMenuRef = useRef<HTMLDivElement>(null)
  const accountButtonRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!accountMenuOpen) return
    const dismiss = (event: PointerEvent): void => {
      if (!accountMenuRef.current?.contains(event.target as Node)) setAccountMenuOpen(false)
    }
    const escape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setAccountMenuOpen(false)
        accountButtonRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', escape)
    }
  }, [accountMenuOpen])
  const accountLabel =
    account?.displayName ?? t(isDeveloperMode ? 'Developer mode' : 'Subscription access')
  const accountInitials = getInitials(accountLabel)

  return (
    <header
      data-local-import={Boolean(onImportArtwork) || undefined}
      className="workspace-topbar relative z-10 flex h-[var(--ui-header-height)] shrink-0 items-center justify-between gap-3 px-4 lg:px-6"
    >
      <div className="workspace-brand flex min-w-0 items-center gap-3">
        <span dir="ltr" className="truncate text-lg font-semibold tracking-tight text-primary">
          My Printer App-R
        </span>
        {isDashboard ? (
          <h1 className="sr-only">{t('Dashboard')}</h1>
        ) : (
          <span
            className="workspace-location min-w-0 truncate border-s border-[var(--ui-control-border)] ps-3 text-sm font-medium"
            title={t(pageMeta.title)}
          >
            {t(pageMeta.title)}
          </span>
        )}
      </div>
      <button
        type="button"
        onClick={onOpenCommandCenter}
        className="workspace-search flex h-9 min-w-0 items-center gap-2 rounded-[var(--ui-radius-md)] border border-[var(--ui-glass-edge)] bg-card/60 px-3 text-start text-[13px] text-muted-foreground transition-colors hover:bg-card"
        aria-label={t('Quick open')}
        title={t('Quick open (Ctrl+K)')}
        aria-keyshortcuts="Control+k"
      >
        <Search className="size-4 shrink-0" aria-hidden="true" />
        <span className="flex-1 truncate">{t('Search tools and jobs…')}</span>
        <kbd
          dir="ltr"
          className="shrink-0 rounded-md border border-[var(--ui-border)] bg-[var(--ui-glass-control)] px-1.5 py-0.5 font-sans text-[11px] font-medium"
        >
          Ctrl K
        </kbd>
      </button>
      <div className="flex shrink-0 items-center gap-1">
        {(
          [
            { route: 'jobs', label: 'Shop Jobs', icon: BriefcaseBusiness },
            { route: 'exports', label: 'Export Center', icon: History },
            { route: 'settings', label: 'Settings', icon: Settings }
          ] as const
        ).map(({ route, label, icon: Icon }) => (
          <Button
            key={route}
            type="button"
            variant={
              activeRoute === route ||
              (route === 'settings' &&
                ['license', 'app-health', 'quality-lab'].includes(activeRoute))
                ? 'selected'
                : 'ghost'
            }
            size="icon"
            className={route === 'settings' ? '' : 'workspace-link'}
            aria-label={t(label)}
            aria-current={activeRoute === route ? 'page' : undefined}
            title={t(label)}
            onClick={() => onNavigate(route)}
          >
            <Icon className="size-4" aria-hidden="true" />
            {route !== 'settings' && <span>{t(label)}</span>}
          </Button>
        ))}
        <ThemeToggle />
        <LanguageSwitcher dashboard />
        {onImportArtwork && (
          <ActionButton
            action="import"
            variant="outline"
            title={t(
              activeRoute === 'montage'
                ? 'Import artwork into Montage'
                : 'Import artwork into Roller Montage'
            )}
            onClick={onImportArtwork}
            className="ms-1"
          >
            {t('Import artwork')}
          </ActionButton>
        )}
        <div
          className="relative"
          ref={accountMenuRef}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null))
              setAccountMenuOpen(false)
          }}
        >
          <button
            type="button"
            className="ms-1 flex h-9 items-center gap-1 rounded-full px-1 transition-colors hover:bg-accent"
            ref={accountButtonRef}
            aria-expanded={accountMenuOpen}
            aria-controls={accountMenuOpen ? 'account-details' : undefined}
            aria-label={t('Account menu')}
            onClick={() => setAccountMenuOpen((open) => !open)}
          >
            <Avatar className="size-8 border border-primary/10">
              <AvatarFallback className="bg-secondary text-xs text-primary">
                {accountInitials}
              </AvatarFallback>
            </Avatar>
            <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
          </button>
          {accountMenuOpen ? (
            <div
              id="account-details"
              className="absolute end-0 top-12 z-30 w-72 rounded-2xl border bg-card p-3 shadow-elevated"
            >
              <div className="flex items-center gap-3 border-b px-1 pb-3">
                <Avatar>
                  <AvatarFallback>{accountInitials}</AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground">{accountLabel}</p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {account?.email ?? t('Local subscription workspace')}
                  </p>
                </div>
              </div>
              {account ? (
                <Button
                  className="mt-2 w-full justify-start rounded-lg"
                  variant="ghost"
                  type="button"
                  onClick={() => {
                    setAccountMenuOpen(false)
                    onSignOut()
                  }}
                >
                  <LogOut aria-hidden="true" />
                  {t('Sign out')}
                </Button>
              ) : (
                <p className="px-2 pt-3 text-xs leading-5 text-muted-foreground">
                  {t('This computer is unlocked by the current local subscription.')}
                </p>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </header>
  )
}

function getInitials(value: string): string {
  const initials = value
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')

  return initials || 'SA'
}
