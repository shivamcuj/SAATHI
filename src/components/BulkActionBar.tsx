import type { Priority } from '../types'
import { PRIORITIES, PRIORITY_META } from '../lib/priority'
import { CheckIcon, TrashIcon, XIcon } from './icons'

interface BulkActionBarProps {
  visibleCount: number
  selectedCount: number
  onSelectAll: () => void
  onClearSelection: () => void
  onBulkComplete: () => void
  onBulkPriority: (priority: Priority) => void
  onBulkDelete: () => void
}

export function BulkActionBar({
  visibleCount,
  selectedCount,
  onSelectAll,
  onClearSelection,
  onBulkComplete,
  onBulkPriority,
  onBulkDelete,
}: BulkActionBarProps) {
  const allSelected = visibleCount > 0 && selectedCount === visibleCount

  return (
    <div
      role="region"
      aria-label="Bulk task actions"
      className="flex flex-wrap items-center justify-between gap-2 border-b border-accent/25 bg-accent-soft/45 px-4 py-2.5 text-xs sm:px-5"
    >
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={allSelected ? onClearSelection : onSelectAll}
          className="btn btn-quiet px-2.5 py-1 text-xs font-semibold"
        >
          {allSelected ? 'Deselect all' : `Select all (${visibleCount})`}
        </button>
        <span className="font-semibold text-accent-ink tabular-nums">
          {selectedCount} selected
        </span>
      </div>

      {selectedCount > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onBulkComplete}
            className="btn btn-primary px-3 py-1 text-xs"
          >
            <CheckIcon size={12} />
            <span>Mark done</span>
          </button>

          <select
            defaultValue=""
            onChange={(event) => {
              const val = event.target.value as Priority | ''
              if (val) {
                onBulkPriority(val)
                event.target.value = ''
              }
            }}
            aria-label="Set priority for selected tasks"
            className="field w-auto cursor-pointer py-1 text-xs font-semibold"
          >
            <option value="" disabled>
              Set priority…
            </option>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {PRIORITY_META[p].label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onBulkDelete}
            className="btn border border-bad/30 bg-bad-soft px-3 py-1 text-xs font-semibold text-bad hover:bg-bad hover:text-white"
          >
            <TrashIcon size={12} />
            <span>Delete ({selectedCount})</span>
          </button>

          <button
            type="button"
            onClick={onClearSelection}
            aria-label="Clear selection"
            className="icon-btn h-7 w-7 rounded-lg"
          >
            <XIcon size={13} />
          </button>
        </div>
      )}
    </div>
  )
}
