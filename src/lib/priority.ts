import type { Priority } from '../types'

export const PRIORITIES: Priority[] = ['high', 'medium', 'low']

/** Lower rank sorts first, i.e. high priority before low. */
export const PRIORITY_RANK: Record<Priority, number> = {
  high: 0,
  medium: 1,
  low: 2,
}

export const PRIORITY_META: Record<Priority, { label: string; badge: string; dot: string }> = {
  high: {
    label: 'High',
    badge: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300',
    dot: 'bg-red-500',
  },
  medium: {
    label: 'Medium',
    badge: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
    dot: 'bg-amber-500',
  },
  low: {
    label: 'Low',
    badge: 'bg-slate-200 text-slate-600 dark:bg-slate-500/20 dark:text-slate-300',
    dot: 'bg-slate-400',
  },
}
