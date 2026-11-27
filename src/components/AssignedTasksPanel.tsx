import type { CSSProperties } from 'react'
import type { AssignedTask, TeamTaskPatch } from '../lib/api'
import { useNow } from '../context/NowContext'
import { formatDueDate, isDueToday, isOverdue } from '../lib/tasks'
import { PRIORITY_META } from '../lib/priority'

interface AssignedTasksPanelProps {
  tasks: AssignedTask[]
  loading: boolean
  error: string | null
  onOpenTeam: (teamId: string) => void
  onUpdate: (task: AssignedTask, patch: TeamTaskPatch) => Promise<void>
  onRetry: () => void
}

export function AssignedTasksPanel({
  tasks,
  loading,
  error,
  onOpenTeam,
  onUpdate,
  onRetry,
}: AssignedTasksPanelProps) {
  const now = useNow()
  const open = tasks.filter((task) => !task.done).length
  const ordered = [...tasks].sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1
    const aKey = a.dueDate ?? '9999-99-99'
    const bKey = b.dueDate ?? '9999-99-99'
    return aKey.localeCompare(bKey) || a.createdAt - b.createdAt
  })

  function track(task: AssignedTask, patch: TeamTaskPatch) {
    void onUpdate(task, patch).catch(() => {
      // The hook surfaces the error in the panel banner.
    })
  }

  return (
    <section className="panel rise-in mt-5 overflow-hidden" aria-labelledby="assigned-heading">
      <div className="flex items-center gap-3 border-b border-line bg-gradient-to-b from-accent-soft/45 to-transparent px-4 py-4 sm:px-5">
        <span
          aria-hidden="true"
          className="flex h-9 w-9 flex-none items-center justify-center rounded-xl bg-accent-soft text-base text-accent-ink"
        >
          ◉
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 id="assigned-heading" className="text-[15px] font-semibold text-ink">
              Assigned to you
            </h2>
            {!loading && tasks.length > 0 && (
              <span className="chip bg-accent text-white">{open} open</span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-soft">
            Team tasks waiting on you, gathered from every team.
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 border-b border-bad/30 bg-bad-soft px-4 py-2 text-xs font-medium text-bad"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={onRetry}
            className="font-semibold underline underline-offset-2"
          >
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <p role="status" className="px-5 py-10 text-center text-xs text-soft">
          Gathering your team tasks…
        </p>
      ) : ordered.length === 0 ? (
        <div className="flex flex-col items-center px-6 py-10 text-center">
          <span
            aria-hidden="true"
            className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-sunken text-lg text-faint"
          >
            ✓
          </span>
          <p className="text-sm text-soft">Nothing is assigned to you right now.</p>
          <p className="mt-1 text-xs text-faint">
            When a teammate hands you a task, it will show up here.
          </p>
        </div>
      ) : (
        <ul aria-label="Team tasks assigned to me" className="divide-y divide-line">
          {ordered.map((task) => {
            const priority = PRIORITY_META[task.priority] ?? PRIORITY_META.medium
            const overdue = isOverdue(task, now)
            const dueToday = isDueToday(task, now)
            const progress = typeof task.progress === 'number' ? task.progress : task.done ? 100 : 0

            return (
              <li key={`${task.teamId}:${task.id}`} className="group px-4 py-3.5 sm:px-5">
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={task.done}
                    onChange={() => track(task, { progress: task.done ? 0 : 100 })}
                    aria-label={`Mark "${task.text}" as ${task.done ? 'not done' : 'done'}`}
                    className="task-checkbox mt-0.5"
                  />

                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => onOpenTeam(task.teamId)}
                      aria-label={`Open "${task.text}" in ${task.teamName}`}
                      className={
                        'block w-full break-words text-left text-[14px] font-medium leading-relaxed hover:underline ' +
                        (task.done ? 'text-faint line-through' : 'text-ink')
                      }
                    >
                      {task.text}
                    </button>

                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className="chip chip-outline gap-1.5 bg-surface font-semibold text-soft">
                        <span aria-hidden="true" className="text-[11px] text-accent">
                          ◈
                        </span>
                        {task.teamName}
                      </span>

                      {task.priority !== 'medium' && (
                        <span className={`chip ${priority.badge}`}>
                          <span
                            aria-hidden="true"
                            className={`h-1.5 w-1.5 rounded-full ${priority.dot}`}
                          />
                          {priority.label}
                        </span>
                      )}

                      {task.dueDate && (
                        <span
                          className={
                            'chip ' +
                            (overdue
                              ? 'bg-bad-soft text-bad'
                              : dueToday
                                ? 'bg-warn-soft text-warn'
                                : 'text-soft')
                          }
                        >
                          <span aria-hidden="true">◷</span>
                          {formatDueDate(
                            task.dueDate,
                            task.dueTime,
                            now,
                            task.dueAt,
                            task.dueTimeZone,
                          )}
                          {overdue && <span className="sr-only">(overdue)</span>}
                        </span>
                      )}

                      {task.notes.trim() && (
                        <span title="Has notes" className="chip text-soft">
                          <span aria-hidden="true">✎</span>
                          <span className="sr-only">Has notes</span>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-none items-center gap-2">
                    <span
                      className="progress-dial !h-11 !w-11"
                      style={{ '--pct': progress } as CSSProperties}
                      role="img"
                      aria-label={`${progress}% complete`}
                    >
                      <span className="progress-dial-inner">
                        <span className="text-[10px] font-bold tabular-nums text-ink">
                          {progress}%
                        </span>
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenTeam(task.teamId)}
                      aria-label={`Open ${task.teamName} board`}
                      title="Open team board"
                      className="icon-btn"
                    >
                      <span aria-hidden="true" className="text-sm">
                        ↗
                      </span>
                    </button>
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
