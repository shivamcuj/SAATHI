import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { AssigneeOption, Priority, RecurrenceCadence } from '../types'
import { PRIORITIES, PRIORITY_META } from '../lib/priority'
import { getTagColor } from '../lib/tasks'
import { RECURRENCE_OPTIONS, TASK_CATEGORIES } from '../types'
import { DeadlineFields } from './DeadlineFields'
import { AlertCircleIcon, ChevronDownIcon, ClockIcon, PlusIcon, TagIcon, UsersIcon } from './icons'

interface AddTaskFormProps {
  onAdd: (
    text: string,
    priority: Priority,
    dueDate: string | null,
    dueTime: string | null,
    assigneeId?: string,
    tags?: string[],
    category?: string,
    repeatedTask?: RecurrenceCadence,
    assigneeIds?: string[],
  ) => Promise<boolean>
  /** Shown so a new team task can go straight to one, several, or all teammates. */
  assignees?: AssigneeOption[]
  defaultAssigneeId?: string
}

export function AddTaskForm({ onAdd, assignees, defaultAssigneeId }: AddTaskFormProps) {
  const [text, setText] = useState('')
  const [priority, setPriority] = useState<Priority>('medium')
  const [category, setCategory] = useState('Software Engineering')
  const [repeatedTask, setRepeatedTask] = useState<RecurrenceCadence>('None')
  const [dueDate, setDueDate] = useState('')
  const [dueTime, setDueTime] = useState('')
  const [selectedAssigneeIds, setSelectedAssigneeIds] = useState<string[]>(
    defaultAssigneeId ? [defaultAssigneeId] : ['all'],
  )
  const [assigneeDropdownOpen, setAssigneeDropdownOpen] = useState(false)
  const [tags, setTags] = useState<string[]>([])
  const [tagInput, setTagInput] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)
  const textRef = useRef<HTMLInputElement>(null)
  const assigneeDropdownRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setSelectedAssigneeIds(defaultAssigneeId ? [defaultAssigneeId] : ['all'])
  }, [defaultAssigneeId])

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        assigneeDropdownRef.current &&
        !assigneeDropdownRef.current.contains(event.target as Node)
      ) {
        setAssigneeDropdownOpen(false)
      }
    }
    if (assigneeDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside)
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [assigneeDropdownOpen])

  const isAllSelected =
    selectedAssigneeIds.includes('all') ||
    (Boolean(assignees?.length) && selectedAssigneeIds.length === (assignees?.length ?? 0))

  function toggleSelectAll() {
    if (isAllSelected) {
      setSelectedAssigneeIds([defaultAssigneeId || assignees?.[0]?.id || 'all'])
    } else {
      setSelectedAssigneeIds(['all'])
    }
  }

  function toggleMember(id: string) {
    if (!assignees || assignees.length === 0) return
    if (isAllSelected) {
      const remaining = assignees.map((a) => a.id).filter((mid) => mid !== id)
      setSelectedAssigneeIds(remaining.length > 0 ? remaining : [id])
    } else if (selectedAssigneeIds.includes(id)) {
      if (selectedAssigneeIds.length <= 1) return // Keep at least one
      setSelectedAssigneeIds(selectedAssigneeIds.filter((mid) => mid !== id))
    } else {
      const next = [...selectedAssigneeIds, id]
      if (next.length === assignees.length) {
        setSelectedAssigneeIds(['all'])
      } else {
        setSelectedAssigneeIds(next)
      }
    }
  }

  const assigneeButtonLabel = (() => {
    if (isAllSelected) return 'All Members'
    if (selectedAssigneeIds.length === 1) {
      const opt = assignees?.find((a) => a.id === selectedAssigneeIds[0])
      return opt ? opt.label : '1 member'
    }
    return `${selectedAssigneeIds.length} members`
  })()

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
      const pendingTag = tagInput.trim().replace(/^#/, '').slice(0, 30)
      const allTags = [...tags]
      if (pendingTag && !allTags.some((t) => t.toLowerCase() === pendingTag.toLowerCase()) && allTags.length < 15) {
        allTags.push(pendingTag)
      }

      const finalAssigneeIds = isAllSelected
        ? ['all']
        : selectedAssigneeIds.length > 0
          ? selectedAssigneeIds
          : [defaultAssigneeId || 'all']

      const saved = await onAdd(
        text,
        priority,
        dueDate || null,
        dueTime || null,
        finalAssigneeIds[0],
        allTags.length > 0 ? allTags : undefined,
        category,
        repeatedTask,
        finalAssigneeIds,
      )
      if (!saved) {
        setAddError('Could not add this task. Check your connection and try again.')
        textRef.current?.focus()
        return
      }
      setText('')
      setPriority('medium')
      setCategory('Software Engineering')
      setRepeatedTask('None')
      setDueDate('')
      setDueTime('')
      setSelectedAssigneeIds(defaultAssigneeId ? [defaultAssigneeId] : ['all'])
      setAssigneeDropdownOpen(false)
      setTags([])
      setTagInput('')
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
      className="border-b border-line bg-gradient-to-b from-accent-soft/30 via-surface to-surface p-4 sm:p-5"
      aria-label="Add a task"
    >
      {/* Primary Input Dock */}
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative min-w-0 flex-1">
          <input
            ref={textRef}
            type="text"
            value={text}
            onChange={(event) => {
              setText(event.target.value)
              if (addError) setAddError(null)
            }}
            placeholder="What needs doing? Type a task title…"
            maxLength={500}
            autoComplete="off"
            aria-label="New task"
            className="field min-w-0 rounded-xl py-3 pl-4 pr-12 text-[14px] font-medium shadow-xs focus:ring-2 focus:ring-accent/30"
          />
          <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 rounded border border-line bg-surface px-1.5 py-0.5 text-[10px] font-semibold text-faint shadow-2xs">
            ↵
          </span>
        </div>

        <button
          type="submit"
          disabled={submitting || !text.trim()}
          className="btn btn-primary flex-none px-5 py-3 shadow-sm transition-transform active:scale-95"
        >
          <PlusIcon size={16} />
          <span>{submitting ? 'Adding…' : 'Add task'}</span>
        </button>
      </div>

      {addError && (
        <div role="alert" className="mt-2.5 flex items-center gap-1.5 rounded-lg bg-bad-soft px-3 py-1.5 text-xs font-medium text-bad">
          <AlertCircleIcon size={14} />
          <span>{addError}</span>
        </div>
      )}

      {/* Meta Controls (Priority, Assignee, Deadlines) */}
      <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
        {/* Category Selector */}
        <label className="flex items-center gap-2 rounded-xl border border-line bg-sunken/60 px-3 py-1.5 shadow-2xs transition-colors hover:bg-hover">
          <span className="text-[11px] font-medium text-faint">Category:</span>
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            aria-label="Task Category"
            className="cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-ink outline-none"
          >
            {TASK_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </label>

        {/* Priority Selector */}
        <label className="flex items-center gap-2 rounded-xl border border-line bg-sunken/60 px-3 py-1.5 shadow-2xs transition-colors hover:bg-hover">
          <span
            aria-hidden="true"
            className={`h-2.5 w-2.5 rounded-full ${
              priority === 'urgent'
                ? 'bg-rose-600 animate-pulse'
                : priority === 'high'
                  ? 'bg-rose-500'
                  : priority === 'medium'
                    ? 'bg-amber-500'
                    : 'bg-slate-400'
            }`}
          />
          <span className="text-[11px] font-medium text-faint">Priority:</span>
          <select
            value={priority}
            onChange={(event) => setPriority(event.target.value as Priority)}
            aria-label="Priority"
            className="cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-ink outline-none"
          >
            {PRIORITIES.map((value) => (
              <option key={value} value={value}>
                {PRIORITY_META[value].label} priority
              </option>
            ))}
          </select>
        </label>

        {/* Recurrence Selector */}
        <label
          className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 shadow-2xs transition-colors hover:bg-hover ${
            repeatedTask !== 'None'
              ? 'border-accent/40 bg-accent-soft/50 text-accent-ink'
              : 'border-line bg-sunken/60'
          }`}
        >
          <ClockIcon
            size={13}
            className={repeatedTask !== 'None' ? 'text-accent' : 'text-soft'}
          />
          <span className="text-[11px] font-medium text-faint">Repeat:</span>
          <select
            value={repeatedTask}
            onChange={(event) => setRepeatedTask(event.target.value as RecurrenceCadence)}
            aria-label="Task recurrence"
            className="cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-ink outline-none"
          >
            {RECURRENCE_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </label>

        {/* Assignee for Team Tasks */}
        {assignees && assignees.length > 0 && (
          <div className="relative" ref={assigneeDropdownRef}>
            <button
              type="button"
              onClick={() => setAssigneeDropdownOpen((prev) => !prev)}
              aria-expanded={assigneeDropdownOpen}
              aria-haspopup="listbox"
              className="flex items-center gap-2 rounded-xl border border-line bg-sunken/60 px-3 py-1.5 shadow-2xs transition-colors hover:bg-hover cursor-pointer"
            >
              <UsersIcon size={13} className="text-accent flex-none" />
              <span className="text-[11px] font-medium text-faint">Assign:</span>
              <span className="text-xs font-semibold text-ink max-w-[150px] truncate">
                {assigneeButtonLabel}
              </span>
              <ChevronDownIcon
                size={12}
                className={`text-faint transition-transform duration-200 ${assigneeDropdownOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {assigneeDropdownOpen && (
              <div
                role="listbox"
                aria-multiselectable="true"
                className="absolute left-0 top-full z-40 mt-1.5 w-64 rounded-xl border border-line bg-surface p-2 shadow-xl"
              >
                <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-faint">
                  Assign Task To
                </div>

                {/* Option 1: All Members */}
                <button
                  type="button"
                  onClick={toggleSelectAll}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-semibold transition hover:bg-hover cursor-pointer text-left"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`flex h-4 w-4 items-center justify-center rounded border text-[10px] font-bold ${
                        isAllSelected
                          ? 'border-accent bg-accent text-white'
                          : 'border-line bg-sunken text-transparent'
                      }`}
                    >
                      ✓
                    </span>
                    <span className={isAllSelected ? 'text-accent font-bold' : 'text-ink'}>
                      All Members (Everyone)
                    </span>
                  </div>
                  <span className="chip text-[10px] px-1.5 py-0 bg-accent-soft text-accent-ink">
                    {assignees.length}
                  </span>
                </button>

                <div className="my-1 border-t border-line" />

                {/* Individual Members */}
                <div className="max-h-48 overflow-y-auto space-y-0.5">
                  {assignees.map((opt) => {
                    const isChecked = isAllSelected || selectedAssigneeIds.includes(opt.id)
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => toggleMember(opt.id)}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs transition hover:bg-hover cursor-pointer text-left"
                      >
                        <span
                          className={`flex h-4 w-4 items-center justify-center rounded border text-[10px] font-bold ${
                            isChecked
                              ? 'border-accent bg-accent text-white'
                              : 'border-line bg-sunken text-transparent'
                          }`}
                        >
                          ✓
                        </span>
                        <span className={`truncate flex-1 ${isChecked ? 'font-semibold text-ink' : 'text-soft'}`}>
                          {opt.label}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tags Input */}
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-sunken/60 px-3 py-1.5 shadow-2xs">
          <TagIcon size={12} className="text-faint flex-none" />
          <div className="flex flex-wrap items-center gap-1">
            {tags.map((tag) => {
              const color = getTagColor(tag)
              return (
                <span
                  key={tag}
                  className={`chip gap-1 ${color.badge} text-[10px] py-0 px-1.5 font-medium`}
                >
                  <span>#{tag}</span>
                  <button
                    type="button"
                    onClick={() => setTags((prev) => prev.filter((t) => t !== tag))}
                    className="cursor-pointer hover:opacity-75"
                    aria-label={`Remove tag ${tag}`}
                  >
                    ✕
                  </button>
                </span>
              )
            })}
            <input
              type="text"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ',') {
                  e.preventDefault()
                  const trimmed = tagInput.trim().replace(/^#/, '').slice(0, 30)
                  if (
                    trimmed &&
                    !tags.some((t) => t.toLowerCase() === trimmed.toLowerCase()) &&
                    tags.length < 15
                  ) {
                    setTags((prev) => [...prev, trimmed])
                    setTagInput('')
                  }
                }
              }}
              placeholder={tags.length === 0 ? '+ Tags (press Enter)' : '+ tag'}
              maxLength={30}
              className="min-w-20 max-w-28 bg-transparent text-xs font-medium text-ink outline-none placeholder:text-faint"
            />
          </div>
        </div>
      </div>

      {/* Deadline Accordion / Box */}
      <fieldset className="mt-3 rounded-xl border border-line bg-sunken/40 p-3 shadow-2xs">
        <legend className="eyebrow px-1 text-[10px]">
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
