import type { Filter, SortBy } from '../types'

interface ToolbarProps {
  filter: Filter
  onFilterChange: (filter: Filter) => void
  query: string
  onQueryChange: (query: string) => void
  sortBy: SortBy
  onSortChange: (sortBy: SortBy) => void
  counts: Record<Filter, number>
}

const FILTERS: Filter[] = ['all', 'pending', 'overdue', 'completed']

const SORT_OPTIONS: { value: SortBy; label: string }[] = [
  { value: 'created', label: 'Newest first' },
  { value: 'dueDate', label: 'Due date' },
  { value: 'priority', label: 'Priority' },
]

const FILTER_LABELS: Record<Filter, string> = {
  all: 'All',
  pending: 'Pending',
  overdue: 'Overdue',
  completed: 'Completed',
}

export function Toolbar({
  filter,
  onFilterChange,
  query,
  onQueryChange,
  sortBy,
  onSortChange,
  counts,
}: ToolbarProps) {
  return (
    <div className="flex flex-col gap-2 border-b border-slate-200 p-4 dark:border-slate-800 sm:flex-row sm:items-center">
      <div
        role="tablist"
        aria-label="Filter tasks"
        className="flex flex-none flex-wrap gap-0.5 rounded-xl bg-slate-100 p-1 dark:bg-slate-800/70"
      >
        {FILTERS.map((value) => {
          const selected = filter === value
          const alert = value === 'overdue' && counts.overdue > 0
          return (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => onFilterChange(value)}
              className={
                'rounded-lg px-3 py-1.5 text-xs font-medium transition ' +
                (selected
                  ? alert
                    ? 'bg-red-600 text-white shadow-sm'
                    : 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                  : alert
                    ? 'text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200')
              }
            >
              {FILTER_LABELS[value]}
              <span
                className={
                  'ml-1.5 tabular-nums ' + (selected && alert ? 'text-white/80' : 'opacity-60')
                }
              >
                {counts[value]}
              </span>
            </button>
          )
        })}
      </div>

      <div className="flex flex-1 items-center gap-2 sm:justify-end">
        <input
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder="Search tasks…"
          aria-label="Search tasks"
          className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 transition placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-400 sm:max-w-48"
        />

        <select
          value={sortBy}
          onChange={(event) => onSortChange(event.target.value as SortBy)}
          aria-label="Sort tasks"
          className="flex-none cursor-pointer rounded-xl border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs text-slate-700 transition focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200"
        >
          {SORT_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  )
}
