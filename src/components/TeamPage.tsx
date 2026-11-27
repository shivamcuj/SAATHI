import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import type {
  AssigneeOption,
  Filter,
  Priority,
  SortBy,
  Task,
  Team,
  ReassignControl,
  TeamTask,
} from '../types'
import { useTeamBoard } from '../hooks/useTeamBoard'
import { canEditTeamTask, canTrackTeamTask, memberLabel } from '../lib/team'
import { countTasks, filterTasks, sortTasks } from '../lib/tasks'
import { AddTaskForm } from './AddTaskForm'
import { Toolbar } from './Toolbar'
import { TaskList } from './TaskList'
import { StatusBar } from './StatusBar'

interface TeamPageProps {
  team: Team
  userId: string
  onRename: (teamId: string, name: string) => Promise<Team>
  onDelete: (teamId: string) => Promise<void>
  onAddMember: (teamId: string, email: string) => Promise<{
    team: Team
    status: 'member' | 'invited'
  }>
  onRemoveMember: (teamId: string, userId: string) => Promise<Team>
  onCancelInvite: (teamId: string, inviteId: string) => Promise<Team>
  onLeave: (teamId: string) => Promise<void>
  onTeamGone: (teamId: string) => void
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : 'Unexpected error'
}

/** One shared board per team, visible to every member. */
export function TeamPage({
  team,
  userId,
  onRename,
  onDelete,
  onAddMember,
  onRemoveMember,
  onCancelInvite,
  onLeave,
  onTeamGone,
}: TeamPageProps) {
  const board = useTeamBoard(team.id)
  const [filter, setFilter] = useState<Filter>('all')
  const [sortBy, setSortBy] = useState<SortBy>('created')
  const [query, setQuery] = useState('')
  const [assigneeFilter, setAssigneeFilter] = useState('all')

  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteMessage, setInviteMessage] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [teamName, setTeamName] = useState(team.name)
  const [renameError, setRenameError] = useState<string | null>(null)

  const isHost = team.role === 'owner'

  const assignees: AssigneeOption[] = useMemo(
    () =>
      team.members.map((member) => ({
        id: member.id,
        label: member.id === userId ? `${memberLabel(member.email)} (you)` : memberLabel(member.email),
      })),
    [team.members, userId],
  )

  function emailFor(personId: string): string | null {
    return team.members.find((member) => member.id === personId)?.email ?? null
  }

  function labelFor(personId: string): string {
    const email = emailFor(personId)
    return email ? memberLabel(email) : 'a former member'
  }

  const scopedTasks = useMemo(
    () =>
      assigneeFilter === 'all'
        ? board.tasks
        : board.tasks.filter((task) => task.assigneeId === assigneeFilter),
    [board.tasks, assigneeFilter],
  )

  const visibleTasks = useMemo(
    () => sortTasks(filterTasks(scopedTasks, filter, query), sortBy),
    [scopedTasks, filter, query, sortBy],
  )
  const counts = useMemo(() => countTasks(scopedTasks), [scopedTasks])

  async function handleAdd(
    text: string,
    priority: Priority,
    dueDate: string | null,
    dueTime: string | null,
    assigneeId?: string,
  ) {
    await board.addTask({
      text,
      priority,
      dueDate,
      dueTime,
      assigneeId: assigneeId ?? userId,
    })
  }

  function handleToggle(task: Task) {
    board.updateTask(task.id, { progress: task.done ? 0 : 100 })
  }

  const isReadOnly = (task: Task) => !canEditTeamTask(team, task as TeamTask, userId)
  const canTrack = (task: Task) => canTrackTeamTask(team, task as TeamTask, userId)

  const renderMeta = (task: Task) => {
    const teamTask = task as TeamTask
    const assignee = teamTask.assigneeId === userId ? 'you' : labelFor(teamTask.assigneeId)
    const by = teamTask.createdBy === teamTask.assigneeId ? '' : ` · by ${labelFor(teamTask.createdBy)}`
    return (
      <span>
        👤 {assignee}
        {by}
      </span>
    )
  }

  const reassignFor = isHost
    ? (task: Task): ReassignControl => ({
        options: assignees,
        value: (task as TeamTask).assigneeId,
        onChange: (personId) => board.updateTask(task.id, { assigneeId: personId }),
      })
    : undefined

  async function runAction(action: () => Promise<unknown>, successMessage?: string) {
    setBusy(true)
    setActionError(null)
    try {
      await action()
      if (successMessage) setInviteMessage(successMessage)
    } catch (error) {
      setActionError(describe(error))
    } finally {
      setBusy(false)
    }
  }

  function handleInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const email = inviteEmail.trim()
    if (!email || busy) return
    void runAction(async () => {
      const result = await onAddMember(team.id, email)
      setInviteEmail('')
      setInviteMessage(
        result.status === 'invited'
          ? `${email} will join automatically when they sign in.`
          : `${email} joined the team.`,
      )
    })
  }

  function handleRename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = teamName.trim()
    if (!name || busy) return
    void runAction(async () => {
      await onRename(team.id, name)
      setRenaming(false)
      setRenameError(null)
    })
  }

  function handleDelete() {
    if (!window.confirm('Delete this team and all of its tasks? This cannot be undone.')) return
    void runAction(async () => {
      await onDelete(team.id)
      onTeamGone(team.id)
    })
  }

  function handleLeave() {
    if (!window.confirm('Leave this team? Tasks assigned to you go back to the host.')) return
    void runAction(async () => {
      await onLeave(team.id)
      onTeamGone(team.id)
    })
  }

  return (
    <>
      <details open className="border-b border-slate-200 dark:border-slate-800">
        <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-slate-700 dark:text-slate-200">
          Members ({team.members.length})
          {isHost && team.pendingInvites.length > 0 && (
            <span className="ml-1 text-xs font-normal text-slate-400">
              · {team.pendingInvites.length} invited
            </span>
          )}
        </summary>

        <div className="space-y-4 px-4 pb-4 text-xs">
          {isHost ? (
            <>
              <form onSubmit={handleInvite} className="flex flex-wrap gap-2">
                <label className="sr-only" htmlFor={`invite-${team.id}`}>
                  Invite by email
                </label>
                <input
                  id={`invite-${team.id}`}
                  type="email"
                  value={inviteEmail}
                  onChange={(event) => {
                    setInviteEmail(event.target.value)
                    setInviteMessage(null)
                  }}
                  placeholder="teammate@example.com"
                  maxLength={200}
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={busy || !inviteEmail.trim()}
                  className="rounded-lg bg-indigo-600 px-3 py-2 font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-60"
                >
                  Add person
                </button>
              </form>
              <p className="-mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                They join automatically when they sign in or register with that email.
              </p>
            </>
          ) : (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Everyone in this team can see these tasks. Only the assignee and the host can change
              them.
            </p>
          )}

          {inviteMessage && (
            <p className="text-[11px] text-emerald-600 dark:text-emerald-400">{inviteMessage}</p>
          )}

          <ul className="flex flex-wrap gap-1.5">
            {team.members.map((member) => (
              <li
                key={member.id}
                className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                title={member.email}
              >
                <span>{memberLabel(member.email)}</span>
                {member.id === userId && <span className="opacity-60">(you)</span>}
                {member.role === 'owner' && <span title="Host">👑</span>}
                {isHost && member.role !== 'owner' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (
                        !window.confirm(
                          `Remove ${member.email}? Their tasks will stay on the board.`,
                        )
                      ) {
                        return
                      }
                      void runAction(() => onRemoveMember(team.id, member.id))
                    }}
                    aria-label={`Remove ${member.email}`}
                    title="Remove from team"
                    className="ml-0.5 rounded px-1 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:hover:bg-red-500/10 dark:hover:text-red-400"
                  >
                    ✕
                  </button>
                )}
              </li>
            ))}
          </ul>

          {isHost && team.pendingInvites.length > 0 && (
            <div>
              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Waiting to join
              </p>
              <ul className="flex flex-wrap gap-1.5">
                {team.pendingInvites.map((invite) => (
                  <li
                    key={invite.id}
                    className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-slate-300 px-2.5 py-1 text-[11px] text-slate-500 dark:border-slate-600 dark:text-slate-400"
                  >
                    {invite.email}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void runAction(() => onCancelInvite(team.id, invite.id))}
                      aria-label={`Cancel invite for ${invite.email}`}
                      title="Cancel invite"
                      className="rounded px-1 hover:text-red-600 disabled:opacity-50 dark:hover:text-red-400"
                    >
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {isHost ? (
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3 dark:border-slate-700">
              {renaming ? (
                <form onSubmit={handleRename} className="flex flex-wrap gap-2">
                  <label className="sr-only" htmlFor={`rename-${team.id}`}>
                    Team name
                  </label>
                  <input
                    id={`rename-${team.id}`}
                    type="text"
                    value={teamName}
                    onChange={(event) => setTeamName(event.target.value)}
                    maxLength={60}
                    autoFocus
                    className="w-40 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
                  />
                  <button
                    type="submit"
                    disabled={busy || !teamName.trim()}
                    className="rounded-lg bg-indigo-600 px-2.5 py-1.5 font-semibold text-white disabled:opacity-60"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRenaming(false)
                      setRenameError(null)
                      setTeamName(team.name)
                    }}
                    className="rounded-lg px-2 py-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                  {renameError && <p className="w-full text-red-600">{renameError}</p>}
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setTeamName(team.name)
                    setRenaming(true)
                  }}
                  className="rounded-lg px-2 py-1 font-medium text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                >
                  Rename team
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={handleDelete}
                className="ml-auto rounded-lg px-2 py-1 font-medium text-red-600 hover:bg-red-50 disabled:opacity-60 dark:text-red-400 dark:hover:bg-red-500/10"
              >
                Delete team
              </button>
            </div>
          ) : (
            <div className="border-t border-slate-200 pt-3 dark:border-slate-700">
              <button
                type="button"
                disabled={busy}
                onClick={handleLeave}
                className="rounded-lg px-2 py-1 font-medium text-red-600 hover:bg-red-50 disabled:opacity-60 dark:text-red-400 dark:hover:bg-red-500/10"
              >
                Leave team
              </button>
            </div>
          )}

          {actionError && (
            <p className="text-[11px] text-red-600 dark:text-red-400">{actionError}</p>
          )}
        </div>
      </details>

      {board.loadError ? (
        <main className="px-6 py-12 text-center">
          <h2 className="text-lg font-semibold">Could not load the team board</h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{board.loadError}</p>
          <button
            type="button"
            onClick={() => void board.reload()}
            className="mt-4 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            Try again
          </button>
        </main>
      ) : board.loading ? (
        <main className="px-6 py-16 text-center text-sm text-slate-500 dark:text-slate-400">
          Loading the shared board…
        </main>
      ) : (
        <main className="overflow-hidden">
          {board.error && (
            <div className="flex items-center justify-between gap-3 border-b border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
              <span>{board.error}</span>
              <button
                type="button"
                onClick={board.dismissError}
                className="font-semibold underline underline-offset-2"
              >
                Dismiss
              </button>
            </div>
          )}

          <AddTaskForm
            onAdd={handleAdd}
            assignees={isHost ? assignees : undefined}
            defaultAssigneeId={userId}
          />

          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-2 dark:border-slate-800">
            <label className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <span className="text-[11px] font-medium">Assigned to</span>
              <select
                value={assigneeFilter}
                onChange={(event) => setAssigneeFilter(event.target.value)}
                aria-label="Filter by assignee"
                className="cursor-pointer rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-700 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="all">Everyone</option>
                {team.members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.id === userId ? `${memberLabel(member.email)} (you)` : memberLabel(member.email)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <Toolbar
            filter={filter}
            onFilterChange={setFilter}
            query={query}
            onQueryChange={setQuery}
            sortBy={sortBy}
            onSortChange={setSortBy}
            counts={counts}
          />

          <TaskList
            tasks={visibleTasks}
            filter={filter}
            query={query}
            hasAnyTask={board.tasks.length > 0}
            onToggle={(id) => {
              const task = board.tasks.find((entry) => entry.id === id)
              if (task) handleToggle(task)
            }}
            onDelete={(id) => void board.deleteTask(id)}
            onEdit={(id, text) => board.updateTask(id, { text })}
            onProgress={(id, value) => board.updateTask(id, { progress: value })}
            onNotes={(id, notes) => board.updateTask(id, { notes })}
            renderMeta={renderMeta}
            isReadOnly={isReadOnly}
            canTrackFor={canTrack}
            reassignFor={reassignFor}
          />

          <StatusBar total={scopedTasks.length} done={counts.completed} />
        </main>
      )}

      <p className="mt-4 text-center text-xs text-slate-400 dark:text-slate-600">
        Shared with {team.members.length} {team.members.length === 1 ? 'person' : 'people'} ·
        updates automatically
      </p>
    </>
  )
}
