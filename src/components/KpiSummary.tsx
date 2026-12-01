import { useRef } from 'react'
import type { Task } from '../types'
import { calculateTaskStats, downloadTasksCsv, parseCsvDataset } from '../lib/analytics'
import { AlertTriangleIcon, CheckCircleIcon, ClockIcon, SparklesIcon } from './icons'

interface KpiSummaryProps {
  tasks: Task[]
  onImportTasks?: (imported: Task[]) => void
}

export function KpiSummary({ tasks, onImportTasks }: KpiSummaryProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const stats = calculateTaskStats(tasks)

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return

    const reader = new FileReader()
    reader.onload = (event) => {
      const text = event.target?.result as string
      if (text) {
        const parsed = parseCsvDataset(text)
        if (parsed.length > 0) {
          onImportTasks?.(parsed)
        }
      }
    }
    reader.readAsText(file)
    e.target.value = ''
  }

  return (
    <div className="mb-4 rounded-2xl border border-line bg-gradient-to-r from-surface via-sunken/40 to-surface p-4 shadow-card">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent-soft text-accent-ink">
            <SparklesIcon size={16} />
          </div>
          <div>
            <h3 className="text-xs font-bold text-ink tracking-tight">AI Telemetry &amp; Execution Analytics</h3>
            <p className="text-[11px] text-soft">Real-time throughput metrics calibrated for model training</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {onImportTasks && (
            <>
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileChange}
                accept=".csv"
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="btn btn-quiet flex-1 sm:flex-none px-3 py-1.5 text-xs font-medium"
                title="Import task records from CSV"
              >
                Import CSV
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => downloadTasksCsv(tasks)}
            disabled={tasks.length === 0}
            className="btn btn-primary flex-1 sm:flex-none px-3 py-1.5 text-xs font-semibold shadow-xs"
            title="Download full 22-column dataset ready for AI model training"
          >
            Export AI Dataset (CSV)
          </button>
        </div>
      </div>

      {/* KPI Metrics Grid */}
      <div className="mt-3.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {/* On-Time Rate */}
        <div className="rounded-xl border border-line bg-surface/80 p-3 shadow-2xs">
          <div className="flex items-center justify-between text-[11px] font-medium text-faint">
            <span>On-Time Delivery</span>
            <CheckCircleIcon size={14} className="text-good" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-xl font-bold tabular-nums text-ink">{stats.onTimeRate}%</span>
            <span className="text-[10px] text-soft">({stats.completed} done)</span>
          </div>
        </div>

        {/* Delay Rate */}
        <div className="rounded-xl border border-line bg-surface/80 p-3 shadow-2xs">
          <div className="flex items-center justify-between text-[11px] font-medium text-faint">
            <span>Delayed Delivery</span>
            <AlertTriangleIcon size={14} className={stats.delayedRate > 0 ? 'text-bad' : 'text-faint'} />
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-xl font-bold tabular-nums text-ink">{stats.delayedRate}%</span>
            <span className="text-[10px] text-soft">slippage</span>
          </div>
        </div>

        {/* Reschedule Frequency */}
        <div className="rounded-xl border border-line bg-surface/80 p-3 shadow-2xs">
          <div className="flex items-center justify-between text-[11px] font-medium text-faint">
            <span>Deadline Shifts</span>
            <ClockIcon size={14} className="text-accent" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-xl font-bold tabular-nums text-ink">{stats.shiftCountTotal}</span>
            <span className="text-[10px] text-soft">avg +{stats.avgShiftDays}d</span>
          </div>
        </div>

        {/* Primary Bottleneck Reason */}
        <div className="rounded-xl border border-line bg-surface/80 p-3 shadow-2xs">
          <div className="text-[11px] font-medium text-faint">
            <span>Top Bottleneck</span>
          </div>
          <div className="mt-1.5 truncate text-sm font-bold text-ink" title={stats.topShiftReason}>
            {stats.topShiftReason === 'None' ? 'No blocks' : stats.topShiftReason}
          </div>
        </div>
      </div>
    </div>
  )
}
