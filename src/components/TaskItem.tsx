import { useId, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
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
    'block w-full break-words text-left text-sm leading-relaxed transition ' +
    (task.done
      ? 'text-slate-400 line-through dark:text-slate-500'
      : 'text-slate-800 dark:text-slate-100')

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
    <li className="border-b border-slate-200 last:border-b-0 dark:border-slate-800">
      <div className="group flex items-start gap-3 px-4 py-3">
        <input
          type="checkbox"
          checked={task.done}
          disabled={!canTrack}
          onChange={() => onToggle(task.id)}
          aria-label={`Mark "${task.text}" as ${task.done ? 'not done' : 'done'}`}
          title={canTrack ? undefined : 'Only team members can track this task'}
          className="task-checkbox mt-0.5 disabled:cursor-not-allowed disabled:opacity-70"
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
              className="w-full rounded-lg border border-indigo-500 bg-white px-2 py-1 text-sm text-slate-900 focus:outline-none dark:border-indigo-400 dark:bg-slate-800 dark:text-slate-100"
            />
          ) : readOnly ? (
            <span className={textClass}>{task.text}</span>
          ) : (
            <button type="button" onClick={startEditing} title="Click to edit" className={textClass}>
              {task.text}
            </button>
          )}

          {(priorityKey !== 'medium' || task.dueDate || progress > 0 || hasNotes || meta) && (
            <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {priorityKey !== 'medium' && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${priority.badge}`}
                >
                  <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${priority.dot}`} />
                  {priority.label}
                </span>
              )}

              {task.dueDate && (
                <span
                  title={`Deadline ${task.dueDate}${task.dueTime ? ` at ${task.dueTime}` : ''}`}
                  className={
                    'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ' +
                    (overdue
                      ? 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300'
                      : dueToday
                        ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'
                        : 'bg-slate-200 text-slate-600 dark:bg-slate-500/20 dark:text-slate-300')
                  }
                >
                  <span aria-hidden="true">📅</span>
                  {formatDueDate(task.dueDate, task.dueTime)}
                  {overdue && <span className="sr-only">(overdue)</span>}
                </span>
              )}

              {progress > 0 && (
                <span
                  title={`${progress}% complete`}
                  className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 tabular-nums dark:bg-indigo-500/15 dark:text-indigo-300"
                >
                  {progress}%
                </span>
              )}

              {hasNotes && (
                <span
                  title="Has notes"
                  className="inline-flex items-center rounded-full bg-slate-200 px-2 py-0.5 text-[11px] dark:bg-slate-500/20"
                >
                  <span aria-hidden="true">📝</span>
                  <span className="sr-only">Has notes</span>
                </span>
              )}

              {meta && (
                <span className="ml-auto text-[11px] text-slate-500 dark:text-slate-400">
                  {meta}
                </span>
              )}
            </span>
          )}
        </div>

        <div className="flex flex-none gap-1">
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            aria-expanded={expanded}
            aria-label={`${expanded ? 'Hide' : 'Show'} progress and notes for "${task.text}"`}
            title={expanded ? 'Hide details' : 'Progress & notes'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <span
              aria-hidden="true"
              className={'transition-transform duration-150 ' + (expanded ? 'rotate-180' : '')}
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
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <span aria-hidden="true">✎</span>
              </button>

              <button
                type="button"
                onClick={() => onDelete(task.id)}
                aria-label={`Delete "${task.text}"`}
                title="Delete"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-red-50 hover:text-red-600 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500 dark:hover:bg-red-500/10 dark:hover:text-red-400"
              >
                <span aria-hidden="true">✕</span>
              </button>
            </>
          )}
        </div>
      </div>

      {expanded && (
        <div className="border-t border-slate-200 bg-slate-50/70 px-4 py-4 pl-12 dark:border-slate-800 dark:bg-slate-800/30">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Progress
            </span>
            <span className="text-sm font-semibold text-indigo-600 tabular-nums dark:text-indigo-400">
              {progress}%
            </span>
          </div>

          {readOnly && (
            <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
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
            className="mt-2 w-full cursor-pointer accent-indigo-600 disabled:cursor-not-allowed disabled:opacity-60"
          />

          <div className="mt-1 flex flex-wrap gap-1">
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
                    'rounded-md px-2 py-0.5 text-[11px] font-medium tabular-nums transition disabled:cursor-not-allowed disabled:opacity-60 ' +
                    (active
                      ? 'bg-indigo-600 text-white'
                      : 'bg-white text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700')
                  }
                >
                  {value}%
                </button>
              )
            })}
          </div>

          <div className="mt-4">
            <label
              htmlFor={notesId}
              className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
            >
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
              className="mt-1.5 w-full resize-y rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 transition placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none read-only:cursor-default read-only:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400 dark:read-only:bg-slate-800/40"
            />
            <p className="mt-1 text-right text-[10px] text-slate-400 tabular-nums dark:text-slate-500">
              {notes.length}/2000
            </p>
          </div>

          <dl className="mt-3 space-y-1 border-t border-slate-200 pt-3 text-[11px] dark:border-slate-700">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-slate-400 dark:text-slate-500">Status</dt>
              <dd className="font-medium text-slate-700 dark:text-slate-200">
                {task.done ? 'Completed' : `${progress}% complete`}
              </dd>
            </div>

            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-slate-400 dark:text-slate-500">Priority</dt>
              <dd>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ${priority.badge}`}
                >
                  <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${priority.dot}`} />
                  {priority.label}
                </span>
              </dd>
            </div>

            {reassign && (
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-slate-400 dark:text-slate-500">Assigned to</dt>
                <dd>
                  <select
                    value={reassign.value}
                    onChange={(event) => reassign.onChange(event.target.value)}
                    aria-label="Reassign task"
                    className="cursor-pointer rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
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
              <dt className="text-slate-400 dark:text-slate-500">Deadline</dt>
              <dd className="text-right font-medium text-slate-700 dark:text-slate-200">
                {task.dueDate ? (
                  <>
                    {formatFullDate(task.dueDate, task.dueTime)}
                    {overdue && (
                      <span className="text-red-600 dark:text-red-400"> · overdue</span>
                    )}
                  </>
                ) : (
                  <span className="font-normal text-slate-400 dark:text-slate-500">None</span>
                )}
              </dd>
            </div>

            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-slate-400 dark:text-slate-500">Added</dt>
              <dd className="text-right font-medium text-slate-700 dark:text-slate-200">
                {formatDateTime(task.createdAt)}
              </dd>
            </div>
          </dl>
        </div>
      )}
    </li>
  )
}
