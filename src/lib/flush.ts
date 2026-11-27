/** Result of one pending flush; failures are always reported, never dropped. */
export interface FlushOutcome {
  ok: boolean
  error?: unknown
}

export type Flusher = () => Promise<unknown>

function outcomesFrom(value: unknown): FlushOutcome[] {
  if (Array.isArray(value)) return value.flatMap(outcomesFrom)
  if (value && typeof value === 'object' && 'ok' in value) {
    const outcome = value as { ok?: unknown; error?: unknown }
    return [{ ok: outcome.ok !== false, error: outcome.ok === false ? outcome.error : undefined }]
  }
  return [{ ok: true }]
}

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

export async function flushAll(): Promise<FlushOutcome[]> {
  const results = await Promise.allSettled([...flushers].map((flusher) => flusher()))
  return results.flatMap((result) =>
    result.status === 'rejected'
      ? [{ ok: false, error: result.reason }]
      : outcomesFrom(result.value),
  )
}
