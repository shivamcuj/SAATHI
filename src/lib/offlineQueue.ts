import type { Team, TeamTask } from '../types'
import {
  ApiError,
  createTeamTask,
  deleteTeamTask,
  parseTeamTasks,
  updateTeamTask,
  type TeamTaskInput,
  type TeamTaskPatch,
} from './api'

const PERSONAL_DIRTY_KEY = 'saathi.offline.personalDirty'
const TEAMS_CACHE_KEY = 'saathi.offline.teams'
const TEAM_TASKS_PREFIX = 'saathi.offline.teamTasks.'
const TEAM_QUEUE_KEY = 'saathi.offline.teamQueue'

export type QueuedTeamMutation =
  | {
      id: string
      type: 'create'
      teamId: string
      tempId: string
      input: TeamTaskInput
      createdAt: number
    }
  | {
      id: string
      type: 'update'
      teamId: string
      taskId: string
      patch: TeamTaskPatch
      version: number
      createdAt: number
    }
  | {
      id: string
      type: 'delete'
      teamId: string
      taskId: string
      version: number
      createdAt: number
    }

function notifyQueueChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('saathi:queue-changed'))
  }
}

function genOpId(): string {
  return `op-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

export function isPersonalDirty(): boolean {
  try {
    return localStorage.getItem(PERSONAL_DIRTY_KEY) === '1'
  } catch {
    return false
  }
}

export function setPersonalDirty(dirty: boolean): void {
  try {
    if (dirty) localStorage.setItem(PERSONAL_DIRTY_KEY, '1')
    else localStorage.removeItem(PERSONAL_DIRTY_KEY)
    notifyQueueChanged()
  } catch {}
}

export function cacheTeams(teams: Team[]): void {
  try {
    localStorage.setItem(TEAMS_CACHE_KEY, JSON.stringify(teams))
  } catch {}
}

export function loadCachedTeams(): Team[] {
  try {
    const raw = localStorage.getItem(TEAMS_CACHE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as Team[]) : []
  } catch {
    return []
  }
}

export function cacheTeamTasks(teamId: string, tasks: TeamTask[]): void {
  try {
    localStorage.setItem(`${TEAM_TASKS_PREFIX}${teamId}`, JSON.stringify(tasks))
  } catch {}
}

export function loadCachedTeamTasks(teamId: string): TeamTask[] {
  try {
    const raw = localStorage.getItem(`${TEAM_TASKS_PREFIX}${teamId}`)
    if (!raw) return []
    return parseTeamTasks(JSON.parse(raw))
  } catch {
    return []
  }
}

export function readTeamQueue(): QueuedTeamMutation[] {
  try {
    const raw = localStorage.getItem(TEAM_QUEUE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as QueuedTeamMutation[]) : []
  } catch {
    return []
  }
}

function writeTeamQueue(queue: QueuedTeamMutation[]): void {
  try {
    if (queue.length === 0) localStorage.removeItem(TEAM_QUEUE_KEY)
    else localStorage.setItem(TEAM_QUEUE_KEY, JSON.stringify(queue))
    notifyQueueChanged()
  } catch {}
}

export function enqueueTeamCreate(teamId: string, tempId: string, input: TeamTaskInput): void {
  const queue = readTeamQueue()
  queue.push({
    id: genOpId(),
    type: 'create',
    teamId,
    tempId,
    input,
    createdAt: Date.now(),
  })
  writeTeamQueue(queue)
}

export function enqueueTeamUpdate(
  teamId: string,
  taskId: string,
  patch: TeamTaskPatch,
  version: number,
): void {
  const queue = readTeamQueue()
  // If task was created offline and hasn't been pushed yet, fold the patch into the create payload.
  const pendingCreateIdx = queue.findIndex(
    (item) => item.type === 'create' && item.teamId === teamId && item.tempId === taskId,
  )
  if (pendingCreateIdx !== -1) {
    const createOp = queue[pendingCreateIdx]
    if (createOp.type === 'create') {
      queue[pendingCreateIdx] = {
        ...createOp,
        input: {
          ...createOp.input,
          ...(patch.text !== undefined ? { text: patch.text } : {}),
          ...(patch.priority !== undefined ? { priority: patch.priority } : {}),
          ...(patch.dueDate !== undefined ? { dueDate: patch.dueDate } : {}),
          ...(patch.dueTime !== undefined ? { dueTime: patch.dueTime } : {}),
          ...(patch.assigneeId !== undefined ? { assigneeId: patch.assigneeId } : {}),
          ...(patch.assigneeIds !== undefined ? { assigneeIds: patch.assigneeIds } : {}),
          ...(patch.subtasks !== undefined ? { subtasks: patch.subtasks } : {}),
          ...(patch.tags !== undefined ? { tags: patch.tags } : {}),
          ...(patch.category !== undefined ? { category: patch.category } : {}),
          ...(patch.repeatedTask !== undefined ? { repeatedTask: patch.repeatedTask } : {}),
        },
      }
      writeTeamQueue(queue)
      return
    }
  }

  // Coalesce consecutive offline updates for the same task.
  const existingIdx = queue.findIndex(
    (item) => item.type === 'update' && item.teamId === teamId && item.taskId === taskId,
  )
  if (existingIdx !== -1) {
    const existing = queue[existingIdx]
    if (existing.type === 'update') {
      queue[existingIdx] = {
        ...existing,
        patch: { ...existing.patch, ...patch },
      }
      writeTeamQueue(queue)
      return
    }
  }

  queue.push({
    id: genOpId(),
    type: 'update',
    teamId,
    taskId,
    patch,
    version,
    createdAt: Date.now(),
  })
  writeTeamQueue(queue)
}

export function enqueueTeamDelete(teamId: string, taskId: string, version: number): void {
  const queue = readTeamQueue()
  const hadOfflineCreate = queue.some(
    (item) => item.type === 'create' && item.teamId === teamId && item.tempId === taskId,
  )
  const filtered = queue.filter(
    (item) =>
      !(
        item.teamId === teamId &&
        ((item.type === 'create' && item.tempId === taskId) ||
          (item.type !== 'create' && item.taskId === taskId))
      ),
  )

  // Only push a server delete if the task existed on the server beforehand.
  if (!hadOfflineCreate) {
    filtered.push({
      id: genOpId(),
      type: 'delete',
      teamId,
      taskId,
      version,
      createdAt: Date.now(),
    })
  }
  writeTeamQueue(filtered)
}

export function getPendingQueueCount(): number {
  return readTeamQueue().length + (isPersonalDirty() ? 1 : 0)
}

export interface QueueFlushResult {
  synced: number
  remaining: number
  stoppedOffline: boolean
  idMap: Record<string, string>
}

let activeFlush: Promise<QueueFlushResult> | null = null

/**
 * Sequentially replays queued team mutations against the API.
 * Stops immediately if the network is still unreachable (`status === 0`).
 */
export async function flushTeamQueue(teamIdFilter?: string): Promise<QueueFlushResult> {
  if (activeFlush) return activeFlush

  const run = async (): Promise<QueueFlushResult> => {
    const queue = readTeamQueue()
    if (queue.length === 0) {
      return { synced: 0, remaining: 0, stoppedOffline: false, idMap: {} }
    }

    const remaining: QueuedTeamMutation[] = []
    const idMap: Record<string, string> = {}
    let synced = 0
    let stoppedOffline = false

    for (let i = 0; i < queue.length; i++) {
      const op = queue[i]
      if (teamIdFilter && op.teamId !== teamIdFilter) {
        remaining.push(op)
        continue
      }

      if (stoppedOffline) {
        remaining.push(op)
        continue
      }

      try {
        if (op.type === 'create') {
          const created = await createTeamTask(op.teamId, op.input)
          idMap[op.tempId] = created.id
          synced += 1
        } else if (op.type === 'update') {
          const resolvedId = idMap[op.taskId] ?? op.taskId
          await updateTeamTask(op.teamId, resolvedId, op.patch, op.version)
          synced += 1
        } else if (op.type === 'delete') {
          const resolvedId = idMap[op.taskId] ?? op.taskId
          await deleteTeamTask(op.teamId, resolvedId, op.version)
          synced += 1
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 0) {
          stoppedOffline = true
          remaining.push(op)
          continue
        }
        if (op.type === 'delete' && err instanceof ApiError && err.status === 404) {
          synced += 1
          continue
        }
        // Drop non-recoverable 4xx validation errors so they don't poison the rest of the queue.
        if (err instanceof ApiError && err.status >= 400 && err.status < 500 && err.status !== 409) {
          continue
        }
        remaining.push(op)
      }
    }

    writeTeamQueue(remaining)
    return { synced, remaining: remaining.length, stoppedOffline, idMap }
  }

  activeFlush = run().finally(() => {
    activeFlush = null
  })
  return activeFlush
}
