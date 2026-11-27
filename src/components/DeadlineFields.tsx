import { useId } from 'react'

interface DeadlineFieldsProps {
  dueDate: string
  dueTime: string
  onChange: (dueDate: string, dueTime: string) => void
}

/** Shared, touch-friendly date/time inputs used when creating or editing a deadline. */
export function DeadlineFields({ dueDate, dueTime, onChange }: DeadlineFieldsProps) {
  const dateId = useId()
  const timeId = useId()

  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="min-w-0">
        <label htmlFor={dateId} className="eyebrow">
          Date
        </label>
        <input
          id={dateId}
          type="date"
          value={dueDate}
          onChange={(event) => {
            const value = event.target.value
            // A time is meaningless once the date is cleared.
            onChange(value, value ? dueTime : '')
          }}
          aria-label="Deadline date (optional)"
          className="field mt-1 w-[9.5rem] cursor-pointer px-2 py-1.5 dark:[color-scheme:dark]"
        />
      </div>

      <div>
        <label htmlFor={timeId} className="eyebrow">
          Time <span className="font-normal normal-case tracking-normal text-faint">(optional)</span>
        </label>
        <input
          id={timeId}
          type="time"
          value={dueTime}
          disabled={!dueDate}
          onChange={(event) => onChange(dueDate, event.target.value)}
          aria-label="Deadline time (optional)"
          title={dueDate ? 'Optional time' : 'Choose a deadline date first'}
          className="field mt-1 w-[5.5rem] cursor-pointer px-2 py-1.5 disabled:cursor-not-allowed disabled:opacity-50 dark:[color-scheme:dark]"
        />
      </div>

      {(dueDate || dueTime) && (
        <button
          type="button"
          onClick={() => onChange('', '')}
          className="mb-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-faint underline-offset-2 transition hover:text-bad hover:underline"
        >
          Clear
        </button>
      )}
    </div>
  )
}
