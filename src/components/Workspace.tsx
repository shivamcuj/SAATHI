import { useEffect, useState } from 'react'
import type { Theme, WorkspaceView } from '../types'
import type { ApiUser } from '../lib/api'
import { flushAll } from '../lib/flush'
import { useTeams } from '../hooks/useTeams'
import { Sidebar } from './Sidebar'
import { Header } from './Header'
import { TasksPage } from './TasksPage'
import { TeamPage } from './TeamPage'

interface WorkspaceProps {
  user: ApiUser
  theme: Theme
  onToggleTheme: () => void
  onSignOut: () => Promise<void>
}

/** Page shell: navigation on the left, private board or a team board on the right. */
export function Workspace({ user, theme, onToggleTheme, onSignOut }: WorkspaceProps) {
  const teamState = useTeams()
  const [view, setView] = useState<WorkspaceView>({ kind: 'personal' })
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)

  const activeTeam =
    view.kind === 'team' ? teamState.teams.find((team) => team.id === view.teamId) ?? null : null

  // A team can disappear while we are looking at it (deleted or left elsewhere).
  useEffect(() => {
    if (view.kind === 'team' && !teamState.loading && !activeTeam) {
      setView({ kind: 'personal' })
    }
  }, [view, teamState.loading, activeTeam])

  async function switchView(next: WorkspaceView) {
    // Wait for debounced personal/team edits before unmounting their board.
    await flushAll()
    setView(next)
    setDrawerOpen(false)
  }

  async function handleSignOut() {
    setSigningOut(true)
    try {
      await flushAll()
      await onSignOut()
    } finally {
      setSigningOut(false)
    }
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

  const sidebar = (
    <Sidebar
      teams={teamState.teams}
      loading={teamState.loading}
      error={teamState.error}
      view={view}
      email={user.email}
      onSelect={(next) => void switchView(next)}
      onCreateTeam={handleCreateTeam}
    />
  )

  return (
    <div className="min-h-screen">
      <div className="mx-auto flex w-full max-w-6xl">
        <aside className="hidden w-64 flex-none border-r border-slate-200 bg-white/60 lg:block dark:border-slate-800 dark:bg-slate-900/40">
          <div className="sticky top-0 h-screen overflow-y-auto">{sidebar}</div>
        </aside>

        <div className="min-w-0 flex-1 px-4 py-8 sm:px-6 lg:px-10">
          <div className="mx-auto w-full max-w-2xl">
            <Header
              title={activeTeam ? activeTeam.name : 'My tasks'}
              subtitle={
                activeTeam
                  ? 'Shared team board — everyone can see these tasks'
                  : 'Your private tasks'
              }
              theme={theme}
              onToggleTheme={onToggleTheme}
              onToggleMenu={() => setDrawerOpen(true)}
              email={user.email}
              onSignOut={() => void handleSignOut()}
              signingOut={signingOut}
            />

            {view.kind === 'team' && !activeTeam ? (
              <main className="rounded-2xl border border-slate-200 bg-white px-6 py-16 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                Loading team…
              </main>
            ) : activeTeam ? (
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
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
              <TasksPage />
            )}
          </div>
        </div>
      </div>

      {drawerOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 bg-slate-900/50"
          />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] overflow-y-auto border-r border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close navigation"
              title="Close navigation"
              className="absolute right-3 top-4 z-10 rounded-lg px-2 py-1 text-sm text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              ✕
            </button>
            <Sidebar
              teams={teamState.teams}
              loading={teamState.loading}
              error={teamState.error}
              view={view}
              email={user.email}
              onSelect={(next) => void switchView(next)}
              onCreateTeam={handleCreateTeam}
              onNavigate={() => setDrawerOpen(false)}
            />
          </aside>
        </div>
      )}
    </div>
  )
}
