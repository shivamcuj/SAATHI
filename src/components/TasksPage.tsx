import { useMemo, useState } from 'react'
import type { Filter, Priority, SortBy } from '../types'
import { useTaskStore } from '../hooks/useTaskStore'
import {
  clearCompleted,
  countTasks,
  createTask,
  deleteTask,
  filterTasks,
  setTaskNotes,
  setTaskProgress,
  sortTasks,
  toggleTask,
  updateTaskText,
} from '../lib/tasks'
import { AddTaskForm } from './AddTaskForm'
import { Toolbar } from './Toolbar'
import { TaskList } from './TaskList'
import { StatusBar } from './StatusBar'

/** The private board. Outer page layout and navigation live in Workspace. */
export function TasksPage() {
  const { tasks, setTasks, loading, loadError, reload, saveState, saveError, retrySave } =
    useTaskStore()
  const [filter, setFilter] = useState<Filter>('all')
  const [sortBy, setSortBy] = useState<SortBy>('created')
  const [query, setQuery] = useState('')

  const visibleTasks = useMemo(
    () => sortTasks(filterTasks(tasks, filter, query), sortBy),
    [tasks, filter, query, sortBy],
  )

  const counts = useMemo(() => countTasks(tasks), [tasks])

  function handleAdd(
    text: string,
    priority: Priority,
    dueDate: string | null,
    dueTime: string | null,
  ) {
    const task = createTask(text, priority, dueDate, dueTime)
    if (task) setTasks((current) => [...current, task])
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
          onToggle={(id) => setTasks((current) => toggleTask(current, id))}
          onDelete={(id) => setTasks((current) => deleteTask(current, id))}
          onEdit={(id, text) => setTasks((current) => updateTaskText(current, id, text))}
          onProgress={(id, value) => setTasks((current) => setTaskProgress(current, id, value))}
          onNotes={(id, notes) => setTasks((current) => setTaskNotes(current, id, notes))}
        />
        <StatusBar
          total={tasks.length}
          done={counts.completed}
          onClearCompleted={() => setTasks((current) => clearCompleted(current))}
        />
      </main>

      <p className="mt-4 flex items-center justify-center gap-1.5 text-center text-xs text-faint">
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
    </>
  )
}
