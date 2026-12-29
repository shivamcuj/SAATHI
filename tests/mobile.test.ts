// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import {
  cacheTeams,
  cacheTeamTasks,
  enqueueTeamCreate,
  enqueueTeamDelete,
  enqueueTeamUpdate,
  getPendingQueueCount,
  isPersonalDirty,
  loadCachedTeams,
  loadCachedTeamTasks,
  readTeamQueue,
  setPersonalDirty,
} from '../src/lib/offlineQueue'
import { computeReminderTrigger } from '../src/lib/notifications'
import { getPlatformDownloads, isDesktopApp } from '../src/lib/capacitor'
import type { Task, Team, TeamTask } from '../src/types'

function sampleTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'TSK-00001',
    taskId: 'TSK-00001',
    text: 'Test task',
    done: false,
    priority: 'medium',
    dueDate: null,
    dueTime: null,
    progress: 0,
    notes: '',
    createdAt: Date.now(),
    ...overrides,
  }
}

describe('offline queue & mobile caching', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('tracks personal dirty flag in pending queue count', () => {
    expect(isPersonalDirty()).toBe(false)
    expect(getPendingQueueCount()).toBe(0)

    setPersonalDirty(true)
    expect(isPersonalDirty()).toBe(true)
    expect(getPendingQueueCount()).toBe(1)

    setPersonalDirty(false)
    expect(getPendingQueueCount()).toBe(0)
  })

  it('caches and restores teams and team tasks', () => {
    const team: Team = {
      id: 'team-1',
      name: 'Android Crew',
      ownerId: 'u-1',
      createdAt: 1000,
      role: 'owner',
      members: [{ id: 'u-1', email: 'a@example.com', role: 'owner', joinedAt: 1000 }],
      pendingInvites: [],
    }
    cacheTeams([team])
    expect(loadCachedTeams()).toHaveLength(1)
    expect(loadCachedTeams()[0].name).toBe('Android Crew')

    const teamTask: TeamTask = {
      ...sampleTask({ id: 'TSK-00777', text: 'Ship APK' }),
      createdBy: 'u-1',
      assigneeId: 'u-1',
      assigneeIds: ['u-1'],
      updatedAt: 2000,
      version: 1,
    }
    cacheTeamTasks('team-1', [teamTask])
    const restored = loadCachedTeamTasks('team-1')
    expect(restored).toHaveLength(1)
    expect(restored[0].text).toBe('Ship APK')
    expect(restored[0].assigneeIds).toEqual(['u-1'])
  })

  it('coalesces offline team mutations cleanly and cancels offline-only creates on delete', () => {
    enqueueTeamCreate('team-1', 'temp-123', {
      text: 'Draft offline',
      priority: 'medium',
      dueDate: null,
    })
    enqueueTeamUpdate('team-1', 'temp-123', { text: 'Draft offline edited', priority: 'high' }, 1)

    let queue = readTeamQueue()
    expect(queue).toHaveLength(1)
    expect(queue[0].type).toBe('create')
    if (queue[0].type === 'create') {
      expect(queue[0].input.text).toBe('Draft offline edited')
      expect(queue[0].input.priority).toBe('high')
    }

    // Deleting an offline-created task before sync cancels the pending create completely.
    enqueueTeamDelete('team-1', 'temp-123', 1)
    expect(readTeamQueue()).toHaveLength(0)

    // Deleting a server-backed task after offline updates drops stale updates and queues delete.
    enqueueTeamUpdate('team-1', 'TSK-00010', { progress: 50 }, 2)
    enqueueTeamUpdate('team-1', 'TSK-00010', { progress: 75 }, 2)
    queue = readTeamQueue()
    expect(queue).toHaveLength(1)
    if (queue[0].type === 'update') {
      expect(queue[0].patch.progress).toBe(75)
    }

    enqueueTeamDelete('team-1', 'TSK-00010', 2)
    queue = readTeamQueue()
    expect(queue).toHaveLength(1)
    expect(queue[0].type).toBe('delete')
  })

  it('computes local notification triggers for timed and date-only tasks', () => {
    const now = new Date(2026, 11, 1, 8, 0, 0) // Dec 1, 2026 08:00 AM

    // Timed task at 14:30 -> trigger 30 mins prior at 14:00
    const timed = sampleTask({ dueDate: '2026-12-01', dueTime: '14:30' })
    const timedTrigger = computeReminderTrigger(timed, now)
    expect(timedTrigger).not.toBeNull()
    expect(timedTrigger?.getHours()).toBe(14)
    expect(timedTrigger?.getMinutes()).toBe(0)

    // Date-only task -> trigger at 09:00 AM
    const dateOnly = sampleTask({ dueDate: '2026-12-01', dueTime: null })
    const dateTrigger = computeReminderTrigger(dateOnly, now)
    expect(dateTrigger).not.toBeNull()
    expect(dateTrigger?.getHours()).toBe(9)
    expect(dateTrigger?.getMinutes()).toBe(0)

    // Completed task -> no trigger
    const doneTask = sampleTask({ dueDate: '2026-12-01', done: true })
    expect(computeReminderTrigger(doneTask, now)).toBeNull()
  })

  it('exposes release download entries for Windows, macOS, Linux, and Android', () => {
    const downloads = getPlatformDownloads()
    expect(downloads.map((d) => d.id)).toEqual(['windows', 'android', 'mac', 'linux'])
    expect(downloads.find((d) => d.id === 'windows')?.primaryUrl).toContain('SAATHI-Windows-Setup.exe')
    expect(downloads.find((d) => d.id === 'windows')?.secondaryUrl).toContain('SAATHI-Windows-Portable.zip')
    expect(downloads.find((d) => d.id === 'android')?.secondaryUrl).toContain('saathi-android.apk')
    expect(downloads.find((d) => d.id === 'mac')?.buildCommand).toContain('desktop:build:mac')
    expect(downloads.find((d) => d.id === 'linux')?.status).toBe('prebuilt')
    expect(downloads.find((d) => d.id === 'linux')?.primaryUrl).toContain('SAATHI-Linux.tar.xz')
    expect(isDesktopApp()).toBe(false)
  })
})
