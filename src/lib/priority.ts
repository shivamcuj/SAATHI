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
