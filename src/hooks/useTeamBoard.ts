import { useCallback, useEffect, useRef, useState } from 'react'
import type { TeamTask } from '../types'
import {
  createTeamTask,
  deleteTeamTask,
  getTeamTasks,
  updateTeamTask,
  type TeamTaskInput,
  type TeamTaskPatch,
} from '../lib/api'
import { registerFlusher } from '../lib/flush'

const SAVE_DEBOUNCE_MS = 400
const POLL_MS = 10000

function describe(error: unknown): string {
  return error instanceof Error ? error.message : 'Unexpected error'
}

interface PendingPatch {
  patch: TeamTaskPatch
  timer: number
}

function applyLocalPatch(task: TeamTask, patch: TeamTaskPatch): TeamTask {
  const next: TeamTask = { ...task, ...patch }
  if (patch.progress !== undefined) {
    next.progress = patch.progress
    next.done = patch.progress === 100
  }
  return next
}

/**
 * A shared team board. Each edit is saved as its own PATCH (so two people
 * working on different tasks never overwrite each other), debounced per task,
 * and the board polls while visible to pick up teammates' changes.
 */
export function useTeamBoard(teamId: string) {
  const [tasks, setTasks] = useState<TeamTask[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const pending = useRef(new Map<string, PendingPatch>())
  const inFlight = useRef(0)
  const mounted = useRef(true)
  const teamIdRef = useRef(teamId)
  const tasksRef = useRef<TeamTask[]>(tasks)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(() => {
    tasksRef.current = tasks
  }, [tasks])

  const refresh = useCallback(
    async (silent: boolean) => {
      if (pending.current.size > 0 || inFlight.current > 0) return
      const currentTeam = teamId
      if (!silent) setLoading(true)
      try {
        const list = await getTeamTasks(currentTeam)
        if (!mounted.current || teamIdRef.current !== currentTeam) return
        setTasks(list)
        setLoadError(null)
      } catch (err) {
        if (mounted.current && teamIdRef.current === currentTeam && !silent) {
          setLoadError(describe(err))
        }
      } finally {
        if (mounted.current && teamIdRef.current === currentTeam && !silent) {
          setLoading(false)
        }
      }
    },
    [teamId],
  )

  // Load on mount / team switch, and push any unsaved edits to the team we left.
  useEffect(() => {
    teamIdRef.current = teamId
    setTasks([])
    setLoadError(null)
    setError(null)
    setLoading(true)
    void refresh(false)

    return () => {
      const entries = [...pending.current.entries()]
      pending.current.clear()
      for (const [taskId, entry] of entries) {
        window.clearTimeout(entry.timer)
        void updateTeamTask(teamId, taskId, entry.patch).catch(() => {})
      }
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
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', maybeRefresh)
      window.removeEventListener('focus', maybeRefresh)
    }
  }, [loading, refresh])

  const sendPatch = useCallback(
    (taskId: string, patch: TeamTaskPatch) => {
      inFlight.current += 1
      updateTeamTask(teamId, taskId, patch)
        .then((saved) => {
          if (!mounted.current || teamIdRef.current !== teamId) return
          setTasks((current) =>
            current.map((task) =>
              task.id === saved.id && !pending.current.has(saved.id) ? saved : task,
            ),
          )
          setError(null)
        })
        .catch((err) => {
          if (mounted.current) setError(describe(err))
        })
        .finally(() => {
          inFlight.current -= 1
        })
    },
    [teamId],
  )

  const updateTask = useCallback(
    (taskId: string, patch: TeamTaskPatch) => {
      setTasks((current) =>
        current.map((task) => (task.id === taskId ? applyLocalPatch(task, patch) : task)),
      )
      setError(null)

      const existing = pending.current.get(taskId)
      if (existing) window.clearTimeout(existing.timer)
      const merged: TeamTaskPatch = { ...(existing?.patch ?? {}), ...patch }

      const timer = window.setTimeout(() => {
        pending.current.delete(taskId)
        sendPatch(taskId, merged)
      }, SAVE_DEBOUNCE_MS)

      pending.current.set(taskId, { patch: merged, timer })
    },
    [sendPatch],
  )

  /** Sends every debounced edit immediately (used before signing out/switching). */
  const flush = useCallback(async () => {
    const entries = [...pending.current.entries()]
    pending.current.clear()
    for (const [, entry] of entries) window.clearTimeout(entry.timer)
    await Promise.allSettled(
      entries.map(([taskId, entry]) => updateTeamTask(teamId, taskId, entry.patch)),
    )
  }, [teamId])

  useEffect(() => registerFlusher(flush), [flush])

  const addTask = useCallback(
    async (input: TeamTaskInput) => {
      try {
        const task = await createTeamTask(teamId, input)
        if (mounted.current && teamIdRef.current === teamId) {
          setTasks((current) => [...current, task])
          setError(null)
        }
        return task
      } catch (err) {
        if (mounted.current) setError(describe(err))
        return null
      }
    },
    [teamId],
  )

  const deleteTask = useCallback(
    async (taskId: string) => {
      const entry = pending.current.get(taskId)
      if (entry) {
        window.clearTimeout(entry.timer)
        pending.current.delete(taskId)
      }

      const snapshot = tasksRef.current
      setTasks((current) => current.filter((task) => task.id !== taskId))
      try {
        await deleteTeamTask(teamId, taskId)
        if (mounted.current) setError(null)
      } catch (err) {
        if (mounted.current) {
          setTasks(snapshot)
          setError(describe(err))
        }
      }
    },
    [teamId],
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
    reload: () => refresh(false),
  }
}
