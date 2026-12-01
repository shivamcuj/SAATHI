import { useEffect, useId, useRef, useState } from 'react'
import type { CSSProperties, FormEvent, KeyboardEvent, ReactNode } from 'react'
import { RECURRENCE_OPTIONS, TASK_CATEGORIES } from '../types'
import type { Priority, ReassignControl, RecurrenceCadence, ShiftReason, Subtask, Task, TaskIssue } from '../types'
import { PRIORITIES, PRIORITY_META } from '../lib/priority'
import {
  calculateSubtaskProgress,
  formatDateTime,
  formatDueDate,
  formatFullDate,
  formatTaskId,
  getCategoryStyle,
  getTagColor,
  isDueToday,
  isOverdue,
  newId,
} from '../lib/tasks'
import { dayDiff } from '../lib/analytics'
import { useNow } from '../context/NowContext'
import { DeadlineFields } from './DeadlineFields'
import { ShiftReasonModal } from './ShiftReasonModal'
import {
  AlertCircleIcon,
  CalendarIcon,
  CheckCircleIcon,
  ChevronDownIcon,
  EditIcon,
  FileTextIcon,
  PlusIcon,
  SparklesIcon,
  TagIcon,
  TrashIcon,
} from './icons'

interface TaskItemProps {
  task: Task
  onToggle: (id: string) => void
  onDelete: (id: string) => void
  onEdit: (id: string, text: string) => void
  onProgress: (id: string, value: number) => void
  onNotes: (id: string, notes: string) => void
  /** Changes a deadline, including clearing it with empty strings. */
  onDeadline: (id: string, dueDate: string | null, dueTime: string | null) => void
  /** Shifting a deadline with reason telemetry */
  onShiftDeadline?: (id: string, newDueDate: string, reason: ShiftReason) => void
  /** Updates subtasks on the task. */
  onSubtasks?: (id: string, subtasks: Subtask[]) => void
  /** Updates tags on the task. */
  onTags?: (id: string, tags: string[]) => void
  /** Updates recurrence cadence (`None`, `Daily`, `Weekly`, `Bi-weekly`, `Monthly`). */
  onRecurrence?: (id: string, repeatedTask: RecurrenceCadence) => void
  /** Updates priority (`low`, `medium`, `high`, `urgent`). */
  onPriority?: (id: string, priority: Priority) => void
  /** Updates category label. */
  onCategory?: (id: string, category: string) => void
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
  /** Host-only reassignment control in the details panel. */
  reassign?: ReassignControl | null
  /** Optional conflict/save problem shown in a compact alert strip. */
  issue?: TaskIssue | null
}

const QUICK_PROGRESS = [0, 25, 50, 75, 100]

function Detail({
  label,
  wide = false,
  children,
}: {
  label: string
  wide?: boolean
  children: ReactNode
}) {
  return (
    <div className={`bg-surface p-3.5 ${wide ? 'col-span-2' : ''}`}>
      <dt className="eyebrow text-[10px]">{label}</dt>
      <dd className="mt-1 font-semibold text-ink">{children}</dd>
    </div>
  )
}

export function TaskItem({
  task,
  onToggle,
  onDelete,
  onEdit,
  onProgress,
  onNotes,
  onDeadline,
  onShiftDeadline,
  onSubtasks,
  onTags,
  onRecurrence,
  onPriority,
  onCategory,
  streakCount = 0,
  selectionMode = false,
  selected = false,
  onSelectToggle,
  onTagClick,
  onCategoryClick,
  readOnly = false,
  canTrack = true,
  meta,
  reassign,
  issue,
}: TaskItemProps) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(task.text)
  const [expanded, setExpanded] = useState(false)
  const [editingDeadline, setEditingDeadline] = useState(false)
  const [draftDate, setDraftDate] = useState(task.dueDate ?? '')
  const [draftTime, setDraftTime] = useState(task.dueTime ?? '')
  const [newSubtaskText, setNewSubtaskText] = useState('')
  const [newTagText, setNewTagText] = useState('')
  const [showShiftModal, setShowShiftModal] = useState(false)

  const subtasks = task.subtasks ?? []
  const tags = task.tags ?? []
  const now = useNow()
  const editRef = useRef<HTMLInputElement>(null)
  const notesId = useId()
  const detailsId = useId()
  const overdue = isOverdue(task, now)
  const dueToday = isDueToday(task, now)

  const categoryStyle = getCategoryStyle(task.category)
  const isShifted = (task.shiftCount ?? 0) > 0 || Boolean(task.dateShifted)

  // Calculate completion delay if done and has a due date / completed date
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

  // Keep the editor in step with refreshes unless the person is editing it.
  useEffect(() => {
    if (editingDeadline) return
    setDraftDate(task.dueDate ?? '')
    setDraftTime(task.dueTime ?? '')
  }, [task.dueDate, task.dueTime, editingDeadline])
  const priorityKey: Priority = task.priority in PRIORITY_META ? task.priority : 'medium'
  const priority = PRIORITY_META[priorityKey]

  const notes = task.notes ?? ''
  const progress = typeof task.progress === 'number' ? task.progress : task.done ? 100 : 0
  const hasNotes = notes.trim().length > 0
  const statusLabel = task.done
    ? 'Completed'
    : progress === 0
      ? 'Not started'
      : progress >= 75
        ? 'Almost there'
        : 'In progress'
  const textClass =
    'block w-full break-words text-left text-[14px] font-medium leading-relaxed transition-all cursor-pointer ' +
    (task.done ? 'text-faint line-through opacity-70' : 'text-ink hover:text-accent')

  function handleAddSubtask(e: FormEvent) {
    e.preventDefault()
    const text = newSubtaskText.trim()
    if (!text) return
    const newSub: Subtask = { id: newId(), text, done: false }
    const nextSubtasks = [...subtasks, newSub]
    setNewSubtaskText('')
    const { progress: nextProgress } = calculateSubtaskProgress(nextSubtasks)
    onSubtasks?.(task.id, nextSubtasks)
    onProgress(task.id, nextProgress)
  }

  function handleToggleSubtask(subtaskId: string) {
    const nextSubtasks = subtasks.map((s) => (s.id === subtaskId ? { ...s, done: !s.done } : s))
    const { progress: nextProgress } = calculateSubtaskProgress(nextSubtasks)
    onSubtasks?.(task.id, nextSubtasks)
    onProgress(task.id, nextProgress)
  }

  function handleDeleteSubtask(subtaskId: string) {
    const nextSubtasks = subtasks.filter((s) => s.id !== subtaskId)
    onSubtasks?.(task.id, nextSubtasks)
    if (nextSubtasks.length > 0) {
      const { progress: nextProgress } = calculateSubtaskProgress(nextSubtasks)
      onProgress(task.id, nextProgress)
    }
  }

  function handleAddTag(e: FormEvent) {
    e.preventDefault()
    const trimmed = newTagText.trim().replace(/^#/, '').slice(0, 30)
    if (!trimmed) return
    if (tags.some((t) => t.toLowerCase() === trimmed.toLowerCase())) {
      setNewTagText('')
      return
    }
    const nextTags = [...tags, trimmed]
    setNewTagText('')
    onTags?.(task.id, nextTags)
  }

  function handleRemoveTag(tagToRemove: string) {
    const nextTags = tags.filter((t) => t.toLowerCase() !== tagToRemove.toLowerCase())
    onTags?.(task.id, nextTags)
  }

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

  function startDeadlineEdit() {
    setDraftDate(task.dueDate ?? '')
    setDraftTime(task.dueTime ?? '')
    setEditingDeadline(true)
  }

  function cancelDeadlineEdit() {
    setDraftDate(task.dueDate ?? '')
    setDraftTime(task.dueTime ?? '')
    setEditingDeadline(false)
  }

  function saveDeadline() {
    if (task.dueDate && draftDate && draftDate > task.dueDate && onShiftDeadline) {
      setShowShiftModal(true)
      return
    }
    onDeadline(task.id, draftDate || null, draftTime || null)
    setEditingDeadline(false)
  }

  function handleConfirmShift(reason: ShiftReason) {
    if (onShiftDeadline && draftDate) {
      onShiftDeadline(task.id, draftDate, reason)
    } else {
      onDeadline(task.id, draftDate || null, draftTime || null)
    }
    setShowShiftModal(false)
    setEditingDeadline(false)
  }

  return (
    <li
      className={`group border-b border-line transition-colors last:border-b-0 ${
        selected ? 'bg-accent-soft/40' : 'hover:bg-accent-soft/20'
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

        {/* Custom Styled Checkbox */}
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
            onClick={() => setExpanded((value) => !value)}
            aria-expanded={expanded}
            aria-controls={expanded ? detailsId : undefined}
            aria-label={`${expanded ? 'Hide' : 'Show'} progress and notes for "${task.text}"`}
            title={expanded ? 'Hide details' : 'Progress & notes'}
            className={
              'inline-flex h-8 items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold cursor-pointer transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 ' +
              (expanded
                ? 'bg-accent-soft text-accent-ink shadow-2xs'
                : 'text-soft hover:bg-hover hover:text-ink')
            }
          >
            <span>Details</span>
            <ChevronDownIcon
              size={13}
              className={'transition-transform duration-200 ' + (expanded ? 'rotate-180' : '')}
            />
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

      {/* Expanded Details Drawer */}
      {expanded && (
        <div id={detailsId} className="details-panel px-4 pb-4 sm:px-5 sm:pb-5">
          <div className="rounded-2xl border border-line bg-surface/90 p-4 shadow-sm sm:p-5">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-soft text-accent-ink"
                >
                  <SparklesIcon size={18} />
                </span>
                <div>
                  <p className="text-[13px] font-bold text-ink">Progress &amp; Notes</p>
                  <p className="mt-0.5 text-xs text-soft">
                    Track completion, milestones, and context for this task.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setExpanded(false)}
                aria-label={`Close details for "${task.text}"`}
                title="Close details"
                className="icon-btn h-8 w-8 rounded-lg"
              >
                <ChevronDownIcon size={16} className="rotate-180" />
              </button>
            </div>

            {/* Progress Dial & Sliders */}
            <div className="grid gap-5 sm:grid-cols-[auto,1fr] sm:items-center">
              <div
                className="progress-dial mx-auto"
                style={{ '--pct': progress } as CSSProperties}
                role="img"
                aria-label={`${progress}% complete`}
              >
                <div className="progress-dial-inner">
                  <span className="text-lg font-bold tabular-nums text-ink">{progress}%</span>
                  <span className="eyebrow mt-0.5 text-[9px]">done</span>
                </div>
              </div>

              <div className="min-w-0">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="eyebrow text-[10px]">Status</p>
                    <p className="mt-0.5 text-sm font-semibold text-ink">{statusLabel}</p>
                  </div>
                  <span className="chip bg-accent-soft font-semibold text-accent-ink">
                    {progress}%
                  </span>
                </div>

                <div className="mt-3">
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={progress}
                    disabled={!canTrack}
                    onChange={(event) => onProgress(task.id, Number(event.target.value))}
                    aria-label="Progress percentage"
                    aria-valuetext={`${progress}% complete`}
                    className="progress-range w-full"
                    style={{ '--range': `${progress}%` } as CSSProperties}
                  />
                  <div
                    aria-hidden="true"
                    className="mt-2 flex justify-between px-0.5 text-[11px] font-semibold tabular-nums text-faint-decor"
                  >
                    {QUICK_PROGRESS.map((tick) => (
                      <span key={tick} className={progress >= tick ? 'text-accent font-bold' : ''}>
                        {tick}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Quick Progress Buttons */}
                <div className="mt-3 grid grid-cols-5 gap-1.5" role="group" aria-label="Quick progress">
                  {QUICK_PROGRESS.map((value) => {
                    const active = progress === value
                    return (
                      <button
                        key={value}
                        type="button"
                        disabled={!canTrack}
                        onClick={() => onProgress(task.id, value)}
                        aria-pressed={active}
                        className={
                          'chip w-full justify-center px-0 py-1.5 tabular-nums transition font-semibold cursor-pointer ' +
                          (active
                            ? 'bg-accent text-white shadow-xs'
                            : 'bg-sunken text-soft hover:bg-hover hover:text-ink')
                        }
                      >
                        {value}%
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>

            {readOnly && (
              <div className="mt-4 flex items-center gap-2 rounded-xl bg-sunken px-3.5 py-2 text-xs text-soft">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-accent" />
                <span>You can track progress. Only the assignee or host can rename or delete this task.</span>
              </div>
            )}

            {/* Subtasks / Checklist Section */}
            <div className="mt-5 border-t border-line pt-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-1.5">
                  <CheckCircleIcon size={13} className="text-accent" />
                  <span className="eyebrow text-[10px]">Subtasks &amp; Checklist</span>
                  {subtasks.length > 0 && (
                    <span className="rounded-full bg-accent-soft px-1.5 py-0.2 text-[10px] font-bold text-accent-ink">
                      {subtasks.filter((s) => s.done).length}/{subtasks.length}
                    </span>
                  )}
                </div>
                {subtasks.length > 0 && (
                  <span className="text-[11px] font-medium text-faint">
                    {Math.round((subtasks.filter((s) => s.done).length / subtasks.length) * 100)}% steps completed
                  </span>
                )}
              </div>

              {subtasks.length > 0 && (
                <ul className="mt-3 space-y-1.5" aria-label="Subtasks">
                  {subtasks.map((subtask) => (
                    <li
                      key={subtask.id}
                      className="group/sub flex items-center gap-2.5 rounded-xl border border-line bg-sunken/40 px-3 py-2 transition-colors hover:bg-hover/50"
                    >
                      <input
                        type="checkbox"
                        checked={subtask.done}
                        disabled={!canTrack}
                        onChange={() => handleToggleSubtask(subtask.id)}
                        aria-label={`Mark subtask "${subtask.text}" as ${subtask.done ? 'not done' : 'done'}`}
                        className="task-checkbox !h-4 !w-4 !rounded-md"
                      />
                      <span
                        className={
                          'min-w-0 flex-1 break-words text-xs transition-all ' +
                          (subtask.done ? 'text-faint line-through opacity-70' : 'font-medium text-ink')
                        }
                      >
                        {subtask.text}
                      </span>
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() => handleDeleteSubtask(subtask.id)}
                          aria-label={`Delete subtask "${subtask.text}"`}
                          className="opacity-70 sm:opacity-0 sm:group-hover/sub:opacity-100 text-faint hover:text-bad transition-opacity p-1.5 min-h-[32px] min-w-[32px] flex items-center justify-center cursor-pointer"
                        >
                          <TrashIcon size={12} />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              {!readOnly && (
                <form onSubmit={handleAddSubtask} className="mt-2.5 flex items-center gap-2">
                  <input
                    type="text"
                    value={newSubtaskText}
                    onChange={(e) => setNewSubtaskText(e.target.value)}
                    placeholder="+ Add a subtask or step…"
                    maxLength={500}
                    className="field py-1.5 px-3 text-xs flex-1"
                  />
                  <button
                    type="submit"
                    disabled={!newSubtaskText.trim()}
                    className="btn btn-quiet py-1.5 px-3 text-xs cursor-pointer"
                  >
                    <PlusIcon size={12} />
                    <span>Add</span>
                  </button>
                </form>
              )}
            </div>

            {/* Tags & Labels Section */}
            <div className="mt-5 border-t border-line pt-4">
              <div className="flex items-center justify-between gap-3">
                <div className="eyebrow flex items-center gap-1.5 text-[10px]">
                  <TagIcon size={12} className="text-soft" />
                  <span>Tags &amp; Labels</span>
                </div>
                <span className="text-xs text-faint">{tags.length}/15</span>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                {tags.length === 0 && (
                  <span className="text-xs text-faint italic">No tags assigned</span>
                )}
                {tags.map((tag) => {
                  const color = getTagColor(tag)
                  return (
                    <span
                      key={tag}
                      className={`chip gap-1.5 ${color.badge} font-medium text-xs py-1 px-2.5 shadow-2xs`}
                    >
                      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${color.dot}`} />
                      <span>#{tag}</span>
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() => handleRemoveTag(tag)}
                          className="ml-0.5 hover:opacity-70 cursor-pointer text-[10px]"
                          aria-label={`Remove tag ${tag}`}
                        >
                          ✕
                        </button>
                      )}
                    </span>
                  )
                })}
              </div>

              {!readOnly && tags.length < 15 && (
                <form onSubmit={handleAddTag} className="mt-2.5 flex items-center gap-2">
                  <input
                    type="text"
                    value={newTagText}
                    onChange={(e) => setNewTagText(e.target.value)}
                    placeholder="+ Add tag (e.g. Bug, Feature, Urgent)…"
                    maxLength={30}
                    className="field py-1.5 px-3 text-xs flex-1 max-w-xs"
                  />
                  <button
                    type="submit"
                    disabled={!newTagText.trim()}
                    className="btn btn-quiet py-1.5 px-3 text-xs cursor-pointer"
                  >
                    <PlusIcon size={12} />
                    <span>Add tag</span>
                  </button>
                </form>
              )}
            </div>

            {/* Notes Section */}
            <div className="mt-5 border-t border-line pt-4">
              <div className="flex items-center justify-between gap-3">
                <label htmlFor={notesId} className="eyebrow flex items-center gap-1.5 text-[10px]">
                  <FileTextIcon size={12} className="text-soft" />
                  <span>Notes &amp; Details</span>
                </label>
                <span className="text-xs tabular-nums text-faint">{notes.length}/2000</span>
              </div>
              <textarea
                id={notesId}
                value={notes}
                readOnly={readOnly}
                onChange={(event) => onNotes(task.id, event.target.value)}
                rows={3}
                maxLength={2000}
                placeholder="Add notes, bullet points, links, or context as you go…"
                className="field mt-2 text-xs read-only:cursor-default"
              />
            </div>

            {/* Metadata Grid */}
            <dl className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line text-xs">
              <Detail label="Status">{task.done ? 'Completed' : `${progress}% complete`}</Detail>
              <Detail label="Priority">
                <span className={`chip ${priority.badge}`}>
                  <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${priority.dot}`} />
                  {priority.label}
                </span>
              </Detail>

              <div className="col-span-2 bg-surface p-3.5">
                <div className="flex items-center justify-between gap-3">
                  <dt className="eyebrow text-[10px]">Deadline</dt>
                  {!readOnly && !editingDeadline && (
                    <button
                      type="button"
                      onClick={startDeadlineEdit}
                      className="btn btn-quiet px-2.5 py-1 text-[11px]"
                    >
                      {task.dueDate ? 'Edit deadline' : '+ Add deadline'}
                    </button>
                  )}
                </div>
                <dd className="mt-1 font-semibold text-ink">
                  {editingDeadline ? (
                    <div className="mt-2">
                      <DeadlineFields
                        dueDate={draftDate}
                        dueTime={draftTime}
                        onChange={(date, time) => {
                          setDraftDate(date)
                          setDraftTime(time)
                        }}
                      />
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={saveDeadline}
                          className="btn btn-primary px-3 py-1.5 text-xs"
                        >
                          Save deadline
                        </button>
                        <button
                          type="button"
                          onClick={cancelDeadlineEdit}
                          className="btn btn-quiet px-3 py-1.5 text-xs"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : task.dueDate ? (
                    <div className="flex items-center gap-1.5 text-xs">
                      <CalendarIcon size={14} className="text-accent" />
                      <span>{formatFullDate(task.dueDate, task.dueTime, task.dueAt, task.dueTimeZone)}</span>
                      {overdue && <span className="font-semibold text-bad"> · Overdue</span>}
                    </div>
                  ) : (
                    <span className="font-normal text-faint">None scheduled</span>
                  )}
                </dd>
              </div>

              <Detail label="Category">
                {!readOnly && onCategory ? (
                  <select
                    value={task.category || 'Software Engineering'}
                    onChange={(event) => onCategory(task.id, event.target.value)}
                    aria-label="Task category"
                    className="field w-auto max-w-full cursor-pointer px-2.5 py-1 text-xs font-semibold"
                  >
                    {!TASK_CATEGORIES.includes(task.category || 'Software Engineering') &&
                      task.category && (
                        <option value={task.category}>{task.category}</option>
                      )}
                    {TASK_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className={`chip ${categoryStyle.badge}`}>
                    <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${categoryStyle.dot}`} />
                    {task.category || 'Software Engineering'}
                  </span>
                )}
              </Detail>
              <Detail label="Priority">
                {!readOnly && onPriority ? (
                  <select
                    value={priorityKey}
                    onChange={(event) => onPriority(task.id, event.target.value as Priority)}
                    aria-label="Task priority"
                    className="field w-auto cursor-pointer px-2.5 py-1 text-xs font-semibold"
                  >
                    {PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {PRIORITY_META[p].label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className={`chip ${priority.badge}`}>
                    <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${priority.dot}`} />
                    {priority.label}
                  </span>
                )}
              </Detail>
              <Detail label="Recurrence">
                {!readOnly && onRecurrence ? (
                  <select
                    value={task.repeatedTask || 'None'}
                    onChange={(event) =>
                      onRecurrence(task.id, event.target.value as RecurrenceCadence)
                    }
                    aria-label="Task recurrence"
                    className="field w-auto cursor-pointer px-2.5 py-1 text-xs font-semibold"
                  >
                    {RECURRENCE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span>{task.repeatedTask || 'None'}</span>
                )}
              </Detail>
              <Detail label="Telemetry ID">
                <span className="font-mono text-xs text-soft">{displayTaskId}</span>
              </Detail>

              {isShifted && (
                <Detail label="Deadline Reschedule" wide>
                  <span className="text-warn font-semibold">
                    Shifted {task.shiftCount ?? 1}× (+{task.shiftDays ?? 0} days)
                  </span>
                  {task.shiftReason && (
                    <span className="ml-2 text-faint font-normal">· {task.shiftReason}</span>
                  )}
                </Detail>
              )}

              {task.done && task.completedAt && (
                <Detail label="Completed Date" wide>
                  <span>{task.completedAt}</span>
                  {delayTag && (
                    <span className="ml-2 font-normal text-soft">
                      ({delayTag === 'early' ? `Early by ${Math.abs(delayDiffDays!)}d` : delayTag === 'ontime' ? 'On time' : `Delayed by ${delayDiffDays}d`})
                    </span>
                  )}
                </Detail>
              )}

              <Detail label="Created" wide>
                {formatDateTime(task.createdAt)}
              </Detail>
              {reassign && (
                <Detail label="Assigned to" wide>
                  {reassign.onMultiChange ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(() => {
                        const currentIds =
                          reassign.values && reassign.values.length > 0
                            ? reassign.values
                            : reassign.value
                              ? [reassign.value]
                              : []
                        const isAll =
                          currentIds.includes('all') ||
                          (reassign.options.length > 0 &&
                            currentIds.length === reassign.options.length)

                        function toggleAll() {
                          if (isAll) {
                            const fallback = reassign!.options[0]?.id
                            if (fallback) reassign!.onMultiChange!([fallback])
                          } else {
                            reassign!.onMultiChange!(['all'])
                          }
                        }

                        function togglePerson(personId: string) {
                          if (isAll) {
                            const rest = reassign!.options
                              .map((o) => o.id)
                              .filter((id) => id !== personId)
                            reassign!.onMultiChange!(rest.length > 0 ? rest : [personId])
                          } else if (currentIds.includes(personId)) {
                            if (currentIds.length <= 1) return
                            reassign!.onMultiChange!(currentIds.filter((id) => id !== personId))
                          } else {
                            const next = [...currentIds, personId]
                            reassign!.onMultiChange!(
                              next.length === reassign!.options.length ? ['all'] : next,
                            )
                          }
                        }

                        return (
                          <>
                            <button
                              type="button"
                              onClick={toggleAll}
                              aria-pressed={isAll}
                              className={`chip cursor-pointer px-2.5 py-1 text-xs font-semibold transition ${
                                isAll
                                  ? 'bg-accent text-white shadow-2xs'
                                  : 'bg-sunken text-soft hover:bg-hover hover:text-ink'
                              }`}
                            >
                              {isAll ? '✓ All Members' : 'All Members'}
                            </button>
                            {reassign.options.map((option) => {
                              const checked = isAll || currentIds.includes(option.id)
                              return (
                                <button
                                  key={option.id}
                                  type="button"
                                  onClick={() => togglePerson(option.id)}
                                  aria-pressed={checked}
                                  className={`chip cursor-pointer px-2.5 py-1 text-xs font-medium transition ${
                                    checked && !isAll
                                      ? 'border border-accent/40 bg-accent-soft text-accent-ink font-semibold'
                                      : checked && isAll
                                        ? 'bg-accent-soft/50 text-accent-ink'
                                        : 'bg-sunken text-faint hover:bg-hover hover:text-ink'
                                  }`}
                                >
                                  {checked ? `✓ ${option.label}` : option.label}
                                </button>
                              )
                            })}
                          </>
                        )
                      })()}
                    </div>
                  ) : (
                    <select
                      value={reassign.value}
                      onChange={(event) => reassign.onChange(event.target.value)}
                      aria-label="Reassign task"
                      className="field w-auto cursor-pointer px-3 py-1.5 text-xs font-semibold"
                    >
                      {reassign.options.map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  )}
                </Detail>
              )}
            </dl>
          </div>
        </div>
      )}

      {showShiftModal && (
        <ShiftReasonModal
          taskText={task.text}
          originalDate={task.dueDate ?? ''}
          newDate={draftDate}
          onConfirm={handleConfirmShift}
          onCancel={() => setShowShiftModal(false)}
        />
      )}
    </li>
  )
}
