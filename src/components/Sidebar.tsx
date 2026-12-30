import { useState } from 'react'
import type { FormEvent } from 'react'
import type { Team, WorkspaceView } from '../types'
import { isStandaloneClient } from '../lib/capacitor'
import { DownloadAppsModal } from './DownloadAppsModal'
import { CheckIcon, DownloadIcon, PlusIcon, StarIcon, UsersIcon } from './icons'

interface SidebarProps {
  teams: Team[]
  loading: boolean
  error: string | null
  view: WorkspaceView
  email: string
  onSelect: (view: WorkspaceView) => void
  onCreateTeam: (name: string) => Promise<void>
  /** Opens account security & recovery settings modal. */
  onOpenSecurity?: () => void
  /** Closes the mobile drawer after navigating. */
  onNavigate?: () => void
  /** Distinguishes the desktop and drawer copies of the new-team form. */
  idPrefix?: string
}

const navBase =
  'group relative flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left text-[13px] font-medium transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30'
const navActive = 'bg-accent-soft text-accent-ink font-semibold shadow-xs ring-1 ring-accent/20'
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
  onOpenSecurity,
  onNavigate,
  idPrefix = 'sidebar',
}: SidebarProps) {
  const teamNameId = `${idPrefix}-new-team-name`
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)
  const [downloadsOpen, setDownloadsOpen] = useState(false)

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
    <div className="flex h-full flex-col gap-6 p-5">
      {/* Brand Header */}
      <div className="flex items-center gap-3 px-1">
        <span aria-hidden="true" className="brand-mark shadow-md">
          <CheckIcon size={20} className="text-white" />
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <p className="text-[16px] font-extrabold leading-tight tracking-tight text-ink">SAATHI</p>
            <span className="rounded-md bg-accent-soft px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-accent-ink">
              v1.0
            </span>
          </div>
          <p className="eyebrow mt-0.5 text-[10px]">To-Do, together</p>
        </div>
      </div>

      {/* Navigation Sections */}
      <nav aria-label="Workspaces" className="scroll-thin flex-1 space-y-6 overflow-y-auto pr-1">
        <div>
          <div className="mb-2 flex items-center justify-between px-3">
            <p className="eyebrow">Workspace</p>
          </div>
          <button
            type="button"
            onClick={() => select({ kind: 'personal' })}
            aria-current={view.kind === 'personal' ? 'page' : undefined}
            className={`${navBase} ${view.kind === 'personal' ? navActive : navIdle}`}
          >
            <span
              aria-hidden="true"
              className={`flex h-7 w-7 flex-none items-center justify-center rounded-lg transition-colors ${
                view.kind === 'personal'
                  ? 'bg-accent text-white shadow-xs'
                  : 'bg-sunken text-soft group-hover:text-ink'
              }`}
            >
              <CheckIcon size={14} />
            </span>
            <span className="truncate">My tasks</span>
            {view.kind === 'personal' && (
              <span className="ml-auto h-2 w-2 rounded-full bg-accent" />
            )}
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
              className="icon-btn h-6 w-6 rounded-lg text-soft transition-colors hover:bg-hover hover:text-ink"
            >
              <PlusIcon size={14} />
            </button>
          </div>

          {loading && (
            <div className="flex items-center gap-2 px-3 py-2 text-xs text-soft">
              <span className="h-1.5 w-1.5 animate-ping rounded-full bg-accent" />
              Loading teams…
            </div>
          )}

          {!loading && teams.length === 0 && (
            <div className="rounded-xl border border-dashed border-line p-3 text-center">
              <UsersIcon size={20} className="mx-auto mb-1.5 text-faint" />
              <p className="text-xs font-medium text-soft">No teams yet</p>
              <p className="mt-0.5 text-[11px] text-faint">Create one to collaborate with others.</p>
            </div>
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
                    className={`flex h-7 w-7 flex-none items-center justify-center rounded-lg font-bold text-xs transition-colors ${
                      active
                        ? 'bg-gradient-to-br from-accent to-accent-2 text-white shadow-xs'
                        : 'bg-sunken text-soft group-hover:bg-hover group-hover:text-ink'
                    }`}
                  >
                    {team.name.charAt(0).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{team.name}</span>
                  {team.role === 'owner' && (
                    <span
                      aria-label="You are the host"
                      title="You are the host"
                      className="text-amber-500"
                    >
                      <StarIcon size={13} />
                    </span>
                  )}
                  {active && (
                    <span className="ml-1 h-2 w-2 rounded-full bg-accent" />
                  )}
                </button>
              )
            })}
          </div>

          {creating && (
            <form onSubmit={handleCreate} className="mt-3 rounded-xl border border-line bg-sunken p-3 shadow-xs">
              <label className="sr-only" htmlFor={teamNameId}>
                Team name
              </label>
              <input
                id={teamNameId}
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="e.g. Design Team, Sprint 4"
                maxLength={60}
                autoFocus
                className="field text-xs py-2"
              />
              {createError && (
                <p role="alert" className="mt-1.5 text-xs font-medium text-bad">
                  {createError}
                </p>
              )}
              <div className="mt-2.5 flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setCreating(false)
                    setCreateError(null)
                  }}
                  className="btn btn-quiet px-2.5 py-1 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || !name.trim()}
                  className="btn btn-primary px-3 py-1 text-xs"
                >
                  {saving ? 'Creating…' : 'Create Team'}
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

      {!isStandaloneClient() && (
        <button
          type="button"
          onClick={() => setDownloadsOpen(true)}
          className="flex items-center justify-center gap-2 rounded-xl border border-line bg-sunken px-3 py-2 text-xs font-semibold text-ink transition-colors hover:border-accent/40 hover:bg-accent-soft/60 hover:text-accent-ink cursor-pointer"
        >
          <DownloadIcon size={14} className="text-accent" />
          <span>Download Apps (Win / Mac / Linux / APK)</span>
        </button>
      )}
      <DownloadAppsModal open={downloadsOpen} onClose={() => setDownloadsOpen(false)} />

      {/* User Status Bar */}
      <div className="space-y-2 border-t border-line pt-4">
        <div className="flex items-center gap-3">
          <div className="relative">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 flex-none items-center justify-center rounded-xl bg-accent-soft text-xs font-bold text-accent-ink"
            >
              {initial(email)}
            </span>
            <span
              aria-hidden="true"
              className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-surface bg-good"
            />
          </div>
          <div className="min-w-0 flex-1">
            <p className="eyebrow text-[10px]">Signed in as</p>
            <p className="truncate text-xs font-medium text-ink" title={email}>
              {email}
            </p>
          </div>
        </div>
        {onOpenSecurity && (
          <button
            type="button"
            onClick={() => {
              onOpenSecurity()
              onNavigate?.()
            }}
            className="w-full rounded-lg border border-line bg-sunken px-2.5 py-1.5 text-left text-[11px] font-semibold text-soft transition-colors hover:border-accent/40 hover:text-ink cursor-pointer"
          >
            Security, Recovery Key &amp; Email Reset
          </button>
        )}
      </div>
    </div>
  )
}
