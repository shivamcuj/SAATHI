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
    <ul aria-label="Tasks" className="max-h-[58vh] overflow-y-auto">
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
  let emoji = '🎉'
  let message = 'Nothing here yet. Add your first task above.'

  if (query.trim()) {
    emoji = '🔍'
    message = `No tasks match “${query.trim()}”.`
  } else if (hasAnyTask && filter === 'pending') {
    emoji = '✅'
    message = 'Nothing pending — you are all caught up.'
  } else if (hasAnyTask && filter === 'overdue') {
    emoji = '🎯'
    message = 'No overdue tasks. Nice work.'
  } else if (hasAnyTask && filter === 'completed') {
    emoji = '🗒️'
    message = 'No completed tasks yet.'
  }

  return (
    <div className="px-6 py-14 text-center">
      <span aria-hidden="true" className="mb-2 block text-3xl">
        {emoji}
      </span>
      <p className="text-sm text-slate-500 dark:text-slate-400">{message}</p>
    </div>
  )
}
