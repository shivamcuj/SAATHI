import type { ReactNode } from 'react'
import type { Filter, ReassignControl, Task, TaskIssue } from '../types'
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
  onDeadline: (id: string, dueDate: string | null, dueTime: string | null) => void
  /** Team boards use these to show ownership and enforce permissions. */
  renderMeta?: (task: Task) => ReactNode
  isReadOnly?: (task: Task) => boolean
  canTrackFor?: (task: Task) => boolean
  reassignFor?: (task: Task) => ReassignControl | null
  /** Per-task warning with Retry/Discard actions, rendered inside the task row. */
  issueFor?: (task: Task) => TaskIssue | null
  /** Why the list is empty, so the message can be specific. */
  emptyReason?: 'none' | 'filter' | 'query' | 'assignee'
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
  onDeadline,
  renderMeta,
  isReadOnly,
  canTrackFor,
  reassignFor,
  issueFor,
  emptyReason = 'none',
}: TaskListProps) {
  if (tasks.length === 0) {
    return (
      <EmptyState
        filter={filter}
        query={query}
        hasAnyTask={hasAnyTask}
        emptyReason={emptyReason}
      />
    )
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
          onDeadline={onDeadline}
          readOnly={isReadOnly?.(task)}
          canTrack={canTrackFor?.(task) ?? true}
          meta={renderMeta?.(task)}
          reassign={reassignFor?.(task)}
          issue={issueFor?.(task) ?? null}
        />
      ))}
    </ul>
  )
}

function EmptyState({
  filter,
  query,
  hasAnyTask,
  emptyReason,
}: {
  filter: Filter
  query: string
  hasAnyTask: boolean
  emptyReason: 'none' | 'filter' | 'query' | 'assignee'
}) {
  const reason =
    emptyReason !== 'none'
      ? emptyReason
      : query.trim()
        ? 'query'
        : hasAnyTask && filter !== 'all'
          ? 'filter'
          : 'none'

  let glyph = '✦'
  let message = 'Nothing here yet. Add your first task above.'

  if (reason === 'assignee') {
    glyph = '◉'
    message = 'No tasks for this person.'
  } else if (reason === 'query') {
    glyph = '⌕'
    message = query.trim() ? `No tasks match “${query.trim()}”.` : 'No tasks match your search.'
  } else if (reason === 'filter') {
    if (filter === 'pending') {
      glyph = '✓'
      message = 'Nothing pending — you are all caught up.'
    } else if (filter === 'overdue') {
      glyph = '◎'
      message = 'No overdue tasks. Nice work.'
    } else if (filter === 'completed') {
      glyph = '✎'
      message = 'No completed tasks yet.'
    }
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
