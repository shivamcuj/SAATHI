export type Priority = 'low' | 'medium' | 'high'

export type Filter = 'all' | 'pending' | 'overdue' | 'completed'

export type SortBy = 'created' | 'dueDate' | 'priority'

export type Theme = 'light' | 'dark'

export interface Task {
  id: string
  text: string
  done: boolean
  priority: Priority
  /** Local calendar date in `YYYY-MM-DD` form, or null when no deadline is set. */
  dueDate: string | null
  /** Optional local time in `HH:MM` (24-hour) form; null means a date-only deadline. */
  dueTime: string | null
  /** 0–100. Kept in sync with `done`: 100 means done, anything less means open. */
  progress: number
  /** Free-form progress notes, e.g. "finished the outline". */
  notes: string
  createdAt: number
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
  /** User id of the current assignee. Only that person and the host may edit. */
  assigneeId: string
  updatedAt: number
}

export type WorkspaceView = { kind: 'personal' } | { kind: 'team'; teamId: string }

/** A person who can be assigned a team task. */
export interface AssigneeOption {
  id: string
  label: string
}

/** Host-only control for moving a task to another teammate. */
export interface ReassignControl {
  options: AssigneeOption[]
  value: string
  onChange: (userId: string) => void
}
