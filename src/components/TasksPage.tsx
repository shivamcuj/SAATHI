import { useEffect, useMemo, useRef, useState } from 'react'
import type { Filter, Priority, RecurrenceCadence, ShiftReason, SortBy, Task } from '../types'
import { useNow } from '../context/NowContext'
import { useAssignedTasks } from '../hooks/useAssignedTasks'
import { useTaskStore } from '../hooks/useTaskStore'
import { syncTaskNotifications } from '../lib/notifications'
import {
  calculateSubtaskProgress,
  clearCompleted,
  countTasks,
  createTask,
  dateKey,
  deleteTask,
  filterTasks,
  getAllTags,
  getTaskStreak,
  rolloverRecurringTasks,
  setTaskCategory,
  setTaskDeadline,
  setTaskNotes,
  setTaskPriority,
  setTaskProgress,
  setTaskRecurrence,
  setTaskTags,
  shiftTaskDeadline,
  sortTasks,
  toggleTask,
  updateTaskText,
} from '../lib/tasks'
import { AddTaskForm } from './AddTaskForm'
import { AssignedTasksPanel } from './AssignedTasksPanel'
import { BulkActionBar } from './BulkActionBar'
import { KpiSummary } from './KpiSummary'
import { Toolbar } from './Toolbar'
import { TaskDetailDrawer } from './TaskDetailDrawer'
import { TaskList } from './TaskList'
import { StatusBar } from './StatusBar'
import { UndoToast } from './UndoToast'
import { AlertCircleIcon, AlertTriangleIcon, CheckCircleIcon, SparklesIcon } from './icons'

interface TasksPageProps {
  /** Opens one of the assigned team boards through Workspace's flush guard. */
  onOpenTeam: (teamId: string) => void
}

/** The private board. Outer page layout and navigation live in Workspace. */
export function TasksPage({ onOpenTeam }: TasksPageProps) {
  const {
    tasks,
    setTasks,
    loading,
    loadError,
    reload,
    saveState,
    saveError,
    conflict,
    dismissConflict,
    acceptRemote,
    retrySave,
  } = useTaskStore()
  const assigned = useAssignedTasks()
  const [filter, setFilter] = useState<Filter>('all')
  const [sortBy, setSortBy] = useState<SortBy>('created')
  const [query, setQuery] = useState('')
  const [selectedTag, setSelectedTag] = useState<string | null>(null)
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null)
  const [selectionMode, setSelectionMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null)
  const [undoState, setUndoState] = useState<{ message: string; snapshot: Task[] } | null>(null)
  const undoTimer = useRef<number | null>(null)
  const now = useNow()
  const todayKey = dateKey(now)

  useEffect(() => {
    return () => {
      if (undoTimer.current !== null) window.clearTimeout(undoTimer.current)
    }
  }, [])

  function showUndo(message: string, snapshot: Task[]) {
    if (undoTimer.current !== null) window.clearTimeout(undoTimer.current)
    setUndoState({ message, snapshot })
    undoTimer.current = window.setTimeout(() => {
      setUndoState(null)
      undoTimer.current = null
    }, 6000)
  }

  function handleUndo() {
    if (!undoState) return
    if (undoTimer.current !== null) {
      window.clearTimeout(undoTimer.current)
      undoTimer.current = null
    }
    setTasks(undoState.snapshot)
    setUndoState(null)
  }

  // Roll over completed recurring tasks automatically if midnight passes while open.
  useEffect(() => {
    if (loading || loadError) return
    setTasks((current) => {
      const rolled = rolloverRecurringTasks(current, now)
      return rolled.changed ? rolled.tasks : current
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todayKey, loading, loadError])

  // Keep Android local notifications synced with active deadlines and Daily streak tasks.
  useEffect(() => {
    if (loading || loadError) return
    void syncTaskNotifications(tasks, now)

    function onNotifChanged() {
      void syncTaskNotifications(tasks, now)
    }
    window.addEventListener('saathi:notifications-changed', onNotifChanged)
    return () => window.removeEventListener('saathi:notifications-changed', onNotifChanged)
  }, [tasks, loading, loadError, now])

  const availableTags = useMemo(() => getAllTags(tasks), [tasks])
  const availableCategories = useMemo(
    () => Array.from(new Set(tasks.map((t) => t.category).filter(Boolean) as string[])),
    [tasks],
  )

  const visibleTasks = useMemo(() => {
    let filtered = filterTasks(tasks, filter, query, now, selectedTag)
    if (selectedCategory) {
      filtered = filtered.filter((t) => t.category === selectedCategory)
    }
    return sortTasks(filtered, sortBy)
  }, [tasks, filter, query, sortBy, now, selectedTag, selectedCategory])

  const counts = useMemo(() => countTasks(tasks, now), [tasks, now])
  const emptyReason = query.trim()
    ? 'query'
    : selectedTag || selectedCategory
      ? 'filter'
      : filter !== 'all'
        ? 'filter'
        : undefined

  async function handleAdd(
    text: string,
    priority: Priority,
    dueDate: string | null,
    dueTime: string | null,
    _assigneeId?: string,
    tags?: string[],
    category?: string,
    repeatedTask?: RecurrenceCadence,
  ): Promise<boolean> {
    const task = createTask(text, priority, dueDate, dueTime, tags, category, repeatedTask)
    if (!task) return false
    setTasks((current) => [...current, task])
    return true
  }

  function handleShiftDeadline(id: string, newDueDate: string, reason: ShiftReason) {
    setTasks((current) => shiftTaskDeadline(current, id, newDueDate, null, reason))
  }

  function handleImportTasks(imported: Task[]) {
    setTasks((current) => [...imported, ...current])
  }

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

  function handleDeleteWithUndo(id: string) {
    const target = tasks.find((t) => t.id === id)
    if (!target) return
    const snapshot = tasks
    setTasks((current) => deleteTask(current, id))
    setSelectedIds((prev) => prev.filter((item) => item !== id))
    showUndo(`Deleted "${target.text}"`, snapshot)
  }

  function handleClearCompletedWithUndo() {
    const completedCount = tasks.filter((t) => t.done).length
    if (completedCount === 0) return
    const snapshot = tasks
    setTasks((current) => clearCompleted(current))
    showUndo(
      `Cleared ${completedCount} completed ${completedCount === 1 ? 'task' : 'tasks'}`,
      snapshot,
    )
  }

  function handleBulkComplete() {
    const selectedSet = new Set(selectedIds)
    const today = dateKey(now)
    setTasks((current) =>
      current.map((t) =>
        selectedSet.has(t.id)
          ? {
              ...t,
              done: true,
              progress: 100,
              completedAt: t.completedAt ?? today,
              subtasks: t.subtasks?.map((s) => ({ ...s, done: true })),
            }
          : t,
      ),
    )
    setSelectedIds([])
    setSelectionMode(false)
  }

  function handleBulkPriority(priority: Priority) {
    const selectedSet = new Set(selectedIds)
    setTasks((current) =>
      current.map((t) => (selectedSet.has(t.id) ? { ...t, priority } : t)),
    )
    setSelectedIds([])
    setSelectionMode(false)
  }

  function handleBulkDelete() {
    if (selectedIds.length === 0) return
    const snapshot = tasks
    const selectedSet = new Set(selectedIds)
    const count = selectedIds.length
    setTasks((current) => current.filter((t) => !selectedSet.has(t.id)))
    setSelectedIds([])
    setSelectionMode(false)
    showUndo(`Deleted ${count} ${count === 1 ? 'task' : 'tasks'}`, snapshot)
  }

  if (loading) {
    return (
      <main className="panel px-6 py-20 text-center shadow-card">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent-ink">
          <SparklesIcon size={22} />
        </div>
        <p className="text-sm font-semibold text-ink">Loading your tasks…</p>
        <p className="mt-1 text-xs text-soft">Syncing with your encrypted workspace.</p>
      </main>
    )
  }

  if (loadError) {
    return (
      <main className="panel border-bad/30 p-8 text-center shadow-card">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-bad-soft text-bad">
          <AlertCircleIcon size={24} />
        </div>
        <h2 className="text-base font-bold text-ink">Could not load your tasks</h2>
        <p className="mt-1 text-xs text-soft">{loadError}</p>
        <button type="button" onClick={() => void reload()} className="btn btn-primary mt-4 text-xs">
          Try again
        </button>
      </main>
    )
  }

  return (
    <>
      {conflict && (
        <section
          role="alert"
          aria-label="Task list changed elsewhere"
          className="panel mb-4 border-warn/30 bg-warn-soft p-4 shadow-2xs"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangleIcon size={18} className="text-warn flex-none mt-0.5" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-warn">
                Task list updated in another session or window.
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-soft">
                Reload the latest version, or keep your local changes and overwrite later.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={acceptRemote} className="btn btn-primary px-3 py-1.5 text-xs">
                  Reload latest
                </button>
                <button type="button" onClick={dismissConflict} className="btn btn-quiet px-3 py-1.5 text-xs">
                  Keep my changes
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Telemetry KPI Summary & Dataset Actions */}
      <KpiSummary tasks={tasks} onImportTasks={handleImportTasks} />

      {/* Main Elevated Tasks Panel */}
      <main className="panel rise-in overflow-hidden shadow-card">
        <AddTaskForm onAdd={handleAdd} existingTasks={tasks} />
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
          onToggleSelectionMode={tasks.length > 0 ? handleToggleSelectionMode : undefined}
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
          hasAnyTask={tasks.length > 0}
          emptyReason={emptyReason}
          onToggle={(id) => setTasks((current) => toggleTask(current, id))}
          onDelete={handleDeleteWithUndo}
          onEdit={(id, text) => setTasks((current) => updateTaskText(current, id, text))}
          onOpenDetails={(id) => setDetailTaskId((prev) => (prev === id ? null : id))}
          activeDetailId={detailTaskId}
          streakFor={(task) => getTaskStreak(tasks, task)}
          selectionMode={selectionMode}
          selectedIds={selectedIds}
          onSelectToggle={toggleSelectTask}
          onTagClick={(tag) => setSelectedTag((prev) => (prev === tag ? null : tag))}
          onCategoryClick={(category) => setSelectedCategory((prev) => (prev === category ? null : category))}
        />
        <StatusBar
          total={tasks.length}
          done={counts.completed}
          onClearCompleted={handleClearCompletedWithUndo}
        />
      </main>

      {/* Sync Status Footer */}
      <div className="mt-4 text-center">
        <p className="flex items-center justify-center gap-2 text-xs text-faint">
          <span
            aria-hidden="true"
            className={
              'h-2 w-2 rounded-full ' +
              (saveState === 'error' ? 'bg-bad' : saveState === 'saving' ? 'bg-amber-500 animate-pulse' : 'bg-good')
            }
          />
          {saveState === 'saving' && <span>Saving changes…</span>}
          {(saveState === 'idle' || saveState === 'saved') && (
            <span className="flex items-center gap-1 font-medium">
              <CheckCircleIcon size={12} className="text-good" />
              <span>Saved automatically to your account</span>
            </span>
          )}
          {saveState === 'error' && (
            <>
              <span className="font-semibold text-bad">Could not save changes.</span>
              <button
                type="button"
                onClick={() => void retrySave()}
                className="font-bold text-accent underline underline-offset-2 hover:text-accent-hover"
                title={saveError ?? undefined}
              >
                Retry
              </button>
            </>
          )}
        </p>
        {saveError && (
          <p role="alert" className="mt-2 text-xs font-medium text-bad">
            {saveError}
          </p>
        )}
      </div>

      {/* Cross-Team Assigned Tasks Panel */}
      <AssignedTasksPanel
        tasks={assigned.tasks}
        loading={assigned.loading}
        error={assigned.error}
        onOpenTeam={onOpenTeam}
        onUpdate={assigned.update}
        onRetry={() => void assigned.reload()}
      />

      {(() => {
        const activeDetailTask = detailTaskId ? tasks.find((t) => t.id === detailTaskId) ?? null : null
        if (!activeDetailTask) return null
        return (
          <TaskDetailDrawer
            task={activeDetailTask}
            onClose={() => setDetailTaskId(null)}
            onToggle={(id) => setTasks((current) => toggleTask(current, id))}
            onDelete={handleDeleteWithUndo}
            onEdit={(id, text) => setTasks((current) => updateTaskText(current, id, text))}
            onProgress={(id, value) => setTasks((current) => setTaskProgress(current, id, value))}
            onNotes={(id, notes) => setTasks((current) => setTaskNotes(current, id, notes))}
            onDeadline={(id, date, time) =>
              setTasks((current) => setTaskDeadline(current, id, date, time))
            }
            onShiftDeadline={handleShiftDeadline}
            onSubtasks={(id, subtasks) => {
              setTasks((current) =>
                current.map((task) => {
                  if (task.id !== id) return task
                  const { progress, done } = calculateSubtaskProgress(subtasks)
                  return {
                    ...task,
                    subtasks,
                    progress,
                    done,
                    completedAt: done ? (task.completedAt ?? dateKey(now)) : null,
                  }
                }),
              )
            }}
            onTags={(id, tags) => setTasks((current) => setTaskTags(current, id, tags))}
            onRecurrence={(id, repeatedTask) =>
              setTasks((current) => setTaskRecurrence(current, id, repeatedTask))
            }
            onPriority={(id, priority) =>
              setTasks((current) => setTaskPriority(current, id, priority))
            }
            onCategory={(id, category) =>
              setTasks((current) => setTaskCategory(current, id, category))
            }
            streakCount={getTaskStreak(tasks, activeDetailTask)}
          />
        )
      })()}

      {undoState && (
        <UndoToast
          message={undoState.message}
          onUndo={handleUndo}
          onDismiss={() => setUndoState(null)}
        />
      )}
    </>
  )
}
