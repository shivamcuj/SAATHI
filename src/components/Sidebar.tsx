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
  /** Distinguishes the desktop and drawer copies of the new-team form. */
  idPrefix?: string
}

const navBase =
  'flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30'
const navActive = 'bg-accent-soft text-accent-ink ring-1 ring-accent/20'
const navIdle = 'text-soft hover:bg-hover hover:text-ink'

function initial(email: string): string {
  return email.trim().charAt(0).toUpperCase() || '?'
}

export function Sidebar({
  teams,
  loading,
  error,
  view,
  email,
  onSelect,
  onCreateTeam,
  onNavigate,
  idPrefix = 'sidebar',
}: SidebarProps) {
  const teamNameId = `${idPrefix}-new-team-name`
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
    <div className="flex h-full flex-col gap-7 p-5">
      <div className="flex items-center gap-3 px-1">
        <span aria-hidden="true" className="brand-mark">
          ✓
        </span>
        <div className="min-w-0">
          <p className="text-[15px] font-bold leading-tight tracking-tight">SAATHI</p>
          <p className="eyebrow mt-0.5">To-Do, together</p>
        </div>
      </div>

      <nav aria-label="Workspaces" className="scroll-thin flex-1 space-y-6 overflow-y-auto">
        <div>
          <p className="eyebrow mb-2 px-3">Workspace</p>
          <button
            type="button"
            onClick={() => select({ kind: 'personal' })}
            aria-current={view.kind === 'personal' ? 'page' : undefined}
            className={`${navBase} ${view.kind === 'personal' ? navActive : navIdle}`}
          >
            <span
              aria-hidden="true"
              className="flex h-6 w-6 flex-none items-center justify-center rounded-lg bg-accent-soft text-[11px] font-bold text-accent-ink"
            >
              ✓
            </span>
            <span className="truncate">My tasks</span>
          </button>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between gap-2 px-3">
            <p className="eyebrow">Teams</p>
            <button
              type="button"
              onClick={() => {
                setCreating((value) => !value)
                setCreateError(null)
              }}
              aria-label="New team"
              title="New team"
              className="icon-btn h-6 w-6 rounded-lg text-[15px] leading-none"
            >
              +
            </button>
          </div>

          {loading && (
            <p role="status" className="px-3 py-1 text-xs text-soft">
              Loading teams…
            </p>
          )}

          {!loading && teams.length === 0 && (
            <p className="px-3 py-1 text-xs leading-relaxed text-soft">
              No teams yet. Create one to share a board.
            </p>
          )}

          <div className="space-y-1">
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
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 flex-none rounded-full bg-gradient-to-br from-accent to-accent-2"
                  />
                  <span className="min-w-0 flex-1 truncate">{team.name}</span>
                  {team.role === 'owner' && (
                    <span
                      aria-label="You are the host"
                      title="You are the host"
                      className="text-xs text-accent"
                    >
                      ★
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          {creating && (
            <form onSubmit={handleCreate} className="mt-3 rounded-xl bg-sunken p-2.5">
              <label className="sr-only" htmlFor={teamNameId}>
                Team name
              </label>
              <input
                id={teamNameId}
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Team name"
                maxLength={60}
                className="field text-xs"
              />
              {createError && (
                <p role="alert" className="mt-1.5 text-xs font-medium text-bad">
                  {createError}
                </p>
              )}
              <div className="mt-2 flex gap-1.5">
                <button
                  type="submit"
                  disabled={saving || !name.trim()}
                  className="btn btn-primary px-3 py-1.5 text-xs"
                >
                  {saving ? 'Creating…' : 'Create'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCreating(false)
                    setCreateError(null)
                  }}
                  className="btn btn-quiet px-3 py-1.5 text-xs"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {error && (
            <p role="alert" className="mt-2 px-3 text-xs font-medium text-bad">
              {error}
            </p>
          )}
        </div>
      </nav>

      <div className="flex items-center gap-2.5 border-t border-line pt-4">
        <span
          aria-hidden="true"
          className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-hover text-xs font-bold text-soft"
        >
          {initial(email)}
        </span>
        <div className="min-w-0">
          <p className="eyebrow">Signed in as</p>
          <p className="truncate text-xs font-medium text-soft" title={email}>
            {email}
          </p>
        </div>
      </div>
    </div>
  )
}
