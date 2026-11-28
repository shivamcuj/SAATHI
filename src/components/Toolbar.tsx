import type { Filter, SortBy } from '../types'
import { ArrowUpDownIcon, SearchIcon, XIcon } from './icons'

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
    <div className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row sm:items-center sm:px-5">
      {/* Segmented Filter Pills */}
      <div
        role="group"
        aria-label="Filter tasks"
        className="flex flex-none flex-wrap gap-1 rounded-[14px] bg-sunken p-1 shadow-2xs"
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
                'seg flex items-center gap-1.5 ' +
                (selected
                  ? alert
                    ? 'bg-bad text-white shadow-xs'
                    : 'seg-active font-semibold shadow-xs'
                  : alert
                    ? 'text-bad hover:bg-bad-soft'
                    : '')
              }
            >
              <span>{FILTER_LABELS[value]}</span>
              <span
                className={
                  'rounded-full px-1.5 py-0.2 text-[10px] font-bold tabular-nums ' +
                  (selected && alert
                    ? 'bg-white/20 text-white'
                    : selected
                      ? 'bg-accent-soft text-accent-ink'
                      : alert
                        ? 'bg-bad/15 text-bad'
                        : 'bg-surface text-faint')
                }
              >
                {counts[value]}
              </span>
            </button>
          )
        })}
      </div>

      {/* Search and Sort Toolbar */}
      <div className="flex flex-1 items-center gap-2 sm:justify-end">
        {/* Search Input */}
        <div className="relative min-w-0 flex-1 sm:max-w-56">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint"
          >
            <SearchIcon size={14} />
          </span>
          <input
            type="search"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Search tasks & notes…"
            aria-label="Search tasks"
            className="field py-1.5 pl-8 pr-7 text-xs shadow-2xs"
          />
          {query && (
            <button
              type="button"
              onClick={() => onQueryChange('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-faint hover:text-ink"
            >
              <XIcon size={12} />
            </button>
          )}
        </div>

        {/* Sort Dropdown */}
        <div className="relative flex-none">
          <select
            value={sortBy}
            onChange={(event) => onSortChange(event.target.value as SortBy)}
            aria-label="Sort tasks"
            className="field w-auto cursor-pointer py-1.5 pl-3 pr-8 text-xs font-medium shadow-2xs"
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-faint"
          >
            <ArrowUpDownIcon size={12} />
          </span>
        </div>
      </div>
    </div>
  )
}
