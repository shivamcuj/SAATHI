import type { Team, TeamTask } from '../types'

/** "alex@example.com" -> "alex", used for compact member chips. */
export function memberLabel(email: string): string {
  const local = email.split('@')[0]?.trim()
  return local || email
}

/** Any member of the team can edit details, check progress, and delete tasks on their shared board. */
export function canEditTeamTask(team: Team, _task: TeamTask, userId: string): boolean {
  return team.members.some((member) => member.id === userId)
}

/**
 * Every team member can tick completion, check subtasks, and move the progress bar on any task
 * on their shared board.
 */
export function canTrackTeamTask(team: Team, _task: TeamTask, userId: string): boolean {
  return team.members.some((member) => member.id === userId)
}

export function teammateEmail(team: Team, userId: string): string | null {
  return team.members.find((member) => member.id === userId)?.email ?? null
}

/** Returns the normalized list of assignee user IDs (or ['all']). */
export function getTaskAssigneeIds(task: TeamTask): string[] {
  if (Array.isArray(task.assigneeIds) && task.assigneeIds.length > 0) {
    return task.assigneeIds
  }
  if (task.assigneeId) {
    return [task.assigneeId]
  }
  return []
}

/** Checks whether a team task is assigned to a specific user (or to all members). */
export function isTaskAssignedTo(task: TeamTask, userId: string): boolean {
  const ids = getTaskAssigneeIds(task)
  if (ids.includes('all')) return true
  return ids.includes(userId)
}

/** Formats a readable summary of task assignees. */
export function formatAssigneeNames(
  task: TeamTask,
  team: Team,
  currentUserId: string,
): string {
  const ids = getTaskAssigneeIds(task)
  if (ids.includes('all')) {
    return 'All members'
  }
  if (ids.length === 0) {
    return 'Unassigned'
  }
  const names = ids.map((id) => {
    if (id === currentUserId) return 'you'
    const member = team.members.find((m) => m.id === id)
    return member ? memberLabel(member.email) : 'former member'
  })
  if (names.length === 1) return names[0]
  if (names.length === 2) return `${names[0]} & ${names[1]}`
  return `${names[0]}, ${names[1]} (+${names.length - 2})`
}
