import { useEffect, useRef, useState } from 'react'
import type { Theme, WorkspaceView } from '../types'
import type { ApiUser } from '../lib/api'
import { flushAll } from '../lib/flush'
import {
  registerBackButtonHandler,
  subscribeToNetworkStatus,
  syncStatusBar,
} from '../lib/capacitor'
import {
  cancelAllTaskNotifications,
  getNotificationsEnabled,
  sendTestNotification,
  setNotificationsEnabled,
} from '../lib/notifications'
import { flushTeamQueue, getPendingQueueCount } from '../lib/offlineQueue'
import { useTeams } from '../hooks/useTeams'
import { useAuth } from '../context/AuthContext'
import { AccountSecurityModal } from './AccountSecurityModal'
import { RecoveryKeyModal } from './RecoveryKeyModal'
import { Sidebar } from './Sidebar'
import { Header } from './Header'
import { TasksPage } from './TasksPage'
import { TeamPage } from './TeamPage'
import { AlertCircleIcon, XIcon } from './icons'

interface WorkspaceProps {
  user: ApiUser
  theme: Theme
  onToggleTheme: () => void
  onSignOut: () => Promise<void>
}

/** Page shell: navigation on the left, private board or a team board on the right. */
export function Workspace({ user, theme, onToggleTheme, onSignOut }: WorkspaceProps) {
  const { pendingRecoveryKey, dismissPendingRecoveryKey, rotateRecoveryKey } = useAuth()
  const teamState = useTeams()
  const [view, setView] = useState<WorkspaceView>({ kind: 'personal' })
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [securityOpen, setSecurityOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [flushFailure, setFlushFailure] = useState<number | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [online, setOnline] = useState(true)
  const [pendingSyncCount, setPendingSyncCount] = useState(() => getPendingQueueCount())
  const [notificationsEnabled, setNotifState] = useState(() => getNotificationsEnabled())
  const [statusNotice, setStatusNotice] = useState<string | null>(null)
  const pendingAction = useRef<(() => void | Promise<void>) | null>(null)
  const drawerRef = useRef<HTMLElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const restoreFocusRef = useRef<HTMLElement | null>(null)

  const activeTeam =
    view.kind === 'team' ? teamState.teams.find((team) => team.id === view.teamId) ?? null : null

  // A team can disappear while we are looking at it (deleted or left elsewhere).
  // A load failure keeps the team view so the main area can offer a retry.
  useEffect(() => {
    if (view.kind === 'team' && !teamState.loading && !teamState.error && !activeTeam) {
      setView({ kind: 'personal' })
    }
  }, [view, teamState.loading, teamState.error, activeTeam])

  /** Never navigate or sign out if a debounced save is still failing. */
  async function runWithFlush(action: () => void | Promise<void>): Promise<boolean> {
    const outcomes = await flushAll()
    const failed = outcomes.filter((outcome) => !outcome.ok).length
    if (failed > 0) {
      pendingAction.current = action
      setFlushFailure(failed)
      setActionError(null)
      setDrawerOpen(false)
      return false
    }

    setFlushFailure(null)
    pendingAction.current = null
    try {
      await action()
      return true
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not complete that action')
      return false
    }
  }

  async function switchView(next: WorkspaceView) {
    await runWithFlush(() => {
      setView(next)
      setDrawerOpen(false)
    })
  }

  async function handleSignOut() {
    setSigningOut(true)
    try {
      await runWithFlush(() => onSignOut())
    } finally {
      setSigningOut(false)
    }
  }

  async function retryFlush() {
    const action = pendingAction.current
    if (action) await runWithFlush(action)
  }

  async function handleCreateTeam(name: string) {
    const team = await teamState.createTeam(name)
    await switchView({ kind: 'team', teamId: team.id })
  }

  function handleTeamGone(teamId: string) {
    setView((current) =>
      current.kind === 'team' && current.teamId === teamId ? { kind: 'personal' } : current,
    )
  }

  useEffect(() => {
    if (!drawerOpen) return

    restoreFocusRef.current =
      document.querySelector<HTMLElement>('button[aria-label="Open navigation"]') ??
      (document.activeElement instanceof HTMLElement ? document.activeElement : null)
    closeRef.current?.focus()

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setDrawerOpen(false)
        return
      }
      if (event.key !== 'Tab' || !drawerRef.current) return

      const focusables = drawerRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )
      if (focusables.length === 0) {
        event.preventDefault()
        return
      }
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      if (!drawerRef.current.contains(document.activeElement)) {
        event.preventDefault()
        first.focus()
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = previousOverflow
      const target = restoreFocusRef.current
      if (target?.isConnected) target.focus()
    }
  }, [drawerOpen])

  // Sync native Android status bar with light/dark theme.
  useEffect(() => {
    void syncStatusBar(theme)
  }, [theme])

  // Handle Android hardware Back button: defer to open modal/drawer first, then return from team view.
  useEffect(() => {
    return registerBackButtonHandler(() => {
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) {
        return true
      }
      if (drawerOpen) {
        setDrawerOpen(false)
        return true
      }
      if (view.kind === 'team') {
        void switchView({ kind: 'personal' })
        return true
      }
      return false
    })
  }, [drawerOpen, view.kind])

  // Track connectivity + offline queue depth, and auto-flush team mutations when back online.
  useEffect(() => {
    function updateQueueCount() {
      setPendingSyncCount(getPendingQueueCount())
    }
    window.addEventListener('saathi:queue-changed', updateQueueCount)
    const unsubNetwork = subscribeToNetworkStatus((connected) => {
      setOnline(connected)
      if (connected) {
        void flushTeamQueue().then(() => {
          setPendingSyncCount(getPendingQueueCount())
        })
      }
    })
    return () => {
      window.removeEventListener('saathi:queue-changed', updateQueueCount)
      unsubNetwork()
    }
  }, [])

  async function handleToggleNotifications() {
    if (notificationsEnabled) {
      setNotificationsEnabled(false)
      setNotifState(false)
      await cancelAllTaskNotifications()
      setStatusNotice('Task & streak reminders turned off.')
      window.setTimeout(() => setStatusNotice(null), 3500)
      return
    }
    const result = await sendTestNotification()
    if (result.ok) {
      setNotificationsEnabled(true)
      setNotifState(true)
      window.dispatchEvent(new CustomEvent('saathi:notifications-changed'))
    }
    setStatusNotice(result.message)
    window.setTimeout(() => setStatusNotice(null), 4000)
  }

  const sidebar = (
    <Sidebar
      idPrefix="desktop"
      teams={teamState.teams}
      loading={teamState.loading}
      error={teamState.error}
      view={view}
      email={user.email}
      onSelect={(next) => void switchView(next)}
      onCreateTeam={handleCreateTeam}
      onOpenSecurity={() => setSecurityOpen(true)}
    />
  )

  return (
    <div className="min-h-screen">
      <div className="mx-auto flex w-full max-w-[1260px] gap-8 sm:px-6 lg:px-8">
        <aside className="hidden w-[260px] flex-none py-6 lg:block">
          <div className="panel sticky top-6 bg-surface/90 backdrop-blur-xl shadow-card">{sidebar}</div>
        </aside>

        <div className="min-w-0 flex-1 px-4 pb-[max(4rem,env(safe-area-inset-bottom,0px))] pt-[max(1.75rem,env(safe-area-inset-top,0px))] sm:px-2 sm:pt-9 lg:px-0">
          <div className="mx-auto w-full max-w-[760px]">
            {flushFailure !== null && (
              <div
                role="alert"
                className="mb-5 flex items-center justify-between gap-3 rounded-2xl border border-bad/30 bg-bad-soft px-4 py-3 text-xs font-medium text-bad shadow-2xs"
              >
                <div className="flex items-center gap-2">
                  <AlertCircleIcon size={16} className="text-bad" />
                  <p>
                    Could not save {flushFailure} unsaved change{flushFailure === 1 ? '' : 's'}. Your
                    board is still open — retry before leaving it.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void retryFlush()}
                  className="font-bold underline underline-offset-2"
                >
                  Retry saving
                </button>
              </div>
            )}

            {actionError && (
              <div
                role="alert"
                className="mb-5 flex items-center justify-between gap-3 rounded-2xl border border-bad/30 bg-bad-soft px-4 py-3 text-xs font-medium text-bad shadow-2xs"
              >
                <div className="flex items-center gap-2">
                  <AlertCircleIcon size={16} className="text-bad" />
                  <p>{actionError}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setActionError(null)}
                  className="font-bold underline underline-offset-2"
                >
                  Dismiss
                </button>
              </div>
            )}

            <Header
              title={activeTeam ? activeTeam.name : 'My tasks'}
              subtitle={
                activeTeam
                  ? 'Shared team board — visible to every member'
                  : 'Your private tasks and personal to-dos'
              }
              theme={theme}
              onToggleTheme={onToggleTheme}
              onToggleMenu={() => setDrawerOpen(true)}
              email={user.email}
              onSignOut={() => void handleSignOut()}
              signingOut={signingOut}
              isTeam={Boolean(activeTeam)}
              online={online}
              pendingSyncCount={pendingSyncCount}
              notificationsEnabled={notificationsEnabled}
              onToggleNotifications={() => void handleToggleNotifications()}
            />

            {statusNotice && (
              <div
                role="status"
                className="mb-4 rounded-xl border border-accent/30 bg-accent-soft/50 px-4 py-2 text-center text-xs font-semibold text-accent-ink shadow-2xs"
              >
                {statusNotice}
              </div>
            )}

            {view.kind === 'team' && teamState.error ? (
              <main className="panel px-6 py-16 text-center shadow-card">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-bad-soft text-bad">
                  <AlertCircleIcon size={24} />
                </div>
                <h2 className="text-base font-bold text-ink">Could not load your teams</h2>
                <p className="mt-1 text-xs text-soft">{teamState.error}</p>
                <button
                  type="button"
                  onClick={() => void teamState.refresh()}
                  className="btn btn-primary mt-4 text-xs"
                >
                  Try again
                </button>
              </main>
            ) : view.kind === 'team' && !activeTeam ? (
              <main className="panel px-6 py-16 text-center text-xs text-soft shadow-card">
                <div className="flex items-center justify-center gap-2">
                  <span className="h-2 w-2 animate-ping rounded-full bg-accent" />
                  <span>Loading team…</span>
                </div>
              </main>
            ) : activeTeam ? (
              <div className="panel rise-in overflow-hidden shadow-card">
                <TeamPage
                  key={activeTeam.id}
                  team={activeTeam}
                  userId={user.id}
                  onRename={teamState.renameTeam}
                  onDelete={teamState.deleteTeam}
                  onAddMember={teamState.addMember}
                  onRemoveMember={teamState.removeMember}
                  onCancelInvite={teamState.cancelInvite}
                  onLeave={teamState.leaveTeam}
                  onTeamGone={handleTeamGone}
                />
              </div>
            ) : (
              <TasksPage
                onOpenTeam={(teamId) => void switchView({ kind: 'team', teamId })}
              />
            )}
          </div>
        </div>
      </div>

      {drawerOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            aria-label="Close navigation overlay"
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 bg-ink/40 backdrop-blur-sm"
          />
          <aside
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="drawer-title"
            className="panel absolute inset-y-0 left-0 w-72 max-w-[85vw] overflow-y-auto rounded-l-none shadow-pop pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)] pl-[env(safe-area-inset-left,0px)]"
          >
            <h2 id="drawer-title" className="sr-only">
              Navigation menu
            </h2>
            <button
              ref={closeRef}
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close navigation drawer"
              title="Close navigation drawer"
              className="icon-btn absolute right-3 top-[max(0.75rem,env(safe-area-inset-top,0px))] z-10"
            >
              <XIcon size={16} />
            </button>
            <Sidebar
              idPrefix="drawer"
              teams={teamState.teams}
              loading={teamState.loading}
              error={teamState.error}
              view={view}
              email={user.email}
              onSelect={(next) => void switchView(next)}
              onCreateTeam={handleCreateTeam}
              onOpenSecurity={() => setSecurityOpen(true)}
              onNavigate={() => setDrawerOpen(false)}
            />
          </aside>
        </div>
      )}

      <RecoveryKeyModal
        open={Boolean(pendingRecoveryKey)}
        email={user.email}
        recoveryKey={pendingRecoveryKey}
        onClose={dismissPendingRecoveryKey}
      />

      <AccountSecurityModal
        open={securityOpen}
        email={user.email}
        hasRecoveryKey={Boolean(user.hasRecoveryKey)}
        onRotateRecoveryKey={rotateRecoveryKey}
        onClose={() => setSecurityOpen(false)}
      />
    </div>
  )
}
