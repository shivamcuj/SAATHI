import { useCallback, useEffect, useRef, useState } from 'react'
import type { AssignedTask, TeamTaskPatch } from '../lib/api'
import { getAssignedTasks, updateTeamTask } from '../lib/api'

const POLL_MS = 10_000

function describe(error: unknown): string {
  return error instanceof Error ? error.message : 'Unexpected error'
}

/**
 * Team tasks assigned to the signed-in user, across every team they belong to.
 * This is a read-only mirror of the shared boards: edits go straight to the
 * owning team task so the normal team permissions and versions still apply.
 */
export function useAssignedTasks() {
  const [tasks, setTasks] = useState<AssignedTask[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const mounted = useRef(true)
  const inFlight = useRef(0)

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const list = await getAssignedTasks()
      if (!mounted.current) return
      setTasks(list)
      setError(null)
    } catch (err) {
      if (mounted.current && !silent) setError(describe(err))
    } finally {
      if (mounted.current && !silent) setLoading(false)
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    void load(false)

    function maybeRefresh() {
      if (document.visibilityState === 'visible' && inFlight.current === 0) void load(true)
    }

    const interval = window.setInterval(maybeRefresh, POLL_MS)
    document.addEventListener('visibilitychange', maybeRefresh)
    window.addEventListener('focus', maybeRefresh)

    return () => {
      mounted.current = false
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', maybeRefresh)
      window.removeEventListener('focus', maybeRefresh)
    }
  }, [load])

  const update = useCallback(async (task: AssignedTask, patch: TeamTaskPatch) => {
    inFlight.current += 1
    try {
      const saved = await updateTeamTask(task.teamId, task.id, patch, task.version)
      if (mounted.current) {
        setTasks((current) =>
          current.map((item) =>
            item.teamId === task.teamId && item.id === saved.id
              ? { ...saved, teamId: task.teamId, teamName: task.teamName }
              : item,
          ),
        )
        setError(null)
      }
    } catch (err) {
      if (mounted.current) setError(describe(err))
      throw err
    } finally {
      inFlight.current -= 1
    }
  }, [])

  return {
    tasks,
    loading,
    error,
    reload: () => load(false),
    update,
  }
}
