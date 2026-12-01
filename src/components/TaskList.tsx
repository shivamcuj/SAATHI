import type { ReactNode } from 'react'
import type { Filter, Task, TaskIssue } from '../types'
import { TaskItem } from './TaskItem'
import {
  CalendarIcon,
  CheckCircleIcon,
  CheckIcon,
  SearchIcon,
  SparklesIcon,
  UserIcon,
} from './icons'

interface TaskListProps {
  tasks: Task[]
  filter: Filter
  query: string
  hasAnyTask: boolean
  onToggle: (id: string) => void
  onDelete: (id: string) => void
  onEdit: (id: string, text: string) => void
  onOpenDetails: (id: string) => void
  activeDetailId?: string | null
  streakFor?: (task: Task) => number
  selectionMode?: boolean
  selectedIds?: string[]
  onSelectToggle?: (id: string) => void
  onTagClick?: (tag: string) => void
  onCategoryClick?: (category: string) => void
  /** Team boards use these to show ownership and enforce permissions. */
  renderMeta?: (task: Task) => ReactNode
  isReadOnly?: (task: Task) => boolean
  canTrackFor?: (task: Task) => boolean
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
  onOpenDetails,
  activeDetailId = null,
  streakFor,
  selectionMode = false,
  selectedIds,
  onSelectToggle,
  onTagClick,
  onCategoryClick,
  renderMeta,
  isReadOnly,
  canTrackFor,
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
    <ul aria-label="Tasks" className="scroll-thin max-h-[58vh] overflow-y-auto divide-y divide-line">
      {tasks.map((task) => (
        <TaskItem
          key={task.id}
          task={task}
          onToggle={onToggle}
          onDelete={onDelete}
          onEdit={onEdit}
          onOpenDetails={onOpenDetails}
          isDetailOpen={activeDetailId === task.id}
          streakCount={streakFor?.(task) ?? 0}
          selectionMode={selectionMode}
          selected={Boolean(selectedIds?.includes(task.id))}
          onSelectToggle={onSelectToggle}
          onTagClick={onTagClick}
          onCategoryClick={onCategoryClick}
          readOnly={isReadOnly?.(task)}
          canTrack={canTrackFor?.(task) ?? true}
          meta={renderMeta?.(task)}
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

  let message = 'Nothing here yet. Add your first task above.'
  let icon = <SparklesIcon size={24} className="text-accent-ink" />

  if (reason === 'assignee') {
    icon = <UserIcon size={24} className="text-accent-ink" />
    message = 'No tasks for this person.'
  } else if (reason === 'query') {
    icon = <SearchIcon size={24} className="text-accent-ink" />
    message = query.trim() ? `No tasks match “${query.trim()}”.` : 'No tasks match your search.'
  } else if (reason === 'filter') {
    if (filter === 'pending') {
      icon = <CheckIcon size={24} className="text-accent-ink" />
      message = 'Nothing pending — you are all caught up.'
    } else if (filter === 'overdue') {
      icon = <CalendarIcon size={24} className="text-good" />
      message = 'No overdue tasks. Nice work.'
    } else if (filter === 'completed') {
      icon = <CheckCircleIcon size={24} className="text-faint" />
      message = 'No completed tasks yet.'
    }
  }

  return (
    <div className="flex flex-col items-center px-6 py-16 text-center">
      <span
        aria-hidden="true"
        className="mb-3.5 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft/60 shadow-xs"
      >
        {icon}
      </span>
      <p className="text-sm font-medium text-soft">{message}</p>
    </div>
  )
}
