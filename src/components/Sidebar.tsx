import { useState } from 'react'
import type { FormEvent } from 'react'
import type { Team, WorkspaceView } from '../types'

interface SidebarProps {
  teams: Team[]
  loading: boolean
  error: string | null
  view: WorkspaceView
  email: string
  onSelect: (view: WorkspaceView) => void
  onCreateTeam: (name: string) => Promise<void>
  /** Closes the mobile drawer after navigating. */
  onNavigate?: () => void
}

const navBase =
  'flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500'
const navActive = 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-200'
const navIdle =
  'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'

export function Sidebar({
  teams,
  loading,
  error,
  view,
  email,
  onSelect,
  onCreateTeam,
  onNavigate,
}: SidebarProps) {
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)

  function select(next: WorkspaceView) {
    onSelect(next)
    onNavigate?.()
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed || saving) return
    setSaving(true)
    setCreateError(null)
    try {
      await onCreateTeam(trimmed)
      setName('')
      setCreating(false)
      onNavigate?.()
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Could not create the team')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex h-full flex-col gap-6 p-4">
      <div className="flex items-center gap-2 px-2">
        <span aria-hidden="true" className="text-xl">
          ✅
        </span>
        <span className="text-lg font-bold tracking-tight">To-Do</span>
      </div>

      <nav aria-label="Workspaces" className="flex-1 space-y-6 overflow-y-auto">
        <div>
          <p className="mb-1 px-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Workspace
          </p>
          <button
            type="button"
            onClick={() => select({ kind: 'personal' })}
            aria-current={view.kind === 'personal' ? 'page' : undefined}
            className={`${navBase} ${view.kind === 'personal' ? navActive : navIdle}`}
          >
            <span aria-hidden="true">🏠</span>
            <span className="truncate">My tasks</span>
          </button>
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between gap-2 px-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Teams
            </p>
            <button
              type="button"
              onClick={() => {
                setCreating((value) => !value)
                setCreateError(null)
              }}
              aria-label="New team"
              title="New team"
              className="rounded-md px-1 text-sm text-slate-400 transition hover:bg-slate-100 hover:text-indigo-600 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500 dark:hover:bg-slate-800 dark:hover:text-indigo-300"
            >
              +
            </button>
          </div>

          {loading && <p className="px-3 py-1 text-xs text-slate-400">Loading teams…</p>}

          {!loading && teams.length === 0 && (
            <p className="px-3 py-1 text-xs text-slate-400 dark:text-slate-500">
              No teams yet. Create one to share a board.
            </p>
          )}

          <div className="space-y-0.5">
            {teams.map((team) => {
              const active = view.kind === 'team' && view.teamId === team.id
              return (
                <button
                  key={team.id}
                  type="button"
                  onClick={() => select({ kind: 'team', teamId: team.id })}
                  aria-current={active ? 'page' : undefined}
                  title={team.name}
                  className={`${navBase} ${active ? navActive : navIdle}`}
                >
                  <span aria-hidden="true">👥</span>
                  <span className="min-w-0 flex-1 truncate">{team.name}</span>
                  {team.role === 'owner' && (
                    <span aria-label="You are the host" title="You are the host" className="text-xs">
                      👑
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          {creating && (
            <form onSubmit={handleCreate} className="mt-2 px-1">
              <label className="sr-only" htmlFor="new-team-name">
                Team name
              </label>
              <input
                id="new-team-name"
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Team name"
                maxLength={60}
                autoFocus
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
              {createError && (
                <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">{createError}</p>
              )}
              <div className="mt-1.5 flex gap-1.5">
                <button
                  type="submit"
                  disabled={saving || !name.trim()}
                  className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-60"
                >
                  {saving ? 'Creating…' : 'Create'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCreating(false)
                    setCreateError(null)
                  }}
                  className="rounded-lg px-2 py-1 text-[11px] text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {error && <p className="mt-2 px-3 text-[11px] text-red-600 dark:text-red-400">{error}</p>}
        </div>
      </nav>

      <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
        <p className="text-[10px] uppercase tracking-wide text-slate-400 dark:text-slate-500">
          Signed in as
        </p>
        <p className="truncate text-xs font-medium text-slate-600 dark:text-slate-300" title={email}>
          {email}
        </p>
      </div>
    </div>
  )
}
