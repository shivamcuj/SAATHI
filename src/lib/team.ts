import type { Team, TeamTask } from '../types'

/** "alex@example.com" -> "alex", used for compact member chips. */
export function memberLabel(email: string): string {
  const local = email.split('@')[0]?.trim()
  return local || email
}

/** The host and the assignee may change a team task's details. */
export function canEditTeamTask(team: Team, task: TeamTask, userId: string): boolean {
  return team.ownerId === userId || task.assigneeId === userId
}

/**
 * Every team member can tick completion and move the progress bar on any task
 * on their shared board, even when somebody else is the assignee.
 */
export function canTrackTeamTask(team: Team, _task: TeamTask, userId: string): boolean {
  return team.members.some((member) => member.id === userId)
}

export function teammateEmail(team: Team, userId: string): string | null {
  return team.members.find((member) => member.id === userId)?.email ?? null
}
