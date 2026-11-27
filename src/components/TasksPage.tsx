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
      <main className="rounded-2xl border border-slate-200 bg-white px-6 py-16 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <p className="text-sm text-slate-500 dark:text-slate-400">Loading your tasks…</p>
      </main>
    )
  }

  if (loadError) {
    return (
      <main className="rounded-2xl border border-red-200 bg-white px-6 py-12 text-center shadow-sm dark:border-red-500/30 dark:bg-slate-900">
        <h2 className="text-lg font-semibold">Could not load your tasks</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{loadError}</p>
        <button
          type="button"
          onClick={() => void reload()}
          className="mt-4 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
        >
          Try again
        </button>
      </main>
    )
  }

  return (
    <>
      <main className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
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

      <p className="mt-4 text-center text-xs text-slate-400 dark:text-slate-600">
        {saveState === 'saving' && 'Saving…'}
        {saveState === 'idle' && 'Saved automatically to your account.'}
        {saveState === 'saved' && 'Saved automatically to your account.'}
        {saveState === 'error' && (
          <>
            <span className="text-red-600 dark:text-red-400">Could not save changes.</span>{' '}
            <button
              type="button"
              onClick={() => void retrySave()}
              className="font-semibold underline underline-offset-2 hover:text-slate-700 dark:hover:text-slate-300"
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
