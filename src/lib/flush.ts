type Flusher = () => Promise<unknown>

/**
 * Tracks pending autosaves from whichever board is mounted, so signing out or
 * switching boards can wait for them instead of dropping the last edit.
 */
const flushers = new Set<Flusher>()

export function registerFlusher(flusher: Flusher): () => void {
  flushers.add(flusher)
  return () => {
    flushers.delete(flusher)
  }
}

export async function flushAll(): Promise<void> {
  await Promise.allSettled([...flushers].map((flusher) => flusher()))
}
