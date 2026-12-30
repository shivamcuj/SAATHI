import type {
  Priority,
  RecurrenceCadence,
  Subtask,
  Task,
  Team,
  TeamActivityEntry,
  TeamTask,
} from '../types'
import { normalizeDeadline, parseTasks } from './tasks'

export interface ApiUser {
  id: string
  email: string
  createdAt: number
  hasRecoveryKey?: boolean
}

export interface ResetCapabilities {
  emailConfigured: boolean
  loopbackConsole: boolean
  desktopApp: boolean
  canConfigureSmtp: boolean
  recoveryKeySupported: boolean
}

export interface SmtpStatus {
  configured: boolean
  source: 'env' | 'saved' | 'none'
  host: string
  port: number
  secure: boolean
  user: string
  from: string
  canConfigure: boolean
}

export interface RegisterResult {
  user: ApiUser
  recoveryKey: string | null
}

/** An error raised by the API, carrying the HTTP status (0 = unreachable). */
export class ApiError extends Error {
  status: number
  /** Parsed response body, e.g. the current tasks on a 409 conflict. */
  data: unknown

  constructor(status: number, message: string, data: unknown = null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.data = data
  }
}

function asRecord(data: unknown): Record<string, unknown> | null {
  return data && typeof data === 'object' ? (data as Record<string, unknown>) : null
}

function errorMessage(data: unknown, status: number): string {
  if (data && typeof data === 'object' && 'error' in data) {
    const message = (data as { error?: unknown }).error
    if (typeof message === 'string' && message) return message
  }
  return status === 0 ? 'Cannot reach the server' : `Request failed (${status})`
}

export const API_BASE_URL = ((import.meta.env.VITE_API_URL as string | undefined) || '').replace(/\/+$/, '')

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers)
  if (init?.body) headers.set('Content-Type', 'application/json')

  const fullUrl =
    path.startsWith('http://') || path.startsWith('https://') ? path : `${API_BASE_URL}${path}`

  let response: Response
  try {
    response = await fetch(fullUrl, {
      credentials: API_BASE_URL ? 'include' : 'same-origin',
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

  if (!response.ok) {
    // A 401 on a data request means the session went away mid-work. Never do
    // this for auth endpoints: a bad password is also a 401.
    if (
      response.status === 401 &&
      !path.startsWith('/api/auth/') &&
      typeof window !== 'undefined'
    ) {
      window.dispatchEvent(new CustomEvent('saathi:session-expired'))
    }
    throw new ApiError(response.status, errorMessage(data, response.status), data)
  }
  return data as T
}

function parseUser(data: unknown): ApiUser {
  if (!data || typeof data !== 'object' || !('user' in data)) {
    throw new ApiError(500, 'The server returned an unexpected response')
  }
  const user = (data as { user: ApiUser }).user
  return user
}

function parseRegisterResult(data: unknown): RegisterResult {
  const user = parseUser(data)
  const record = asRecord(data)
  const recoveryKey =
    record && typeof record.recoveryKey === 'string' && record.recoveryKey.trim()
      ? record.recoveryKey.trim()
      : null
  return { user, recoveryKey }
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

export async function registerWithRecovery(
  email: string,
  password: string,
): Promise<RegisterResult> {
  return parseRegisterResult(
    await request<unknown>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  )
}

export async function register(email: string, password: string): Promise<ApiUser> {
  return (await registerWithRecovery(email, password)).user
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

export async function getResetCapabilities(): Promise<ResetCapabilities> {
  const data = asRecord(await request<unknown>('/api/auth/reset-capabilities'))
  return {
    emailConfigured: Boolean(data?.emailConfigured),
    loopbackConsole: Boolean(data?.loopbackConsole),
    desktopApp: Boolean(data?.desktopApp),
    canConfigureSmtp: Boolean(data?.canConfigureSmtp),
    recoveryKeySupported: data?.recoveryKeySupported !== false,
  }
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

export async function recoverWithKey(
  email: string,
  recoveryKey: string,
  password: string,
): Promise<{ recoveryKey: string | null }> {
  const data = asRecord(
    await request<unknown>('/api/auth/recover', {
      method: 'POST',
      body: JSON.stringify({ email, recoveryKey, password }),
    }),
  )
  return {
    recoveryKey:
      typeof data?.recoveryKey === 'string' && data.recoveryKey.trim()
        ? data.recoveryKey.trim()
        : null,
  }
}

export async function rotateRecoveryKey(currentPassword: string): Promise<{ recoveryKey: string; user: ApiUser }> {
  const data = asRecord(
    await request<unknown>('/api/auth/recovery-key', {
      method: 'POST',
      body: JSON.stringify({ currentPassword }),
    }),
  )
  if (typeof data?.recoveryKey !== 'string' || !data.recoveryKey.trim()) {
    throw new ApiError(500, 'Server did not return a recovery key')
  }
  return { recoveryKey: data.recoveryKey.trim(), user: parseUser(data) }
}

export async function getSmtpStatus(): Promise<SmtpStatus> {
  const data = asRecord(await request<unknown>('/api/auth/smtp'))
  return {
    configured: Boolean(data?.configured),
    source: data?.source === 'env' || data?.source === 'saved' ? data.source : 'none',
    host: typeof data?.host === 'string' ? data.host : '',
    port: typeof data?.port === 'number' ? data.port : 587,
    secure: Boolean(data?.secure),
    user: typeof data?.user === 'string' ? data.user : '',
    from: typeof data?.from === 'string' ? data.from : '',
    canConfigure: Boolean(data?.canConfigure),
  }
}

export async function saveSmtpSettings(payload: {
  currentPassword: string
  host: string
  port: number
  secure: boolean
  user: string
  pass: string
  from?: string
  verify?: boolean
}): Promise<void> {
  await request<unknown>('/api/auth/smtp', {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
}

/** Non-negative integer revisions only; anything else means "unknown" (0). */
export function parseRevision(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : 0
}

/** Shared defensive parser so conflict payloads get the same fields as GETs. */
export function parseTaskList(raw: unknown): Task[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item): Task[] => {
    const base = parseTasks([item])?.[0]
    if (!base) return []
    const record = asRecord(item)
    // Omit absent values: the server treats explicit nulls as absent too, but
    // sending only real values keeps requests small and canonical.
    if (record && typeof record.dueAt === 'string' && !Number.isNaN(Date.parse(record.dueAt))) {
      base.dueAt = record.dueAt
    }
    if (record && typeof record.dueTimeZone === 'string' && record.dueTimeZone.trim()) {
      base.dueTimeZone = record.dueTimeZone
    }
    return [base]
  })
}

export interface TasksResponse {
  tasks: Task[]
  revision: number
}

export async function getTasks(): Promise<TasksResponse> {
  const data = asRecord(await request<unknown>('/api/tasks'))
  return {
    tasks: parseTaskList(data?.tasks),
    revision: parseRevision(data?.revision),
  }
}

/** Adopts a new revision from the response, with a monotonic fallback. */
function savedRevision(data: unknown, previous: number): number {
  const record = asRecord(data)
  const value = record?.revision
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return Math.floor(value)
  return previous + 1
}

/** Conditional full-list write. A mismatched If-Match returns a 409. */
export async function saveTasks(tasks: Task[], revision: number): Promise<number> {
  const data = await request<unknown>('/api/tasks', {
    method: 'PUT',
    headers: { 'If-Match': `"${revision}"` },
    body: JSON.stringify({ tasks }),
  })
  return savedRevision(data, revision)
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

export function parseTeamTasks(raw: unknown): TeamTask[] {
  if (!Array.isArray(raw)) return []

  return raw.flatMap((item): TeamTask[] => {
    const base = parseTaskList([item])?.[0]
    if (!base) return []
    const record = asRecord(item)
    const rawAssigneeIds = Array.isArray(record?.assigneeIds)
      ? (record.assigneeIds as unknown[]).filter((id): id is string => typeof id === 'string')
      : undefined
    const fallbackAssigneeId = typeof record?.assigneeId === 'string' ? record.assigneeId : ''
    const assigneeIds = rawAssigneeIds ?? (fallbackAssigneeId ? [fallbackAssigneeId] : [])
    const assigneeId = rawAssigneeIds && rawAssigneeIds.length > 0 ? rawAssigneeIds[0] : fallbackAssigneeId
    return [
      {
        ...base,
        createdBy: typeof record?.createdBy === 'string' ? record.createdBy : '',
        assigneeId,
        assigneeIds,
        updatedAt:
          typeof record?.updatedAt === 'number' && Number.isFinite(record.updatedAt)
            ? record.updatedAt
            : base.createdAt,
        version: parseRevision(record?.version),
      },
    ]
  })
}

/** A shared task assigned to the signed-in user, with its team context. */
export interface AssignedTask extends TeamTask {
  teamId: string
  teamName: string
}

export async function getAssignedTasks(): Promise<AssignedTask[]> {
  const data = await request<{ tasks?: unknown }>('/api/me/assigned-tasks')
  const raw = data.tasks
  if (!Array.isArray(raw)) return []

  return raw.flatMap((item): AssignedTask[] => {
    const [task] = parseTeamTasks([item])
    const record = asRecord(item)
    if (!task || typeof record?.teamId !== 'string' || !record.teamId) return []
    return [
      {
        ...task,
        teamId: record.teamId,
        teamName: typeof record.teamName === 'string' ? record.teamName : 'Team',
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
  assigneeIds?: string[]
  subtasks?: Subtask[]
  tags?: string[]
  category?: string
  repeatedTask?: RecurrenceCadence
  recurrenceId?: string | null
  recurrenceSpawned?: boolean
}

export interface TeamTaskPatch {
  text?: string
  priority?: Priority
  dueDate?: string | null
  dueTime?: string | null
  dueAt?: string | null
  dueTimeZone?: string | null
  progress?: number
  notes?: string
  assigneeId?: string
  assigneeIds?: string[]
  subtasks?: Subtask[]
  tags?: string[]
  done?: boolean
  category?: string
  repeatedTask?: RecurrenceCadence
  recurrenceId?: string | null
  recurrenceSpawned?: boolean
  originalDueDate?: string | null
  deadline?: string | null
  dateShifted?: string | null
  shiftCount?: number
  shiftDays?: number
  shiftReason?: string | null
  completedAt?: string | null
}

export async function getTeamTasks(teamId: string): Promise<TeamTask[]> {
  const data = await request<{ tasks?: unknown }>(
    `/api/teams/${encodeURIComponent(teamId)}/tasks`,
  )
  return parseTeamTasks(data.tasks)
}

export async function createTeamTask(teamId: string, input: TeamTaskInput): Promise<TeamTask> {
  const deadline = normalizeDeadline(input.dueDate, input.dueTime)
  const data = await request<{ task: unknown }>(
    `/api/teams/${encodeURIComponent(teamId)}/tasks`,
    { method: 'POST', body: JSON.stringify({ ...input, ...deadline }) },
  )
  const [task] = parseTeamTasks([data.task])
  if (!task) throw new ApiError(500, 'The server returned an unexpected response')
  return task
}

export async function updateTeamTask(
  teamId: string,
  taskId: string,
  patch: TeamTaskPatch,
  version: number,
): Promise<TeamTask> {
  const data = await request<{ task: unknown }>(
    `/api/teams/${encodeURIComponent(teamId)}/tasks/${encodeURIComponent(taskId)}`,
    {
      method: 'PATCH',
      headers: { 'If-Match': `"${version}"` },
      body: JSON.stringify(patch),
    },
  )
  const [task] = parseTeamTasks([data.task])
  if (!task) throw new ApiError(500, 'The server returned an unexpected response')
  return task
}

export async function deleteTeamTask(
  teamId: string,
  taskId: string,
  version: number,
): Promise<void> {
  await request<unknown>(
    `/api/teams/${encodeURIComponent(teamId)}/tasks/${encodeURIComponent(taskId)}`,
    { method: 'DELETE', headers: { 'If-Match': `"${version}"` } },
  )
}

export async function getTeamActivity(teamId: string): Promise<TeamActivityEntry[]> {
  const data = await request<{ activity?: TeamActivityEntry[] }>(
    `/api/teams/${encodeURIComponent(teamId)}/activity`,
  )
  return Array.isArray(data.activity) ? data.activity : []
}

export async function predictTaskDelay(input: {
  priority: Priority
  repeatedTask?: RecurrenceCadence
  dueDate?: string | null
  allocatedLeadDays?: number | null
}): Promise<import('./delayModel').TaskPrediction> {
  const data = await request<{ prediction: import('./delayModel').TaskPrediction }>('/api/predict', {
    method: 'POST',
    body: JSON.stringify(input),
  })
  return data.prediction
}
