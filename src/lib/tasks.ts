import type { Filter, Priority, SortBy, Task } from '../types'
import { PRIORITY_RANK } from './priority'

const MAX_TEXT_LENGTH = 500
const MAX_NOTES_LENGTH = 2000
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/

export function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/** Returns null when the text is blank, so callers can ignore empty submissions. */
export function createTask(
  text: string,
  priority: Priority = 'medium',
  dueDate: string | null = null,
  dueTime: string | null = null,
): Task | null {
  const trimmed = text.trim()
  if (!trimmed) return null
  return {
    id: newId(),
    text: trimmed.slice(0, MAX_TEXT_LENGTH),
    done: false,
    priority,
    dueDate: dueDate || null,
    dueTime: parseTime(dueTime),
    progress: 0,
    notes: '',
    createdAt: Date.now(),
  }
}

/** Only well-formed 24-hour `HH:MM` values survive; garbage becomes null. */
export function parseTime(value: unknown): string | null {
  return typeof value === 'string' && TIME_RE.test(value) ? value : null
}

/** "09:00" -> "9:00 AM" (or the locale's equivalent). */
export function formatTime(value: string): string {
  const time = parseTime(value)
  if (!time) return value
  const [hour, minute] = time.split(':').map(Number)
  const date = new Date()
  date.setHours(hour, minute, 0, 0)
  return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

/** Clamps to a whole number between 0 and 100; garbage input becomes 0. */
export function clampProgress(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(100, Math.max(0, Math.round(value)))
}

/**
 * Progress and completion are a single source of truth: reaching 100% marks the
 * task done, dropping below 100% reopens it.
 */
export function setTaskProgress(tasks: Task[], id: string, value: number): Task[] {
  const progress = clampProgress(value)
  return tasks.map((task) =>
    task.id === id ? { ...task, progress, done: progress === 100 } : task,
  )
}

export function setTaskNotes(tasks: Task[], id: string, notes: string): Task[] {
  return tasks.map((task) =>
    task.id === id ? { ...task, notes: notes.slice(0, MAX_NOTES_LENGTH) } : task,
  )
}

export function toggleTask(tasks: Task[], id: string): Task[] {
  return tasks.map((task) => {
    if (task.id !== id) return task
    // Keep `done` and `progress` consistent in both directions.
    return task.done
      ? { ...task, done: false, progress: 0 }
      : { ...task, done: true, progress: 100 }
  })
}

/** Blank edits are rejected so a task can never lose its text. */
export function updateTaskText(tasks: Task[], id: string, text: string): Task[] {
  const trimmed = text.trim()
  if (!trimmed) return tasks
  return tasks.map((task) =>
    task.id === id ? { ...task, text: trimmed.slice(0, MAX_TEXT_LENGTH) } : task,
  )
}

export function deleteTask(tasks: Task[], id: string): Task[] {
  return tasks.filter((task) => task.id !== id)
}

export function clearCompleted(tasks: Task[]): Task[] {
  return tasks.filter((task) => !task.done)
}

export function filterTasks(
  tasks: Task[],
  filter: Filter,
  query: string,
  now: Date = new Date(),
): Task[] {
  const needle = query.trim().toLowerCase()
  return tasks.filter((task) => {
    if (filter === 'pending' && task.done) return false
    if (filter === 'completed' && !task.done) return false
    if (filter === 'overdue' && !isOverdue(task, now)) return false
    if (needle && !task.text.toLowerCase().includes(needle)) return false
    return true
  })
}

/** Per-filter totals for the toolbar badges. */
export function countTasks(tasks: Task[], now: Date = new Date()): Record<Filter, number> {
  let pending = 0
  let overdue = 0
  let completed = 0

  for (const task of tasks) {
    if (task.done) completed++
    else {
      pending++
      if (isOverdue(task, now)) overdue++
    }
  }

  return { all: tasks.length, pending, overdue, completed }
}

/** Completed tasks always sink to the bottom, then the chosen sort applies. */
export function sortTasks(tasks: Task[], sortBy: SortBy): Task[] {
  return [...tasks].sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1

    switch (sortBy) {
      case 'priority':
        return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.createdAt - b.createdAt
      case 'dueDate': {
        if (!a.dueDate && !b.dueDate) return a.createdAt - b.createdAt
        if (!a.dueDate) return 1
        if (!b.dueDate) return -1
        // Including HH:MM keeps earlier times on the same day ahead of later ones.
        const aKey = a.dueDate + (parseTime(a.dueTime) ? `T${a.dueTime}` : '')
        const bKey = b.dueDate + (parseTime(b.dueTime) ? `T${b.dueTime}` : '')
        return aKey.localeCompare(bKey) || a.createdAt - b.createdAt
      }
      default:
        return b.createdAt - a.createdAt
    }
  })
}

/** Local (not UTC) `YYYY-MM-DD` key for the given moment. */
export function dateKey(date: Date = new Date()): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/** Deadline as a local Date; a time-bearing deadline keeps its clock time. */
function dueMoment(task: Task): Date | null {
  if (!task.dueDate) return null
  const date = parseDateKey(task.dueDate)
  if (!date) return null
  const time = parseTime(task.dueTime)
  if (time) {
    const [hour, minute] = time.split(':').map(Number)
    date.setHours(hour, minute, 0, 0)
  }
  return date
}

export function isOverdue(task: Task, now: Date = new Date()): boolean {
  if (!task.dueDate || task.done) return false

  // With a time, the task is overdue the moment that time passes. A date-only
  // deadline keeps the original behaviour: overdue from the following day.
  const moment = dueMoment(task)
  if (parseTime(task.dueTime) && moment) return moment.getTime() < now.getTime()
  return task.dueDate < dateKey(now)
}

export function isDueToday(task: Task, now: Date = new Date()): boolean {
  return !task.done && task.dueDate === dateKey(now)
}

function timeSuffix(dueTime?: string | null): string {
  const time = parseTime(dueTime)
  return time ? `, ${formatTime(time)}` : ''
}

/** "Today, 9:00 AM" / "Tomorrow" / "Nov 12" / "Nov 12, 2027, 2:30 PM" */
export function formatDueDate(
  due: string,
  dueTime?: string | null,
  now: Date = new Date(),
): string {
  const suffix = timeSuffix(dueTime)
  if (due === dateKey(now)) return `Today${suffix}`

  const tomorrow = new Date(now)
  tomorrow.setDate(tomorrow.getDate() + 1)
  if (due === dateKey(tomorrow)) return `Tomorrow${suffix}`

  const parsed = parseDateKey(due)
  if (!parsed) return due + suffix

  const sameYear = parsed.getFullYear() === now.getFullYear()
  return (
    parsed.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      ...(sameYear ? {} : { year: 'numeric' }),
    }) + suffix
  )
}

export function parseDateKey(key: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key)
  if (!match) return null
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return Number.isNaN(date.getTime()) ? null : date
}

/** "Wed, Nov 12, 2026, 9:00 AM" — used in the task detail panel. */
export function formatFullDate(key: string, dueTime?: string | null): string {
  const date = parseDateKey(key)
  const suffix = timeSuffix(dueTime)
  if (!date) return key + suffix
  return (
    date.toLocaleDateString(undefined, {
      weekday: 'short',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }) + suffix
  )
}

/** "Nov 10, 2026, 11:48 AM" */
export function formatDateTime(timestamp: number): string {
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

/** Defensive parser for anything read back out of localStorage. */
export function parseTasks(raw: unknown): Task[] | null {
  if (!Array.isArray(raw)) return null

  return raw.flatMap((item): Task[] => {
    if (!item || typeof item !== 'object') return []
    const record = item as Record<string, unknown>
    if (typeof record.text !== 'string') return []

    const priority: Priority =
      record.priority === 'high' || record.priority === 'low' ? record.priority : 'medium'

    // Tasks saved before progress existed fall back to their done flag.
    const progress =
      typeof record.progress === 'number'
        ? clampProgress(record.progress)
        : record.done
          ? 100
          : 0

    const dueDate =
      typeof record.dueDate === 'string' && parseDateKey(record.dueDate) ? record.dueDate : null

    return [
      {
        id: typeof record.id === 'string' ? record.id : newId(),
        text: record.text,
        done: progress === 100,
        priority,
        dueDate,
        dueTime: dueDate ? parseTime(record.dueTime) : null,
        progress,
        notes: typeof record.notes === 'string' ? record.notes.slice(0, MAX_NOTES_LENGTH) : '',
        createdAt: typeof record.createdAt === 'number' ? record.createdAt : Date.now(),
      },
    ]
  })
}
