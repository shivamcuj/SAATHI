import type { Filter, Priority, RecurrenceCadence, ShiftReason, SortBy, Subtask, Task } from '../types'
import { PRIORITY_RANK } from './priority'

const MAX_TEXT_LENGTH = 500
const MAX_NOTES_LENGTH = 2000
const MAX_TAG_LENGTH = 30
const MAX_TAGS_PER_TASK = 15
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/

export interface TagColorStyle {
  badge: string
  dot: string
}

export const TAG_PALETTES: TagColorStyle[] = [
  {
    badge: 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/25',
    dot: 'bg-blue-500',
  },
  {
    badge: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
    dot: 'bg-emerald-500',
  },
  {
    badge: 'bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/25',
    dot: 'bg-violet-500',
  },
  {
    badge: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25',
    dot: 'bg-amber-500',
  },
  {
    badge: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25',
    dot: 'bg-rose-500',
  },
  {
    badge: 'bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 border-cyan-500/25',
    dot: 'bg-cyan-500',
  },
  {
    badge: 'bg-fuchsia-500/10 text-fuchsia-700 dark:text-fuchsia-300 border-fuchsia-500/25',
    dot: 'bg-fuchsia-500',
  },
  {
    badge: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/25',
    dot: 'bg-indigo-500',
  },
]

export function getTagColor(tag: string): TagColorStyle {
  let hash = 0
  const normalized = tag.trim().toLowerCase()
  for (let i = 0; i < normalized.length; i++) {
    hash = (hash << 5) - hash + normalized.charCodeAt(i)
    hash |= 0
  }
  const index = Math.abs(hash) % TAG_PALETTES.length
  return TAG_PALETTES[index]
}

export const CATEGORY_STYLES: Record<string, { badge: string; dot: string }> = {
  'Software Engineering': {
    badge: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/25',
    dot: 'bg-indigo-500',
  },
  Meetings: {
    badge: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25',
    dot: 'bg-amber-500',
  },
  'Code Review': {
    badge: 'bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/25',
    dot: 'bg-purple-500',
  },
  'Bug Fixing': {
    badge: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25',
    dot: 'bg-rose-500',
  },
  Testing: {
    badge: 'bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 border-cyan-500/25',
    dot: 'bg-cyan-500',
  },
  Documentation: {
    badge: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
    dot: 'bg-emerald-500',
  },
  'Design & Architecture': {
    badge: 'bg-fuchsia-500/10 text-fuchsia-700 dark:text-fuchsia-300 border-fuchsia-500/25',
    dot: 'bg-fuchsia-500',
  },
  'Planning & Research': {
    badge: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/25',
    dot: 'bg-sky-500',
  },
}

export function getCategoryStyle(category?: string): { badge: string; dot: string } {
  if (!category || !CATEGORY_STYLES[category]) {
    return {
      badge: 'bg-zinc-500/10 text-zinc-700 dark:text-zinc-300 border-zinc-500/25',
      dot: 'bg-zinc-500',
    }
  }
  return CATEGORY_STYLES[category]
}

export function sanitizeTags(tags?: string[] | null): string[] {
  if (!tags || !Array.isArray(tags)) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of tags) {
    if (typeof item !== 'string') continue
    const trimmed = item.trim().slice(0, MAX_TAG_LENGTH)
    if (!trimmed) continue
    const key = trimmed.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      result.push(trimmed)
      if (result.length >= MAX_TAGS_PER_TASK) break
    }
  }
  return result
}

/** Extra deadline metadata accepted by the date formatters. */
interface DueDetails {
  dueAt?: string | null
  dueTimeZone?: string | null
}

export function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/** Canonical deadline fields shared by task creation and deadline edits. */
export interface DeadlineValue {
  dueDate: string | null
  dueTime: string | null
  dueAt: string | null
  dueTimeZone: string | null
}

/**
 * Normalises a wall-clock deadline. A time without a date is meaningless, so
 * it is dropped along with its instant and zone.
 */
export function normalizeDeadline(
  dueDate: string | null | undefined,
  dueTime: string | null | undefined,
): DeadlineValue {
  const date = dueDate && parseDateKey(dueDate) ? dueDate : null
  const time = date ? parseTime(dueTime) : null
  const zone = date ? viewerTimeZone() : null
  const instant = date && time ? deadlineInstant(date, time, zone) : null

  return {
    dueDate: date,
    dueTime: time,
    dueAt: instant ?? null,
    dueTimeZone: instant && zone ? zone : null,
  }
}

/** Generates formatted human-readable 5-digit numeric ID matching dataset, e.g. TSK-00270 */
export function generateTaskId(num?: number): string {
  const n =
    typeof num === 'number' && Number.isFinite(num) && num >= 1 && num <= 99999
      ? num
      : Math.floor(Math.random() * 99999) + 1
  return `TSK-${String(n).padStart(5, '0')}`
}

/**
 * Normalizes any task ID or legacy ID into the strictly numeric 5-digit format
 * matching the 1-year telemetry dataset (e.g. TSK-00270).
 */
export function formatTaskId(rawId?: string | null): string {
  if (!rawId || typeof rawId !== 'string') {
    return generateTaskId()
  }

  const trimmed = rawId.trim()

  // Exactly matching TSK-XXXXX with 5 digits
  if (/^TSK-\d{5}$/.test(trimmed)) {
    return trimmed
  }

  // TSK- followed by digits of varying length (e.g. TSK-270 or TSK-000270)
  const tskNumMatch = trimmed.match(/^TSK-(\d+)$/i)
  if (tskNumMatch) {
    const digits = tskNumMatch[1]
    const padded = digits.length > 5 ? digits.slice(-5) : digits.padStart(5, '0')
    return `TSK-${padded}`
  }

  // If the rawId contains digit sequences of 3 to 5 digits
  const anyNumMatch = trimmed.match(/\d{3,5}/)
  if (anyNumMatch) {
    return `TSK-${anyNumMatch[0].padStart(5, '0')}`
  }

  // Otherwise deterministically hash the legacy string to a consistent 5-digit number
  let hash = 0
  for (let i = 0; i < trimmed.length; i++) {
    hash = (hash * 31 + trimmed.charCodeAt(i)) >>> 0
  }
  const num = (hash % 99999) + 1
  return `TSK-${String(num).padStart(5, '0')}`
}

/** Returns null when the text is blank, so callers can ignore empty submissions. */
export function createTask(
  text: string,
  priority: Priority = 'medium',
  dueDate: string | null = null,
  dueTime: string | null = null,
  tags?: string[],
  category: string = 'Software Engineering',
  repeatedTask: RecurrenceCadence = 'None',
  customId?: string,
): Task | null {
  const trimmed = text.trim()
  if (!trimmed) return null

  const cleanTags = sanitizeTags(tags)
  const deadline = normalizeDeadline(dueDate, dueTime)
  const id = customId ? formatTaskId(customId) : generateTaskId()

  return {
    id,
    taskId: id,
    text: trimmed.slice(0, MAX_TEXT_LENGTH),
    category,
    done: false,
    priority,
    ...deadline,
    originalDueDate: deadline.dueDate,
    deadline: deadline.dueDate,
    progress: 0,
    notes: '',
    repeatedTask,
    ...(repeatedTask !== 'None' ? { recurrenceId: id } : {}),
    shiftCount: 0,
    shiftDays: 0,
    shiftReason: 'None',
    ...(cleanTags.length > 0 ? { tags: cleanTags } : {}),
    createdAt: Date.now(),
  }
}

/** Changes a task's deadline, tracking shift reason and count if postponed. */
export function shiftTaskDeadline(
  tasks: Task[],
  id: string,
  newDueDate: string | null,
  newDueTime: string | null = null,
  shiftReason: ShiftReason = 'Scope Expansion',
): Task[] {
  const deadline = normalizeDeadline(newDueDate, newDueTime)
  return tasks.map((task) => {
    if (task.id !== id) return task
    const originalDue = task.originalDueDate ?? task.dueDate
    const isPostponed = originalDue && deadline.dueDate && deadline.dueDate > originalDue
    const prevCount = task.shiftCount ?? 0
    const nextCount = isPostponed ? prevCount + 1 : prevCount

    return {
      ...task,
      ...deadline,
      deadline: deadline.dueDate,
      dateShifted: isPostponed ? deadline.dueDate : task.dateShifted ?? null,
      originalDueDate: originalDue,
      shiftCount: nextCount,
      shiftReason: isPostponed ? shiftReason : task.shiftReason ?? 'None',
    }
  })
}

/** Changes a task's deadline while keeping its instant and zone in sync. */
export function setTaskDeadline(
  tasks: Task[],
  id: string,
  dueDate: string | null,
  dueTime: string | null,
): Task[] {
  const deadline = normalizeDeadline(dueDate, dueTime)
  return tasks.map((task) => (task.id === id ? { ...task, ...deadline } : task))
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
 * Calculates progress percentage and completion status based on completed subtasks.
 */
export function calculateSubtaskProgress(subtasks: Subtask[]): { progress: number; done: boolean } {
  if (!subtasks || subtasks.length === 0) return { progress: 0, done: false }
  const completed = subtasks.filter((s) => s.done).length
  const progress = Math.round((completed / subtasks.length) * 100)
  return { progress, done: progress === 100 }
}

/**
 * Progress and completion are a single source of truth: reaching 100% marks the
 * task done, dropping below 100% reopens it.
 */
export function setTaskProgress(tasks: Task[], id: string, value: number): Task[] {
  const progress = clampProgress(value)
  const done = progress === 100
  return tasks.map((task) => {
    if (task.id !== id) return task
    let nextSubtasks = task.subtasks
    if (task.subtasks && task.subtasks.length > 0) {
      if (progress === 100) {
        nextSubtasks = task.subtasks.map((s) => ({ ...s, done: true }))
      } else if (progress === 0) {
        nextSubtasks = task.subtasks.map((s) => ({ ...s, done: false }))
      }
    }
    return {
      ...task,
      progress,
      done,
      completedAt: done ? (task.completedAt ?? dateKey(new Date())) : null,
      ...(nextSubtasks !== undefined ? { subtasks: nextSubtasks } : {}),
    }
  })
}

export function setTaskNotes(tasks: Task[], id: string, notes: string): Task[] {
  return tasks.map((task) =>
    task.id === id ? { ...task, notes: notes.slice(0, MAX_NOTES_LENGTH) } : task,
  )
}

export function toggleTask(tasks: Task[], id: string): Task[] {
  return tasks.map((task) => {
    if (task.id !== id) return task
    const nextDone = !task.done
    const nextProgress = nextDone ? 100 : 0
    const nextSubtasks = task.subtasks?.map((s) => ({ ...s, done: nextDone }))
    return {
      ...task,
      done: nextDone,
      progress: nextProgress,
      completedAt: nextDone ? (task.completedAt ?? dateKey(new Date())) : null,
      ...(nextSubtasks !== undefined ? { subtasks: nextSubtasks } : {}),
    }
  })
}

export function addSubtask(tasks: Task[], taskId: string, text: string): Task[] {
  const trimmed = text.trim()
  if (!trimmed) return tasks

  return tasks.map((task) => {
    if (task.id !== taskId) return task
    const newSub: Subtask = {
      id: newId(),
      text: trimmed.slice(0, MAX_TEXT_LENGTH),
      done: false,
    }
    const subtasks = [...(task.subtasks ?? []), newSub]
    const { progress, done } = calculateSubtaskProgress(subtasks)
    return { ...task, subtasks, progress, done }
  })
}

export function toggleSubtask(tasks: Task[], taskId: string, subtaskId: string): Task[] {
  return tasks.map((task) => {
    if (task.id !== taskId) return task
    const currentSubtasks = task.subtasks ?? []
    const subtasks = currentSubtasks.map((s) => (s.id === subtaskId ? { ...s, done: !s.done } : s))
    const { progress, done } = calculateSubtaskProgress(subtasks)
    return { ...task, subtasks, progress, done }
  })
}

export function deleteSubtask(tasks: Task[], taskId: string, subtaskId: string): Task[] {
  return tasks.map((task) => {
    if (task.id !== taskId) return task
    const subtasks = (task.subtasks ?? []).filter((s) => s.id !== subtaskId)
    if (subtasks.length === 0) {
      return { ...task, subtasks: [] }
    }
    const { progress, done } = calculateSubtaskProgress(subtasks)
    return { ...task, subtasks, progress, done }
  })
}

export function updateSubtaskText(
  tasks: Task[],
  taskId: string,
  subtaskId: string,
  text: string,
): Task[] {
  const trimmed = text.trim()
  if (!trimmed) return tasks

  return tasks.map((task) => {
    if (task.id !== taskId) return task
    const subtasks = (task.subtasks ?? []).map((s) =>
      s.id === subtaskId ? { ...s, text: trimmed.slice(0, MAX_TEXT_LENGTH) } : s,
    )
    return { ...task, subtasks }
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

export function addTag(tasks: Task[], taskId: string, tag: string): Task[] {
  const trimmed = tag.trim().slice(0, MAX_TAG_LENGTH)
  if (!trimmed) return tasks

  return tasks.map((task) => {
    if (task.id !== taskId) return task
    const existing = task.tags ?? []
    if (existing.some((t) => t.toLowerCase() === trimmed.toLowerCase())) return task
    if (existing.length >= MAX_TAGS_PER_TASK) return task
    return { ...task, tags: [...existing, trimmed] }
  })
}

export function removeTag(tasks: Task[], taskId: string, tag: string): Task[] {
  const target = tag.trim().toLowerCase()
  return tasks.map((task) => {
    if (task.id !== taskId) return task
    const existing = task.tags ?? []
    const nextTags = existing.filter((t) => t.toLowerCase() !== target)
    return { ...task, tags: nextTags.length > 0 ? nextTags : [] }
  })
}

export function setTaskTags(tasks: Task[], taskId: string, tags: string[]): Task[] {
  const clean = sanitizeTags(tags)
  return tasks.map((task) => (task.id === taskId ? { ...task, tags: clean } : task))
}

export function getAllTags(tasks: Task[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const task of tasks) {
    if (!task.tags) continue
    for (const tag of task.tags) {
      const key = tag.toLowerCase()
      if (!seen.has(key)) {
        seen.add(key)
        result.push(tag)
      }
    }
  }
  return result.sort((a, b) => a.localeCompare(b))
}

export function filterTasks(
  tasks: Task[],
  filter: Filter,
  query: string,
  now: Date = new Date(),
  selectedTag?: string | null,
): Task[] {
  const needle = query.trim().toLowerCase()
  const normalizedTag = selectedTag?.trim().toLowerCase()
  return tasks.filter((task) => {
    if (filter === 'pending' && task.done) return false
    if (filter === 'completed' && !task.done) return false
    if (filter === 'overdue' && !isOverdue(task, now)) return false
    if (normalizedTag && normalizedTag !== 'all') {
      if (!task.tags || !task.tags.some((t) => t.toLowerCase() === normalizedTag)) {
        return false
      }
    }
    if (needle) {
      const inText = task.text.toLowerCase().includes(needle)
      const inNotes = (task.notes ?? '').toLowerCase().includes(needle)
      const inTags = Boolean(task.tags && task.tags.some((t) => t.toLowerCase().includes(needle)))
      if (!inText && !inNotes && !inTags) return false
    }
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
        const aValue = dueSortValue(a)
        const bValue = dueSortValue(b)
        if (aValue === null && bValue === null) return a.createdAt - b.createdAt
        if (aValue === null) return 1
        if (bValue === null) return -1
        return aValue - bValue || a.createdAt - b.createdAt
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

/** Shifts a `YYYY-MM-DD` key forward by `days` calendar days without timezone drift. */
export function addDaysToDateKey(dateStr: string, days: number): string | null {
  const parts = dateStr.split('-').map(Number)
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null
  const dt = new Date(parts[0], parts[1] - 1, parts[2] + days)
  if (Number.isNaN(dt.getTime())) return null
  return dateKey(dt)
}

/** Shifts a `YYYY-MM-DD` key forward by `months`, clamping to month end when needed. */
export function addMonthsToDateKey(dateStr: string, months: number): string | null {
  const parts = dateStr.split('-').map(Number)
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null
  const [year, month, day] = parts
  const targetMonthIndex = month - 1 + months
  const lastDayOfTargetMonth = new Date(year, targetMonthIndex + 1, 0).getDate()
  const clampedDay = Math.min(day, lastDayOfTargetMonth)
  const dt = new Date(year, targetMonthIndex, clampedDay)
  if (Number.isNaN(dt.getTime())) return null
  return dateKey(dt)
}

/** Computes the next due date key for a recurring task based on its cadence. */
export function nextRecurrenceDate(
  anchorDate: string,
  cadence: RecurrenceCadence | undefined,
): string | null {
  switch (cadence) {
    case 'Daily':
      return addDaysToDateKey(anchorDate, 1)
    case 'Weekly':
      return addDaysToDateKey(anchorDate, 7)
    case 'Bi-weekly':
      return addDaysToDateKey(anchorDate, 14)
    case 'Monthly':
      return addMonthsToDateKey(anchorDate, 1)
    default:
      return null
  }
}

/** Updates a task's recurrence cadence, assigning a stable series ID when enabled. */
export function setTaskRecurrence(
  tasks: Task[],
  id: string,
  repeatedTask: RecurrenceCadence,
): Task[] {
  return tasks.map((task) => {
    if (task.id !== id) return task
    if (repeatedTask === 'None') {
      return {
        ...task,
        repeatedTask: 'None',
        recurrenceSpawned: false,
      }
    }
    return {
      ...task,
      repeatedTask,
      recurrenceId: task.recurrenceId ?? task.id,
    }
  })
}

/** Updates a task's priority (`low` | `medium` | `high` | `urgent`). */
export function setTaskPriority(tasks: Task[], id: string, priority: Priority): Task[] {
  return tasks.map((task) => (task.id === id ? { ...task, priority } : task))
}

/** Updates a task's category string. */
export function setTaskCategory(tasks: Task[], id: string, category: string): Task[] {
  const clean = category.trim().slice(0, 100) || 'Software Engineering'
  return tasks.map((task) => (task.id === id ? { ...task, category: clean } : task))
}

function uniqueTaskId(existingIds: Set<string>): string {
  for (let attempt = 0; attempt < 25; attempt++) {
    const candidate = generateTaskId()
    if (!existingIds.has(candidate)) {
      existingIds.add(candidate)
      return candidate
    }
  }
  const fallback = generateTaskId()
  existingIds.add(fallback)
  return fallback
}

/**
 * Generates today's next pending occurrence for completed recurring tasks whose
 * next cycle has arrived (e.g. a Daily task completed yesterday spawns today).
 */
export function rolloverRecurringTasks(
  tasks: Task[],
  now: Date = new Date(),
): { tasks: Task[]; changed: boolean } {
  const today = dateKey(now)
  const existingIds = new Set(tasks.map((t) => t.id))
  const working: Task[] = tasks.map((t) => ({ ...t }))
  const spawned: Task[] = []
  let changed = false

  for (let i = 0; i < working.length; i++) {
    const task = working[i]
    const cadence = task.repeatedTask
    if (!cadence || cadence === 'None') continue
    if (!task.done || task.recurrenceSpawned) continue

    const completedKey =
      task.completedAt && parseDateKey(task.completedAt) ? task.completedAt : null
    // Never spawn a second occurrence on the same calendar day the task was completed.
    if (completedKey && completedKey >= today) continue

    const createdKey = dateKey(new Date(task.createdAt))
    const anchor =
      task.dueDate && completedKey
        ? task.dueDate > completedKey
          ? task.dueDate
          : completedKey
        : task.dueDate ?? completedKey ?? createdKey

    const nextDue = nextRecurrenceDate(anchor, cadence)
    if (!nextDue || nextDue > today) continue

    const seriesId = task.recurrenceId ?? task.id
    const allCurrent = [...working, ...spawned]
    const alreadyActiveForCycle = allCurrent.some((other) => {
      if (other.id === task.id) return false
      const otherSeries = other.recurrenceId ?? other.id
      const sameSeries = task.recurrenceId
        ? otherSeries === seriesId
        : otherSeries === seriesId ||
          (other.text.trim().toLowerCase() === task.text.trim().toLowerCase() &&
            other.repeatedTask === cadence)
      if (!sameSeries) return false
      if (!other.done) return true
      if (other.dueDate && other.dueDate >= today) return true
      if (other.completedAt && other.completedAt >= today) return true
      return false
    })

    working[i] = {
      ...task,
      recurrenceId: seriesId,
      recurrenceSpawned: true,
    }
    changed = true

    if (alreadyActiveForCycle) continue

    const newIdValue = uniqueTaskId(existingIds)
    const deadline = normalizeDeadline(today, task.dueTime)
    const resetSubtasks = task.subtasks?.map((sub) => ({ ...sub, done: false }))

    spawned.push({
      id: newIdValue,
      taskId: newIdValue,
      text: task.text,
      category: task.category ?? 'Software Engineering',
      done: false,
      priority: task.priority,
      ...deadline,
      originalDueDate: today,
      deadline: today,
      progress: 0,
      notes: task.notes ?? '',
      ...(resetSubtasks && resetSubtasks.length > 0 ? { subtasks: resetSubtasks } : {}),
      ...(task.tags && task.tags.length > 0 ? { tags: [...task.tags] } : {}),
      repeatedTask: cadence,
      recurrenceId: seriesId,
      shiftCount: 0,
      shiftDays: 0,
      shiftReason: 'None',
      createdAt: now.getTime() + spawned.length,
    })
  }

  if (!changed) return { tasks, changed: false }
  return { tasks: [...working, ...spawned], changed: true }
}

/** Counts completed occurrences in the same recurring task series. */
export function getTaskStreak(tasks: Task[], task: Task): number {
  if (!task.repeatedTask || task.repeatedTask === 'None') return 0
  const seriesId = task.recurrenceId ?? task.id
  const completedDates = new Set<string>()
  for (const item of tasks) {
    if (!item.done) continue
    const itemSeries = item.recurrenceId ?? item.id
    const sameSeries = task.recurrenceId
      ? itemSeries === seriesId
      : itemSeries === seriesId ||
        (item.text.trim().toLowerCase() === task.text.trim().toLowerCase() &&
          item.repeatedTask === task.repeatedTask)
    if (!sameSeries) continue
    completedDates.add(item.completedAt ?? dateKey(new Date(item.createdAt)))
  }
  return completedDates.size
}

/** Viewer's IANA zone, when the runtime provides one. */
export function viewerTimeZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null
  } catch {
    return null
  }
}

function parseInstant(value: unknown): Date | null {
  if (typeof value !== 'string' || !value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

interface ZonedParts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

/** Wall-clock parts of an instant in an IANA zone, or null for an invalid zone. */
function zonedParts(instant: Date, timeZone: string): ZonedParts | null {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(instant)

    const read = (type: string): number => {
      const value = parts.find((part) => part.type === type)?.value
      return value === undefined ? Number.NaN : Number(value)
    }

    const result: ZonedParts = {
      year: read('year'),
      month: read('month'),
      day: read('day'),
      hour: read('hour'),
      minute: read('minute'),
      second: read('second'),
    }
    return Object.values(result).some(Number.isNaN) ? null : result
  } catch {
    return null
  }
}

/**
 * Converts a wall-clock deadline in `timeZone` into an ISO instant. The offset
 * is discovered with `formatToParts` and applied twice, which handles DST
 * transitions without needing a timezone database in the client.
 */
export function deadlineInstant(
  dueDate: string,
  dueTime: string,
  timeZone?: string | null,
): string | null {
  const day = parseDateKey(dueDate)
  const time = parseTime(dueTime)
  if (!day || !time) return null

  const [hour, minute] = time.split(':').map(Number)
  const wallClockAsUtc = Date.UTC(
    day.getFullYear(),
    day.getMonth(),
    day.getDate(),
    hour,
    minute,
    0,
    0,
  )
  if (!Number.isFinite(wallClockAsUtc)) return null

  const zone = timeZone === undefined ? viewerTimeZone() : timeZone
  if (!zone) {
    const local = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute, 0, 0)
    return Number.isNaN(local.getTime()) ? null : local.toISOString()
  }

  const offsetFor = (instant: Date): number | null => {
    const parts = zonedParts(instant, zone)
    if (!parts) return null
    return (
      Date.UTC(
        parts.year,
        parts.month - 1,
        parts.day,
        parts.hour,
        parts.minute,
        parts.second,
      ) - instant.getTime()
    )
  }

  const firstOffset = offsetFor(new Date(wallClockAsUtc))
  if (firstOffset === null) return null

  const instant = new Date(wallClockAsUtc - firstOffset)
  const secondOffset = offsetFor(instant)
  if (secondOffset === null) return null

  const adjusted = new Date(wallClockAsUtc - secondOffset)
  return Number.isNaN(adjusted.getTime()) ? null : adjusted.toISOString()
}

/** Legacy local deadline as a Date; a time-bearing deadline keeps its clock time. */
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

/** Sort key in milliseconds, using the real instant whenever one is available. */
function dueSortValue(task: Task): number | null {
  if (!task.dueDate) return null
  const instant = parseInstant(task.dueAt)
  if (instant) return instant.getTime()
  const moment = dueMoment(task)
  return moment ? moment.getTime() : null
}

export function isOverdue(task: Task, now: Date = new Date()): boolean {
  if (!task.dueDate || task.done) return false

  const instant = parseInstant(task.dueAt)
  if (instant) {
    // A date-only deadline still becomes overdue on the following day, even
    // when its instant was supplied by the server.
    if (!parseTime(task.dueTime)) return dateKey(instant) < dateKey(now)
    return instant.getTime() < now.getTime()
  }

  // With a time, the task is overdue the moment that time passes. A date-only
  // deadline keeps the original behaviour: overdue from the following day.
  const moment = dueMoment(task)
  if (parseTime(task.dueTime) && moment) return moment.getTime() < now.getTime()
  return task.dueDate < dateKey(now)
}

export function isDueToday(task: Task, now: Date = new Date()): boolean {
  if (!task.dueDate || task.done) return false
  const instant = parseInstant(task.dueAt)
  if (instant) return dateKey(instant) === dateKey(now)
  return task.dueDate === dateKey(now)
}

function timeSuffix(dueTime?: string | null): string {
  const time = parseTime(dueTime)
  return time ? `, ${formatTime(time)}` : ''
}

function detailsFrom(
  dueAtOrDetails?: string | null | DueDetails,
  dueTimeZone?: string | null,
): DueDetails {
  if (typeof dueAtOrDetails === 'string') {
    return { dueAt: dueAtOrDetails, dueTimeZone: dueTimeZone ?? null }
  }
  if (dueAtOrDetails && typeof dueAtOrDetails === 'object') {
    return {
      dueAt: dueAtOrDetails.dueAt ?? null,
      dueTimeZone: dueAtOrDetails.dueTimeZone ?? dueTimeZone ?? null,
    }
  }
  return { dueAt: null, dueTimeZone: dueTimeZone ?? null }
}

/** Short zone label when a deadline was authored in another zone. */
function zoneSuffix(instant: Date, timeZone?: string | null): string {
  if (!timeZone) return ''
  const viewer = viewerTimeZone()
  if (viewer && viewer.toLowerCase() === timeZone.toLowerCase()) return ''

  const labelFor = (locale?: string): string | undefined => {
    try {
      return new Intl.DateTimeFormat(locale, {
        timeZone,
        timeZoneName: 'short',
      })
        .formatToParts(instant)
        .find((part) => part.type === 'timeZoneName')?.value
    } catch {
      return undefined
    }
  }

  let label = labelFor()
  // Some locales render "GMT+5:30"; prefer a named abbreviation such as IST
  // when Intl can provide one, while keeping the viewer's locale by default.
  if (label && /\d/.test(label)) {
    for (const locale of ['en-IN', 'en-AU']) {
      const alternative = labelFor(locale)
      if (alternative && !/\d/.test(alternative) && alternative !== 'GMT') {
        label = alternative
        break
      }
    }
  }
  return label ? ` ${label}` : ''
}

/** "Today, 9:00 AM" / "Tomorrow" / "Nov 12" / "Nov 12, 2027, 2:30 PM" */
export function formatDueDate(
  due: string,
  dueTime?: string | null,
  now: Date = new Date(),
  dueAtOrDetails?: string | null | DueDetails,
  dueTimeZone?: string | null,
): string {
  const { dueAt, dueTimeZone: zone } = detailsFrom(dueAtOrDetails, dueTimeZone)
  const instant = parseInstant(dueAt)

  if (instant) {
    // Date-only deadlines keep their old label; only timed ones show a clock.
    const dateOnly = !parseTime(dueTime) && !instant.getHours() && !instant.getMinutes()
    const clock = instant.toLocaleTimeString(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    })
    const suffix = dateOnly ? '' : `, ${clock}${zoneSuffix(instant, zone)}`
    if (dateKey(instant) === dateKey(now)) return `Today${suffix}`

    const tomorrow = new Date(now)
    tomorrow.setDate(tomorrow.getDate() + 1)
    if (dateKey(instant) === dateKey(tomorrow)) return `Tomorrow${suffix}`

    const sameYear = instant.getFullYear() === now.getFullYear()
    return (
      instant.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        ...(sameYear ? {} : { year: 'numeric' }),
      }) + suffix
    )
  }

  const legacySuffix = timeSuffix(dueTime)
  if (due === dateKey(now)) return `Today${legacySuffix}`

  const tomorrow = new Date(now)
  tomorrow.setDate(tomorrow.getDate() + 1)
  if (due === dateKey(tomorrow)) return `Tomorrow${legacySuffix}`

  const parsed = parseDateKey(due)
  if (!parsed) return due + legacySuffix

  const sameYear = parsed.getFullYear() === now.getFullYear()
  return (
    parsed.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      ...(sameYear ? {} : { year: 'numeric' }),
    }) + legacySuffix
  )
}

export function parseDateKey(key: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key)
  if (!match) return null
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  if (Number.isNaN(date.getTime())) return null
  // Rejects rolled-over values such as 2026-02-30 and 2026-13-01.
  return dateKey(date) === key ? date : null
}

/** "Wed, Nov 12, 2026, 9:00 AM" — used in the task detail panel. */
export function formatFullDate(
  key: string,
  dueTime?: string | null,
  dueAtOrDetails?: string | null | DueDetails | Date,
  dueTimeZone?: string | null,
): string {
  const details =
    dueAtOrDetails instanceof Date ? undefined : detailsFrom(dueAtOrDetails, dueTimeZone)
  const instant = details ? parseInstant(details.dueAt) : null

  if (instant) {
    const dateOnly = !parseTime(dueTime) && !instant.getHours() && !instant.getMinutes()
    const clock = instant.toLocaleTimeString(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    })
    const suffix = dateOnly ? '' : `, ${clock}${zoneSuffix(instant, details?.dueTimeZone)}`
    return (
      instant.toLocaleDateString(undefined, {
        weekday: 'short',
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      }) + suffix
    )
  }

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
      record.priority === 'urgent' ||
      record.priority === 'high' ||
      record.priority === 'low'
        ? record.priority
        : 'medium'

    const category = typeof record.category === 'string' ? record.category : 'Software Engineering'
    const originalDueDate =
      typeof record.originalDueDate === 'string' && parseDateKey(record.originalDueDate)
        ? record.originalDueDate
        : null
    const dateShifted =
      typeof record.dateShifted === 'string' && parseDateKey(record.dateShifted)
        ? record.dateShifted
        : null
    const completedAt =
      typeof record.completedAt === 'string' && parseDateKey(record.completedAt)
        ? record.completedAt
        : null
    const repeatedTask: RecurrenceCadence =
      record.repeatedTask === 'Daily' ||
      record.repeatedTask === 'Weekly' ||
      record.repeatedTask === 'Bi-weekly' ||
      record.repeatedTask === 'Monthly'
        ? record.repeatedTask
        : 'None'
    const shiftCount = typeof record.shiftCount === 'number' ? record.shiftCount : 0
    const shiftDays = typeof record.shiftDays === 'number' ? record.shiftDays : 0
    const shiftReason = typeof record.shiftReason === 'string' ? record.shiftReason : 'None'

    // Tasks saved before progress existed fall back to their done flag.
    const progress =
      typeof record.progress === 'number'
        ? clampProgress(record.progress)
        : record.done
          ? 100
          : 0

    const dueDate =
      typeof record.dueDate === 'string' && parseDateKey(record.dueDate) ? record.dueDate : null
    const dueTime = dueDate ? parseTime(record.dueTime) : null
    const dueAt =
      dueDate && typeof record.dueAt === 'string' && parseInstant(record.dueAt)
        ? record.dueAt
        : null
    const dueTimeZone =
      dueDate && typeof record.dueTimeZone === 'string' && record.dueTimeZone
        ? record.dueTimeZone
        : null

    const subtasks = Array.isArray(record.subtasks)
      ? record.subtasks.flatMap((s): Subtask[] => {
          if (!s || typeof s !== 'object') return []
          const sub = s as Record<string, unknown>
          if (typeof sub.text !== 'string' || !sub.text.trim()) return []
          return [
            {
              id: typeof sub.id === 'string' ? sub.id : newId(),
              text: sub.text.trim().slice(0, MAX_TEXT_LENGTH),
              done: Boolean(sub.done),
            },
          ]
        })
      : undefined

    const tags = Array.isArray(record.tags)
      ? sanitizeTags(record.tags as string[])
      : undefined

    const rawId = typeof record.id === 'string' ? record.id : undefined
    const rawTaskId = typeof record.taskId === 'string' ? record.taskId : rawId
    const id = rawId || (rawTaskId ? formatTaskId(rawTaskId) : generateTaskId())
    const taskId = formatTaskId(rawTaskId || id)

    const recurrenceId =
      typeof record.recurrenceId === 'string' && record.recurrenceId.trim()
        ? record.recurrenceId
        : undefined
    const recurrenceSpawned =
      typeof record.recurrenceSpawned === 'boolean' ? record.recurrenceSpawned : undefined

    return [
      {
        id,
        taskId,
        text: record.text,
        category,
        done: progress === 100,
        priority,
        dueDate,
        originalDueDate: originalDueDate ?? dueDate,
        dateShifted,
        deadline: dateShifted ?? dueDate,
        completedAt: completedAt ?? (progress === 100 ? dateKey(new Date()) : null),
        repeatedTask,
        ...(recurrenceId ? { recurrenceId } : {}),
        ...(recurrenceSpawned !== undefined ? { recurrenceSpawned } : {}),
        shiftCount,
        shiftDays,
        shiftReason,
        dueTime,
        dueAt,
        dueTimeZone,
        progress,
        notes: typeof record.notes === 'string' ? record.notes.slice(0, MAX_NOTES_LENGTH) : '',
        subtasks: subtasks && subtasks.length > 0 ? subtasks : undefined,
        tags: tags && tags.length > 0 ? tags : undefined,
        createdAt: typeof record.createdAt === 'number' ? record.createdAt : Date.now(),
      },
    ]
  })
}
