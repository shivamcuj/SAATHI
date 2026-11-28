import { useId } from 'react'
import { CalendarIcon, ClockIcon, XIcon } from './icons'

interface DeadlineFieldsProps {
  dueDate: string
  dueTime: string
  onChange: (dueDate: string, dueTime: string) => void
}

/** Shared, touch-friendly date/time inputs used when creating or editing a deadline. */
export function DeadlineFields({ dueDate, dueTime, onChange }: DeadlineFieldsProps) {
  const dateId = useId()
  const timeId = useId()

  function setQuickDate(daysAhead: number) {
    const target = new Date()
    target.setDate(target.getDate() + daysAhead)
    const yyyy = target.getFullYear()
    const mm = String(target.getMonth() + 1).padStart(2, '0')
    const dd = String(target.getDate()).padStart(2, '0')
    onChange(`${yyyy}-${mm}-${dd}`, dueTime)
  }

  return (
    <div className="flex flex-wrap items-end gap-3">
      {/* Date Field */}
      <div className="min-w-0">
        <label htmlFor={dateId} className="eyebrow flex items-center gap-1.5 text-[10px]">
          <CalendarIcon size={12} className="text-soft" />
          <span>Due date</span>
        </label>
        <div className="relative mt-1">
          <input
            id={dateId}
            type="date"
            value={dueDate}
            onChange={(event) => {
              const value = event.target.value
              onChange(value, value ? dueTime : '')
            }}
            aria-label="Deadline date (optional)"
            className="field w-[9.75rem] cursor-pointer py-1.5 pl-3 pr-2 text-xs dark:[color-scheme:dark]"
          />
        </div>
      </div>

      {/* Time Field */}
      <div>
        <label htmlFor={timeId} className="eyebrow flex items-center gap-1.5 text-[10px]">
          <ClockIcon size={12} className="text-soft" />
          <span>Time</span>
          <span className="font-normal normal-case tracking-normal text-faint">(opt)</span>
        </label>
        <div className="relative mt-1">
          <input
            id={timeId}
            type="time"
            value={dueTime}
            disabled={!dueDate}
            onChange={(event) => onChange(dueDate, event.target.value)}
            aria-label="Deadline time (optional)"
            title={dueDate ? 'Optional time' : 'Choose a deadline date first'}
            className="field w-[6.5rem] cursor-pointer py-1.5 px-2.5 text-xs disabled:cursor-not-allowed disabled:opacity-40 dark:[color-scheme:dark]"
          />
        </div>
      </div>

      {/* Quick Presets */}
      <div className="flex items-center gap-1 pb-0.5">
        <button
          type="button"
          onClick={() => setQuickDate(0)}
          className="rounded-lg border border-line bg-sunken px-2 py-1 text-[11px] font-medium text-soft transition-colors hover:bg-hover hover:text-ink"
        >
          Today
        </button>
        <button
          type="button"
          onClick={() => setQuickDate(1)}
          className="rounded-lg border border-line bg-sunken px-2 py-1 text-[11px] font-medium text-soft transition-colors hover:bg-hover hover:text-ink"
        >
          Tomorrow
        </button>
      </div>

      {/* Clear Button */}
      {(dueDate || dueTime) && (
        <button
          type="button"
          onClick={() => onChange('', '')}
          className="flex items-center gap-1 pb-1 text-[11px] font-medium text-bad transition-colors hover:underline"
          title="Clear deadline"
        >
          <XIcon size={12} />
          <span>Clear</span>
        </button>
      )}
    </div>
  )
}
