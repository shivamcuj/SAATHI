import type { Priority, Task, Team, TeamTask } from '../types'
import { parseTasks } from './tasks'

export interface ApiUser {
  id: string
  email: string
  createdAt: number
}

/** An error raised by the API, carrying the HTTP status (0 = unreachable). */
export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

function errorMessage(data: unknown, status: number): string {
  if (data && typeof data === 'object' && 'error' in data) {
    const message = (data as { error?: unknown }).error
    if (typeof message === 'string' && message) return message
  }
  return status === 0 ? 'Cannot reach the server' : `Request failed (${status})`
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers)
  if (init?.body) headers.set('Content-Type', 'application/json')

  let response: Response
  try {
    response = await fetch(path, {
      credentials: 'same-origin',
      ...init,
      headers,
    })
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Is it running?')
  }

  const text = await response.text()
  let data: unknown = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = null
    }
  }

  if (!response.ok) throw new ApiError(response.status, errorMessage(data, response.status))
  return data as T
}

function parseUser(data: unknown): ApiUser {
  if (!data || typeof data !== 'object' || !('user' in data)) {
    throw new ApiError(500, 'The server returned an unexpected response')
  }
  const user = (data as { user: ApiUser }).user
  return user
}

/** The signed-in user, or null when the session cookie is missing/expired. */
export async function getMe(): Promise<ApiUser | null> {
  try {
    return parseUser(await request<unknown>('/api/auth/me'))
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null
    throw error
  }
}

export async function register(email: string, password: string): Promise<ApiUser> {
  return parseUser(
    await request<unknown>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  )
}

export async function login(email: string, password: string): Promise<ApiUser> {
  return parseUser(
    await request<unknown>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  )
}

export async function logout(): Promise<void> {
  await request<unknown>('/api/auth/logout', { method: 'POST' })
}

export async function forgotPassword(email: string): Promise<void> {
  await request<unknown>('/api/auth/forgot', {
    method: 'POST',
    body: JSON.stringify({ email }),
  })
}

export async function resetPassword(token: string, password: string): Promise<void> {
  await request<unknown>('/api/auth/reset', {
    method: 'POST',
    body: JSON.stringify({ token, password }),
  })
}

export async function getTasks(): Promise<Task[]> {
  const data = await request<{ tasks?: unknown }>('/api/tasks')
  return parseTasks(data.tasks) ?? []
}

export async function saveTasks(tasks: Task[]): Promise<void> {
  await request<unknown>('/api/tasks', {
    method: 'PUT',
    body: JSON.stringify({ tasks }),
  })
}

/** Fire-and-forget save used while the page is unloading. */
export function saveTasksOnUnload(tasks: Task[]): void {
  try {
    void fetch('/api/tasks', {
      method: 'PUT',
      credentials: 'same-origin',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tasks }),
    })
  } catch {
    // Nothing useful can be done during unload.
  }
}

/* ------------------------------- teams -------------------------------- */

export async function getTeams(): Promise<Team[]> {
  const data = await request<{ teams?: Team[] }>('/api/teams')
  return Array.isArray(data.teams) ? data.teams : []
}

export async function createTeam(name: string): Promise<Team> {
  const data = await request<{ team: Team }>('/api/teams', {
    method: 'POST',
    body: JSON.stringify({ name }),
  })
  return data.team
}

export async function renameTeam(teamId: string, name: string): Promise<Team> {
  const data = await request<{ team: Team }>(`/api/teams/${encodeURIComponent(teamId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ name }),
  })
  return data.team
}

export async function deleteTeam(teamId: string): Promise<void> {
  await request<unknown>(`/api/teams/${encodeURIComponent(teamId)}`, { method: 'DELETE' })
}

export async function addTeamMember(
  teamId: string,
  email: string,
): Promise<{ team: Team; status: 'member' | 'invited' }> {
  return request<{ team: Team; status: 'member' | 'invited' }>(
    `/api/teams/${encodeURIComponent(teamId)}/members`,
    { method: 'POST', body: JSON.stringify({ email }) },
  )
}

export async function removeTeamMember(teamId: string, userId: string): Promise<Team> {
  const data = await request<{ team: Team }>(
    `/api/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(userId)}`,
    { method: 'DELETE' },
  )
  return data.team
}

export async function cancelTeamInvite(teamId: string, inviteId: string): Promise<Team> {
  const data = await request<{ team: Team }>(
    `/api/teams/${encodeURIComponent(teamId)}/invites/${encodeURIComponent(inviteId)}`,
    { method: 'DELETE' },
  )
  return data.team
}

export async function leaveTeam(teamId: string): Promise<void> {
  await request<unknown>(`/api/teams/${encodeURIComponent(teamId)}/leave`, { method: 'POST' })
}

function parseTeamTasks(raw: unknown): TeamTask[] {
  if (!Array.isArray(raw)) return []

  return raw.flatMap((item): TeamTask[] => {
    const base = parseTasks([item])?.[0]
    if (!base) return []
    const record = item as Record<string, unknown>
    return [
      {
        ...base,
        createdBy: typeof record.createdBy === 'string' ? record.createdBy : '',
        assigneeId: typeof record.assigneeId === 'string' ? record.assigneeId : '',
        updatedAt: typeof record.updatedAt === 'number' ? record.updatedAt : base.createdAt,
      },
    ]
  })
}

export interface TeamTaskInput {
  text: string
  priority: Priority
  dueDate: string | null
  dueTime?: string | null
  assigneeId?: string
}

export interface TeamTaskPatch {
  text?: string
  priority?: Priority
  dueDate?: string | null
  dueTime?: string | null
  progress?: number
  notes?: string
  assigneeId?: string
}

export async function getTeamTasks(teamId: string): Promise<TeamTask[]> {
  const data = await request<{ tasks?: unknown }>(
    `/api/teams/${encodeURIComponent(teamId)}/tasks`,
  )
  return parseTeamTasks(data.tasks)
}

export async function createTeamTask(teamId: string, input: TeamTaskInput): Promise<TeamTask> {
  const data = await request<{ task: unknown }>(
    `/api/teams/${encodeURIComponent(teamId)}/tasks`,
    { method: 'POST', body: JSON.stringify(input) },
  )
  const [task] = parseTeamTasks([data.task])
  if (!task) throw new ApiError(500, 'The server returned an unexpected response')
  return task
}

export async function updateTeamTask(
  teamId: string,
  taskId: string,
  patch: TeamTaskPatch,
): Promise<TeamTask> {
  const data = await request<{ task: unknown }>(
    `/api/teams/${encodeURIComponent(teamId)}/tasks/${encodeURIComponent(taskId)}`,
    { method: 'PATCH', body: JSON.stringify(patch) },
  )
  const [task] = parseTeamTasks([data.task])
  if (!task) throw new ApiError(500, 'The server returned an unexpected response')
  return task
}

export async function deleteTeamTask(teamId: string, taskId: string): Promise<void> {
  await request<unknown>(
    `/api/teams/${encodeURIComponent(teamId)}/tasks/${encodeURIComponent(taskId)}`,
    { method: 'DELETE' },
  )
}
