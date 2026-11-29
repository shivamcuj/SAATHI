import type { Priority, RecurrenceCadence, ShiftReason, Task } from '../types'
import { dateKey } from './tasks'

export interface TaskAnalyticsRecord {
  sNo: number
  taskId: string
  taskCreationDate: string
  dueDate: string
  dateShifted: string
  dateCompleted: string
  repeatedTask: string
  deadline: string
  actualCompleteDate: string
  priority: string
  taskName: string
  category: string
  isRepeated: 'Yes' | 'No'
  allocatedLeadDays: number
  isShifted: 0 | 1
  shiftCount: number
  shiftDays: number
  shiftReason: string
  completionDifferenceDays: number
  actualDurationDays: number
  isDelayed: 0 | 1
  delayStatus: 'Early' | 'On Time' | 'Delayed' | 'Pending'
}

/** Parses "YYYY-MM-DD" into UTC timestamp to avoid local timezone daylight shifts. */
function parseDateDays(dateStr: string): number {
  const parts = dateStr.split('-').map(Number)
  if (parts.length !== 3 || parts.some(Number.isNaN)) return 0
  return Math.floor(Date.UTC(parts[0], parts[1] - 1, parts[2]) / (1000 * 60 * 60 * 24))
}

export function dayDiff(startDateStr: string, endDateStr: string): number {
  return parseDateDays(endDateStr) - parseDateDays(startDateStr)
}

/**
 * Derives the exact 22-column analytics record from a task object.
 */
export function computeTaskAnalytics(task: Task, index: number = 1): TaskAnalyticsRecord {
  const creationDate = dateKey(new Date(task.createdAt))
  const initialDue = task.originalDueDate ?? task.dueDate ?? creationDate
  const isShifted = Boolean((task.shiftCount ?? 0) > 0 || task.dateShifted) ? 1 : 0
  const effectiveDeadline = task.deadline ?? task.dateShifted ?? task.dueDate ?? initialDue

  const compDate = task.completedAt ?? (task.done ? dateKey(new Date()) : '')

  const leadDays = Math.max(0, dayDiff(creationDate, initialDue))
  const shiftDays = isShifted ? Math.max(0, dayDiff(initialDue, effectiveDeadline)) : 0

  let completionDiffDays = 0
  let actualDurationDays = 0
  let isDelayed: 0 | 1 = 0
  let delayStatus: 'Early' | 'On Time' | 'Delayed' | 'Pending' = 'Pending'

  if (compDate) {
    completionDiffDays = dayDiff(effectiveDeadline, compDate)
    actualDurationDays = Math.max(1, dayDiff(creationDate, compDate))
    isDelayed = completionDiffDays > 0 ? 1 : 0
    delayStatus = completionDiffDays < 0 ? 'Early' : completionDiffDays === 0 ? 'On Time' : 'Delayed'
  }

  // Capitalize priority label matching dataset format ("Low", "Medium", "High", "Urgent")
  const formattedPriority = task.priority.charAt(0).toUpperCase() + task.priority.slice(1)

  return {
    sNo: index,
    taskId: task.id.startsWith('TSK-') ? task.id : `TSK-${task.id.slice(0, 5).toUpperCase()}`,
    taskCreationDate: creationDate,
    dueDate: initialDue,
    dateShifted: task.dateShifted ?? (isShifted ? effectiveDeadline : ''),
    dateCompleted: compDate,
    repeatedTask: task.repeatedTask ?? 'None',
    deadline: effectiveDeadline,
    actualCompleteDate: compDate,
    priority: formattedPriority,
    taskName: task.text,
    category: task.category ?? 'Software Engineering',
    isRepeated: task.repeatedTask && task.repeatedTask !== 'None' ? 'Yes' : 'No',
    allocatedLeadDays: leadDays,
    isShifted,
    shiftCount: task.shiftCount ?? (isShifted ? 1 : 0),
    shiftDays,
    shiftReason: task.shiftReason ?? 'None',
    completionDifferenceDays: completionDiffDays,
    actualDurationDays,
    isDelayed,
    delayStatus,
  }
}

/**
 * Converts tasks into the exact 22-column CSV dataset format matching the provided dataset.
 */
export function exportTasksToCsv(tasks: Task[]): string {
  const headers = [
    'S.No',
    'Task ID',
    'Task Creation Date',
    'Due Date',
    'Date Shifted',
    'Date Completed',
    'Repeated Task',
    'Deadline',
    'Actual Complete Date',
    'Priority',
    'Task Name',
    'Category',
    'is_repeated',
    'allocated_lead_days',
    'is_shifted',
    'shift_count',
    'shift_days',
    'Shift Reason',
    'completion_difference_days',
    'actual_duration_days',
    'is_delayed',
    'delay_status',
  ]

  const rows = tasks.map((task, idx) => {
    const a = computeTaskAnalytics(task, idx + 1)
    return [
      a.sNo,
      a.taskId,
      a.taskCreationDate,
      a.dueDate,
      a.dateShifted,
      a.dateCompleted,
      a.repeatedTask,
      a.deadline,
      a.actualCompleteDate,
      a.priority,
      `"${a.taskName.replace(/"/g, '""')}"`,
      `"${a.category.replace(/"/g, '""')}"`,
      a.isRepeated,
      a.allocatedLeadDays,
      a.isShifted,
      a.shiftCount,
      a.shiftDays,
      `"${a.shiftReason}"`,
      a.completionDifferenceDays,
      a.actualDurationDays,
      a.isDelayed,
      a.delayStatus,
    ].join(',')
  })

  return [headers.join(','), ...rows].join('\n')
}

/**
 * Triggers a download of the CSV file in the browser.
 */
export function downloadTasksCsv(tasks: Task[], filename: string = 'saathi_task_dataset.csv') {
  const csvContent = exportTasksToCsv(tasks)
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.setAttribute('href', url)
  link.setAttribute('download', filename)
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

/**
 * Parses an uploaded CSV dataset back into Task objects for ingestion.
 */
export function parseCsvDataset(csvText: string): Task[] {
  const lines = csvText.split(/\r?\n/).filter((line) => line.trim())
  if (lines.length < 2) return []

  const tasks: Task[] = []
  // Skip header line
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]
    if (!line) continue

    // Handle quoted commas safely
    const cols: string[] = []
    let inQuotes = false
    let current = ''
    for (let c = 0; c < line.length; c++) {
      const char = line[c]
      if (char === '"') {
        inQuotes = !inQuotes
      } else if (char === ',' && !inQuotes) {
        cols.push(current.trim())
        current = ''
      } else {
        current += char
      }
    }
    cols.push(current.trim())

    if (cols.length < 12) continue

    const id = cols[1]?.replace(/^"|"$/g, '') || `TSK-${Date.now()}`
    const creationDate = cols[2]?.replace(/^"|"$/g, '') || dateKey(new Date())
    const initialDueDate = cols[3]?.replace(/^"|"$/g, '') || null
    const dateShifted = cols[4]?.replace(/^"|"$/g, '') || null
    const dateCompleted = cols[5]?.replace(/^"|"$/g, '') || null
    const repeated = (cols[6]?.replace(/^"|"$/g, '') as RecurrenceCadence) || 'None'
    const deadline = cols[7]?.replace(/^"|"$/g, '') || initialDueDate
    const rawPriority = cols[9]?.replace(/^"|"$/g, '').toLowerCase()
    const priority: Priority =
      rawPriority === 'urgent'
        ? 'urgent'
        : rawPriority === 'high'
          ? 'high'
          : rawPriority === 'low'
            ? 'low'
            : 'medium'
    const text = cols[10]?.replace(/^"|"$/g, '') || 'Untitled Task'
    const category = cols[11]?.replace(/^"|"$/g, '') || 'General'

    const shiftCount = Number(cols[15]) || (dateShifted ? 1 : 0)
    const shiftDays = Number(cols[16]) || 0
    const shiftReason = (cols[17]?.replace(/^"|"$/g, '') as ShiftReason) || 'None'

    const createdAtTimestamp = new Date(creationDate).getTime() || Date.now()
    const done = Boolean(dateCompleted)

    tasks.push({
      id,
      text,
      category,
      priority,
      done,
      progress: done ? 100 : 0,
      notes: '',
      createdAt: createdAtTimestamp,
      dueDate: deadline,
      originalDueDate: initialDueDate,
      dateShifted,
      deadline,
      completedAt: dateCompleted,
      repeatedTask: repeated,
      shiftCount,
      shiftDays,
      shiftReason,
      dueTime: null,
    })
  }

  return tasks
}

export interface ExecutionStats {
  total: number
  completed: number
  onTimeRate: number
  delayedRate: number
  avgShiftDays: number
  topShiftReason: string
  shiftCountTotal: number
}

export function calculateTaskStats(tasks: Task[]): ExecutionStats {
  const completedTasks = tasks.filter((t) => t.done && t.completedAt)
  const delayedTasks = completedTasks.filter((t) => {
    const a = computeTaskAnalytics(t)
    return a.delayStatus === 'Delayed'
  })

  const shiftedTasks = tasks.filter((t) => (t.shiftCount ?? 0) > 0)
  const totalShiftDays = shiftedTasks.reduce((acc, t) => {
    const a = computeTaskAnalytics(t)
    return acc + a.shiftDays
  }, 0)

  const reasonCounts: Record<string, number> = {}
  for (const t of shiftedTasks) {
    const reason = t.shiftReason || 'None'
    if (reason !== 'None') {
      reasonCounts[reason] = (reasonCounts[reason] ?? 0) + 1
    }
  }

  let topReason = 'None'
  let maxCount = 0
  for (const [r, count] of Object.entries(reasonCounts)) {
    if (count > maxCount) {
      maxCount = count
      topReason = r
    }
  }

  const completedCount = completedTasks.length
  const onTimeCount = completedCount - delayedTasks.length
  const onTimeRate = completedCount > 0 ? Math.round((onTimeCount / completedCount) * 100) : 100
  const delayedRate = completedCount > 0 ? Math.round((delayedTasks.length / completedCount) * 100) : 0
  const avgShiftDays =
    shiftedTasks.length > 0 ? Math.round((totalShiftDays / shiftedTasks.length) * 10) / 10 : 0

  return {
    total: tasks.length,
    completed: completedCount,
    onTimeRate,
    delayedRate,
    avgShiftDays,
    topShiftReason: topReason,
    shiftCountTotal: shiftedTasks.length,
  }
}
