import type { ReactNode } from 'react'
import type { Filter, ReassignControl, Task } from '../types'
import { TaskItem } from './TaskItem'

interface TaskListProps {
  tasks: Task[]
  filter: Filter
  query: string
  hasAnyTask: boolean
  onToggle: (id: string) => void
  onDelete: (id: string) => void
  onEdit: (id: string, text: string) => void
  onProgress: (id: string, value: number) => void
  onNotes: (id: string, notes: string) => void
  /** Team boards use these to show ownership and enforce permissions. */
  renderMeta?: (task: Task) => ReactNode
  isReadOnly?: (task: Task) => boolean
  canTrackFor?: (task: Task) => boolean
  reassignFor?: (task: Task) => ReassignControl | null
}

export function TaskList({
  tasks,
  filter,
  query,
  hasAnyTask,
  onToggle,
  onDelete,
  onEdit,
  onProgress,
  onNotes,
  renderMeta,
  isReadOnly,
  canTrackFor,
  reassignFor,
}: TaskListProps) {
  if (tasks.length === 0) {
    return <EmptyState filter={filter} query={query} hasAnyTask={hasAnyTask} />
  }

  return (
    <ul aria-label="Tasks" className="scroll-thin max-h-[58vh] overflow-y-auto">
      {tasks.map((task) => (
        <TaskItem
          key={task.id}
          task={task}
          onToggle={onToggle}
          onDelete={onDelete}
          onEdit={onEdit}
          onProgress={onProgress}
          onNotes={onNotes}
          readOnly={isReadOnly?.(task)}
          canTrack={canTrackFor?.(task) ?? true}
          meta={renderMeta?.(task)}
          reassign={reassignFor?.(task)}
        />
      ))}
    </ul>
  )
}

function EmptyState({
  filter,
  query,
  hasAnyTask,
}: {
  filter: Filter
  query: string
  hasAnyTask: boolean
}) {
  let glyph = '✦'
  let message = 'Nothing here yet. Add your first task above.'

  if (query.trim()) {
    glyph = '⌕'
    message = `No tasks match “${query.trim()}”.`
  } else if (hasAnyTask && filter === 'pending') {
    glyph = '✓'
    message = 'Nothing pending — you are all caught up.'
  } else if (hasAnyTask && filter === 'overdue') {
    glyph = '◎'
    message = 'No overdue tasks. Nice work.'
  } else if (hasAnyTask && filter === 'completed') {
    glyph = '✎'
    message = 'No completed tasks yet.'
  }

  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <span
        aria-hidden="true"
        className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-xl font-semibold text-accent-ink"
      >
        {glyph}
      </span>
      <p className="text-sm text-soft">{message}</p>
    </div>
  )
}
