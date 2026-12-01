import { describe, expect, it } from 'vitest'
import {
  addTag,
  addSubtask,
  calculateSubtaskProgress,
  createTask,
  deadlineInstant,
  deleteSubtask,
  filterTasks,
  formatDueDate,
  formatTaskId,
  generateTaskId,
  getAllTags,
  getTagColor,
  getTaskStreak,
  isOverdue,
  nextRecurrenceDate,
  normalizeDeadline,
  parseDateKey,
  parseTasks,
  removeTag,
  rolloverRecurringTasks,
  setTaskCategory,
  setTaskDeadline,
  setTaskPriority,
  setTaskProgress,
  setTaskRecurrence,
  setTaskTags,
  shiftTaskDeadline,
  toggleSubtask,
  toggleTask,
} from '../src/lib/tasks'
import { computeTaskAnalytics, exportTasksToCsv, parseCsvDataset } from '../src/lib/analytics'
import type { Task } from '../src/types'

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: 't1',
    text: 'Example',
    done: false,
    priority: 'medium',
    dueDate: null,
    dueTime: null,
    progress: 0,
    notes: '',
    createdAt: 1_700_000_000_000,
    ...overrides,
  }
}

describe('calendar dates', () => {
  it('accepts real dates and rejects impossible ones', () => {
    expect(parseDateKey('2026-02-28')).not.toBeNull()
    expect(parseDateKey('2026-02-31')).toBeNull()
    expect(parseDateKey('2025-13-01')).toBeNull()
  })
})

describe('deadline instants', () => {
  it('converts a wall-clock time in UTC to an ISO instant', () => {
    expect(deadlineInstant('2026-11-27', '09:30', 'UTC')).toBe('2026-11-27T09:30:00.000Z')
  })

  it('returns null for an invalid zone or malformed time', () => {
    expect(deadlineInstant('2026-11-27', '09:30', 'Not/AZone')).toBeNull()
    expect(deadlineInstant('2026-11-27', '25:30', 'UTC')).toBeNull()
  })

  it('stores an instant and source zone when a timed task is created', () => {
    const created = createTask('Ship it', 'high', '2026-11-27', '09:30')
    expect(created?.dueTimeZone).toBeTruthy()
    expect(created?.dueAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  })

  it('never stores a time without a date', () => {
    const created = createTask('No date', 'low', null, '09:30')
    expect(created?.dueTime).toBeNull()
    expect(created?.dueAt).toBeNull()
    expect(created?.dueTimeZone).toBeNull()
  })
})

describe('deadline edits', () => {
  it('normalises a deadline and drops metadata when cleared', () => {
    const timed = normalizeDeadline('2026-11-28', '09:30')
    expect(timed.dueDate).toBe('2026-11-28')
    expect(timed.dueTime).toBe('09:30')
    expect(timed.dueAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(timed.dueTimeZone).toBeTruthy()

    expect(normalizeDeadline('', '')).toEqual({
      dueDate: null,
      dueTime: null,
      dueAt: null,
      dueTimeZone: null,
    })
  })

  it('updates and clears a task deadline without leaving stale metadata', () => {
    const original = task({
      dueDate: '2026-11-27',
      dueTime: '09:00',
      dueAt: '2026-11-27T09:00:00.000Z',
      dueTimeZone: 'UTC',
    })

    const moved = setTaskDeadline([original], 't1', '2026-11-28', '10:30')[0]
    expect(moved.dueDate).toBe('2026-11-28')
    expect(moved.dueTime).toBe('10:30')
    expect(moved.dueAt).not.toBe(original.dueAt)

    const cleared = setTaskDeadline([original], 't1', null, null)[0]
    expect(cleared).toMatchObject({
      dueDate: null,
      dueTime: null,
      dueAt: null,
      dueTimeZone: null,
    })
  })
})

describe('overdue evaluation', () => {
  it('uses the canonical instant when present', () => {
    const now = new Date('2026-11-27T12:00:00.000Z')
    const timed = task({
      dueDate: '2026-11-27',
      dueTime: '09:00',
      dueAt: '2026-11-27T09:00:00.000Z',
      dueTimeZone: 'UTC',
    })
    expect(isOverdue(timed, now)).toBe(true)
    expect(isOverdue(timed, new Date('2026-11-27T08:00:00.000Z'))).toBe(false)
  })

  it('keeps legacy date-only deadlines overdue from the next local day', () => {
    const legacy = task({ dueDate: '2026-11-26' })
    // Use local wall-clock times: date-only deadlines are evaluated against the
    // viewer's calendar day, not an absolute UTC instant.
    expect(isOverdue(legacy, new Date(2026, 10, 26, 23, 59))).toBe(false)
    expect(isOverdue(legacy, new Date(2026, 10, 27, 0, 1))).toBe(true)
  })

  it('formats a timed deadline from its instant', () => {
    const now = new Date('2026-11-27T12:00:00.000Z')
    const timed = task({
      dueDate: '2026-11-27',
      dueTime: '09:00',
      dueAt: '2026-11-27T09:00:00.000Z',
      dueTimeZone: 'UTC',
    })
    expect(formatDueDate('2026-11-27', '09:00', now)).toMatch(/Today/)
  })
})

describe('search and progress', () => {
  it('finds tasks by notes as well as text', () => {
    const tasks = [task({ text: 'Review spec', notes: 'Ask Priya for the mockups' })]
    expect(filterTasks(tasks, 'all', 'mockups')).toHaveLength(1)
    expect(filterTasks(tasks, 'all', 'spec')).toHaveLength(1)
    expect(filterTasks(tasks, 'all', 'missing')).toHaveLength(0)
  })

  it('keeps progress and completion in sync in both directions', () => {
    expect(setTaskProgress([task()], 't1', 100)[0]).toMatchObject({ done: true, progress: 100 })
    const done = task({ done: true, progress: 100 })
    expect(toggleTask([done], 't1')[0]).toMatchObject({ done: false, progress: 0 })
  })
})

describe('subtasks and checklists', () => {
  it('calculates progress and completion based on subtask done state', () => {
    expect(calculateSubtaskProgress([])).toEqual({ progress: 0, done: false })
    const s1 = [{ id: 's1', text: 'Step 1', done: false }]
    expect(calculateSubtaskProgress(s1)).toEqual({ progress: 0, done: false })
    const s2 = [
      { id: 's1', text: 'Step 1', done: true },
      { id: 's2', text: 'Step 2', done: false },
    ]
    expect(calculateSubtaskProgress(s2)).toEqual({ progress: 50, done: false })
    const s3 = [
      { id: 's1', text: 'Step 1', done: true },
      { id: 's2', text: 'Step 2', done: true },
    ]
    expect(calculateSubtaskProgress(s3)).toEqual({ progress: 100, done: true })
  })

  it('adds subtasks to a task and updates progress dynamically', () => {
    const original = task({ id: 't1' })
    const withFirst = addSubtask([original], 't1', 'First step')
    expect(withFirst[0].subtasks).toHaveLength(1)
    expect(withFirst[0].subtasks?.[0].text).toBe('First step')
    expect(withFirst[0].progress).toBe(0)

    const withSecond = addSubtask(withFirst, 't1', 'Second step')
    expect(withSecond[0].subtasks).toHaveLength(2)

    const toggled = toggleSubtask(withSecond, 't1', withSecond[0].subtasks![0].id)
    expect(toggled[0].progress).toBe(50)
    expect(toggled[0].done).toBe(false)

    const bothDone = toggleSubtask(toggled, 't1', toggled[0].subtasks![1].id)
    expect(bothDone[0].progress).toBe(100)
    expect(bothDone[0].done).toBe(true)
  })

  it('deletes subtasks and recomputes completion', () => {
    const original = task({
      id: 't1',
      subtasks: [
        { id: 's1', text: 'A', done: true },
        { id: 's2', text: 'B', done: false },
      ],
      progress: 50,
      done: false,
    })
    const afterDelete = deleteSubtask([original], 't1', 's2')
    expect(afterDelete[0].subtasks).toHaveLength(1)
    expect(afterDelete[0].progress).toBe(100)
    expect(afterDelete[0].done).toBe(true)
  })

  it('cascades toggleTask to all subtasks', () => {
    const withSubtasks = task({
      id: 't1',
      done: false,
      progress: 50,
      subtasks: [
        { id: 's1', text: 'A', done: true },
        { id: 's2', text: 'B', done: false },
      ],
    })
    const completed = toggleTask([withSubtasks], 't1')[0]
    expect(completed.done).toBe(true)
    expect(completed.progress).toBe(100)
    expect(completed.subtasks?.every((s) => s.done)).toBe(true)

    const reopened = toggleTask([completed], 't1')[0]
    expect(reopened.done).toBe(false)
    expect(reopened.progress).toBe(0)
    expect(reopened.subtasks?.every((s) => !s.done)).toBe(true)
  })

  it('parses subtasks defensively from stored data', () => {
    const raw = [
      {
        id: 't1',
        text: 'Main task',
        subtasks: [
          { id: 's1', text: 'Clean room', done: true },
          { id: 's2', text: 'Do laundry', done: false },
        ],
      },
    ]
    const parsed = parseTasks(raw)
    expect(parsed?.[0].subtasks).toHaveLength(2)
    expect(parsed?.[0].subtasks?.[0]).toEqual({
      id: 's1',
      text: 'Clean room',
      done: true,
    })
  })
})

describe('task tags and color-coded labels', () => {
  it('creates a task with sanitized tags and ignores duplicates', () => {
    const created = createTask('Deploy v2', 'high', null, null, ['Release', 'release', ' Devops '])
    expect(created?.tags).toEqual(['Release', 'Devops'])
  })

  it('adds unique tags to an existing task up to limit', () => {
    const original = task({ id: 't1', tags: ['Backend'] })
    const added = addTag([original], 't1', 'frontend')
    expect(added[0].tags).toEqual(['Backend', 'frontend'])

    // Duplicate check
    const duplicate = addTag(added, 't1', 'BACKEND')
    expect(duplicate[0].tags).toEqual(['Backend', 'frontend'])
  })

  it('removes tags from a task', () => {
    const original = task({ id: 't1', tags: ['Design', 'UI', 'v1'] })
    const removed = removeTag([original], 't1', 'ui')
    expect(removed[0].tags).toEqual(['Design', 'v1'])
  })

  it('sets sanitized tags on a task', () => {
    const original = task({ id: 't1' })
    const updated = setTaskTags([original], 't1', ['Urgent', '  p0  ', 'urgent'])
    expect(updated[0].tags).toEqual(['Urgent', 'p0'])
  })

  it('extracts all unique sorted tags across tasks', () => {
    const t1 = task({ id: 't1', tags: ['Zebra', 'Apple'] })
    const t2 = task({ id: 't2', tags: ['apple', 'Banana'] })
    const all = getAllTags([t1, t2])
    expect(all).toEqual(['Apple', 'Banana', 'Zebra'])
  })

  it('filters tasks by selectedTag and searches within tags', () => {
    const t1 = task({ id: 't1', text: 'Task 1', tags: ['Urgent', 'Bug'] })
    const t2 = task({ id: 't2', text: 'Task 2', tags: ['Feature'] })
    const t3 = task({ id: 't3', text: 'Task 3' })

    const urgentOnly = filterTasks([t1, t2, t3], 'all', '', new Date(), 'urgent')
    expect(urgentOnly).toEqual([t1])

    const searchTag = filterTasks([t1, t2, t3], 'all', 'feat')
    expect(searchTag).toEqual([t2])
  })

  it('generates deterministic color palettes for tags', () => {
    const color1 = getTagColor('Design')
    const color2 = getTagColor('design')
    const color3 = getTagColor('Design ')
    expect(color1).toEqual(color2)
    expect(color1).toEqual(color3)
    expect(color1.badge).toBeTruthy()
    expect(color1.dot).toBeTruthy()
  })

  it('defensively parses tags from stored JSON data', () => {
    const raw = [
      {
        id: 't1',
        text: 'Tagged task',
        tags: ['Frontend', '  Mobile  ', 'frontend', 123, null],
      },
    ]
    const parsed = parseTasks(raw)
    expect(parsed?.[0].tags).toEqual(['Frontend', 'Mobile'])
  })
})

describe('v2 task telemetry & AI dataset', () => {
  it('computes 22-column telemetry correctly including lead days, delay and shifts', () => {
    const sample = task({
      id: 'TSK-00101',
      text: 'Implement API gateway caching',
      category: 'Software Engineering',
      priority: 'urgent',
      createdAt: new Date('2026-01-01T00:00:00Z').getTime(),
      dueDate: '2026-01-10',
      originalDueDate: '2026-01-05',
      dateShifted: '2026-01-10',
      deadline: '2026-01-10',
      completedAt: '2026-01-12',
      done: true,
      shiftCount: 1,
      shiftDays: 5,
      shiftReason: 'Scope Expansion',
      repeatedTask: 'None',
    })

    const telemetry = computeTaskAnalytics(sample)
    expect(telemetry.taskId).toBe('TSK-00101')
    expect(telemetry.category).toBe('Software Engineering')
    expect(telemetry.priority).toBe('Urgent')
    expect(telemetry.allocatedLeadDays).toBe(4) // 2026-01-05 - 2026-01-01
    expect(telemetry.isShifted).toBe(1)
    expect(telemetry.shiftCount).toBe(1)
    expect(telemetry.shiftDays).toBe(5)
    expect(telemetry.shiftReason).toBe('Scope Expansion')
    expect(telemetry.completionDifferenceDays).toBe(2) // 2026-01-12 - 2026-01-10
    expect(telemetry.delayStatus).toBe('Delayed')
    expect(telemetry.isDelayed).toBe(1)
  })

  it('exports and parses CSV dataset accurately matching 22-column header format', () => {
    const sample = task({
      id: 'TSK-00102',
      text: 'Build dataset export UI',
      category: 'Data Engineering & AI',
      priority: 'high',
      createdAt: new Date('2026-02-01T00:00:00Z').getTime(),
      dueDate: '2026-02-05',
      deadline: '2026-02-05',
      completedAt: '2026-02-05',
      done: true,
      repeatedTask: 'Weekly',
    })

    const csv = exportTasksToCsv([sample])
    expect(csv).toContain('S.No,Task ID,Task Creation Date,Due Date,Date Shifted,Date Completed,Repeated Task,Deadline,Actual Complete Date,Priority,Task Name,Category,is_repeated,allocated_lead_days,is_shifted,shift_count,shift_days,Shift Reason,completion_difference_days,actual_duration_days,is_delayed,delay_status')
    expect(csv).toContain('TSK-00102')
    expect(csv).toContain('Build dataset export UI')
    expect(csv).toContain('On Time')

    const parsed = parseCsvDataset(csv)
    expect(parsed.length).toBe(1)
    expect(parsed[0].id).toBe('TSK-00102')
    expect(parsed[0].text).toBe('Build dataset export UI')
    expect(parsed[0].done).toBe(true)
    expect(parsed[0].category).toBe('Data Engineering & AI')
  })

  it('tracks shift count and reason when shifting task deadlines', () => {
    const initial = [
      task({
        id: 't-shift',
        dueDate: '2026-03-01',
        originalDueDate: '2026-03-01',
        shiftCount: 0,
      }),
    ]

    const shifted = shiftTaskDeadline(initial, 't-shift', '2026-03-05', null, 'Client Feedback Delay')
    expect(shifted[0].shiftCount).toBe(1)
    expect(shifted[0].shiftReason).toBe('Client Feedback Delay')
    expect(shifted[0].dueDate).toBe('2026-03-05')
    expect(shifted[0].originalDueDate).toBe('2026-03-01')
  })

  it('normalizes task IDs to strictly 5-digit numeric format (e.g. TSK-00270)', () => {
    expect(formatTaskId('TSK-00270')).toBe('TSK-00270')
    expect(formatTaskId('TSK-270')).toBe('TSK-00270')
    expect(formatTaskId('TSK-02317')).toBe('TSK-02317')
    expect(generateTaskId(270)).toBe('TSK-00270')

    // Legacy random IDs or hashes must produce pure 5-digit numeric format without letters
    const legacyFormatted = formatTaskId('mwz3b2iw-qekwu7')
    expect(legacyFormatted).toMatch(/^TSK-\d{5}$/)
    expect(legacyFormatted).not.toContain('MWZ3B')

    const randomId = generateTaskId()
    expect(randomId).toMatch(/^TSK-\d{5}$/)
  })
})

describe('recurring tasks & streak rollover', () => {
  it('spawns today occurrence when a Daily task was completed yesterday and stays idempotent', () => {
    const yesterdayTask = task({
      id: 'TSK-38916',
      taskId: 'TSK-38916',
      text: 'Matiks Streak On Samsung',
      done: true,
      progress: 100,
      completedAt: '2026-11-30',
      repeatedTask: 'Daily',
      subtasks: [{ id: 's1', text: 'Complete daily challenge', done: true }],
      tags: ['streak'],
      createdAt: new Date(2026, 10, 30, 9, 20, 0).getTime(),
    })

    const today = new Date(2026, 11, 1, 9, 50, 0)
    const first = rolloverRecurringTasks([yesterdayTask], today)
    expect(first.changed).toBe(true)
    expect(first.tasks).toHaveLength(2)

    const parent = first.tasks[0]
    const child = first.tasks[1]
    expect(parent.done).toBe(true)
    expect(parent.recurrenceSpawned).toBe(true)
    expect(parent.recurrenceId).toBe('TSK-38916')

    expect(child.id).not.toBe(parent.id)
    expect(child.text).toBe('Matiks Streak On Samsung')
    expect(child.done).toBe(false)
    expect(child.progress).toBe(0)
    expect(child.dueDate).toBe('2026-12-01')
    expect(child.repeatedTask).toBe('Daily')
    expect(child.recurrenceId).toBe('TSK-38916')
    expect(child.subtasks?.[0].done).toBe(false)
    expect(getTaskStreak(first.tasks, child)).toBe(1)

    // Running rollover again on the same day must not create duplicates
    const second = rolloverRecurringTasks(first.tasks, today)
    expect(second.changed).toBe(false)
    expect(second.tasks).toHaveLength(2)
  })

  it('does not spawn tomorrow occurrence on the same day the task was completed', () => {
    const completedToday = task({
      id: 'TSK-00501',
      text: 'Duolingo Streak',
      done: true,
      progress: 100,
      dueDate: '2026-12-01',
      completedAt: '2026-12-01',
      repeatedTask: 'Daily',
      createdAt: new Date(2026, 11, 1, 8, 0, 0).getTime(),
    })

    const sameDay = rolloverRecurringTasks([completedToday], new Date(2026, 11, 1, 21, 0, 0))
    expect(sameDay.changed).toBe(false)
    expect(sameDay.tasks).toHaveLength(1)

    const nextDay = rolloverRecurringTasks(sameDay.tasks, new Date(2026, 11, 2, 7, 0, 0))
    expect(nextDay.changed).toBe(true)
    expect(nextDay.tasks).toHaveLength(2)
    expect(nextDay.tasks[1].dueDate).toBe('2026-12-02')
  })

  it('computes Weekly, Bi-weekly, and Monthly next recurrence dates accurately', () => {
    expect(nextRecurrenceDate('2026-11-30', 'Daily')).toBe('2026-12-01')
    expect(nextRecurrenceDate('2026-11-30', 'Weekly')).toBe('2026-12-07')
    expect(nextRecurrenceDate('2026-11-30', 'Bi-weekly')).toBe('2026-12-14')
    expect(nextRecurrenceDate('2026-01-31', 'Monthly')).toBe('2026-02-28')
    expect(nextRecurrenceDate('2026-11-30', 'None')).toBeNull()
  })

  it('allows updating recurrence cadence on existing tasks via setTaskRecurrence', () => {
    const initial = [task({ id: 'TSK-00010', repeatedTask: 'None' })]
    const updated = setTaskRecurrence(initial, 'TSK-00010', 'Daily')
    expect(updated[0].repeatedTask).toBe('Daily')
    expect(updated[0].recurrenceId).toBe('TSK-00010')
  })

  it('updates priority and category via setTaskPriority and setTaskCategory', () => {
    const initial = [task({ id: 'TSK-00011', priority: 'low', category: 'Operations' })]
    const withPriority = setTaskPriority(initial, 'TSK-00011', 'urgent')
    expect(withPriority[0].priority).toBe('urgent')

    const withCategory = setTaskCategory(withPriority, 'TSK-00011', 'Data Engineering & AI')
    expect(withCategory[0].category).toBe('Data Engineering & AI')
  })
})
