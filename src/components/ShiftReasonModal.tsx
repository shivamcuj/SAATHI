import { useState } from 'react'
import type { ShiftReason } from '../types'
import { SHIFT_REASONS } from '../types'
import { ClockIcon, XIcon } from './icons'

interface ShiftReasonModalProps {
  taskText: string
  originalDate: string
  newDate: string
  onConfirm: (reason: ShiftReason) => void
  onCancel: () => void
}

export function ShiftReasonModal({
  taskText,
  originalDate,
  newDate,
  onConfirm,
  onCancel,
}: ShiftReasonModalProps) {
  const [selectedReason, setSelectedReason] = useState<ShiftReason>('Scope Expansion')

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="shift-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
    >
      <div className="panel max-w-md w-full rise-in p-5 shadow-modal max-h-[90vh] overflow-y-auto scroll-thin">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-warn-soft text-warn">
              <ClockIcon size={18} />
            </div>
            <div>
              <h3 id="shift-modal-title" className="text-sm font-bold text-ink">
                Log Deadline Reschedule
              </h3>
              <p className="text-xs text-soft">Telemetry tracking for AI scheduling calibration</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="icon-btn h-7 w-7 rounded-lg text-faint hover:text-ink"
            aria-label="Close"
          >
            <XIcon size={14} />
          </button>
        </div>

        <div className="mt-4 rounded-xl border border-line bg-sunken/60 p-3 text-xs">
          <p className="font-medium text-ink truncate mb-1.5">{taskText}</p>
          <div className="flex items-center gap-2 text-faint">
            <span className="line-through">{originalDate}</span>
            <span>➔</span>
            <span className="font-semibold text-warn">{newDate}</span>
          </div>
        </div>

        <div className="mt-4">
          <label className="eyebrow block text-[10px] mb-2">
            Why is this deadline being shifted?
          </label>
          <div className="flex flex-col gap-1.5">
            {SHIFT_REASONS.map((reason) => {
              const isSelected = selectedReason === reason
              return (
                <button
                  key={reason}
                  type="button"
                  onClick={() => setSelectedReason(reason)}
                  className={
                    'flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs font-medium transition cursor-pointer text-left min-h-[44px] ' +
                    (isSelected
                      ? 'border-accent bg-accent-soft/40 text-accent-ink font-semibold'
                      : 'border-line bg-surface text-ink hover:bg-hover')
                  }
                >
                  <span>{reason}</span>
                  {isSelected && <span className="text-accent font-bold">✓</span>}
                </button>
              )
            })}
          </div>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2 border-t border-line pt-3">
          <button type="button" onClick={onCancel} className="btn btn-quiet px-3 py-1.5 text-xs">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onConfirm(selectedReason)}
            className="btn btn-primary px-4 py-1.5 text-xs font-semibold shadow-xs"
          >
            Confirm &amp; Log Shift
          </button>
        </div>
      </div>
    </div>
  )
}
