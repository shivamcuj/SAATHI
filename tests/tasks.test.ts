import { describe, expect, it } from 'vitest'
import {
  createTask,
  deadlineInstant,
  filterTasks,
  formatDueDate,
  isOverdue,
  normalizeDeadline,
  parseDateKey,
  setTaskDeadline,
  setTaskProgress,
  toggleTask,
} from '../src/lib/tasks'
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
