import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { AssigneeOption, Priority } from '../types'
import { PRIORITIES, PRIORITY_META } from '../lib/priority'
import { DeadlineFields } from './DeadlineFields'

interface AddTaskFormProps {
  onAdd: (
    text: string,
    priority: Priority,
    dueDate: string | null,
    dueTime: string | null,
    assigneeId?: string,
  ) => Promise<boolean>
  /** Shown to hosts so a new team task can go straight to a teammate. */
  assignees?: AssigneeOption[]
  defaultAssigneeId?: string
}

export function AddTaskForm({ onAdd, assignees, defaultAssigneeId }: AddTaskFormProps) {
  const [text, setText] = useState('')
  const [priority, setPriority] = useState<Priority>('medium')
  const [dueDate, setDueDate] = useState('')
  const [dueTime, setDueTime] = useState('')
  const [assigneeId, setAssigneeId] = useState(defaultAssigneeId ?? '')
  const [submitting, setSubmitting] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)
  const textRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setAssigneeId(defaultAssigneeId ?? '')
  }, [defaultAssigneeId])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!text.trim()) {
      textRef.current?.focus()
      return
    }
    if (submitting) return

    setAddError(null)
    setSubmitting(true)
    try {
      const saved = await onAdd(text, priority, dueDate || null, dueTime || null, assigneeId || undefined)
      if (!saved) {
        setAddError('Could not add this task. Check your connection and try again.')
        textRef.current?.focus()
        return
      }
      setText('')
      setPriority('medium')
      setDueDate('')
      setDueTime('')
      textRef.current?.focus()
    } catch {
      setAddError('Could not add this task. Check your connection and try again.')
      textRef.current?.focus()
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="border-b border-line bg-gradient-to-b from-accent-soft/45 to-transparent p-4 sm:p-5"
      aria-label="Add a task"
    >
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          ref={textRef}
          type="text"
          value={text}
          onChange={(event) => {
            setText(event.target.value)
            if (addError) setAddError(null)
          }}
          placeholder="What needs doing?"
          maxLength={500}
          autoComplete="off"
          aria-label="New task"
          className="field min-w-0 flex-1 rounded-xl py-2.5 pl-3.5 text-[13px] shadow-sm"
        />

        <button
          type="submit"
          disabled={submitting}
          className="btn btn-primary flex-none px-5 py-2.5"
        >
          <span aria-hidden="true" className="text-base leading-none">
            +
          </span>
          {submitting ? 'Adding…' : 'Add task'}
        </button>
      </div>
      {addError && (
        <p role="alert" className="mt-2 text-[11px] font-medium text-bad">
          {addError}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5 rounded-xl border border-line bg-surface/70 px-2.5 py-1.5">
          <span aria-hidden="true" className={`h-2 w-2 rounded-full ${PRIORITY_META[priority].dot}`} />
          <span className="text-[11px] font-medium text-faint">Priority</span>
          <select
            value={priority}
            onChange={(event) => setPriority(event.target.value as Priority)}
            aria-label="Priority"
            className="w-auto cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-ink outline-none focus:ring-0"
          >
            {PRIORITIES.map((value) => (
              <option key={value} value={value}>
                {PRIORITY_META[value].label} priority
              </option>
            ))}
          </select>
        </label>

        {assignees && assignees.length > 1 && (
          <label className="flex items-center gap-1.5 rounded-xl border border-line bg-surface/70 px-2.5 py-1.5">
            <span aria-hidden="true" className="text-[11px]">
              ◉
            </span>
            <span className="text-[11px] font-medium text-faint">Assign to</span>
            <select
              value={assigneeId}
              onChange={(event) => setAssigneeId(event.target.value)}
              aria-label="Assign task to"
              className="max-w-32 cursor-pointer bg-transparent text-xs font-semibold text-ink outline-none"
            >
              {assignees.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        )}

      </div>

      <fieldset className="mt-3 rounded-xl border border-line bg-surface/70 px-3 py-2.5">
        <legend className="eyebrow px-1">
          Deadline <span className="font-normal normal-case tracking-normal text-faint">· optional</span>
        </legend>
        <DeadlineFields
          dueDate={dueDate}
          dueTime={dueTime}
          onChange={(date, time) => {
            setDueDate(date)
            setDueTime(time)
            if (addError) setAddError(null)
          }}
        />
      </fieldset>
    </form>
  )
}
