import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { TaskIssue, TeamTask } from '../types'
import {
  ApiError,
  createTeamTask,
  deleteTeamTask,
  getTeamTasks,
  updateTeamTask,
  type TeamTaskInput,
  type TeamTaskPatch,
} from '../lib/api'
import { registerFlusher, type FlushOutcome } from '../lib/flush'
import { subscribeToNetworkStatus } from '../lib/capacitor'
import {
  cacheTeamTasks,
  enqueueTeamCreate,
  enqueueTeamDelete,
  enqueueTeamUpdate,
  flushTeamQueue,
  loadCachedTeamTasks,
} from '../lib/offlineQueue'

const SAVE_DEBOUNCE_MS = 400
const POLL_MS = 10000

function describe(error: unknown): string {
  return error instanceof Error ? error.message : 'Unexpected error'
}

interface PendingPatch {
  patch: TeamTaskPatch
  /** Version the optimistic edit was based on, used as If-Match. */
  version: number
  timer: number
  /** Pre-edit task, restored when the user discards a failed edit. */
  before: TeamTask
}

type TaskStatus = 'saving' | 'error' | 'saved'

function applyLocalPatch(task: TeamTask, patch: TeamTaskPatch): TeamTask {
  const next: TeamTask = { ...task, ...patch }
  if (patch.progress !== undefined) {
    next.progress = patch.progress
    next.done = patch.progress === 100
  }
  return next
}

/** A 409 carries the current task; adopt its version so a retry can succeed. */
function conflictVersionFrom(error: unknown): number | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null
  const data = error.data
  if (!data || typeof data !== 'object') return null
  const task = (data as { task?: unknown }).task
  if (!task || typeof task !== 'object') return null
  const version = (task as { version?: unknown }).version
  return typeof version === 'number' && Number.isFinite(version) ? version : null
}

/**
 * A shared team board. Each edit is saved as its own conditional PATCH (so two
 * people working on different tasks never overwrite each other), debounced per
 * task. Failed edits stay visible with retry/discard actions.
 */
export function useTeamBoard(teamId: string) {
  const [tasks, setTasks] = useState<TeamTask[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [issues, setIssues] = useState<Record<string, TaskIssue>>({})
  const [statuses, setStatuses] = useState<Record<string, TaskStatus>>({})
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null)

  const pending = useRef(new Map<string, PendingPatch>())
  const issuesRef = useRef<Record<string, TaskIssue>>({})
  const mounted = useRef(true)
  const teamIdRef = useRef(teamId)
  const tasksRef = useRef<TeamTask[]>(tasks)
  const refreshSeq = useRef(0)

  useLayoutEffect(() => {
    tasksRef.current = tasks
  }, [tasks])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const putIssue = useCallback((taskId: string, issue: TaskIssue | null) => {
    const next = { ...issuesRef.current }
    if (issue) next[taskId] = issue
    else delete next[taskId]
    issuesRef.current = next
    setIssues(next)
  }, [])

  const putStatus = useCallback((taskId: string, status: TaskStatus | null) => {
    setStatuses((current) => {
      const next = { ...current }
      if (status) next[taskId] = status
      else delete next[taskId]
      return next
    })
  }, [])

  const refresh = useCallback(
    async (silent = false) => {
      const currentTeam = teamId
      const seq = ++refreshSeq.current
      if (!silent) setLoading(true)
      try {
        await flushTeamQueue(currentTeam)
        const list = await getTeamTasks(currentTeam)
        if (!mounted.current || teamIdRef.current !== currentTeam || seq !== refreshSeq.current) {
          return
        }

        // Keep locally edited/failed tasks intact; take everyone else's from
        // the server without reordering the tasks the user is looking at.
        const protectedIds = new Set<string>([
          ...pending.current.keys(),
          ...Object.keys(issuesRef.current),
        ])
        const local = tasksRef.current
        const merged = local.flatMap((task) => {
          if (protectedIds.has(task.id)) return [task]
          const fresh = list.find((entry) => entry.id === task.id)
          return fresh ? [fresh] : []
        })
        for (const task of list) {
          if (!merged.some((entry) => entry.id === task.id)) merged.push(task)
        }

        setTasks(merged)
        cacheTeamTasks(currentTeam, merged)
        setLoadError(null)
        setLastSyncedAt(Date.now())
      } catch (err) {
        if (err instanceof ApiError && err.status === 0) {
          const cached = loadCachedTeamTasks(currentTeam)
          if (
            mounted.current &&
            teamIdRef.current === currentTeam &&
            seq === refreshSeq.current
          ) {
            if (tasksRef.current.length === 0 && cached.length > 0) {
              setTasks(cached)
            }
            setLoadError(null)
            return
          }
        }
        if (
          mounted.current &&
          teamIdRef.current === currentTeam &&
          seq === refreshSeq.current &&
          !silent
        ) {
          setLoadError(describe(err))
        }
      } finally {
        if (
          mounted.current &&
          teamIdRef.current === currentTeam &&
          seq === refreshSeq.current &&
          !silent
        ) {
          setLoading(false)
        }
      }
    },
    [teamId],
  )

  const reload = useCallback(() => refresh(false), [refresh])

  // Load on mount / team switch. Pending edits are flushed by Workspace before
  // the board unmounts; clearing timers here is only a safety net.
  useEffect(() => {
    teamIdRef.current = teamId
    refreshSeq.current += 1
    setTasks([])
    tasksRef.current = []
    setLoadError(null)
    setError(null)
    setLastSyncedAt(null)
    issuesRef.current = {}
    setIssues({})
    setStatuses({})
    setLoading(true)
    void refresh(false)

    return () => {
      for (const entry of pending.current.values()) window.clearTimeout(entry.timer)
      pending.current.clear()
    }
  }, [teamId, refresh])

  useEffect(() => {
    if (loading) return

    function maybeRefresh() {
      if (document.visibilityState === 'visible') void refresh(true)
    }

    const interval = window.setInterval(maybeRefresh, POLL_MS)
    document.addEventListener('visibilitychange', maybeRefresh)
    window.addEventListener('focus', maybeRefresh)
    const unsubNetwork = subscribeToNetworkStatus((connected) => {
      if (connected) void refresh(true)
    })
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', maybeRefresh)
      window.removeEventListener('focus', maybeRefresh)
      unsubNetwork()
    }
  }, [loading, refresh])

  const sendPatch = useCallback(
    async (
      taskId: string,
      patch: TeamTaskPatch,
      version: number,
      before: TeamTask,
    ): Promise<FlushOutcome> => {
      putStatus(taskId, 'saving')
      try {
        const saved = await updateTeamTask(teamIdRef.current, taskId, patch, version)
        if (!mounted.current || teamIdRef.current !== teamId) return { ok: true }
        setTasks((current) => {
          const nextList = current.map((task) => (task.id === saved.id ? saved : task))
          cacheTeamTasks(teamIdRef.current, nextList)
          return nextList
        })
        putIssue(taskId, null)
        putStatus(taskId, 'saved')
        setError(null)
        return { ok: true }
      } catch (err) {
        if (!mounted.current || teamIdRef.current !== teamId) return { ok: false, error: err }

        // Offline: keep optimistic edit cached and queue for replay when online.
        if (err instanceof ApiError && err.status === 0) {
          enqueueTeamUpdate(teamIdRef.current, taskId, patch, version)
          cacheTeamTasks(teamIdRef.current, tasksRef.current)
          putIssue(taskId, null)
          putStatus(taskId, 'saved')
          setError(null)
          return { ok: true }
        }

        const serverVersion = conflictVersionFrom(err)
        if (serverVersion !== null) {
          setTasks((current) =>
            current.map((task) =>
              task.id === taskId ? { ...task, version: serverVersion } : task,
            ),
          )
        }

        putIssue(taskId, {
          message:
            err instanceof ApiError && err.status === 409
              ? 'This task changed on the server. Retry your edit or discard it.'
              : describe(err),
          onRetry: () => {
            const current = tasksRef.current.find((task) => task.id === taskId)
            putIssue(taskId, null)
            void sendPatch(taskId, patch, current?.version ?? version, before)
          },
          onDiscard: () => {
            const entry = pending.current.get(taskId)
            if (entry) {
              window.clearTimeout(entry.timer)
              pending.current.delete(taskId)
            }
            putIssue(taskId, null)
            putStatus(taskId, null)
            setTasks((current) =>
              current.map((task) => (task.id === taskId ? before : task)),
            )
          },
        })
        putStatus(taskId, 'error')
        setError(describe(err))
        return { ok: false, error: err }
      }
    },
    [putIssue, putStatus],
  )

  const sendPending = useCallback(
    (taskId: string): Promise<FlushOutcome> => {
      const entry = pending.current.get(taskId)
      if (!entry) return Promise.resolve({ ok: true })
      pending.current.delete(taskId)
      window.clearTimeout(entry.timer)
      return sendPatch(taskId, entry.patch, entry.version, entry.before)
    },
    [sendPatch],
  )

  const updateTask = useCallback(
    (taskId: string, patch: TeamTaskPatch) => {
      const current = tasksRef.current.find((task) => task.id === taskId)
      if (!current) return

      const existing = pending.current.get(taskId)
      const before = existing?.before ?? current
      const version = existing?.version ?? current.version
      const merged: TeamTaskPatch = { ...(existing?.patch ?? {}), ...patch }

      setTasks((list) =>
        list.map((task) => (task.id === taskId ? applyLocalPatch(task, patch) : task)),
      )
      putIssue(taskId, null)
      putStatus(taskId, 'saving')
      setError(null)

      if (existing) window.clearTimeout(existing.timer)
      const timer = window.setTimeout(() => {
        void sendPending(taskId)
      }, SAVE_DEBOUNCE_MS)
      pending.current.set(taskId, { patch: merged, version, timer, before })
    },
    [putIssue, putStatus, sendPending],
  )

  /** Sends every debounced edit immediately; failures become task issues. */
  const flush = useCallback(async (): Promise<FlushOutcome[]> => {
    const entries = [...pending.current.entries()]
    pending.current.clear()
    for (const [, entry] of entries) window.clearTimeout(entry.timer)
    return Promise.all(
      entries.map(([taskId, entry]) =>
        sendPatch(taskId, entry.patch, entry.version, entry.before),
      ),
    )
  }, [sendPatch])

  useEffect(() => registerFlusher(flush), [flush])

  const addTask = useCallback(
    async (input: TeamTaskInput): Promise<boolean> => {
      try {
        const task = await createTeamTask(teamId, input)
        if (mounted.current && teamIdRef.current === teamId) {
          setTasks((current) => {
            const nextList = [...current, task]
            cacheTeamTasks(teamId, nextList)
            return nextList
          })
          setError(null)
        }
        return true
      } catch (err) {
        if (err instanceof ApiError && err.status === 0) {
          const tempId = `temp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
          const now = Date.now()
          const offlineTask: TeamTask = {
            id: tempId,
            taskId: tempId,
            text: input.text,
            done: false,
            priority: input.priority,
            dueDate: input.dueDate,
            dueTime: input.dueTime ?? null,
            progress: 0,
            notes: '',
            createdAt: now,
            updatedAt: now,
            version: 1,
            createdBy: input.assigneeId ?? '',
            assigneeId: input.assigneeId ?? '',
            assigneeIds: input.assigneeIds ?? (input.assigneeId ? [input.assigneeId] : []),
            tags: input.tags,
            category: input.category,
            repeatedTask: input.repeatedTask ?? 'None',
            subtasks: input.subtasks,
          }
          enqueueTeamCreate(teamId, tempId, input)
          if (mounted.current && teamIdRef.current === teamId) {
            setTasks((current) => {
              const nextList = [...current, offlineTask]
              cacheTeamTasks(teamId, nextList)
              return nextList
            })
            setError(null)
          }
          return true
        }
        if (mounted.current) setError(describe(err))
        return false
      }
    },
    [teamId],
  )

  const deleteTask = useCallback(
    async (taskId: string) => {
      const task = tasksRef.current.find((entry) => entry.id === taskId)
      if (!task) return

      const entry = pending.current.get(taskId)
      if (entry) {
        window.clearTimeout(entry.timer)
        pending.current.delete(taskId)
      }
      putIssue(taskId, null)
      putStatus(taskId, null)

      const snapshot = tasksRef.current
      const nextList = snapshot.filter((item) => item.id !== taskId)
      setTasks(nextList)
      cacheTeamTasks(teamId, nextList)
      try {
        await deleteTeamTask(teamId, taskId, task.version)
        if (mounted.current) setError(null)
      } catch (err) {
        if (err instanceof ApiError && err.status === 0) {
          enqueueTeamDelete(teamId, taskId, task.version)
          if (mounted.current) setError(null)
          return
        }
        if (err instanceof ApiError && err.status === 404) {
          // Task is already removed on the server; keep it removed locally.
          if (mounted.current) setError(null)
          return
        }
        if (mounted.current) {
          setTasks(snapshot)
          cacheTeamTasks(teamId, snapshot)
          setError(describe(err))
        }
      }
    },
    [putIssue, putStatus, teamId],
  )

  const dismissIssue = useCallback(
    (taskId: string) => {
      putIssue(taskId, null)
    },
    [putIssue],
  )

  return {
    tasks,
    loading,
    loadError,
    error,
    dismissError: () => setError(null),
    addTask,
    updateTask,
    deleteTask,
    refresh,
    reload,
    flush,
    issues,
    dismissIssue,
    statuses,
    lastSyncedAt,
  }
}
