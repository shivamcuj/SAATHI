import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { AssigneeOption, Priority } from '../types'
import { PRIORITIES, PRIORITY_META } from '../lib/priority'

interface AddTaskFormProps {
  onAdd: (
    text: string,
    priority: Priority,
    dueDate: string | null,
    dueTime: string | null,
    assigneeId?: string,
  ) => void
  /** Shown to hosts so a new team task can go straight to a teammate. */
  assignees?: AssigneeOption[]
  defaultAssigneeId?: string
}

const fieldClasses =
  'rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 transition ' +
  'placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none ' +
  'dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-100 dark:placeholder:text-slate-500 ' +
  'dark:focus:border-indigo-400 dark:focus:bg-slate-800'

export function AddTaskForm({ onAdd, assignees, defaultAssigneeId }: AddTaskFormProps) {
  const [text, setText] = useState('')
  const [priority, setPriority] = useState<Priority>('medium')
  const [dueDate, setDueDate] = useState('')
  const [dueTime, setDueTime] = useState('')
  const [assigneeId, setAssigneeId] = useState(defaultAssigneeId ?? '')
  const textRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setAssigneeId(defaultAssigneeId ?? '')
  }, [defaultAssigneeId])

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!text.trim()) {
      textRef.current?.focus()
      return
    }

    onAdd(text, priority, dueDate || null, dueTime || null, assigneeId || undefined)
    setText('')
    setPriority('medium')
    setDueDate('')
    setDueTime('')
    textRef.current?.focus()
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="border-b border-slate-200 p-4 dark:border-slate-800"
      aria-label="Add a task"
    >
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          ref={textRef}
          type="text"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="What needs doing?"
          maxLength={500}
          autoComplete="off"
          aria-label="New task"
          className={`${fieldClasses} min-w-0 flex-1`}
        />

        <button
          type="submit"
          className="flex-none rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
        >
          Add
        </button>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
          <span className="sr-only">Priority</span>
          <span
            aria-hidden="true"
            className={`h-2 w-2 rounded-full ${PRIORITY_META[priority].dot}`}
          />
          <select
            value={priority}
            onChange={(event) => setPriority(event.target.value as Priority)}
            aria-label="Priority"
            className={`${fieldClasses} cursor-pointer py-1.5 text-xs`}
          >
            {PRIORITIES.map((value) => (
              <option key={value} value={value}>
                {PRIORITY_META[value].label} priority
              </option>
            ))}
          </select>
        </label>

        {assignees && assignees.length > 1 && (
          <label className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800/60">
            <span aria-hidden="true" className="text-xs">
              👤
            </span>
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Assign to
            </span>
            <select
              value={assigneeId}
              onChange={(event) => setAssigneeId(event.target.value)}
              aria-label="Assign task to"
              className="cursor-pointer bg-transparent text-xs text-slate-700 focus:outline-none dark:text-slate-200"
            >
              {assignees.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800/60">
          <span aria-hidden="true" className="text-xs">
            📅
          </span>
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Deadline
          </span>
          <input
            type="date"
            value={dueDate}
            onChange={(event) => setDueDate(event.target.value)}
            aria-label="Deadline date (optional)"
            className="cursor-pointer bg-transparent text-xs text-slate-700 focus:outline-none dark:text-slate-200 dark:[color-scheme:dark]"
          />
          <input
            type="time"
            value={dueTime}
            onChange={(event) => setDueTime(event.target.value)}
            aria-label="Deadline time (optional)"
            title="Optional time"
            className="cursor-pointer bg-transparent text-xs text-slate-700 focus:outline-none dark:text-slate-200 dark:[color-scheme:dark]"
          />
        </label>

        {(dueDate || dueTime) && (
          <button
            type="button"
            onClick={() => {
              setDueDate('')
              setDueTime('')
            }}
            className="rounded-lg px-2 py-1 text-xs text-slate-500 underline-offset-2 hover:text-red-600 hover:underline dark:text-slate-400 dark:hover:text-red-400"
          >
            Clear deadline
          </button>
        )}
      </div>
    </form>
  )
}
