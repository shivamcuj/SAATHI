import { useMemo, useState } from 'react'
import type { Filter, Priority, SortBy } from '../types'
import { useNow } from '../context/NowContext'
import { useAssignedTasks } from '../hooks/useAssignedTasks'
import { useTaskStore } from '../hooks/useTaskStore'
import {
  clearCompleted,
  countTasks,
  createTask,
  deleteTask,
  filterTasks,
  setTaskDeadline,
  setTaskNotes,
  setTaskProgress,
  sortTasks,
  toggleTask,
  updateTaskText,
} from '../lib/tasks'
import { AddTaskForm } from './AddTaskForm'
import { AssignedTasksPanel } from './AssignedTasksPanel'
import { Toolbar } from './Toolbar'
import { TaskList } from './TaskList'
import { StatusBar } from './StatusBar'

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
  const now = useNow()

  const visibleTasks = useMemo(
    () => sortTasks(filterTasks(tasks, filter, query, now), sortBy),
    [tasks, filter, query, sortBy, now],
  )

  const counts = useMemo(() => countTasks(tasks, now), [tasks, now])
  const emptyReason = query.trim() ? 'query' : filter !== 'all' ? 'filter' : undefined

  async function handleAdd(
    text: string,
    priority: Priority,
    dueDate: string | null,
    dueTime: string | null,
  ): Promise<boolean> {
    const task = createTask(text, priority, dueDate, dueTime)
    if (!task) return false
    setTasks((current) => [...current, task])
    return true
  }

  if (loading) {
    return (
      <main className="panel px-6 py-16 text-center text-sm text-soft">
        <span className="mb-3 block text-2xl" aria-hidden="true">
          ✦
        </span>
        Loading your tasks…
      </main>
    )
  }

  if (loadError) {
    return (
      <main className="panel border-bad/30 px-6 py-12 text-center">
        <h2 className="text-lg font-semibold">Could not load your tasks</h2>
        <p className="mt-1 text-sm text-soft">{loadError}</p>
        <button type="button" onClick={() => void reload()} className="btn btn-primary mt-4">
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
          className="panel mb-4 border-warn/30 bg-warn-soft px-4 py-3"
        >
          <p className="text-xs font-semibold text-warn">
            Your task list changed in another tab or session.
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-soft">
            Reload the latest version, or keep your changes and save them over it later.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={acceptRemote} className="btn btn-primary px-3 py-1.5 text-xs">
              Reload latest
            </button>
            <button type="button" onClick={dismissConflict} className="btn btn-quiet px-3 py-1.5 text-xs">
              Keep my changes
            </button>
          </div>
        </section>
      )}

      <main className="panel rise-in overflow-hidden">
        <AddTaskForm onAdd={handleAdd} />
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
          hasAnyTask={tasks.length > 0}
          emptyReason={emptyReason}
          onToggle={(id) => setTasks((current) => toggleTask(current, id))}
          onDelete={(id) => setTasks((current) => deleteTask(current, id))}
          onEdit={(id, text) => setTasks((current) => updateTaskText(current, id, text))}
          onProgress={(id, value) => setTasks((current) => setTaskProgress(current, id, value))}
          onNotes={(id, notes) => setTasks((current) => setTaskNotes(current, id, notes))}
          onDeadline={(id, date, time) =>
            setTasks((current) => setTaskDeadline(current, id, date, time))
          }
        />
        <StatusBar
          total={tasks.length}
          done={counts.completed}
          onClearCompleted={() => setTasks((current) => clearCompleted(current))}
        />
      </main>

      <div className="mt-4 text-center">
        <p className="flex items-center justify-center gap-1.5 text-xs text-faint">
          <span
            aria-hidden="true"
            className={
              'h-1.5 w-1.5 rounded-full ' +
              (saveState === 'error' ? 'bg-bad' : saveState === 'saving' ? 'bg-warn' : 'bg-good')
            }
          />
          {saveState === 'saving' && 'Saving…'}
          {saveState === 'idle' && 'Saved automatically to your account.'}
          {saveState === 'saved' && 'Saved automatically to your account.'}
          {saveState === 'error' && (
            <>
              <span className="font-medium text-bad">Could not save changes.</span>{' '}
              <button
                type="button"
                onClick={() => void retrySave()}
                className="font-semibold text-accent underline-offset-2 hover:underline"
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

      <AssignedTasksPanel
        tasks={assigned.tasks}
        loading={assigned.loading}
        error={assigned.error}
        onOpenTeam={onOpenTeam}
        onUpdate={assigned.update}
        onRetry={() => void assigned.reload()}
      />
    </>
  )
}
