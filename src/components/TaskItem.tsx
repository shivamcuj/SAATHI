import { useEffect, useId, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react'
import type { Task, Priority, ReassignControl, TaskIssue } from '../types'
import { formatDateTime, formatDueDate, formatFullDate, isDueToday, isOverdue } from '../lib/tasks'
import { PRIORITY_META } from '../lib/priority'
import { useNow } from '../context/NowContext'
import { DeadlineFields } from './DeadlineFields'

interface TaskItemProps {
  task: Task
  onToggle: (id: string) => void
  onDelete: (id: string) => void
  onEdit: (id: string, text: string) => void
  onProgress: (id: string, value: number) => void
  onNotes: (id: string, notes: string) => void
  /** Changes a deadline, including clearing it with empty strings. */
  onDeadline: (id: string, dueDate: string | null, dueTime: string | null) => void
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
    <div className={`bg-surface px-3 py-2.5 ${wide ? 'col-span-2' : ''}`}>
      <dt className="eyebrow">{label}</dt>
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

  const now = useNow()
  const editRef = useRef<HTMLInputElement>(null)
  const notesId = useId()
  const detailsId = useId()
  const overdue = isOverdue(task, now)
  const dueToday = isDueToday(task, now)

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

  // Tasks can reach the UI from state that predates these fields (e.g. restored
  // by hot reload, or older saved data), so never assume they exist.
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
    'block w-full break-words text-left text-[14px] font-medium leading-relaxed transition ' +
    (task.done ? 'text-faint line-through' : 'text-ink')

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
    onDeadline(task.id, draftDate || null, draftTime || null)
    setEditingDeadline(false)
  }

  return (
    <li className="group border-b border-line transition-colors last:border-b-0 hover:bg-accent-soft/25">
      <div className="flex items-start gap-3 px-4 py-3.5 sm:px-5">
        <input
          type="checkbox"
          checked={task.done}
          disabled={!canTrack}
          onChange={() => onToggle(task.id)}
          aria-label={`Mark "${task.text}" as ${task.done ? 'not done' : 'done'}`}
          title={canTrack ? undefined : 'Only team members can track this task'}
          className="task-checkbox mt-0.5"
        />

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

          {(priorityKey !== 'medium' || task.dueDate || progress > 0 || hasNotes || meta) && (
            <span className="mt-2 flex flex-wrap items-center gap-1.5">
              {priorityKey !== 'medium' && (
                <span className={`chip ${priority.badge}`}>
                  <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${priority.dot}`} />
                  {priority.label}
                </span>
              )}

              {task.dueDate && (
                <span
                  title={`Deadline ${formatFullDate(task.dueDate, task.dueTime, task.dueAt, task.dueTimeZone)}`}
                  className={
                    'chip ' +
                    (overdue
                      ? 'bg-bad-soft text-bad'
                      : dueToday
                        ? 'bg-warn-soft text-warn'
                        : 'text-soft')
                  }
                >
                  <span aria-hidden="true">◷</span>
                  {formatDueDate(task.dueDate, task.dueTime, now, task.dueAt, task.dueTimeZone)}
                  {overdue && <span className="sr-only">(overdue)</span>}
                </span>
              )}

              {progress > 0 && (
                <span
                  title={`${progress}% complete`}
                  className="chip gap-2 bg-accent-soft font-semibold text-accent-ink"
                >
                  <span
                    aria-hidden="true"
                    className="h-1 w-6 overflow-hidden rounded-full bg-line-strong"
                  >
                    <span
                      className="block h-full rounded-full bg-accent"
                      style={{ width: `${progress}%` }}
                    />
                  </span>
                  {progress}%
                </span>
              )}

              {hasNotes && (
                <span title="Has notes" className="chip">
                  <span aria-hidden="true">✎</span>
                  <span className="sr-only">Has notes</span>
                </span>
              )}

              {meta && <span className="chip chip-outline ml-auto text-faint">{meta}</span>}
            </span>
          )}
        </div>

        <div className="flex flex-none items-center gap-0.5">
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            aria-expanded={expanded}
            aria-controls={expanded ? detailsId : undefined}
            aria-label={`${expanded ? 'Hide' : 'Show'} progress and notes for "${task.text}"`}
            title={expanded ? 'Hide details' : 'Progress & notes'}
            className={
              'inline-flex h-8 items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 ' +
              (expanded
                ? 'bg-accent-soft text-accent-ink'
                : 'text-faint hover:bg-hover hover:text-ink')
            }
          >
            <span aria-hidden="true">Details</span>
            <svg
              aria-hidden="true"
              viewBox="0 0 12 12"
              className={'h-3 w-3 transition-transform duration-200 ' + (expanded ? 'rotate-180' : '')}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m2.5 4.5 3.5 3.5 3.5-3.5" />
            </svg>
          </button>

          {!readOnly && (
            <>
              <button
                type="button"
                onClick={startEditing}
                aria-label={`Edit "${task.text}"`}
                title="Edit"
                className="icon-btn"
              >
                <span aria-hidden="true" className="text-sm">
                  ✎
                </span>
              </button>

              <button
                type="button"
                onClick={() => onDelete(task.id)}
                aria-label={`Delete "${task.text}"`}
                title="Delete"
                className="icon-btn icon-btn-danger"
              >
                <span aria-hidden="true" className="text-sm">
                  ✕
                </span>
              </button>
            </>
          )}
        </div>
      </div>

      {issue && (
        <div
          role="alert"
          className="mx-4 mb-3 flex flex-wrap items-center gap-2 rounded-xl bg-bad-soft px-3 py-2 text-xs font-medium text-bad sm:mx-5"
        >
          <span aria-hidden="true" className="text-sm leading-none">
            !
          </span>
          <span className="min-w-0 flex-1">{issue.message}</span>
          <button
            type="button"
            onClick={issue.onRetry}
            className="btn btn-quiet px-2 py-1 text-xs"
          >
            Retry
          </button>
          <button
            type="button"
            onClick={issue.onDiscard}
            className="btn btn-quiet px-2 py-1 text-xs text-bad"
          >
            Discard
          </button>
        </div>
      )}

      {expanded && (
        <div id={detailsId} className="details-panel px-4 pb-4 sm:px-5 sm:pb-5">
          <div className="rounded-2xl border border-line bg-surface/80 p-4 shadow-sm sm:p-5">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-soft text-base text-accent-ink"
                >
                  ◎
                </span>
                <div>
                  <p className="text-[13px] font-semibold text-ink">Progress &amp; notes</p>
                  <p className="mt-0.5 text-xs text-soft">
                    A clear view of where this task stands.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setExpanded(false)}
                aria-label={`Close details for "${task.text}"`}
                title="Close details"
                className="icon-btn"
              >
                <span aria-hidden="true" className="text-sm">
                  ✕
                </span>
              </button>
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
                  <span className="eyebrow mt-0.5">done</span>
                </div>
              </div>

              <div className="min-w-0">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="eyebrow">Completion</p>
                    <p className="mt-1 text-sm font-semibold text-ink">{statusLabel}</p>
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
                      <span key={tick} className={progress >= tick ? 'text-accent' : ''}>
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
                          'chip w-full justify-center px-0 py-1 tabular-nums transition ' +
                          (active
                            ? 'bg-accent text-white shadow-sm'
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
              <p className="mt-4 flex items-center gap-2 rounded-xl bg-sunken px-3 py-2 text-xs text-soft">
                <span aria-hidden="true" className="text-accent">
                  ◉
                </span>
                You can tick and track this task. Only the assignee and host can rename or delete it.
              </p>
            )}

            <div className="mt-5 border-t border-line pt-4">
              <div className="flex items-center justify-between gap-3">
                <label htmlFor={notesId} className="eyebrow">
                  Notes
                </label>
                <span className="text-xs tabular-nums text-soft">{notes.length}/2000</span>
              </div>
              <textarea
                id={notesId}
                value={notes}
                readOnly={readOnly}
                onChange={(event) => onNotes(task.id, event.target.value)}
                rows={3}
                maxLength={2000}
                placeholder="Add context as you go — what's done, what's next…"
                className="field mt-2 read-only:cursor-default"
              />
            </div>

            <dl className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line text-xs">
              <Detail label="Status">{task.done ? 'Completed' : `${progress}% complete`}</Detail>
              <Detail label="Priority">
                <span className={`chip ${priority.badge}`}>
                  <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${priority.dot}`} />
                  {priority.label}
                </span>
              </Detail>

              <div className="col-span-2 bg-surface px-3 py-2.5">
                <div className="flex items-center justify-between gap-3">
                  <dt className="eyebrow">Deadline</dt>
                  {!readOnly && !editingDeadline && (
                    <button
                      type="button"
                      onClick={startDeadlineEdit}
                      className="btn btn-quiet px-2 py-1 text-[11px]"
                    >
                      {task.dueDate ? 'Change' : 'Add date'}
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
                    <>
                      {formatFullDate(task.dueDate, task.dueTime, task.dueAt, task.dueTimeZone)}
                      {overdue && <span className="text-bad"> · overdue</span>}
                    </>
                  ) : (
                    <span className="font-normal text-faint">None</span>
                  )}
                </dd>
              </div>

              <Detail label="Added" wide>
                {formatDateTime(task.createdAt)}
              </Detail>
              {reassign && (
                <Detail label="Assigned to" wide>
                  <select
                    value={reassign.value}
                    onChange={(event) => reassign.onChange(event.target.value)}
                    aria-label="Reassign task"
                    className="field w-auto cursor-pointer px-2 py-1 text-xs font-semibold"
                  >
                    {reassign.options.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </Detail>
              )}
            </dl>
          </div>
        </div>
      )}
    </li>
  )
}
