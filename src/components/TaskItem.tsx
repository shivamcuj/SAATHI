import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import type { Priority, Task, TaskIssue } from '../types'
import { PRIORITIES, PRIORITY_META } from '../lib/priority'
import {
  formatDueDate,
  formatFullDate,
  formatTaskId,
  getCategoryStyle,
  getTagColor,
  isDueToday,
  isOverdue,
} from '../lib/tasks'
import { dayDiff } from '../lib/analytics'
import { useNow } from '../context/NowContext'
import {
  AlertCircleIcon,
  CalendarIcon,
  CheckCircleIcon,
  ChevronRightIcon,
  EditIcon,
  FileTextIcon,
  TrashIcon,
} from './icons'

interface TaskItemProps {
  task: Task
  onToggle: (id: string) => void
  onDelete: (id: string) => void
  onEdit: (id: string, text: string) => void
  /** Opens/toggles the slide-over side drawer for this task's details. */
  onOpenDetails: (id: string) => void
  /** True when the slide-over side drawer is currently displaying this task. */
  isDetailOpen?: boolean
  /** Number of completed occurrences in this recurring task's streak. */
  streakCount?: number
  /** Selection mode for bulk actions. */
  selectionMode?: boolean
  selected?: boolean
  onSelectToggle?: (id: string) => void
  /** Triggered when clicking a tag chip in the task row to filter by that tag. */
  onTagClick?: (tag: string) => void
  /** Triggered when clicking a category chip in the task row to filter by that category. */
  onCategoryClick?: (category: string) => void
  /** Text/delete controls are limited to the assignee and host. */
  readOnly?: boolean
  /** Completion and progress are open to every team member. Defaults to editable. */
  canTrack?: boolean
  /** Extra context under the title, e.g. the assignee and creator. */
  meta?: ReactNode
  /** Optional conflict/save problem shown in a compact alert strip. */
  issue?: TaskIssue | null
}

export function TaskItem({
  task,
  onToggle,
  onDelete,
  onEdit,
  onOpenDetails,
  isDetailOpen = false,
  streakCount = 0,
  selectionMode = false,
  selected = false,
  onSelectToggle,
  onTagClick,
  onCategoryClick,
  readOnly = false,
  canTrack = true,
  meta,
  issue,
}: TaskItemProps) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(task.text)

  const subtasks = task.subtasks ?? []
  const tags = task.tags ?? []
  const now = useNow()
  const editRef = useRef<HTMLInputElement>(null)
  const overdue = isOverdue(task, now)
  const dueToday = isDueToday(task, now)

  const categoryStyle = getCategoryStyle(task.category)
  const isShifted = (task.shiftCount ?? 0) > 0 || Boolean(task.dateShifted)

  let delayDiffDays: number | null = null
  let delayTag: 'early' | 'ontime' | 'delayed' | null = null
  if (task.done && task.completedAt && (task.deadline || task.dueDate)) {
    const targetDate = task.deadline || task.dueDate!
    delayDiffDays = dayDiff(targetDate, task.completedAt)
    if (delayDiffDays < 0) delayTag = 'early'
    else if (delayDiffDays === 0) delayTag = 'ontime'
    else delayTag = 'delayed'
  }

  const displayTaskId = formatTaskId(task.taskId || task.id)

  useEffect(() => {
    if (editing) editRef.current?.focus()
  }, [editing])

  const priorityKey: Priority =
    task.priority in PRIORITY_META && PRIORITIES.includes(task.priority) ? task.priority : 'medium'
  const priority = PRIORITY_META[priorityKey]

  const notes = task.notes ?? ''
  const progress = typeof task.progress === 'number' ? task.progress : task.done ? 100 : 0
  const hasNotes = notes.trim().length > 0
  const textClass =
    'block w-full break-words text-left text-[14px] font-medium leading-relaxed transition-all cursor-pointer ' +
    (task.done ? 'text-faint line-through opacity-70' : 'text-ink hover:text-accent')

  function startEditing() {
    setDraft(task.text)
    setEditing(true)
  }

  /** Blank input cancels the edit rather than deleting the task's text. */
  function commit() {
    const trimmed = draft.trim()
    if (trimmed && trimmed !== task.text) onEdit(task.id, trimmed)
    setEditing(false)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.preventDefault()
      commit()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      setDraft(task.text)
      setEditing(false)
    }
  }

  return (
    <li
      className={`group border-b border-line transition-colors last:border-b-0 ${
        isDetailOpen
          ? 'bg-accent-soft/35 ring-1 ring-inset ring-accent/35'
          : selected
            ? 'bg-accent-soft/40'
            : 'hover:bg-accent-soft/20'
      }`}
    >
      <div className="flex items-start gap-3.5 px-4 py-3.5 sm:px-5">
        {selectionMode && onSelectToggle && (
          <input
            type="checkbox"
            checked={selected}
            onChange={() => onSelectToggle(task.id)}
            aria-label={`Select "${task.text}" for bulk action`}
            className="mt-1 h-4 w-4 cursor-pointer rounded border-line accent-accent"
          />
        )}

        {/* Completion Checkbox */}
        <input
          type="checkbox"
          checked={task.done}
          disabled={!canTrack}
          onChange={() => onToggle(task.id)}
          aria-label={`Mark "${task.text}" as ${task.done ? 'not done' : 'done'}`}
          title={canTrack ? undefined : 'Only team members can track this task'}
          className="task-checkbox mt-0.5"
        />

        {/* Task Text & Badges */}
        <div className="min-w-0 flex-1">
          {editing ? (
            <input
              type="text"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={handleKeyDown}
              onBlur={commit}
              maxLength={500}
              ref={editRef}
              aria-label="Edit task text"
              className="field py-1 text-sm font-medium"
            />
          ) : readOnly ? (
            <span className={textClass}>{task.text}</span>
          ) : (
            <button type="button" onClick={startEditing} title="Click to edit" className={textClass}>
              {task.text}
            </button>
          )}

          {(priorityKey !== 'medium' ||
            task.dueDate ||
            progress > 0 ||
            hasNotes ||
            subtasks.length > 0 ||
            tags.length > 0 ||
            task.taskId ||
            task.category ||
            isShifted ||
            delayTag ||
            (task.repeatedTask && task.repeatedTask !== 'None') ||
            meta) && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span
                title={`Telemetry Task ID: ${displayTaskId}`}
                className="chip font-mono text-[10px] text-faint bg-sunken/60 border border-line"
              >
                {displayTaskId}
              </span>

              {task.category && (
                <span
                  onClick={(e) => {
                    if (onCategoryClick) {
                      e.stopPropagation()
                      onCategoryClick(task.category!)
                    }
                  }}
                  title={`Category: ${task.category}${onCategoryClick ? ' (click to filter)' : ''}`}
                  className={`chip gap-1 ${categoryStyle.badge} ${onCategoryClick ? 'cursor-pointer hover:opacity-80' : ''} shadow-2xs font-medium text-[11px]`}
                >
                  <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${categoryStyle.dot}`} />
                  <span>{task.category}</span>
                </span>
              )}

              {priorityKey !== 'medium' && (
                <span className={`chip ${priority.badge} shadow-2xs`}>
                  <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${priority.dot}`} />
                  {priority.label}
                </span>
              )}

              {task.repeatedTask && task.repeatedTask !== 'None' && (
                <span
                  title={`Recurrence: ${task.repeatedTask}${streakCount > 0 ? ` · ${streakCount} completed` : ''}`}
                  className="chip gap-1 bg-accent-soft/70 font-semibold text-accent-ink shadow-2xs text-[11px]"
                >
                  <span>⟳ {task.repeatedTask}</span>
                  {streakCount > 0 && (
                    <span className="ml-0.5 rounded-full bg-surface/80 px-1.5 py-0 text-[10px] font-bold text-ink">
                      🔥 {streakCount}
                    </span>
                  )}
                </span>
              )}

              {isShifted && (
                <span
                  title={`Rescheduled ${task.shiftCount ?? 1}× (+${task.shiftDays ?? 0}d). Reason: ${task.shiftReason ?? 'Not specified'}`}
                  className="chip gap-1 border-warn/30 bg-warn-soft font-semibold text-warn shadow-2xs text-[11px]"
                >
                  <span>⧗ Shifted {task.shiftDays ? `+${task.shiftDays}d` : ''} ({task.shiftCount ?? 1}×)</span>
                </span>
              )}

              {delayTag && (
                <span
                  title={`Completed on ${task.completedAt}. Deadline: ${task.deadline || task.dueDate}`}
                  className={
                    'chip font-semibold shadow-2xs text-[11px] ' +
                    (delayTag === 'early'
                      ? 'border-good/30 bg-good-soft text-good'
                      : delayTag === 'ontime'
                        ? 'border-good/30 bg-good-soft text-good'
                        : 'border-bad/30 bg-bad-soft text-bad')
                  }
                >
                  {delayTag === 'early' && `✓ Early (${Math.abs(delayDiffDays!)}d)`}
                  {delayTag === 'ontime' && `✓ On Time`}
                  {delayTag === 'delayed' && `⚠ Delayed (+${delayDiffDays}d)`}
                </span>
              )}

              {tags.length > 0 && (
                <div className="flex flex-wrap items-center gap-1">
                  {tags.map((tag) => {
                    const color = getTagColor(tag)
                    return (
                      <span
                        key={tag}
                        onClick={(e) => {
                          if (onTagClick) {
                            e.stopPropagation()
                            onTagClick(tag)
                          }
                        }}
                        title={`Tag: ${tag}${onTagClick ? ' (click to filter)' : ''}`}
                        className={`chip gap-1 ${color.badge} ${onTagClick ? 'cursor-pointer hover:opacity-80' : ''} shadow-2xs font-medium text-[11px]`}
                      >
                        <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${color.dot}`} />
                        <span>#{tag}</span>
                      </span>
                    )
                  })}
                </div>
              )}

              {subtasks.length > 0 && (
                <span
                  title={`${subtasks.filter((s) => s.done).length} of ${subtasks.length} subtasks done`}
                  className="chip gap-1 bg-sunken font-semibold text-soft shadow-2xs"
                >
                  <CheckCircleIcon size={11} className={task.done ? 'text-good' : 'text-accent'} />
                  <span>
                    {subtasks.filter((s) => s.done).length}/{subtasks.length} steps
                  </span>
                </span>
              )}

              {task.dueDate && (
                <span
                  title={`Deadline ${formatFullDate(task.dueDate, task.dueTime, task.dueAt, task.dueTimeZone)}`}
                  className={
                    'chip shadow-2xs ' +
                    (overdue
                      ? 'border-bad/30 bg-bad-soft font-semibold text-bad'
                      : dueToday
                        ? 'border-warn/30 bg-warn-soft font-semibold text-warn'
                        : 'text-soft')
                  }
                >
                  <CalendarIcon size={11} />
                  <span>{formatDueDate(task.dueDate, task.dueTime, now, task.dueAt, task.dueTimeZone)}</span>
                  {overdue && <span className="sr-only">(overdue)</span>}
                </span>
              )}

              {progress > 0 && (
                <span
                  title={`${progress}% complete`}
                  className="chip gap-1.5 bg-accent-soft font-semibold text-accent-ink shadow-2xs"
                >
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-7 overflow-hidden rounded-full bg-accent/20"
                  >
                    <span
                      className="block h-full rounded-full bg-accent"
                      style={{ width: `${progress}%` }}
                    />
                  </span>
                  <span>{progress}%</span>
                </span>
              )}

              {hasNotes && (
                <span title="Has notes" className="chip text-soft shadow-2xs">
                  <FileTextIcon size={11} className="text-accent" />
                  <span className="sr-only">Has notes</span>
                </span>
              )}

              {meta && <span className="chip chip-outline ml-auto text-faint">{meta}</span>}
            </div>
          )}
        </div>

        {/* Action Controls */}
        <div className="flex flex-none items-center gap-1">
          <button
            type="button"
            onClick={() => onOpenDetails(task.id)}
            aria-expanded={isDetailOpen}
            aria-label={`${isDetailOpen ? 'Close' : 'Open'} details drawer for "${task.text}"`}
            title={isDetailOpen ? 'Close details drawer' : 'Open details drawer'}
            className={
              'inline-flex h-8 items-center gap-1 rounded-xl px-2.5 text-xs font-semibold cursor-pointer transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 ' +
              (isDetailOpen
                ? 'bg-accent text-white shadow-2xs'
                : 'text-soft hover:bg-hover hover:text-ink')
            }
          >
            <span>Details</span>
            <ChevronRightIcon size={13} />
          </button>

          {!readOnly && (
            <>
              <button
                type="button"
                onClick={startEditing}
                aria-label={`Edit "${task.text}"`}
                title="Edit task"
                className="icon-btn h-8 w-8 rounded-lg"
              >
                <EditIcon size={14} />
              </button>

              <button
                type="button"
                onClick={() => onDelete(task.id)}
                aria-label={`Delete "${task.text}"`}
                title="Delete task"
                className="icon-btn icon-btn-danger h-8 w-8 rounded-lg"
              >
                <TrashIcon size={14} />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Sync Issue Alert Strip */}
      {issue && (
        <div
          role="alert"
          className="mx-4 mb-3 flex flex-wrap items-center gap-2 rounded-xl bg-bad-soft px-3 py-2 text-xs font-medium text-bad sm:mx-5"
        >
          <AlertCircleIcon size={14} className="text-bad" />
          <span className="min-w-0 flex-1">{issue.message}</span>
          <button
            type="button"
            onClick={issue.onRetry}
            className="btn btn-quiet px-2.5 py-1 text-xs"
          >
            Retry
          </button>
          <button
            type="button"
            onClick={issue.onDiscard}
            className="btn btn-quiet px-2.5 py-1 text-xs text-bad"
          >
            Discard
          </button>
        </div>
      )}
    </li>
  )
}
