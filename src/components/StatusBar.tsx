interface StatusBarProps {
  total: number
  done: number
  onClearCompleted?: () => void
}

export function StatusBar({ total, done, onClearCompleted }: StatusBarProps) {
  if (total === 0) return null

  const remaining = total - done

  return (
    <div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
      <span aria-live="polite">
        <strong className="font-semibold text-slate-700 tabular-nums dark:text-slate-200">
          {remaining}
        </strong>{' '}
        {remaining === 1 ? 'task' : 'tasks'} left
        <span className="mx-1.5 opacity-40">·</span>
        <span className="tabular-nums">{done} done</span>
      </span>

      {done > 0 && onClearCompleted && (
        <button
          type="button"
          onClick={onClearCompleted}
          className="rounded-lg px-1 py-0.5 underline-offset-2 transition hover:text-red-600 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:hover:text-red-400"
        >
          Clear completed
        </button>
      )}
    </div>
  )
}
