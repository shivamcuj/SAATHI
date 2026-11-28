import { CheckCircleIcon } from './icons'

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
    <div className="border-t border-line bg-sunken/40 px-4 py-3 sm:px-5">
      {/* Progress Bar */}
      <div
        className="mb-3 h-2 overflow-hidden rounded-full bg-line"
        role="progressbar"
        aria-label="Completion"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={`${done} of ${total} tasks complete`}
      >
        <div
          className="h-full rounded-full bg-gradient-to-r from-accent via-accent-2 to-emerald-500 transition-all duration-300"
          style={{ width: `${percent}%` }}
        />
      </div>

      <div className="flex items-center justify-between gap-3 text-xs text-soft">
        <span aria-live="polite" className="flex items-center gap-1.5 font-medium">
          {percent === 100 ? (
            <span className="flex items-center gap-1 text-good font-semibold">
              <CheckCircleIcon size={14} />
              All caught up!
            </span>
          ) : (
            <>
              <strong className="font-semibold tabular-nums text-ink">{remaining}</strong>{' '}
              {remaining === 1 ? 'task' : 'tasks'} remaining
            </>
          )}
          <span className="text-line-strong">·</span>
          <span className="tabular-nums font-semibold text-accent">{percent}%</span> done
          <span className="text-line-strong">·</span>
          <span className="tabular-nums text-faint">({done}/{total})</span>
        </span>

        {done > 0 && onClearCompleted && (
          <button
            type="button"
            onClick={onClearCompleted}
            className="rounded-lg px-2 py-0.5 font-medium text-faint transition-colors hover:bg-bad-soft hover:text-bad focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bad/30"
          >
            Clear completed
          </button>
        )}
      </div>
    </div>
  )
}
