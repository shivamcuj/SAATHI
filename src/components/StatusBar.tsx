interface StatusBarProps {
  total: number
  done: number
  onClearCompleted?: () => void
}

export function StatusBar({ total, done, onClearCompleted }: StatusBarProps) {
  if (total === 0) return null

  const remaining = total - done
  const percent = Math.round((done / total) * 100)

  return (
    <div className="border-t border-line bg-sunken/50 px-4 py-3 sm:px-5">
      <div
        className="mb-2.5 h-1.5 overflow-hidden rounded-full bg-line"
        role="progressbar"
        aria-label="Completion"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={`${done} of ${total} tasks complete`}
      >
        <div
          className="h-full rounded-full bg-gradient-to-r from-accent to-accent-2 transition-[width] duration-300"
          style={{ width: `${percent}%` }}
        />
      </div>

      <div className="flex items-center justify-between gap-3 text-xs text-soft">
        <span aria-live="polite">
          <strong className="font-semibold tabular-nums text-ink">{remaining}</strong>{' '}
          {remaining === 1 ? 'task' : 'tasks'} left
          <span className="mx-1.5 text-line-strong">·</span>
          <span className="tabular-nums">{done} done</span>
        </span>

        {done > 0 && onClearCompleted && (
          <button
            type="button"
            onClick={onClearCompleted}
            className="rounded-lg px-1 py-0.5 font-medium text-soft underline-offset-2 transition hover:text-bad hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
          >
            Clear completed
          </button>
        )}
      </div>
    </div>
  )
}
