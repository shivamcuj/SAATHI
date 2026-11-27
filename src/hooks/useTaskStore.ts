import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Task } from '../types'
import { getTasks, saveTasks, saveTasksOnUnload } from '../lib/api'
import { registerFlusher } from '../lib/flush'

export type SaveState = 'idle' | 'saving' | 'saved' | 'error'

const DEBOUNCE_MS = 350

function describe(error: unknown): string {
  return error instanceof Error ? error.message : 'Unexpected error'
}

/**
 * Loads the signed-in user's tasks from the server and writes changes back on
 * a short debounce, so dragging the progress slider does not send a request per
 * pixel. The last successfully saved JSON is remembered to avoid redundant PUTs.
 */
export function useTaskStore() {
  const [tasks, setTasks] = useState<Task[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const [saveError, setSaveError] = useState<string | null>(null)

  const lastSaved = useRef<string | null>(null)
  const requestCounter = useRef(0)
  const timer = useRef<number | null>(null)
  const latestTasks = useRef<Task[]>(tasks)

  useLayoutEffect(() => {
    latestTasks.current = tasks
  }, [tasks])

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const stored = await getTasks()
      lastSaved.current = JSON.stringify(stored)
      latestTasks.current = stored
      setTasks(stored)
      setSaveState('idle')
      setSaveError(null)
    } catch (error) {
      setLoadError(describe(error))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const persist = useCallback(async (snapshot: Task[]) => {
    const serialized = JSON.stringify(snapshot)
    const requestId = ++requestCounter.current
    setSaveState('saving')
    try {
      await saveTasks(snapshot)
      if (requestId !== requestCounter.current) return
      lastSaved.current = serialized
      setSaveState('saved')
      setSaveError(null)
    } catch (error) {
      if (requestId !== requestCounter.current) return
      setSaveState('error')
      setSaveError(describe(error))
    }
  }, [])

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
  const flushSave = useCallback(async () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
    const snapshot = latestTasks.current
    if (JSON.stringify(snapshot) === lastSaved.current) return
    await persist(snapshot)
  }, [persist])

  // Switching boards or signing out waits for this before unmounting.
  useEffect(() => registerFlusher(flushSave), [flushSave])

  // A closing tab cannot wait for the debounce; send the last state with
  // `keepalive` so the browser still delivers it during unload.
  useEffect(() => {
    function handlePageHide() {
      const snapshot = latestTasks.current
      if (JSON.stringify(snapshot) === lastSaved.current) return
      saveTasksOnUnload(snapshot)
    }
    window.addEventListener('pagehide', handlePageHide)
    return () => window.removeEventListener('pagehide', handlePageHide)
  }, [])

  return {
    tasks,
    setTasks,
    loading,
    loadError,
    reload: load,
    saveState,
    saveError,
    retrySave: flushSave,
    flushSave,
  }
}
