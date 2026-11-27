import { useId, useState } from 'react'
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react'
import type { Task, Priority, ReassignControl } from '../types'
import { formatDateTime, formatDueDate, formatFullDate, isDueToday, isOverdue } from '../lib/tasks'
import { PRIORITY_META } from '../lib/priority'

interface TaskItemProps {
  task: Task
  onToggle: (id: string) => void
  onDelete: (id: string) => void
  onEdit: (id: string, text: string) => void
  onProgress: (id: string, value: number) => void
  onNotes: (id: string, notes: string) => void
  /** Text/delete controls are limited to the assignee and host. */
  readOnly?: boolean
  /** Completion and progress are open to every team member. Defaults to editable. */
  canTrack?: boolean
  /** Extra context under the title, e.g. the assignee and creator. */
  meta?: ReactNode
  /** Host-only reassignment control in the details panel. */
  reassign?: ReassignControl | null
}

const QUICK_PROGRESS = [0, 25, 50, 75, 100]

export function TaskItem({
  task,
  onToggle,
  onDelete,
  onEdit,
  onProgress,
  onNotes,
  readOnly = false,
  canTrack = true,
  meta,
  reassign,
}: TaskItemProps) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(task.text)
  const [expanded, setExpanded] = useState(false)

  const notesId = useId()
  const overdue = isOverdue(task)
  const dueToday = isDueToday(task)
  const priorityKey: Priority = task.priority in PRIORITY_META ? task.priority : 'medium'
  const priority = PRIORITY_META[priorityKey]

  // Tasks can reach the UI from state that predates these fields (e.g. restored
  // by hot reload, or older saved data), so never assume they exist.
  const notes = task.notes ?? ''
  const progress = typeof task.progress === 'number' ? task.progress : task.done ? 100 : 0
  const hasNotes = notes.trim().length > 0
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
              autoFocus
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
                  title={`Deadline ${task.dueDate}${task.dueTime ? ` at ${task.dueTime}` : ''}`}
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
                  {formatDueDate(task.dueDate, task.dueTime)}
                  {overdue && <span className="sr-only">(overdue)</span>}
                </span>
              )}

              {progress > 0 && (
                <span
                  title={`${progress}% complete`}
                  className="chip bg-accent-soft font-semibold text-accent-ink"
                >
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

        <div className="flex flex-none gap-0.5">
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            aria-expanded={expanded}
            aria-label={`${expanded ? 'Hide' : 'Show'} progress and notes for "${task.text}"`}
            title={expanded ? 'Hide details' : 'Progress & notes'}
            className="icon-btn"
          >
            <span
              aria-hidden="true"
              className={'text-[11px] transition-transform duration-200 ' + (expanded ? 'rotate-180' : '')}
            >
              ▾
            </span>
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

      {expanded && (
        <div className="border-t border-line bg-sunken/60 px-4 py-4 sm:pl-[4.5rem] sm:pr-5">
          <div className="flex items-center justify-between gap-3">
            <span className="eyebrow">Progress</span>
            <span className="text-sm font-semibold tabular-nums text-accent-ink">{progress}%</span>
          </div>

          {readOnly && (
            <p className="mt-1 text-[11px] text-faint">
              Only the assignee and host can rename or delete this task.
            </p>
          )}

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
            className="progress-range mt-3"
            style={{ '--range': `${progress}%` } as CSSProperties}
          />

          <div className="mt-3 flex flex-wrap gap-1.5">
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
                    'chip cursor-pointer tabular-nums transition ' +
                    (active ? 'bg-accent text-white' : 'hover:bg-hover hover:text-ink')
                  }
                >
                  {value}%
                </button>
              )
            })}
          </div>

          <div className="mt-4">
            <label htmlFor={notesId} className="eyebrow">
              Notes
            </label>
            <textarea
              id={notesId}
              value={notes}
              readOnly={readOnly}
              onChange={(event) => onNotes(task.id, event.target.value)}
              rows={3}
              maxLength={2000}
              placeholder="How's it going? e.g. “outline done, half the draft written”"
              className="field mt-2 read-only:cursor-default"
            />
            <p className="mt-1 text-right text-[10px] tabular-nums text-faint">
              {notes.length}/2000
            </p>
          </div>

          <dl className="mt-3 space-y-1.5 border-t border-line pt-3 text-[11px]">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-faint">Status</dt>
              <dd className="font-semibold text-ink">
                {task.done ? 'Completed' : `${progress}% complete`}
              </dd>
            </div>

            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-faint">Priority</dt>
              <dd>
                <span className={`chip ${priority.badge}`}>
                  <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${priority.dot}`} />
                  {priority.label}
                </span>
              </dd>
            </div>

            {reassign && (
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-faint">Assigned to</dt>
                <dd>
                  <select
                    value={reassign.value}
                    onChange={(event) => reassign.onChange(event.target.value)}
                    aria-label="Reassign task"
                    className="field w-auto cursor-pointer px-2 py-1 text-[11px] font-semibold"
                  >
                    {reassign.options.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </dd>
              </div>
            )}

            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-faint">Deadline</dt>
              <dd className="text-right font-semibold text-ink">
                {task.dueDate ? (
                  <>
                    {formatFullDate(task.dueDate, task.dueTime)}
                    {overdue && <span className="text-bad"> · overdue</span>}
                  </>
                ) : (
                  <span className="font-normal text-faint">None</span>
                )}
              </dd>
            </div>

            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-faint">Added</dt>
              <dd className="text-right font-semibold text-ink">{formatDateTime(task.createdAt)}</dd>
            </div>
          </dl>
        </div>
      )}
    </li>
  )
}
