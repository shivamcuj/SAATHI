import { useEffect, useId, useRef, useState } from 'react'
import type { CSSProperties, FormEvent, KeyboardEvent, ReactNode } from 'react'
import { RECURRENCE_OPTIONS, TASK_CATEGORIES } from '../types'
import type {
  Priority,
  ReassignControl,
  RecurrenceCadence,
  ShiftReason,
  Subtask,
  Task,
  TaskIssue,
} from '../types'
import { PRIORITIES, PRIORITY_META } from '../lib/priority'
import { dayDiff } from '../lib/analytics'
import { registerBackButtonHandler } from '../lib/capacitor'
import {
  calculateSubtaskProgress,
  formatDateTime,
  formatFullDate,
  formatTaskId,
  getCategoryStyle,
  getTagColor,
  isOverdue,
  newId,
} from '../lib/tasks'
import { useNow } from '../context/NowContext'
import { DeadlineFields } from './DeadlineFields'
import { ShiftReasonModal } from './ShiftReasonModal'
import {
  AlertCircleIcon,
  CalendarIcon,
  CheckCircleIcon,
  EditIcon,
  FileTextIcon,
  PlusIcon,
  SparklesIcon,
  TagIcon,
  TrashIcon,
  XIcon,
} from './icons'

export interface TaskDetailDrawerProps {
  task: Task
  onClose: () => void
  onToggle: (id: string) => void
  onDelete: (id: string) => void
  onEdit: (id: string, text: string) => void
  onProgress: (id: string, value: number) => void
  onNotes: (id: string, notes: string) => void
  onDeadline: (id: string, dueDate: string | null, dueTime: string | null) => void
  onShiftDeadline?: (id: string, newDueDate: string, reason: ShiftReason) => void
  onSubtasks?: (id: string, subtasks: Subtask[]) => void
  onTags?: (id: string, tags: string[]) => void
  onRecurrence?: (id: string, repeatedTask: RecurrenceCadence) => void
  onPriority?: (id: string, priority: Priority) => void
  onCategory?: (id: string, category: string) => void
  streakCount?: number
  readOnly?: boolean
  canTrack?: boolean
  meta?: ReactNode
  reassign?: ReassignControl | null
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

export function TaskDetailDrawer({
  task,
  onClose,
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
  readOnly = false,
  canTrack = true,
  meta,
  reassign,
  issue,
}: TaskDetailDrawerProps) {
  const [editingTitle, setEditingTitle] = useState(false)
  const [titleDraft, setTitleDraft] = useState(task.text)
  const [editingDeadline, setEditingDeadline] = useState(false)
  const [draftDate, setDraftDate] = useState(task.dueDate ?? '')
  const [draftTime, setDraftTime] = useState(task.dueTime ?? '')
  const [newSubtaskText, setNewSubtaskText] = useState('')
  const [newTagText, setNewTagText] = useState('')
  const [showShiftModal, setShowShiftModal] = useState(false)

  const titleInputRef = useRef<HTMLInputElement>(null)
  const closeBtnRef = useRef<HTMLButtonElement>(null)
  const notesId = useId()
  const headingId = useId()
  const now = useNow()

  // Sync draft state when switching between tasks while drawer stays open.
  useEffect(() => {
    setEditingTitle(false)
    setTitleDraft(task.text)
    setEditingDeadline(false)
    setDraftDate(task.dueDate ?? '')
    setDraftTime(task.dueTime ?? '')
    setNewSubtaskText('')
    setNewTagText('')
    setShowShiftModal(false)
  }, [task.id])

  useEffect(() => {
    if (!editingDeadline) {
      setDraftDate(task.dueDate ?? '')
      setDraftTime(task.dueTime ?? '')
    }
  }, [task.dueDate, task.dueTime, editingDeadline])

  useEffect(() => {
    if (editingTitle) titleInputRef.current?.focus()
  }, [editingTitle])

  // Body scroll lock + Escape key handling while drawer is open.
  useEffect(() => {
    closeBtnRef.current?.focus()
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape' && !showShiftModal) {
        event.preventDefault()
        onClose()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    const unsubBack = registerBackButtonHandler(() => {
      if (showShiftModal) {
        setShowShiftModal(false)
        return true
      }
      onClose()
      return true
    })

    return () => {
      document.body.style.overflow = prevOverflow
      document.removeEventListener('keydown', handleKeyDown)
      unsubBack()
    }
  }, [onClose, showShiftModal])

  const subtasks = task.subtasks ?? []
  const tags = task.tags ?? []
  const notes = task.notes ?? ''
  const progress = typeof task.progress === 'number' ? task.progress : task.done ? 100 : 0
  const priorityKey: Priority = task.priority in PRIORITY_META ? task.priority : 'medium'
  const priority = PRIORITY_META[priorityKey]
  const categoryStyle = getCategoryStyle(task.category)
  const overdue = isOverdue(task, now)
  const isShifted = (task.shiftCount ?? 0) > 0 || Boolean(task.dateShifted)
  const displayTaskId = formatTaskId(task.taskId || task.id)

  let delayDiffDays: number | null = null
  let delayTag: 'early' | 'ontime' | 'delayed' | null = null
  if (task.done && task.completedAt && (task.deadline || task.dueDate)) {
    const targetDate = task.deadline || task.dueDate!
    delayDiffDays = dayDiff(targetDate, task.completedAt)
    if (delayDiffDays < 0) delayTag = 'early'
    else if (delayDiffDays === 0) delayTag = 'ontime'
    else delayTag = 'delayed'
  }

  const statusLabel = task.done
    ? 'Completed'
    : progress === 0
      ? 'Not started'
      : progress >= 75
        ? 'Almost there'
        : 'In progress'

  function commitTitle() {
    const trimmed = titleDraft.trim()
    if (trimmed && trimmed !== task.text) onEdit(task.id, trimmed)
    else setTitleDraft(task.text)
    setEditingTitle(false)
  }

  function handleTitleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.preventDefault()
      commitTitle()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      setTitleDraft(task.text)
      setEditingTitle(false)
    }
  }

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
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Backdrop */}
      <button
        type="button"
        onClick={onClose}
        aria-label="Close task details"
        className="fixed inset-0 bg-ink/40 backdrop-blur-[2px] cursor-pointer"
      />

      {/* Slide-over Side Drawer */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        className="slide-in-right relative z-10 flex h-full w-full max-w-xl flex-col border-l border-line bg-surface shadow-pop pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)]"
      >
        {/* Drawer Sticky Header */}
        <header className="flex items-start gap-3 border-b border-line bg-gradient-to-b from-accent-soft/25 via-surface to-surface px-5 py-4">
          <input
            type="checkbox"
            checked={task.done}
            disabled={!canTrack}
            onChange={() => onToggle(task.id)}
            aria-label={`Mark "${task.text}" as ${task.done ? 'not done' : 'done'}`}
            className="task-checkbox mt-1"
          />

          <div className="min-w-0 flex-1">
            <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
              <span className="chip bg-sunken font-mono text-[10px] font-semibold text-soft px-1.5 py-0">
                {displayTaskId}
              </span>
              <span
                className={`chip text-[10px] font-semibold px-2 py-0 ${
                  task.done
                    ? 'bg-good-soft text-good'
                    : overdue
                      ? 'bg-bad-soft text-bad'
                      : 'bg-accent-soft text-accent-ink'
                }`}
              >
                {statusLabel}
              </span>
              {task.repeatedTask && task.repeatedTask !== 'None' && (
                <span className="chip bg-accent-soft/70 text-[10px] font-semibold text-accent-ink px-2 py-0">
                  ⟳ {task.repeatedTask}
                  {streakCount > 0 ? ` 🔥 ${streakCount}` : ''}
                </span>
              )}
              {meta && <span className="chip chip-outline text-[10px] text-faint">{meta}</span>}
            </div>

            {editingTitle ? (
              <input
                ref={titleInputRef}
                type="text"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onKeyDown={handleTitleKeyDown}
                onBlur={commitTitle}
                maxLength={500}
                aria-label="Edit task title"
                className="field py-1 text-base font-bold"
              />
            ) : (
              <h2
                id={headingId}
                className={`break-words text-base font-bold leading-snug sm:text-lg ${
                  task.done ? 'text-faint line-through opacity-75' : 'text-ink'
                }`}
              >
                {readOnly ? (
                  task.text
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setTitleDraft(task.text)
                      setEditingTitle(true)
                    }}
                    title="Click to rename task"
                    className="text-left hover:text-accent cursor-pointer transition-colors"
                  >
                    {task.text}
                  </button>
                )}
              </h2>
            )}
          </div>

          <div className="flex flex-none items-center gap-1">
            {!readOnly && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setTitleDraft(task.text)
                    setEditingTitle(true)
                  }}
                  aria-label={`Rename "${task.text}"`}
                  title="Rename task"
                  className="icon-btn h-9 w-9 rounded-xl"
                >
                  <EditIcon size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDelete(task.id)
                    onClose()
                  }}
                  aria-label={`Delete "${task.text}"`}
                  title="Delete task"
                  className="icon-btn icon-btn-danger h-9 w-9 rounded-xl"
                >
                  <TrashIcon size={15} />
                </button>
              </>
            )}
            <button
              ref={closeBtnRef}
              type="button"
              onClick={onClose}
              aria-label="Close task details"
              title="Close (Esc)"
              className="icon-btn h-9 w-9 rounded-xl border border-line bg-sunken/60"
            >
              <XIcon size={16} />
            </button>
          </div>
        </header>

        {/* Scrollable Drawer Content */}
        <div className="flex-1 overflow-y-auto scroll-thin p-5 space-y-5">
          {issue && (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-2 rounded-xl bg-bad-soft px-3 py-2.5 text-xs font-medium text-bad"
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

          {/* Progress Dial & Slider Card */}
          <section className="rounded-2xl border border-line bg-sunken/30 p-4">
            <div className="mb-3 flex items-center gap-2">
              <SparklesIcon size={15} className="text-accent" />
              <h3 className="eyebrow text-[10px]">Progress &amp; Completion</h3>
            </div>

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
                            : 'bg-surface text-soft hover:bg-hover hover:text-ink')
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
              <div className="mt-4 flex items-center gap-2 rounded-xl bg-surface px-3.5 py-2 text-xs text-soft">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-accent" />
                <span>You can track progress. Only the assignee or host can rename or delete this task.</span>
              </div>
            )}
          </section>

          {/* Subtasks & Checklist */}
          <section className="border-t border-line pt-4">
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
          </section>

          {/* Tags & Labels */}
          <section className="border-t border-line pt-4">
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
                  className="field py-1.5 px-3 text-xs flex-1"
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
          </section>

          {/* Notes */}
          <section className="border-t border-line pt-4">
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
              rows={4}
              maxLength={2000}
              placeholder="Add notes, bullet points, links, or context as you go…"
              className="field mt-2 text-xs read-only:cursor-default"
            />
          </section>

          {/* Metadata & Properties Grid */}
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line text-xs">
            <Detail label="Status">{task.done ? 'Completed' : `${progress}% complete`}</Detail>
            <Detail label="Telemetry ID">
              <span className="font-mono text-xs text-soft">{displayTaskId}</span>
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
                    task.category && <option value={task.category}>{task.category}</option>}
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

            <Detail label="Recurrence" wide={!task.done || !task.completedAt}>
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
              <Detail label="Completed Date">
                <span>{task.completedAt}</span>
                {delayTag && (
                  <span className="ml-2 font-normal text-soft">
                    (
                    {delayTag === 'early'
                      ? `Early by ${Math.abs(delayDiffDays!)}d`
                      : delayTag === 'ontime'
                        ? 'On time'
                        : `Delayed by ${delayDiffDays}d`}
                    )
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

        {showShiftModal && (
          <ShiftReasonModal
            taskText={task.text}
            originalDate={task.dueDate ?? ''}
            newDate={draftDate}
            onConfirm={handleConfirmShift}
            onCancel={() => setShowShiftModal(false)}
          />
        )}
      </aside>
    </div>
  )
}
