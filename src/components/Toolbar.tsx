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
    <div className="flex flex-col gap-3 border-b border-line p-4 sm:px-5 sm:flex-row sm:items-center">
      <div
        role="group"
        aria-label="Filter tasks"
        className="flex flex-none flex-wrap gap-1 rounded-[14px] bg-sunken p-1"
      >
        {FILTERS.map((value) => {
          const selected = filter === value
          const alert = value === 'overdue' && counts.overdue > 0
          return (
            <button
              key={value}
              type="button"
              aria-pressed={selected}
              aria-label={`Filter: ${FILTER_LABELS[value]}, ${counts[value]} ${counts[value] === 1 ? 'task' : 'tasks'}`}
              onClick={() => onFilterChange(value)}
              className={
                'seg ' +
                (selected
                  ? alert
                    ? 'bg-bad text-white shadow-sm'
                    : 'seg-active'
                  : alert
                    ? 'text-bad hover:bg-bad-soft'
                    : '')
              }
            >
              {FILTER_LABELS[value]}
              <span
                className={
                  'ml-1.5 text-xs font-semibold tabular-nums ' +
                  (selected && alert ? 'text-white/75' : 'text-faint')
                }
              >
                {counts[value]}
              </span>
            </button>
          )
        })}
      </div>

      <div className="flex flex-1 items-center gap-2 sm:justify-end">
        <div className="relative min-w-0 flex-1 sm:max-w-52">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-faint-decor"
          >
            ⌕
          </span>
          <input
            type="search"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Search tasks and notes…"
            aria-label="Search tasks"
            className="field py-1.5 pl-8 text-xs"
          />
        </div>

        <select
          value={sortBy}
          onChange={(event) => onSortChange(event.target.value as SortBy)}
          aria-label="Sort tasks"
          className="field w-auto flex-none cursor-pointer py-1.5 text-xs font-medium"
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
