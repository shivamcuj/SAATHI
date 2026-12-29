import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type {
  AssigneeOption,
  Filter,
  Priority,
  RecurrenceCadence,
  ShiftReason,
  SortBy,
  Task,
  Team,
  TeamActivityEntry,
  ReassignControl,
  TeamTask,
} from '../types'
import { useTeamBoard } from '../hooks/useTeamBoard'
import { getTeamActivity } from '../lib/api'
import { canEditTeamTask, canTrackTeamTask, formatAssigneeNames, memberLabel } from '../lib/team'
import {
  calculateSubtaskProgress,
  countTasks,
  filterTasks,
  formatDateTime,
  getAllTags,
  getTaskStreak,
  normalizeDeadline,
  sortTasks,
} from '../lib/tasks'
import { AddTaskForm } from './AddTaskForm'
import { BulkActionBar } from './BulkActionBar'
import { KpiSummary } from './KpiSummary'
import { Toolbar } from './Toolbar'
import { TaskDetailDrawer } from './TaskDetailDrawer'
import { TaskList } from './TaskList'
import { StatusBar } from './StatusBar'
import { UndoToast } from './UndoToast'
import {
  AlertCircleIcon,
  ChevronDownIcon,
  ClockIcon,
  RefreshCwIcon,
  StarIcon,
  UsersIcon,
  XIcon,
} from './icons'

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

function initial(label: string): string {
  return label.trim().charAt(0).toUpperCase() || '?'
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
  const [selectedTag, setSelectedTag] = useState<string | null>(null)
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null)
  const [assigneeFilter, setAssigneeFilter] = useState('all')
  const [selectionMode, setSelectionMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null)
  const [undoTeamDelete, setUndoTeamDelete] = useState<{
    message: string
    deletedTasks: TeamTask[]
  } | null>(null)
  const undoTimer = useRef<number | null>(null)
  const [activity, setActivity] = useState<TeamActivityEntry[]>([])
  const [activityOpen, setActivityOpen] = useState(false)

  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteMessage, setInviteMessage] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [teamName, setTeamName] = useState(team.name)
  const [renameError, setRenameError] = useState<string | null>(null)
  const renameRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (renaming) renameRef.current?.focus()
  }, [renaming])

  useEffect(() => {
    return () => {
      if (undoTimer.current !== null) window.clearTimeout(undoTimer.current)
    }
  }, [])

  useEffect(() => {
    let active = true
    void getTeamActivity(team.id)
      .then((list) => {
        if (active) setActivity(list)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [team.id, board.lastSyncedAt])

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
        : board.tasks.filter((task) => {
            const teamTask = task as TeamTask
            const ids = teamTask.assigneeIds && teamTask.assigneeIds.length > 0
              ? teamTask.assigneeIds
              : [teamTask.assigneeId]
            return ids.includes('all') || ids.includes(assigneeFilter)
          }),
    [board.tasks, assigneeFilter],
  )

  const availableTags = useMemo(() => getAllTags(scopedTasks), [scopedTasks])
  const availableCategories = useMemo(
    () => Array.from(new Set(scopedTasks.map((t) => t.category).filter(Boolean) as string[])),
    [scopedTasks],
  )

  const visibleTasks = useMemo(() => {
    let filtered = filterTasks(scopedTasks, filter, query, new Date(), selectedTag)
    if (selectedCategory) {
      filtered = filtered.filter((t) => t.category === selectedCategory)
    }
    return sortTasks(filtered, sortBy)
  }, [scopedTasks, filter, query, sortBy, selectedTag, selectedCategory])
  const counts = useMemo(() => countTasks(scopedTasks), [scopedTasks])

  function toggleSelectTask(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    )
  }

  function handleToggleSelectionMode() {
    setSelectionMode((prev) => {
      if (prev) setSelectedIds([])
      return !prev
    })
  }

  function showTeamUndo(message: string, deletedTasks: TeamTask[]) {
    if (undoTimer.current !== null) window.clearTimeout(undoTimer.current)
    setUndoTeamDelete({ message, deletedTasks })
    undoTimer.current = window.setTimeout(() => {
      setUndoTeamDelete(null)
      undoTimer.current = null
    }, 6000)
  }

  async function handleTeamUndo() {
    if (!undoTeamDelete) return
    if (undoTimer.current !== null) {
      window.clearTimeout(undoTimer.current)
      undoTimer.current = null
    }
    const toRestore = undoTeamDelete.deletedTasks
    setUndoTeamDelete(null)
    for (const item of toRestore) {
      await board.addTask({
        text: item.text,
        priority: item.priority,
        dueDate: item.dueDate,
        dueTime: item.dueTime,
        assigneeId: item.assigneeId || userId,
        assigneeIds: item.assigneeIds,
        subtasks: item.subtasks,
        tags: item.tags,
        category: item.category,
        repeatedTask: item.repeatedTask,
      })
    }
  }

  function handleDeleteWithUndo(id: string) {
    const target = board.tasks.find((t) => t.id === id)
    if (!target) return
    setSelectedIds((prev) => prev.filter((item) => item !== id))
    void board.deleteTask(id)
    showTeamUndo(`Deleted "${target.text}"`, [target])
  }

  function handleBulkComplete() {
    for (const id of selectedIds) {
      board.updateTask(id, { progress: 100 })
    }
    setSelectedIds([])
    setSelectionMode(false)
  }

  function handleBulkPriority(priority: Priority) {
    for (const id of selectedIds) {
      board.updateTask(id, { priority })
    }
    setSelectedIds([])
    setSelectionMode(false)
  }

  function handleBulkDelete() {
    if (selectedIds.length === 0) return
    const selectedSet = new Set(selectedIds)
    const deleted = board.tasks.filter((t) => selectedSet.has(t.id))
    for (const id of selectedIds) {
      void board.deleteTask(id)
    }
    setSelectedIds([])
    setSelectionMode(false)
    showTeamUndo(`Deleted ${deleted.length} team ${deleted.length === 1 ? 'task' : 'tasks'}`, deleted)
  }

  async function handleAdd(
    text: string,
    priority: Priority,
    dueDate: string | null,
    dueTime: string | null,
    assigneeId?: string,
    tags?: string[],
    category?: string,
    repeatedTask?: RecurrenceCadence,
    assigneeIds?: string[],
  ): Promise<boolean> {
    const finalAssigneeIds =
      assigneeIds && assigneeIds.length > 0
        ? assigneeIds
        : assigneeId
          ? [assigneeId]
          : [userId]
    return board.addTask({
      text,
      priority,
      dueDate,
      dueTime,
      assigneeId: finalAssigneeIds[0],
      assigneeIds: finalAssigneeIds,
      tags,
      category,
      repeatedTask,
    })
  }

  function handleShiftDeadline(id: string, newDueDate: string, reason: ShiftReason) {
    const task = board.tasks.find((entry) => entry.id === id)
    const originalDue = task?.originalDueDate ?? task?.dueDate
    const prevCount = task?.shiftCount ?? 0
    board.updateTask(id, {
      dueDate: newDueDate,
      deadline: newDueDate,
      dateShifted: newDueDate,
      originalDueDate: originalDue,
      shiftCount: prevCount + 1,
      shiftReason: reason,
    })
  }

  function handleDeadline(id: string, dueDate: string | null, dueTime: string | null) {
    const deadline = normalizeDeadline(dueDate, dueTime)
    board.updateTask(id, {
      dueDate: deadline.dueDate,
      dueTime: deadline.dueTime,
      dueAt: deadline.dueAt,
      dueTimeZone: deadline.dueTimeZone,
    })
  }

  function handleToggle(task: Task) {
    board.updateTask(task.id, { progress: task.done ? 0 : 100 })
  }

  const isReadOnly = (task: Task) => !canEditTeamTask(team, task as TeamTask, userId)
  const canTrack = (task: Task) => canTrackTeamTask(team, task as TeamTask, userId)

  const renderMeta = (task: Task) => {
    const teamTask = task as TeamTask
    const assigneeText = formatAssigneeNames(teamTask, team, userId)
    const createdByLabel =
      teamTask.createdBy === userId ? 'you' : labelFor(teamTask.createdBy)
    const isSelfCreatedAndAssigned =
      teamTask.createdBy === userId &&
      teamTask.assigneeIds?.length === 1 &&
      teamTask.assigneeIds[0] === userId
    const by =
      teamTask.createdBy && !isSelfCreatedAndAssigned
        ? ` · by ${createdByLabel}`
        : ''
    return (
      <span className="flex items-center gap-1.5 flex-wrap">
        <span className="h-1.5 w-1.5 rounded-full bg-accent" />
        <span className="font-semibold text-accent-ink">{assigneeText}</span>
        {by && <span className="text-faint text-[11px]">{by}</span>}
      </span>
    )
  }

  const reassignFor = (task: Task): ReassignControl => {
    const teamTask = task as TeamTask
    return {
      options: assignees,
      value: teamTask.assigneeId,
      values: teamTask.assigneeIds,
      onChange: (personId) =>
        board.updateTask(task.id, {
          assigneeId: personId,
          assigneeIds: [personId],
        }),
      onMultiChange: (personIds) =>
        board.updateTask(task.id, {
          assigneeIds: personIds,
          assigneeId: personIds[0] || userId,
        }),
    }
  }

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

  async function handleRename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = teamName.trim()
    if (!name || busy) return
    setBusy(true)
    setRenameError(null)
    setActionError(null)
    try {
      await onRename(team.id, name)
      setRenaming(false)
    } catch (error) {
      setRenameError(describe(error))
    } finally {
      setBusy(false)
    }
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
      {/* Team Roster & Settings Details Drawer */}
      <details open className="border-b border-line bg-sunken/40">
        <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3.5 text-[13px] font-semibold text-ink sm:px-5 [&::-webkit-details-marker]:hidden">
          <div className="flex items-center gap-2">
            <UsersIcon size={16} className="text-accent" />
            <span>Members &amp; Settings ({team.members.length})</span>
            {isHost && team.pendingInvites.length > 0 && (
              <span className="chip ml-1 bg-amber-500/10 font-medium text-amber-600 dark:text-amber-400">
                {team.pendingInvites.length} pending
              </span>
            )}
          </div>
          <ChevronDownIcon size={14} className="text-faint transition-transform duration-200" />
        </summary>

        <div className="space-y-4 px-4 pb-4 text-xs sm:px-5">
          {/* Member Invitation (Host Only) */}
          {isHost ? (
            <div className="rounded-xl border border-line bg-surface p-3 shadow-2xs">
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
                  placeholder="Invite teammate by email (e.g. colleague@company.com)"
                  maxLength={200}
                  className="field min-w-0 flex-1 py-1.5 text-xs"
                />
                <button
                  type="submit"
                  disabled={busy || !inviteEmail.trim()}
                  className="btn btn-primary px-3 py-1.5 text-xs"
                >
                  Invite person
                </button>
              </form>
              <p className="mt-1.5 text-[11px] text-faint">
                Teammates automatically join when they sign in or register with their email.
              </p>
            </div>
          ) : (
            <p className="text-[11px] leading-relaxed text-soft">
              All team members can track progress. Only the task assignee or host can rename or delete them.
            </p>
          )}

          {inviteMessage && (
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-good">
              <span className="h-1.5 w-1.5 rounded-full bg-good" />
              <span>{inviteMessage}</span>
            </div>
          )}

          {/* Members Avatars List */}
          <div>
            <p className="eyebrow mb-2 text-[10px]">Active Members</p>
            <ul className="flex flex-wrap gap-2">
              {team.members.map((member) => (
                <li
                  key={member.id}
                  className="chip gap-2 bg-surface py-1 pl-1.5 pr-3 text-soft shadow-2xs border border-line"
                  title={member.email}
                >
                  <span
                    aria-hidden="true"
                    className="flex h-5 w-5 items-center justify-center rounded-full bg-accent-soft text-[10px] font-bold text-accent-ink"
                  >
                    {initial(memberLabel(member.email))}
                  </span>
                  <span className="font-semibold text-ink">{memberLabel(member.email)}</span>
                  {member.id === userId && <span className="text-[10px] text-accent font-medium">(you)</span>}
                  {member.role === 'owner' && (
                    <span title="Team Host" className="text-amber-500">
                      <StarIcon size={12} />
                    </span>
                  )}
                  {isHost && member.role !== 'owner' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        if (
                          !window.confirm(
                            `Remove ${member.email}? Their tasks will remain on the board.`,
                          )
                        ) {
                          return
                        }
                        void runAction(() => onRemoveMember(team.id, member.id))
                      }}
                      aria-label={`Remove ${member.email}`}
                      title="Remove from team"
                      className="icon-btn icon-btn-danger ml-0.5 h-4 w-4 rounded-md text-[10px]"
                    >
                      <XIcon size={10} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>

          {/* Pending Invites */}
          {isHost && team.pendingInvites.length > 0 && (
            <div>
              <p className="eyebrow mb-1.5 text-[10px]">Awaiting Sign-in</p>
              <ul className="flex flex-wrap gap-1.5">
                {team.pendingInvites.map((invite) => (
                  <li key={invite.id} className="chip chip-outline text-faint">
                    <span>{invite.email}</span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void runAction(() => onCancelInvite(team.id, invite.id))}
                      aria-label={`Cancel invite for ${invite.email}`}
                      title="Cancel invite"
                      className="icon-btn icon-btn-danger h-4 w-4 rounded text-[10px]"
                    >
                      <XIcon size={10} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Team Actions (Rename / Delete / Leave) */}
          {isHost ? (
            <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
              {renaming ? (
                <form onSubmit={handleRename} className="flex flex-wrap gap-2">
                  <label className="sr-only" htmlFor={`rename-${team.id}`}>
                    Team name
                  </label>
                  <input
                    ref={renameRef}
                    id={`rename-${team.id}`}
                    type="text"
                    value={teamName}
                    onChange={(event) => setTeamName(event.target.value)}
                    maxLength={60}
                    className="field w-44 py-1 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={busy || !teamName.trim()}
                    className="btn btn-primary px-3 py-1 text-xs"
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
                    className="btn btn-quiet px-3 py-1 text-xs"
                  >
                    Cancel
                  </button>
                  {renameError && (
                    <p role="alert" className="w-full font-medium text-bad">
                      {renameError}
                    </p>
                  )}
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setTeamName(team.name)
                    setRenaming(true)
                  }}
                  className="btn btn-quiet px-3 py-1.5 text-xs"
                >
                  Rename team
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={handleDelete}
                className="btn btn-danger ml-auto px-3 py-1.5 text-xs font-semibold"
              >
                Delete team
              </button>
            </div>
          ) : (
            <div className="border-t border-line pt-3">
              <button
                type="button"
                disabled={busy}
                onClick={handleLeave}
                className="btn btn-danger px-3 py-1.5 text-xs font-semibold"
              >
                Leave team
              </button>
            </div>
          )}

          {actionError && (
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-bad">
              <AlertCircleIcon size={12} />
              <span>{actionError}</span>
            </div>
          )}
        </div>
      </details>

      {/* Main Board Area */}
      {board.loadError ? (
        <main className="px-6 py-14 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-bad-soft text-bad">
            <AlertCircleIcon size={24} />
          </div>
          <h2 className="text-base font-bold text-ink">Could not load the team board</h2>
          <p className="mt-1 text-xs text-soft">{board.loadError}</p>
          <button
            type="button"
            onClick={() => void board.reload()}
            className="btn btn-primary mt-4 text-xs"
          >
            Try again
          </button>
        </main>
      ) : board.loading ? (
        <main className="px-6 py-16 text-center text-xs text-soft">
          <div className="flex items-center justify-center gap-2">
            <span className="h-2 w-2 animate-ping rounded-full bg-accent" />
            <span>Loading the shared board…</span>
          </div>
        </main>
      ) : (
        <main className="overflow-hidden">
          {board.tasks.length > 0 && (
            <div className="border-b border-line bg-sunken/10 px-4 pt-4 sm:px-5">
              <KpiSummary tasks={scopedTasks} />
            </div>
          )}

          {board.error && (
            <div className="flex items-center justify-between gap-3 border-b border-bad/30 bg-bad-soft px-4 py-2.5 text-xs font-medium text-bad">
              <div className="flex items-center gap-1.5">
                <AlertCircleIcon size={14} />
                <span>{board.error}</span>
              </div>
              <button
                type="button"
                onClick={board.dismissError}
                className="font-bold underline underline-offset-2"
              >
                Dismiss
              </button>
            </div>
          )}

          <AddTaskForm
            onAdd={handleAdd}
            assignees={assignees}
            defaultAssigneeId={userId}
            existingTasks={board.tasks}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-sunken/20 px-4 py-2.5 sm:px-5">
            <label className="flex items-center gap-2 text-xs text-soft">
              <span className="text-[11px] font-semibold text-faint">Filter assignee:</span>
              <select
                value={assigneeFilter}
                onChange={(event) => setAssigneeFilter(event.target.value)}
                aria-label="Filter by assignee"
                className="field w-auto cursor-pointer py-1 text-xs font-medium"
              >
                <option value="all">Everyone</option>
                {team.members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.id === userId ? `${memberLabel(member.email)} (you)` : memberLabel(member.email)}
                  </option>
                ))}
              </select>
            </label>
            <span className="text-[11px] text-faint hidden sm:inline">
              Shared permissions active
            </span>
          </div>

          <Toolbar
            filter={filter}
            onFilterChange={setFilter}
            query={query}
            onQueryChange={setQuery}
            sortBy={sortBy}
            onSortChange={setSortBy}
            counts={counts}
            availableTags={availableTags}
            selectedTag={selectedTag}
            onTagSelect={setSelectedTag}
            availableCategories={availableCategories}
            selectedCategory={selectedCategory}
            onCategorySelect={setSelectedCategory}
            selectionMode={selectionMode}
            onToggleSelectionMode={board.tasks.length > 0 ? handleToggleSelectionMode : undefined}
          />

          {selectionMode && (
            <BulkActionBar
              visibleCount={visibleTasks.length}
              selectedCount={selectedIds.length}
              onSelectAll={() => setSelectedIds(visibleTasks.map((t) => t.id))}
              onClearSelection={() => setSelectedIds([])}
              onBulkComplete={handleBulkComplete}
              onBulkPriority={handleBulkPriority}
              onBulkDelete={handleBulkDelete}
            />
          )}

          <TaskList
            tasks={visibleTasks}
            filter={filter}
            query={query}
            hasAnyTask={board.tasks.length > 0}
            issueFor={(task: Task) => board.issues[task.id] ?? null}
            emptyReason={
              assigneeFilter !== 'all' && visibleTasks.length === 0
                ? 'assignee'
                : selectedTag || selectedCategory
                  ? 'filter'
                  : undefined
            }
            onToggle={(id) => {
              const task = board.tasks.find((entry) => entry.id === id)
              if (task) handleToggle(task)
            }}
            onDelete={handleDeleteWithUndo}
            onEdit={(id, text) => board.updateTask(id, { text })}
            onOpenDetails={(id) => setDetailTaskId((prev) => (prev === id ? null : id))}
            activeDetailId={detailTaskId}
            streakFor={(task) => getTaskStreak(board.tasks, task)}
            selectionMode={selectionMode}
            selectedIds={selectedIds}
            onSelectToggle={toggleSelectTask}
            onTagClick={(tag) => setSelectedTag((prev) => (prev === tag ? null : tag))}
            onCategoryClick={(category) =>
              setSelectedCategory((prev) => (prev === category ? null : category))
            }
            renderMeta={renderMeta}
            isReadOnly={isReadOnly}
            canTrackFor={canTrack}
          />

          <StatusBar total={scopedTasks.length} done={counts.completed} />
        </main>
      )}

      {/* Recent Team Activity Audit Feed */}
      {activity.length > 0 && (
        <section className="border-t border-line bg-sunken/20 px-4 py-3 sm:px-5">
          <button
            type="button"
            onClick={() => setActivityOpen((prev) => !prev)}
            aria-expanded={activityOpen}
            className="flex w-full items-center justify-between text-left text-xs font-semibold text-soft hover:text-ink cursor-pointer"
          >
            <span className="flex items-center gap-1.5">
              <ClockIcon size={13} className="text-accent" />
              <span>Recent Team Activity</span>
              <span className="chip bg-surface text-[10px] font-bold text-faint px-1.5 py-0">
                {activity.length}
              </span>
            </span>
            <ChevronDownIcon
              size={14}
              className={`transition-transform duration-200 ${activityOpen ? 'rotate-180' : ''}`}
            />
          </button>

          {activityOpen && (
            <ul className="mt-2.5 max-h-52 space-y-1.5 overflow-y-auto scroll-thin pr-1">
              {activity.slice(0, 20).map((entry) => (
                <li
                  key={entry.id}
                  className="flex items-baseline justify-between gap-2 rounded-xl border border-line/70 bg-surface px-3 py-2 text-[11px]"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-semibold text-ink">
                      {entry.userId === userId ? 'You' : memberLabel(entry.userEmail)}
                    </span>{' '}
                    <span className="text-soft">{entry.action}</span>
                    {entry.taskText && (
                      <span className="font-medium text-ink"> "{entry.taskText}"</span>
                    )}
                    {entry.detail && (
                      <span className="text-accent-ink font-medium"> ({entry.detail})</span>
                    )}
                  </div>
                  <span className="flex-none text-[10px] text-faint tabular-nums">
                    {formatDateTime(entry.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {(() => {
        const activeDetailTask = detailTaskId
          ? board.tasks.find((t) => t.id === detailTaskId) ?? null
          : null
        if (!activeDetailTask) return null
        return (
          <TaskDetailDrawer
            task={activeDetailTask}
            onClose={() => setDetailTaskId(null)}
            onToggle={(id) => {
              const task = board.tasks.find((entry) => entry.id === id)
              if (task) handleToggle(task)
            }}
            onDelete={handleDeleteWithUndo}
            onEdit={(id, text) => board.updateTask(id, { text })}
            onProgress={(id, value) => board.updateTask(id, { progress: value })}
            onNotes={(id, notes) => board.updateTask(id, { notes })}
            onDeadline={handleDeadline}
            onShiftDeadline={handleShiftDeadline}
            onSubtasks={(id, subtasks) => {
              const { progress, done } = calculateSubtaskProgress(subtasks)
              board.updateTask(id, { subtasks, progress, done })
            }}
            onTags={(id, tags) => board.updateTask(id, { tags })}
            onRecurrence={(id, repeatedTask) => board.updateTask(id, { repeatedTask })}
            onPriority={(id, priority) => board.updateTask(id, { priority })}
            onCategory={(id, category) => board.updateTask(id, { category })}
            streakCount={getTaskStreak(board.tasks, activeDetailTask)}
            readOnly={isReadOnly(activeDetailTask)}
            canTrack={canTrack(activeDetailTask)}
            meta={renderMeta(activeDetailTask)}
            reassign={reassignFor(activeDetailTask)}
            issue={board.issues[activeDetailTask.id] ?? null}
          />
        )
      })()}

      {undoTeamDelete && (
        <UndoToast
          message={undoTeamDelete.message}
          onUndo={() => void handleTeamUndo()}
          onDismiss={() => setUndoTeamDelete(null)}
        />
      )}

      {/* Sync Status Footer */}
      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-t border-line bg-sunken/10 px-4 py-3 text-center text-xs text-faint">
        <span className="flex items-center gap-1.5">
          <UsersIcon size={12} className="text-soft" />
          <span>
            Shared with {team.members.length} {team.members.length === 1 ? 'person' : 'people'}
          </span>
          <span className="text-line-strong">·</span>
          <span>{board.lastSyncedAt ? `Synced ${formatDateTime(board.lastSyncedAt)}` : 'Live sync'}</span>
        </span>
        <button
          type="button"
          onClick={() => void board.refresh()}
          className="flex items-center gap-1 font-semibold text-accent underline-offset-2 hover:underline cursor-pointer"
        >
          <RefreshCwIcon size={11} />
          <span>Refresh</span>
        </button>
      </div>
    </>
  )
}
