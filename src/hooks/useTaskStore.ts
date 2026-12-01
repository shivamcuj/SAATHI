import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Task } from '../types'
import { ApiError, getTasks, parseRevision, parseTaskList, saveTasks } from '../lib/api'
import { registerFlusher, type FlushOutcome } from '../lib/flush'
import { rolloverRecurringTasks } from '../lib/tasks'
import { isPersonalDirty, setPersonalDirty } from '../lib/offlineQueue'
import { subscribeToNetworkStatus } from '../lib/capacitor'

export type SaveState = 'idle' | 'saving' | 'saved' | 'error'

/** Server state to choose between when a conditional save lost the race. */
export interface TaskConflict {
  tasks: Task[]
  revision: number
}

const DEBOUNCE_MS = 350

function describe(error: unknown): string {
  return error instanceof Error ? error.message : 'Unexpected error'
}

function conflictFrom(error: unknown): TaskConflict | null {
  if (!(error instanceof ApiError)) return null
  const data = error.data
  if (!data || typeof data !== 'object') return null
  const record = data as Record<string, unknown>
  return { tasks: parseTaskList(record.tasks), revision: parseRevision(record.revision) }
}

/**
 * Loads the signed-in user's tasks from the server and writes changes back on
 * a short debounce, so dragging the progress slider does not send a request per
 * pixel. Saves are conditional on a revision; a mismatch surfaces a conflict
 * instead of silently overwriting another tab.
 */
export function useTaskStore() {
  const [tasks, setTasks] = useState<Task[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const [saveError, setSaveError] = useState<string | null>(null)
  const [conflict, setConflict] = useState<TaskConflict | null>(null)

  const lastSaved = useRef<string | null>(null)
  const revision = useRef(0)
  const generation = useRef(0)
  const timer = useRef<number | null>(null)
  const latestTasks = useRef<Task[]>(tasks)
  const saving = useRef(false)
  const saveChain = useRef<Promise<FlushOutcome>>(Promise.resolve({ ok: true }))
  const channel = useRef<BroadcastChannel | null>(null)
  /** Conflict the user already chose to keep their changes over. */
  const dismissedRevision = useRef<number | null>(null)

  useLayoutEffect(() => {
    latestTasks.current = tasks
  }, [tasks])

  const publishRevision = useCallback((value: number) => {
    channel.current?.postMessage({ type: 'revision', revision: value })
  }, [])

  const load = useCallback(async () => {
    const token = ++generation.current
    if (timer.current !== null) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
    setLoading(true)
    setLoadError(null)
    setConflict(null)
    dismissedRevision.current = null
    try {
      const stored = await getTasks()
      if (token !== generation.current) return
      revision.current = stored.revision
      const serialized = JSON.stringify(stored.tasks)
      lastSaved.current = serialized

      let sourceTasks = stored.tasks
      if (isPersonalDirty()) {
        try {
          const cached = localStorage.getItem('saathi.offline.tasks')
          if (cached) {
            const parsedOffline = parseTaskList(JSON.parse(cached))
            if (parsedOffline.length > 0) {
              sourceTasks = parsedOffline
            }
          }
        } catch {}
      }

      const rolled = rolloverRecurringTasks(sourceTasks, new Date())
      const nextTasks = rolled.changed ? rolled.tasks : sourceTasks
      latestTasks.current = nextTasks
      setTasks(nextTasks)
      try {
        localStorage.setItem('saathi.offline.tasks', JSON.stringify(nextTasks))
      } catch {}
      setSaveState('idle')
      setSaveError(null)
    } catch (error) {
      if (token !== generation.current) return
      // Offline fallback: load cached tasks if network is unreachable
      if (error instanceof ApiError && error.status === 0) {
        try {
          const cached = localStorage.getItem('saathi.offline.tasks')
          if (cached) {
            const parsed = parseTaskList(JSON.parse(cached))
            if (parsed.length > 0) {
              const rolled = rolloverRecurringTasks(parsed, new Date())
              const nextTasks = rolled.changed ? rolled.tasks : parsed
              latestTasks.current = nextTasks
              setTasks(nextTasks)
              setSaveState('idle')
              setSaveError(null)
              return
            }
          }
        } catch {}
      }
      setLoadError(describe(error))
    } finally {
      if (token === generation.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  /** Serialized so two debounced saves can never race on the same revision. */
  const persist = useCallback(
    (snapshot: Task[]): Promise<FlushOutcome> => {
      const token = generation.current
      const run = async (): Promise<FlushOutcome> => {
        if (token !== generation.current) return { ok: true }
        if (JSON.stringify(snapshot) === lastSaved.current) {
          setSaveState('saved')
          setSaveError(null)
          return { ok: true }
        }

        saving.current = true
        setSaveState('saving')
        try {
          localStorage.setItem('saathi.offline.tasks', JSON.stringify(snapshot))
        } catch {}
        try {
          const next = await saveTasks(snapshot, revision.current)
          if (token !== generation.current) return { ok: true }
          revision.current = next
          lastSaved.current = JSON.stringify(snapshot)
          setPersonalDirty(false)
          dismissedRevision.current = null
          setSaveState('saved')
          setSaveError(null)
          publishRevision(next)
          return { ok: true }
        } catch (error) {
          if (token !== generation.current) return { ok: true }
          if (error instanceof ApiError && error.status === 0) {
            setPersonalDirty(true)
          }
          if (error instanceof ApiError && error.status === 409) {
            const remote = conflictFrom(error)
            if (remote) revision.current = remote.revision
            setPersonalDirty(false)
            dismissedRevision.current = null
            setConflict(remote)
          } else {
            setConflict(null)
          }
          setSaveState('error')
          setSaveError(
            error instanceof ApiError && error.status === 0
              ? 'Offline — changes cached locally and will sync automatically when connected.'
              : describe(error),
          )
          return { ok: false, error }
        } finally {
          saving.current = false
        }
      }

      const next = saveChain.current.then(run, run)
      saveChain.current = next.catch(() => ({ ok: true }))
      return next
    },
    [publishRevision],
  )

  useEffect(() => {
    if (loading || loadError) return

    const snapshot = tasks
    if (JSON.stringify(snapshot) === lastSaved.current) return

    setSaveState('saving')
    timer.current = window.setTimeout(() => {
      timer.current = null
      void persist(snapshot)
    }, DEBOUNCE_MS)

    return () => {
      if (timer.current !== null) {
        window.clearTimeout(timer.current)
        timer.current = null
      }
    }
  }, [tasks, loading, loadError, persist])

  /** Writes any pending changes immediately, e.g. right before signing out. */
  const flushSave = useCallback(async (): Promise<FlushOutcome> => {
    if (loading || loadError) return { ok: true }
    if (timer.current !== null) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
    const snapshot = latestTasks.current
    if (JSON.stringify(snapshot) === lastSaved.current) {
      setSaveState('saved')
      setSaveError(null)
      return { ok: true }
    }
    return persist(snapshot)
  }, [loading, loadError, persist])

  const retrySave = useCallback(() => flushSave(), [flushSave])

  // Auto-replay offline edits as soon as connectivity returns.
  useEffect(() => {
    return subscribeToNetworkStatus((connected) => {
      if (connected && isPersonalDirty() && !loading && !loadError) {
        void flushSave()
      }
    })
  }, [flushSave, loading, loadError])

  // Switching boards or signing out waits for this before unmounting.
  useEffect(() => registerFlusher(flushSave), [flushSave])

  /** Background GET: adopt quietly when clean, surface a choice when dirty. */
  const refreshFromServer = useCallback(async () => {
    if (saving.current) return
    const token = generation.current
    try {
      const remote = await getTasks()
      if (token !== generation.current) return

      const local = latestTasks.current
      revision.current = remote.revision
      if (JSON.stringify(local) === lastSaved.current) {
        const serialized = JSON.stringify(remote.tasks)
        lastSaved.current = serialized
        latestTasks.current = remote.tasks
        setTasks(remote.tasks)
        setConflict(null)
        dismissedRevision.current = null
        setSaveState('saved')
        setSaveError(null)
      } else {
        // Do not let a queued debounce overwrite the version we just saw.
        generation.current += 1
        if (timer.current !== null) {
          window.clearTimeout(timer.current)
          timer.current = null
        }
        if (dismissedRevision.current !== remote.revision) {
          setConflict({ tasks: remote.tasks, revision: remote.revision })
        }
      }
    } catch {
      // A failed background refresh leaves the last known state in place.
    }
  }, [])

  useEffect(() => {
    if (loading) return
    function maybeRefresh() {
      if (document.visibilityState === 'visible') void refreshFromServer()
    }
    document.addEventListener('visibilitychange', maybeRefresh)
    window.addEventListener('focus', maybeRefresh)
    return () => {
      document.removeEventListener('visibilitychange', maybeRefresh)
      window.removeEventListener('focus', maybeRefresh)
    }
  }, [loading, refreshFromServer])

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return
    const bc = new BroadcastChannel('saathi.tasks')
    channel.current = bc
    bc.onmessage = (event: MessageEvent<unknown>) => {
      const message = event.data
      if (
        message &&
        typeof message === 'object' &&
        'type' in message &&
        (message as { type?: unknown }).type === 'revision' &&
        'revision' in message &&
        typeof (message as { revision?: unknown }).revision === 'number'
      ) {
        void refreshFromServer()
      }
    }
    return () => {
      bc.close()
      if (channel.current === bc) channel.current = null
    }
  }, [refreshFromServer])

  const acceptRemote = useCallback(() => {
    if (!conflict) return
    generation.current += 1
    revision.current = conflict.revision
    const serialized = JSON.stringify(conflict.tasks)
    lastSaved.current = serialized
    latestTasks.current = conflict.tasks
    setTasks(conflict.tasks)
    setConflict(null)
    dismissedRevision.current = null
    setSaveState('idle')
    setSaveError(null)
  }, [conflict])

  const dismissConflict = useCallback(() => {
    // Keep the local edits visible, but never retry them on a timer or raise
    // the same conflict again on the next focus refresh.
    dismissedRevision.current = conflict?.revision ?? null
    setConflict(null)
  }, [conflict])

  return {
    tasks,
    setTasks,
    loading,
    loadError,
    reload: load,
    saveState,
    saveError,
    conflict,
    dismissConflict,
    acceptRemote,
    retrySave,
    flushSave,
  }
}
