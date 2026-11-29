import type { Priority } from '../types'

export const PRIORITIES: Priority[] = ['urgent', 'high', 'medium', 'low']

/** Lower rank sorts first, i.e. urgent before high before low. */
export const PRIORITY_RANK: Record<Priority, number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
}

export const PRIORITY_META: Record<Priority, { label: string; badge: string; dot: string }> = {
  urgent: {
    label: 'Urgent',
    badge: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 font-bold border-rose-500/30',
    dot: 'bg-rose-600 animate-pulse',
  },
  high: {
    label: 'High',
    badge: 'bg-bad-soft text-bad',
    dot: 'bg-bad',
  },
  medium: {
    label: 'Medium',
    badge: 'bg-warn-soft text-warn',
    dot: 'bg-warn',
  },
  low: {
    label: 'Low',
    badge: 'bg-sunken text-soft',
    dot: 'bg-faint',
  },
}
