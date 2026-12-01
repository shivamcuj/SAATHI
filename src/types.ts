export type Priority = 'low' | 'medium' | 'high' | 'urgent'

export type Filter = 'all' | 'pending' | 'overdue' | 'completed'

export type SortBy = 'created' | 'dueDate' | 'priority'

export type Theme = 'light' | 'dark'

export type Category =
  | 'Software Engineering'
  | 'Data Engineering & AI'
  | 'DevOps & Infrastructure'
  | 'Product Design'
  | 'Quality Assurance'
  | 'Finance & Compliance'
  | 'Operations'
  | 'Marketing & Content'
  | string

export const TASK_CATEGORIES: string[] = [
  'Software Engineering',
  'Data Engineering & AI',
  'DevOps & Infrastructure',
  'Product Design',
  'Quality Assurance',
  'Finance & Compliance',
  'Operations',
  'Marketing & Content',
]

export type RecurrenceCadence = 'None' | 'Daily' | 'Weekly' | 'Bi-weekly' | 'Monthly'

export const RECURRENCE_OPTIONS: RecurrenceCadence[] = [
  'None',
  'Daily',
  'Weekly',
  'Bi-weekly',
  'Monthly',
]

export type ShiftReason =
  | 'None'
  | 'Dependency Block'
  | 'Scope Expansion'
  | 'Resource Reallocation'
  | 'Client Feedback Delay'
  | 'Technical Roadblock'

export const SHIFT_REASONS: ShiftReason[] = [
  'Dependency Block',
  'Scope Expansion',
  'Resource Reallocation',
  'Client Feedback Delay',
  'Technical Roadblock',
]

export interface Subtask {
  id: string
  text: string
  done: boolean
}

export interface Task {
  id: string
  taskId?: string
  text: string
  category?: string
  done: boolean
  priority: Priority
  /** Local calendar date in `YYYY-MM-DD` form, or null when no deadline is set. */
  dueDate: string | null
  /** Preserved initial target due date before any rescheduling. */
  originalDueDate?: string | null
  /** Optional local time in `HH:MM` (24-hour) form; null means a date-only deadline. */
  dueTime: string | null
  /** Absolute deadline as an ISO instant, when the server supplied one. */
  dueAt?: string | null
  /** IANA time zone the local deadline was entered in, when known. */
  dueTimeZone?: string | null
  /** 0–100. Kept in sync with `done`: 100 means done, anything less means open. */
  progress: number
  /** Free-form progress notes, e.g. "finished the outline". */
  notes: string
  /** Structured checklist items linked to progress. */
  subtasks?: Subtask[]
  /** Multi-dimensional tags / color-coded labels. */
  tags?: string[]
  createdAt: number

  // Telemetry & Reschedule Tracking (matching dataset)
  dateShifted?: string | null
  deadline?: string | null
  completedAt?: string | null
  repeatedTask?: RecurrenceCadence
  /** Groups occurrences belonging to the same recurring task series. */
  recurrenceId?: string | null
  /** Marks a completed recurring occurrence once the next cycle has been spawned. */
  recurrenceSpawned?: boolean
  shiftCount?: number
  shiftDays?: number
  shiftReason?: ShiftReason | string | null
}

export interface TeamMember {
  id: string
  email: string
  role: 'owner' | 'member'
  joinedAt: number
}

export interface PendingInvite {
  id: string
  email: string
  createdAt: number
}

export interface Team {
  id: string
  name: string
  ownerId: string
  createdAt: number
  /** The signed-in user's role in this team. */
  role: 'owner' | 'member'
  members: TeamMember[]
  /** Only populated for the host. */
  pendingInvites: PendingInvite[]
}

/** A task on a shared team board. */
export interface TeamTask extends Task {
  /** User id of whoever created it (may no longer be a member). */
  createdBy: string
  /** User id of the primary assignee or 'all'. */
  assigneeId: string
  /** User ids of all assigned members, or ['all'] when assigned to the entire team. */
  assigneeIds?: string[]
  updatedAt: number
  /** Optimistic-concurrency token; must be sent as If-Match on PATCH/DELETE. */
  version: number
}

export type WorkspaceView = { kind: 'personal' } | { kind: 'team'; teamId: string }

/** A person who can be assigned a team task. */
export interface AssigneeOption {
  id: string
  label: string
}

/** Control for moving a task to another teammate or teammates. */
export interface ReassignControl {
  options: AssigneeOption[]
  value: string
  values?: string[]
  onChange: (userId: string) => void
  onMultiChange?: (userIds: string[]) => void
}

/** A failed team-task edit, kept visible until the user retries or discards it. */
export interface TaskIssue {
  message: string
  onRetry: () => void
  onDiscard: () => void
}

/** Audit log entry for team activity feed. */
export interface TeamActivityEntry {
  id: string
  teamId: string
  userId: string
  userEmail: string
  action: string
  taskText?: string
  detail?: string
  createdAt: number
}
