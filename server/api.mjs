import { randomUUID } from 'node:crypto'
import { createStore } from './store.mjs'
import { predictTaskDelay } from './predict.mjs'
import {
  buildPasswordChangedEmail,
  buildResetEmail,
  loadSavedSmtpConfig,
  normalizeSmtpConfig,
  readSmtpConfig,
  saveSmtpConfig,
  sendMail,
} from './mailer.mjs'
import {
  MIN_PASSWORD_LENGTH,
  RESET_TTL_MS,
  SESSION_TTL_MS,
  generateRecoveryKey,
  hashPassword,
  hashToken,
  newToken,
  normalizeRecoveryKey,
  verifyPassword,
} from './auth.mjs'

const FORGOT_COOLDOWN_MS = 60 * 1000
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '::ffff:127.0.0.1'])

function createRateLimiter(maxAttempts, windowMs) {
  const attempts = new Map()
  return {
    isLimited(key) {
      const entry = attempts.get(key)
      if (!entry) return false
      if (Date.now() > entry.resetAt) {
        attempts.delete(key)
        return false
      }
      return entry.count >= maxAttempts
    },
    record(key) {
      const entry = attempts.get(key)
      if (!entry || Date.now() > entry.resetAt) {
        attempts.set(key, { count: 1, resetAt: Date.now() + windowMs })
      } else {
        entry.count += 1
      }
    },
    clear(key) {
      attempts.delete(key)
    },
  }
}

function isLoopbackHost(host) {
  if (!host) return false
  return LOOPBACK_HOSTS.has(String(host).trim().toLowerCase())
}

function isLoopbackOrigin(origin) {
  try {
    return isLoopbackHost(new URL(origin).hostname)
  } catch {
    return false
  }
}

function clientIpFromRequest(req) {
  if (process.env.TRUST_PROXY === '1') {
    const forwarded = req.headers['x-forwarded-for']
    if (typeof forwarded === 'string' && forwarded.trim()) {
      return forwarded.split(',')[0].trim()
    }
  }
  return req.socket?.remoteAddress || '127.0.0.1'
}

function isLoopbackClient(req) {
  return isLoopbackHost(req.socket?.remoteAddress || '')
}

const COOKIE_NAME = 'todo_session'
const MAX_BODY_BYTES = 200_000
const MAX_TASKS = 2000
const MAX_TEXT = 500
const MAX_NOTES = 2000
const MAX_PASSWORD = 200
const MAX_TEAM_NAME = 60
const MAX_TEAM_MEMBERS = 50
const MAX_TEAMS_PER_USER = 20

const MAX_ATTEMPTS = 10
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const PRIORITIES = new Set(['low', 'medium', 'high', 'urgent'])
const TEAM_TASK_CREATE_KEYS = new Set([
  'text',
  'priority',
  'dueDate',
  'dueTime',
  'notes',
  'progress',
  'assigneeId',
  'assigneeIds',
  'dueAt',
  'dueTimeZone',
  'subtasks',
  'tags',
  'category',
  'originalDueDate',
  'dateShifted',
  'deadline',
  'completedAt',
  'repeatedTask',
  'recurrenceId',
  'recurrenceSpawned',
  'shiftCount',
  'shiftDays',
  'shiftReason',
])
const TEAM_TASK_PATCH_KEYS = new Set([...TEAM_TASK_CREATE_KEYS, 'done'])
const RECURRENCE_CADENCES = new Set(['None', 'Daily', 'Weekly', 'Bi-weekly', 'Monthly'])

function localDateKey(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function addDaysKey(dateStr, days) {
  if (typeof dateStr !== 'string' || !DATE_RE.test(dateStr)) return null
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(y, m - 1, d + days)
  return Number.isNaN(dt.getTime()) ? null : localDateKey(dt)
}

function addMonthsKey(dateStr, months) {
  if (typeof dateStr !== 'string' || !DATE_RE.test(dateStr)) return null
  const [y, m, d] = dateStr.split('-').map(Number)
  const targetMonthIndex = m - 1 + months
  const lastDay = new Date(y, targetMonthIndex + 1, 0).getDate()
  const dt = new Date(y, targetMonthIndex, Math.min(d, lastDay))
  return Number.isNaN(dt.getTime()) ? null : localDateKey(dt)
}

function nextRecurrenceKey(anchorDate, cadence) {
  switch (cadence) {
    case 'Daily':
      return addDaysKey(anchorDate, 1)
    case 'Weekly':
      return addDaysKey(anchorDate, 7)
    case 'Bi-weekly':
      return addDaysKey(anchorDate, 14)
    case 'Monthly':
      return addMonthsKey(anchorDate, 1)
    default:
      return null
  }
}

function uniqueServerTaskId(existingIds) {
  for (let attempt = 0; attempt < 25; attempt++) {
    const candidate = generateTaskId()
    if (!existingIds.has(candidate)) {
      existingIds.add(candidate)
      return candidate
    }
  }
  const fallback = generateTaskId()
  existingIds.add(fallback)
  return fallback
}

function rolloverRecurringTasksOnServer(tasks, now = new Date(), { isTeam = false } = {}) {
  if (!Array.isArray(tasks) || tasks.length === 0) return { tasks: tasks ?? [], changed: false }
  const today = localDateKey(now)
  const existingIds = new Set(tasks.map((t) => t.id))
  const working = tasks.map((t) => ({ ...t }))
  const spawned = []
  let changed = false

  for (let i = 0; i < working.length; i++) {
    const task = working[i]
    const cadence = task.repeatedTask
    if (!cadence || cadence === 'None' || !RECURRENCE_CADENCES.has(cadence)) continue
    if (!task.done || task.recurrenceSpawned) continue

    const completedKey =
      typeof task.completedAt === 'string' && DATE_RE.test(task.completedAt)
        ? task.completedAt
        : null
    if (completedKey && completedKey >= today) continue

    const createdKey = localDateKey(new Date(task.createdAt || now.getTime()))
    const dueKey =
      typeof task.dueDate === 'string' && DATE_RE.test(task.dueDate) ? task.dueDate : null
    const anchor =
      dueKey && completedKey
        ? dueKey > completedKey
          ? dueKey
          : completedKey
        : dueKey ?? completedKey ?? createdKey

    const nextDue = nextRecurrenceKey(anchor, cadence)
    if (!nextDue || nextDue > today) continue

    const seriesId = task.recurrenceId ?? task.id
    const allCurrent = [...working, ...spawned]
    const alreadyActiveForCycle = allCurrent.some((other) => {
      if (other.id === task.id) return false
      const otherSeries = other.recurrenceId ?? other.id
      const sameSeries = task.recurrenceId
        ? otherSeries === seriesId
        : otherSeries === seriesId ||
          (typeof other.text === 'string' &&
            typeof task.text === 'string' &&
            other.text.trim().toLowerCase() === task.text.trim().toLowerCase() &&
            other.repeatedTask === cadence)
      if (!sameSeries) return false
      if (!other.done) return true
      if (typeof other.dueDate === 'string' && other.dueDate >= today) return true
      if (typeof other.completedAt === 'string' && other.completedAt >= today) return true
      return false
    })

    working[i] = {
      ...task,
      recurrenceId: seriesId,
      recurrenceSpawned: true,
    }
    changed = true

    if (alreadyActiveForCycle) continue
    if (working.length + spawned.length >= MAX_TASKS) continue

    const newIdValue = uniqueServerTaskId(existingIds)
    const nextCreatedAt = now.getTime() + spawned.length
    const resetSubtasks = Array.isArray(task.subtasks)
      ? task.subtasks.map((sub) => ({ ...sub, done: false }))
      : undefined

    const child = {
      id: newIdValue,
      taskId: newIdValue,
      text: task.text,
      done: false,
      priority: task.priority ?? 'medium',
      dueDate: today,
      dueTime: task.dueTime ?? null,
      progress: 0,
      notes: task.notes ?? '',
      createdAt: nextCreatedAt,
      category: task.category ?? 'Software Engineering',
      originalDueDate: today,
      deadline: today,
      repeatedTask: cadence,
      recurrenceId: seriesId,
      shiftCount: 0,
      shiftDays: 0,
      shiftReason: 'None',
    }
    if (resetSubtasks && resetSubtasks.length > 0) child.subtasks = resetSubtasks
    if (Array.isArray(task.tags) && task.tags.length > 0) child.tags = [...task.tags]
    if (isTeam) {
      child.version = 1
      child.createdBy = task.createdBy
      child.assigneeId = task.assigneeId
      if (Array.isArray(task.assigneeIds)) child.assigneeIds = [...task.assigneeIds]
      child.updatedAt = nextCreatedAt
    }

    spawned.push(child)
  }

  if (!changed) return { tasks, changed: false }
  return { tasks: [...working, ...spawned], changed: true }
}

function httpError(status, message, details = {}) {
  const error = new Error(message)
  error.status = status
  error.details = details
  return error
}

function responseWritable(res) {
  return Boolean(res && !res.destroyed && !res.headersSent && !res.writableEnded)
}

function send(res, status, payload, headers = {}) {
  if (!responseWritable(res)) return
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
    ...headers,
  })
  res.end(body)
}

/** Accepts only the ETag-style form `"<n>"`. */
function parseIfMatch(value) {
  const match = /^\s*"(\d+)"\s*$/.exec(typeof value === 'string' ? value : '')
  if (!match) return null
  const revision = Number(match[1])
  return Number.isSafeInteger(revision) ? revision : null
}

function readCookie(header, name) {
  if (!header) return null
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index === -1) continue
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim()
  }
  return null
}

function sessionCookie(token, maxAgeSeconds) {
  const parts = [
    `${COOKIE_NAME}=${token}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
  ]
  if (process.env.COOKIE_SECURE === '1') parts.push('Secure')
  return parts.join('; ')
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(httpError(413, 'Request body is too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (chunks.length === 0) return resolve({})
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(httpError(400, 'Request body must be valid JSON'))
      }
    })
    req.on('error', reject)
  })
}

function normalizeEmail(value) {
  return String(value ?? '').trim().toLowerCase()
}

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    createdAt: user.createdAt,
    hasRecoveryKey: Boolean(user.recoveryHash),
  }
}

function assertObjectBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw httpError(400, 'Request body must be an object')
  }
}

function assertKnownKeys(body, allowed) {
  const unknown = Object.keys(body).filter((key) => !allowed.has(key))
  if (unknown.length > 0) throw httpError(400, `Unknown field(s): ${unknown.join(', ')}`)
}

function validateText(value, label = 'Task text') {
  if (typeof value !== 'string' || !value.trim()) {
    throw httpError(422, `${label} must be a non-empty string`)
  }
  const text = value.trim()
  if (text.length > MAX_TEXT) throw httpError(422, `${label} must be ${MAX_TEXT} characters or fewer`)
  return text
}

function validateNotes(value, label = 'Notes') {
  if (typeof value !== 'string') throw httpError(422, `${label} must be a string`)
  if (value.length > MAX_NOTES) throw httpError(422, `${label} must be ${MAX_NOTES} characters or fewer`)
  return value
}

function validatePriority(value, label = 'Priority') {
  if (!PRIORITIES.has(value)) throw httpError(422, `${label} must be low, medium, high, or urgent`)
  return value
}

function isRealCalendarDate(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(0)
  // setUTCFullYear normalizes overflow, so the round-trip rejects 2026-02-31.
  date.setUTCFullYear(year, month - 1, day)
  date.setUTCHours(0, 0, 0, 0)
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  )
}

function validateDueDate(value, label = 'Deadline') {
  if (value === null) return null
  if (!isRealCalendarDate(value)) {
    throw httpError(422, `${label} must be a real date in YYYY-MM-DD form`)
  }
  return value
}

function validateDueTime(value, dueDate, label = 'Deadline time') {
  if (!dueDate) {
    if (value !== null) throw httpError(422, `${label} must be null when there is no deadline date`)
    return null
  }
  if (value === null) return null
  if (typeof value !== 'string' || !TIME_RE.test(value)) {
    throw httpError(422, `${label} must be in HH:MM form`)
  }
  return value
}

function validateProgress(value, label = 'Progress') {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
    throw httpError(422, `${label} must be a number between 0 and 100`)
  }
  return value
}

function validateDone(value, label = 'Done') {
  if (typeof value !== 'boolean') throw httpError(422, `${label} must be a boolean`)
  return value
}

function validateCreatedAt(value, label = 'Created at') {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw httpError(422, `${label} must be a finite number`)
  }
  return value
}

function generateTaskId(num) {
  const n =
    typeof num === 'number' && Number.isFinite(num) && num >= 1 && num <= 99999
      ? num
      : Math.floor(Math.random() * 99999) + 1
  return `TSK-${String(n).padStart(5, '0')}`
}

function formatTaskId(rawId) {
  if (!rawId || typeof rawId !== 'string') return generateTaskId()
  const trimmed = rawId.trim()
  if (/^TSK-\d{5}$/.test(trimmed)) return trimmed
  const tskNumMatch = trimmed.match(/^TSK-(\d+)$/i)
  if (tskNumMatch) {
    const digits = tskNumMatch[1]
    const padded = digits.length > 5 ? digits.slice(-5) : digits.padStart(5, '0')
    return `TSK-${padded}`
  }
  const anyNumMatch = trimmed.match(/\d{3,5}/)
  if (anyNumMatch) return `TSK-${anyNumMatch[0].padStart(5, '0')}`
  let hash = 0
  for (let i = 0; i < trimmed.length; i++) {
    hash = (hash * 31 + trimmed.charCodeAt(i)) >>> 0
  }
  const num = (hash % 99999) + 1
  return `TSK-${String(num).padStart(5, '0')}`
}

function validateId(value, label = 'Id') {
  if (value === undefined) return generateTaskId()
  if (typeof value !== 'string' || !value.trim() || value.length > 64) {
    throw httpError(422, `${label} must be a non-empty string of at most 64 characters`)
  }
  return value
}

function isIsoUtc(value) {
  if (typeof value !== 'string') return false
  try {
    return new Date(value).toISOString() === value
  } catch {
    return false
  }
}

function validateDueAt(value, dueDate, dueTime, label = 'Task') {
  // The client serializes absent optional metadata as null, so null means the
  // same thing as an omitted field.
  if (value === undefined || value === null) return undefined
  if (!dueDate || !dueTime) throw httpError(422, `${label} dueAt requires a deadline date and time`)
  if (!isIsoUtc(value)) throw httpError(422, `${label} dueAt must be an ISO date-time string`)
  return value
}

function validateDueTimeZone(value, dueDate, dueTime, label = 'Task') {
  if (value === undefined || value === null) return undefined
  if (!dueDate || !dueTime) {
    throw httpError(422, `${label} dueTimeZone requires a deadline date and time`)
  }
  if (typeof value !== 'string' || value.length > 64) {
    throw httpError(422, `${label} dueTimeZone must be a string of at most 64 characters`)
  }
  return value
}

function validateSubtask(raw, index, taskLabel = 'Task') {
  const label = `${taskLabel} subtask ${index + 1}`
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw httpError(422, `${label} must be an object`)
  }
  const id = validateId(raw.id, `${label} id`)
  const text = validateText(raw.text, `${label} text`)
  const done = validateDone(Boolean(raw.done), `${label} done`)
  return { id, text, done }
}

function validateSubtasks(value, label = 'Subtasks') {
  if (value === undefined || value === null) return undefined
  if (!Array.isArray(value)) throw httpError(422, `${label} must be an array`)
  if (value.length > 100) throw httpError(422, `${label} cannot exceed 100 items`)
  return value.map((item, index) => validateSubtask(item, index, label))
}

const MAX_TAG_LENGTH = 30
const MAX_TAGS_PER_TASK = 15

function validateTag(value, label = 'Tag') {
  if (typeof value !== 'string' || !value.trim()) {
    throw httpError(422, `${label} must be a non-empty string`)
  }
  const tag = value.trim()
  if (tag.length > MAX_TAG_LENGTH) {
    throw httpError(422, `${label} must be ${MAX_TAG_LENGTH} characters or fewer`)
  }
  return tag
}

function validateTags(value, label = 'Tags') {
  if (value === undefined || value === null) return undefined
  if (!Array.isArray(value)) throw httpError(422, `${label} must be an array`)
  if (value.length > MAX_TAGS_PER_TASK) {
    throw httpError(422, `${label} cannot exceed ${MAX_TAGS_PER_TASK} tags`)
  }
  const unique = []
  const seen = new Set()
  for (let i = 0; i < value.length; i++) {
    const tag = validateTag(value[i], `${label} item ${i + 1}`)
    const key = tag.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      unique.push(tag)
    }
  }
  return unique
}

/** Strictly validates a personal task and returns its canonical stored shape. */
function validatePersonalTask(raw, index) {
  const label = `Task ${index + 1}`
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw httpError(422, `${label} must be an object`)
  }

  const text = validateText(raw.text, `${label} text`)
  const notes = validateNotes(raw.notes, `${label} notes`)
  const priority = validatePriority(raw.priority, `${label} priority`)
  const dueDate = validateDueDate(raw.dueDate, `${label} deadline`)
  const dueTime = validateDueTime(raw.dueTime, dueDate, `${label} deadline time`)
  const progress = validateProgress(raw.progress, `${label} progress`)
  const createdAt = validateCreatedAt(raw.createdAt, `${label} createdAt`)
  const id = formatTaskId(validateId(raw.id, `${label} id`))

  const task = {
    id,
    taskId: id,
    text,
    done: progress === 100,
    priority,
    dueDate,
    dueTime,
    progress,
    notes,
    createdAt,
  }
  const dueAt = validateDueAt(raw.dueAt, dueDate, dueTime, label)
  if (dueAt !== undefined) task.dueAt = dueAt
  const dueTimeZone = validateDueTimeZone(raw.dueTimeZone, dueDate, dueTime, label)
  if (dueTimeZone !== undefined) task.dueTimeZone = dueTimeZone
  const subtasks = validateSubtasks(raw.subtasks, `${label} subtasks`)
  if (subtasks !== undefined) task.subtasks = subtasks
  const tags = validateTags(raw.tags, `${label} tags`)
  if (tags !== undefined) task.tags = tags

  // Telemetry metadata
  if (typeof raw.category === 'string') task.category = raw.category.slice(0, 100)
  if (typeof raw.originalDueDate === 'string') task.originalDueDate = raw.originalDueDate
  if (typeof raw.dateShifted === 'string') task.dateShifted = raw.dateShifted
  if (typeof raw.deadline === 'string') task.deadline = raw.deadline
  if (typeof raw.completedAt === 'string') task.completedAt = raw.completedAt
  if (typeof raw.repeatedTask === 'string') task.repeatedTask = raw.repeatedTask
  if (typeof raw.recurrenceId === 'string' && raw.recurrenceId.trim()) {
    task.recurrenceId = raw.recurrenceId.slice(0, 64)
  }
  if (typeof raw.recurrenceSpawned === 'boolean') task.recurrenceSpawned = raw.recurrenceSpawned
  if (typeof raw.shiftCount === 'number') task.shiftCount = raw.shiftCount
  if (typeof raw.shiftDays === 'number') task.shiftDays = raw.shiftDays
  if (typeof raw.shiftReason === 'string') task.shiftReason = raw.shiftReason.slice(0, 100)

  return task
}

/**
 * @param {{
 *   dataDir: string,
 *   appOrigin?: string | (() => string),
 *   desktopApp?: boolean,
 *   onResetToken?: (token: string, email: string) => void | Promise<void>,
 *   smtpConfig?: ReturnType<typeof readSmtpConfig>,
 *   sendEmail?: (mail: { to: string, subject: string, text: string }) => Promise<void> | void,
 * }} options
 */
export function createApi({
  dataDir,
  appOrigin = 'http://localhost:5173',
  desktopApp = false,
  onResetToken,
  smtpConfig,
  sendEmail,
} = {}) {
  const store = createStore({ dataDir })
  const db = store.data
  const envSmtp = readSmtpConfig()
  let runtimeSmtp =
    smtpConfig !== undefined ? smtpConfig : (envSmtp ?? loadSavedSmtpConfig(dataDir))

  function resolveAppOrigin() {
    return typeof appOrigin === 'function' ? appOrigin() : appOrigin
  }

  function hasOutOfBandMailer() {
    return Boolean(onResetToken || sendEmail || runtimeSmtp)
  }

  function canConfigureLocalSmtp(req) {
    return Boolean(desktopApp) || (isLoopbackOrigin(resolveAppOrigin()) && isLoopbackClient(req))
  }

  const loginLimiter = createRateLimiter(MAX_ATTEMPTS, ATTEMPT_WINDOW_MS)
  const forgotIpLimiter = createRateLimiter(MAX_ATTEMPTS, ATTEMPT_WINDOW_MS)
  const resetIpLimiter = createRateLimiter(MAX_ATTEMPTS, ATTEMPT_WINDOW_MS)
  const forgotEmailCooldown = new Map()

  function prune() {
    const now = Date.now()
    const sessions = db.sessions.filter((session) => session.expiresAt > now)
    const resets = db.resets.filter((reset) => reset.expiresAt > now)
    const changed = sessions.length !== db.sessions.length || resets.length !== db.resets.length
    db.sessions = sessions
    db.resets = resets
    return changed
  }

  function bumpTeamRevision(teamId) {
    const current = db.revisions.teamTasks[teamId] ?? 0
    db.revisions.teamTasks[teamId] = current + 1
  }

  function recordTeamActivity(teamId, user, action, taskText, detail) {
    if (!db.teamActivity) db.teamActivity = {}
    const list = Array.isArray(db.teamActivity[teamId]) ? db.teamActivity[teamId] : []
    const entry = {
      id: randomUUID(),
      teamId,
      userId: user.id,
      userEmail: user.email,
      action,
      ...(taskText ? { taskText: String(taskText).slice(0, 140) } : {}),
      ...(detail ? { detail: String(detail).slice(0, 140) } : {}),
      createdAt: Date.now(),
    }
    db.teamActivity[teamId] = [entry, ...list].slice(0, 50)
  }

  function userFromRequest(req) {
    const token = readCookie(req.headers.cookie, COOKIE_NAME)
    if (!token) return null

    const tokenHash = hashToken(token)
    const session = db.sessions.find((entry) => entry.tokenHash === tokenHash)
    if (!session) return null

    if (session.expiresAt <= Date.now()) {
      db.sessions = db.sessions.filter((entry) => entry.tokenHash !== tokenHash)
      store.save()
      return null
    }

    return db.users.find((user) => user.id === session.userId) ?? null
  }

  function startSession(user) {
    const token = newToken()
    db.sessions.push({
      tokenHash: hashToken(token),
      userId: user.id,
      createdAt: Date.now(),
      expiresAt: Date.now() + SESSION_TTL_MS,
    })
    return token
  }

  function validatePassword(password) {
    if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
      throw httpError(400, `Password must be at least ${MIN_PASSWORD_LENGTH} characters`)
    }
    if (password.length > MAX_PASSWORD) throw httpError(400, 'Password is too long')
  }

  function validateCredentials(email, password) {
    if (!EMAIL_RE.test(email)) throw httpError(400, 'Enter a valid email address')
    validatePassword(password)
  }

  function assignRecoveryKey(user) {
    const recoveryKey = generateRecoveryKey()
    const { salt, hash } = hashPassword(normalizeRecoveryKey(recoveryKey))
    user.recoverySalt = salt
    user.recoveryHash = hash
    return recoveryKey
  }

  function applyPasswordUpdate(user, password, ip) {
    const { salt, hash } = hashPassword(password)
    user.salt = salt
    user.hash = hash
    db.sessions = db.sessions.filter((session) => session.userId !== user.id)
    db.resets = db.resets.filter((entry) => entry.userId !== user.id)
    loginLimiter.clear(user.email)
    resetIpLimiter.clear(ip)
    forgotEmailCooldown.delete(user.email)
  }

  async function dispatchEmail(mail) {
    if (sendEmail) {
      await sendEmail(mail)
      return
    }
    if (runtimeSmtp) {
      await sendMail({ config: runtimeSmtp, ...mail })
    }
  }

  async function deliverResetToken(token, email) {
    if (onResetToken) {
      await onResetToken(token, email)
    }

    const link = `${resolveAppOrigin()}/?reset=${encodeURIComponent(token)}`
    const ttlMinutes = Math.round(RESET_TTL_MS / 60000)

    if (sendEmail || runtimeSmtp) {
      await dispatchEmail(buildResetEmail({ to: email, resetLink: link, token, ttlMinutes }))
      return
    }

    if (!onResetToken) {
      console.log(
        `\n  Password reset for ${email}\n  Open this link to choose a new password:\n  ${link}\n` +
          `  Or use reset token: ${token}\n` +
          `  (valid for ${ttlMinutes} minutes)\n`,
      )
    }
  }

  async function deliverPasswordChangedAlert(email) {
    if (!sendEmail && !runtimeSmtp) return
    try {
      await dispatchEmail(buildPasswordChangedEmail({ to: email }))
    } catch (error) {
      console.error('[auth] failed to send password change alert', error?.message ?? error)
    }
  }

  /* ----------------------------- team helpers ---------------------------- */

  function membershipFor(teamId, userId) {
    return db.memberships.find((entry) => entry.teamId === teamId && entry.userId === userId)
  }

  function teamForMember(teamId, userId) {
    const team = db.teams.find((entry) => entry.id === teamId)
    if (!team || !membershipFor(teamId, userId)) {
      throw httpError(404, 'Team not found')
    }
    return team
  }

  function requireHost(team, user) {
    if (team.ownerId !== user.id) {
      throw httpError(403, 'Only the team host can do that')
    }
  }

  function memberIds(teamId) {
    return new Set(
      db.memberships.filter((entry) => entry.teamId === teamId).map((entry) => entry.userId),
    )
  }

  function teamView(team, viewerId) {
    const members = db.memberships
      .filter((entry) => entry.teamId === team.id)
      .flatMap((entry) => {
        const user = db.users.find((candidate) => candidate.id === entry.userId)
        if (!user) return []
        return [
          {
            id: user.id,
            email: user.email,
            role: team.ownerId === user.id ? 'owner' : 'member',
            joinedAt: entry.joinedAt,
          },
        ]
      })
      .sort((a, b) => {
        if (a.role !== b.role) return a.role === 'owner' ? -1 : 1
        return a.email.localeCompare(b.email)
      })

    const pendingInvites =
      team.ownerId === viewerId
        ? db.teamInvites
            .filter((entry) => entry.teamId === team.id)
            .map(({ id, email, createdAt }) => ({ id, email, createdAt }))
            .sort((a, b) => a.createdAt - b.createdAt)
        : []

    return {
      id: team.id,
      name: team.name,
      ownerId: team.ownerId,
      createdAt: team.createdAt,
      role: team.ownerId === viewerId ? 'owner' : 'member',
      members,
      pendingInvites,
    }
  }

  function teamsForUser(userId) {
    return db.teams
      .filter((team) => membershipFor(team.id, userId))
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((team) => teamView(team, userId))
  }

  /**
   * Pending invites only exist for emails without an account. As soon as that
   * person registers or signs in, they are joined to every team that invited
   * them (the "auto-join by email" behaviour).
   */
  function claimInvites(user) {
    const invites = db.teamInvites.filter((entry) => entry.email === user.email)
    if (invites.length === 0) return false

    for (const invite of invites) {
      if (!membershipFor(invite.teamId, user.id)) {
        db.memberships.push({ teamId: invite.teamId, userId: user.id, joinedAt: Date.now() })
      }
    }
    const claimed = new Set(invites.map((invite) => invite.id))
    db.teamInvites = db.teamInvites.filter((invite) => !claimed.has(invite.id))
    return true
  }

  function findTeamTask(tasks, targetId) {
    if (!targetId || typeof targetId !== 'string') return null
    return (
      tasks.find((entry) => {
        if (!entry) return false
        if (entry.id === targetId || entry.taskId === targetId) return true
        if (typeof entry.id === 'string' && formatTaskId(entry.id) === targetId) return true
        if (typeof entry.taskId === 'string' && formatTaskId(entry.taskId) === targetId) return true
        return false
      }) ?? null
    )
  }

  function taskForTeam(teamId, taskId) {
    const tasks = db.teamTasks[teamId] ?? []
    const task = findTeamTask(tasks, taskId)
    if (!task) throw httpError(404, 'Task not found')
    return task
  }

  function canEditTask(team, task, userId) {
    if (team.ownerId === userId || task.createdBy === userId) return true
    if (task.assigneeId === 'all' || task.assigneeId === userId) return true
    if (Array.isArray(task.assigneeIds)) {
      return task.assigneeIds.includes('all') || task.assigneeIds.includes(userId)
    }
    return false
  }

  function canDeleteTask(team, task, userId) {
    return memberIds(team.id).has(userId)
  }

  function validateAssigneeIds(teamId, assigneeIds, fallbackAssigneeId) {
    if (assigneeIds === undefined) {
      if (fallbackAssigneeId !== undefined) {
        if (typeof fallbackAssigneeId !== 'string' || !fallbackAssigneeId) {
          throw httpError(422, 'Assignee must be a non-empty string')
        }
        if (fallbackAssigneeId === 'all') return ['all']
        if (!memberIds(teamId).has(fallbackAssigneeId)) {
          throw httpError(400, 'That person is not on this team')
        }
        return [fallbackAssigneeId]
      }
      return undefined
    }

    if (!Array.isArray(assigneeIds)) {
      throw httpError(422, 'Assignees must be an array')
    }
    if (assigneeIds.length === 0) {
      throw httpError(422, 'At least one assignee is required')
    }
    const validMemberIds = memberIds(teamId)
    const normalized = []
    for (const id of assigneeIds) {
      if (typeof id !== 'string' || !id) {
        throw httpError(422, 'Each assignee must be a non-empty string')
      }
      if (id === 'all') {
        if (!normalized.includes('all')) normalized.push('all')
      } else {
        if (!validMemberIds.has(id)) {
          throw httpError(400, `Person ${id} is not on this team`)
        }
        if (!normalized.includes(id)) normalized.push(id)
      }
    }
    return normalized
  }

  /** Any team member may tick a task, move its progress bar, or check off subtasks. */
  function isProgressPatch(body) {
    if (!body || typeof body !== 'object') return false
    const keys = Object.keys(body)
    return keys.length > 0 && keys.every((key) => key === 'progress' || key === 'done' || key === 'subtasks')
  }

  function patchTeamTask(team, task, body, user) {
    const next = { ...task }

    if (body.text !== undefined) next.text = validateText(body.text)
    if (body.priority !== undefined) next.priority = validatePriority(body.priority)
    if (body.notes !== undefined) next.notes = validateNotes(body.notes)
    if (body.subtasks !== undefined) {
      const subtasks = validateSubtasks(body.subtasks, 'Subtasks')
      if (subtasks !== undefined) next.subtasks = subtasks
      else delete next.subtasks
    }
    if (body.tags !== undefined) {
      const tags = validateTags(body.tags, 'Tags')
      if (tags !== undefined) next.tags = tags
      else delete next.tags
    }

    const clearingDueDate = body.dueDate === null
    const nextDueDate =
      body.dueDate !== undefined ? validateDueDate(body.dueDate) : (task.dueDate ?? null)
    let nextDueTime
    if (body.dueTime !== undefined) {
      nextDueTime = validateDueTime(body.dueTime, nextDueDate)
    } else if (clearingDueDate || !nextDueDate) {
      nextDueTime = null
    } else {
      nextDueTime = task.dueTime ?? null
    }
    next.dueDate = nextDueDate
    next.dueTime = nextDueTime

    let progress =
      typeof task.progress === 'number' && Number.isFinite(task.progress)
        ? task.progress
        : task.done
          ? 100
          : 0
    if (body.done !== undefined && body.progress === undefined) {
      progress = validateDone(body.done) ? 100 : 0
    }
    if (body.progress !== undefined) progress = validateProgress(body.progress)
    next.progress = progress
    next.done = progress === 100
    next.completedAt = next.done
      ? (typeof body.completedAt === 'string' ? body.completedAt : task.completedAt || localDateKey(new Date()))
      : null

    if (body.assigneeIds !== undefined || body.assigneeId !== undefined) {
      const validated = validateAssigneeIds(team.id, body.assigneeIds, body.assigneeId)
      if (validated) {
        next.assigneeIds = validated
        next.assigneeId = validated[0] || user.id
      }
    }

    const dueAt = validateDueAt(body.dueAt, nextDueDate, nextDueTime)
    if (dueAt !== undefined) next.dueAt = dueAt
    const dueTimeZone = validateDueTimeZone(body.dueTimeZone, nextDueDate, nextDueTime)
    if (dueTimeZone !== undefined) next.dueTimeZone = dueTimeZone
    if (!nextDueDate || !nextDueTime) {
      delete next.dueAt
      delete next.dueTimeZone
    }

    if (typeof body.category === 'string') next.category = body.category.slice(0, 100)
    if (typeof body.originalDueDate === 'string') next.originalDueDate = body.originalDueDate
    if (typeof body.dateShifted === 'string') next.dateShifted = body.dateShifted
    if (typeof body.deadline === 'string') next.deadline = body.deadline
    if (typeof body.completedAt === 'string') next.completedAt = body.completedAt
    if (body.completedAt === null) next.completedAt = null
    if (typeof body.repeatedTask === 'string') {
      next.repeatedTask = RECURRENCE_CADENCES.has(body.repeatedTask) ? body.repeatedTask : 'None'
      if (next.repeatedTask !== 'None' && !next.recurrenceId) {
        next.recurrenceId = task.id
      }
      if (next.repeatedTask === 'None') {
        next.recurrenceSpawned = false
      }
    }
    if (typeof body.recurrenceId === 'string') next.recurrenceId = body.recurrenceId.slice(0, 64)
    if (typeof body.recurrenceSpawned === 'boolean') next.recurrenceSpawned = body.recurrenceSpawned
    if (typeof body.shiftCount === 'number') next.shiftCount = body.shiftCount
    if (typeof body.shiftDays === 'number') next.shiftDays = body.shiftDays
    if (typeof body.shiftReason === 'string') next.shiftReason = body.shiftReason.slice(0, 100)

    const version = Number.isFinite(task.version) ? Math.max(1, task.version) : 1
    next.version = version + 1
    next.updatedAt = Date.now()
    return next
  }

  function validateTeamName(value) {
    const name = typeof value === 'string' ? value.trim() : ''
    if (!name) throw httpError(400, 'Team name is required')
    if (name.length > MAX_TEAM_NAME) {
      throw httpError(400, `Team name must be ${MAX_TEAM_NAME} characters or fewer`)
    }
    return name
  }

  /* -------------------------------- routes ------------------------------- */

  async function handle(req, res) {
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (!url.pathname.startsWith('/api/')) return false

    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        const origin = req.headers.origin
        if (origin) {
          let originHost = null
          try {
            originHost = new URL(origin).host
          } catch {
            originHost = null
          }
          if (originHost !== req.headers.host) {
            send(res, 403, { error: 'Origin not allowed' })
            return true
          }
        }
      }

      if (prune()) store.save()

      const route = `${req.method} ${url.pathname}`

      switch (route) {
        case 'POST /api/auth/register': {
          const body = await readJsonBody(req)
          const email = normalizeEmail(body.email)
          const password = typeof body.password === 'string' ? body.password : ''
          validateCredentials(email, password)

          if (db.users.some((user) => user.email === email)) {
            send(res, 409, { error: 'An account with that email already exists' })
            return true
          }

          const { salt, hash } = hashPassword(password)
          const user = { id: randomUUID(), email, salt, hash, createdAt: Date.now() }
          const recoveryKey = assignRecoveryKey(user)
          db.users.push(user)
          claimInvites(user)
          const token = startSession(user)
          store.save()

          send(
            res,
            201,
            { user: publicUser(user), recoveryKey },
            { 'Set-Cookie': sessionCookie(token, SESSION_TTL_MS / 1000) },
          )
          return true
        }

        case 'POST /api/auth/login': {
          const body = await readJsonBody(req)
          const email = normalizeEmail(body.email)
          const password = typeof body.password === 'string' ? body.password : ''

          if (!EMAIL_RE.test(email) || !password) {
            send(res, 400, { error: 'Email and password are required' })
            return true
          }
          if (loginLimiter.isLimited(email)) {
            send(res, 429, { error: 'Too many attempts. Try again in a few minutes.' })
            return true
          }

          const user = db.users.find((entry) => entry.email === email)
          if (!user || !verifyPassword(password, user.salt, user.hash)) {
            loginLimiter.record(email)
            send(res, 401, { error: 'Incorrect email or password' })
            return true
          }

          loginLimiter.clear(email)
          claimInvites(user)
          const token = startSession(user)
          store.save()

          send(res, 200, { user: publicUser(user) }, { 'Set-Cookie': sessionCookie(token, SESSION_TTL_MS / 1000) })
          return true
        }

        case 'POST /api/auth/logout': {
          const token = readCookie(req.headers.cookie, COOKIE_NAME)
          if (token) {
            const tokenHash = hashToken(token)
            const before = db.sessions.length
            db.sessions = db.sessions.filter((entry) => entry.tokenHash !== tokenHash)
            if (db.sessions.length !== before) store.save()
          }
          send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie('', 0) })
          return true
        }

        case 'GET /api/auth/me': {
          const user = userFromRequest(req)
          if (!user) {
            send(res, 401, { error: 'Not signed in' })
            return true
          }
          send(res, 200, { user: publicUser(user) })
          return true
        }

        case 'GET /api/auth/reset-capabilities': {
          const emailConfigured = hasOutOfBandMailer()
          const loopbackConsole =
            !emailConfigured &&
            !desktopApp &&
            isLoopbackOrigin(resolveAppOrigin()) &&
            isLoopbackClient(req)
          send(res, 200, {
            emailConfigured,
            loopbackConsole,
            desktopApp: Boolean(desktopApp),
            canConfigureSmtp: canConfigureLocalSmtp(req),
            recoveryKeySupported: true,
          })
          return true
        }

        case 'POST /api/auth/forgot': {
          const ip = clientIpFromRequest(req)
          if (forgotIpLimiter.isLimited(ip)) {
            send(res, 429, { error: 'Too many reset requests. Try again in a few minutes.' })
            return true
          }
          forgotIpLimiter.record(ip)

          // Fail closed on desktop builds (no terminal) or public hosts unless out-of-band delivery exists.
          if (
            !hasOutOfBandMailer() &&
            (desktopApp || !isLoopbackOrigin(resolveAppOrigin()) || !isLoopbackClient(req))
          ) {
            send(res, 503, {
              error: desktopApp
                ? 'Email reset is not configured in this desktop app yet. Use your Personal Recovery Key below, or set up free email reset inside Account Security after signing in.'
                : 'Password reset email delivery is not configured on this server.',
            })
            return true
          }

          const body = await readJsonBody(req)
          const email = normalizeEmail(body.email)
          if (!EMAIL_RE.test(email)) {
            send(res, 400, { error: 'Enter a valid email address' })
            return true
          }

          const user = db.users.find((entry) => entry.email === email)
          const now = Date.now()
          const lastSentAt = forgotEmailCooldown.get(email) ?? 0
          const cooledDown = now - lastSentAt >= FORGOT_COOLDOWN_MS

          // Always return the same neutral response to prevent account enumeration.
          if (user && cooledDown) {
            const token = newToken()
            const resetId = randomUUID()
            db.resets = db.resets.filter((reset) => reset.userId !== user.id)
            db.resets.push({
              id: resetId,
              userId: user.id,
              tokenHash: hashToken(token),
              createdAt: now,
              expiresAt: now + RESET_TTL_MS,
              used: false,
            })
            store.save()
            forgotEmailCooldown.set(email, now)
            try {
              await deliverResetToken(token, user.email)
            } catch (error) {
              // Revoke unmailed reset token cleanly without leaking account existence.
              db.resets = db.resets.filter((reset) => reset.id !== resetId)
              store.save()
              console.error('[auth] failed to send reset email', error?.message ?? error)
            }
          }

          send(res, 200, {
            ok: true,
            message: 'If an account matches that email, reset instructions have been sent.',
          })
          return true
        }

        case 'POST /api/auth/reset': {
          const ip = clientIpFromRequest(req)
          if (resetIpLimiter.isLimited(ip)) {
            send(res, 429, { error: 'Too many reset attempts. Try again in a few minutes.' })
            return true
          }

          const body = await readJsonBody(req)
          const token = typeof body.token === 'string' ? body.token.trim() : ''
          const password = typeof body.password === 'string' ? body.password : ''

          if (!token) {
            send(res, 400, { error: 'Reset token is required' })
            return true
          }
          validatePassword(password)

          const tokenHash = hashToken(token)
          const reset = db.resets.find((entry) => entry.tokenHash === tokenHash)
          if (!reset || reset.used || reset.expiresAt <= Date.now()) {
            resetIpLimiter.record(ip)
            send(res, 400, { error: 'That reset link or token is invalid or has expired' })
            return true
          }

          const user = db.users.find((entry) => entry.id === reset.userId)
          if (!user) {
            resetIpLimiter.record(ip)
            send(res, 400, { error: 'That reset link or token is invalid or has expired' })
            return true
          }

          applyPasswordUpdate(user, password, ip)
          store.save()

          await deliverPasswordChangedAlert(user.email)

          send(res, 200, { ok: true })
          return true
        }

        case 'POST /api/auth/recover': {
          const ip = clientIpFromRequest(req)
          if (resetIpLimiter.isLimited(ip)) {
            send(res, 429, { error: 'Too many recovery attempts. Try again in a few minutes.' })
            return true
          }

          const body = await readJsonBody(req)
          const email = normalizeEmail(body.email)
          const recoveryKey = normalizeRecoveryKey(body.recoveryKey)
          const password = typeof body.password === 'string' ? body.password : ''

          if (!EMAIL_RE.test(email)) {
            send(res, 400, { error: 'Enter a valid email address' })
            return true
          }
          if (!recoveryKey) {
            send(res, 400, { error: 'Enter your personal recovery key' })
            return true
          }
          validatePassword(password)

          const user = db.users.find((entry) => entry.email === email)
          if (
            !user ||
            !user.recoverySalt ||
            !user.recoveryHash ||
            !verifyPassword(recoveryKey, user.recoverySalt, user.recoveryHash)
          ) {
            resetIpLimiter.record(ip)
            send(res, 400, { error: 'Incorrect email or recovery key' })
            return true
          }

          const nextRecoveryKey = assignRecoveryKey(user)
          applyPasswordUpdate(user, password, ip)
          store.save()

          await deliverPasswordChangedAlert(user.email)

          send(res, 200, { ok: true, recoveryKey: nextRecoveryKey })
          return true
        }

        case 'POST /api/auth/recovery-key': {
          const user = userFromRequest(req)
          if (!user) {
            send(res, 401, { error: 'Not signed in' })
            return true
          }

          const body = await readJsonBody(req)
          const currentPassword =
            typeof body.currentPassword === 'string' ? body.currentPassword : ''
          if (!currentPassword || !verifyPassword(currentPassword, user.salt, user.hash)) {
            send(res, 401, { error: 'Current password is incorrect' })
            return true
          }

          const recoveryKey = assignRecoveryKey(user)
          store.save()
          send(res, 200, { recoveryKey, user: publicUser(user) })
          return true
        }

        case 'GET /api/auth/smtp': {
          const user = userFromRequest(req)
          if (!user) {
            send(res, 401, { error: 'Not signed in' })
            return true
          }
          send(res, 200, {
            configured: Boolean(runtimeSmtp),
            source: envSmtp ? 'env' : runtimeSmtp ? 'saved' : 'none',
            host: runtimeSmtp?.host ?? '',
            port: runtimeSmtp?.port ?? 587,
            secure: Boolean(runtimeSmtp?.secure),
            user: runtimeSmtp?.user ?? '',
            from: runtimeSmtp?.from ?? '',
            canConfigure: canConfigureLocalSmtp(req) && !envSmtp,
          })
          return true
        }

        case 'PUT /api/auth/smtp': {
          const user = userFromRequest(req)
          if (!user) {
            send(res, 401, { error: 'Not signed in' })
            return true
          }
          if (!canConfigureLocalSmtp(req)) {
            send(res, 403, { error: 'SMTP settings can only be changed on local desktop instances' })
            return true
          }
          if (envSmtp) {
            send(res, 400, { error: 'SMTP is controlled by environment variables on this server' })
            return true
          }

          const body = await readJsonBody(req)
          const currentPassword =
            typeof body.currentPassword === 'string' ? body.currentPassword : ''
          if (!currentPassword || !verifyPassword(currentPassword, user.salt, user.hash)) {
            send(res, 401, { error: 'Current password is incorrect' })
            return true
          }

          let nextConfig
          try {
            nextConfig = normalizeSmtpConfig(body)
          } catch (error) {
            send(res, 400, { error: error?.message || 'Invalid SMTP configuration' })
            return true
          }

          if (body.verify !== false) {
            try {
              await sendMail({
                config: nextConfig,
                to: user.email,
                subject: 'SAATHI — Password Reset Email Connected',
                text: 'This confirmation email verifies that your SAATHI desktop app can send password reset links to your inbox.',
              })
            } catch (error) {
              send(res, 400, {
                error: `SMTP test failed: ${error?.message || 'Could not connect to SMTP server'}`,
              })
              return true
            }
          }

          runtimeSmtp = saveSmtpConfig(dataDir, nextConfig)
          send(res, 200, {
            ok: true,
            configured: true,
            host: runtimeSmtp.host,
            port: runtimeSmtp.port,
            secure: runtimeSmtp.secure,
            user: runtimeSmtp.user,
            from: runtimeSmtp.from,
          })
          return true
        }

        case 'GET /api/me/assigned-tasks': {
          const user = userFromRequest(req)
          if (!user) {
            send(res, 401, { error: 'Not signed in' })
            return true
          }

          const assigned = []
          for (const team of db.teams) {
            if (!membershipFor(team.id, user.id)) continue
            for (const task of db.teamTasks[team.id] ?? []) {
              const isAssigned =
                task.assigneeId === user.id ||
                task.assigneeId === 'all' ||
                task.assigneeIds?.includes('all') ||
                task.assigneeIds?.includes(user.id)
              if (!isAssigned) continue
              assigned.push({ ...task, teamId: team.id, teamName: team.name })
            }
          }

          assigned.sort((a, b) => {
            if (a.done !== b.done) return a.done ? 1 : -1
            const aKey = a.dueDate ?? '9999-99-99'
            const bKey = b.dueDate ?? '9999-99-99'
            return aKey.localeCompare(bKey) || a.createdAt - b.createdAt
          })

          send(res, 200, { tasks: assigned })
          return true
        }

        case 'GET /api/tasks': {
          const user = userFromRequest(req)
          if (!user) {
            send(res, 401, { error: 'Not signed in' })
            return true
          }
          const currentTasks = db.tasks[user.id] ?? []
          const rolled = rolloverRecurringTasksOnServer(currentTasks, new Date())
          let revision = db.revisions.personal[user.id] ?? 0
          if (rolled.changed) {
            db.tasks[user.id] = rolled.tasks
            revision += 1
            db.revisions.personal[user.id] = revision
            store.save()
          }
          send(res, 200, { tasks: db.tasks[user.id] ?? [], revision })
          return true
        }

        case 'PUT /api/tasks': {
          const user = userFromRequest(req)
          if (!user) {
            send(res, 401, { error: 'Not signed in' })
            return true
          }

          const body = await readJsonBody(req)
          if (!Array.isArray(body.tasks)) {
            send(res, 400, { error: 'tasks must be an array' })
            return true
          }
          if (body.tasks.length > MAX_TASKS) {
            send(res, 400, { error: `You can have at most ${MAX_TASKS} tasks` })
            return true
          }

          const currentRevision = db.revisions.personal[user.id] ?? 0
          const expectedRevision = parseIfMatch(req.headers['if-match'])
          if (expectedRevision === null) {
            throw httpError(428, 'A current revision is required')
          } else if (expectedRevision !== currentRevision) {
            throw httpError(409, 'Tasks changed elsewhere', {
              tasks: db.tasks[user.id] ?? [],
              revision: currentRevision,
            })
          }

          const tasks = body.tasks.map(validatePersonalTask)
          db.tasks[user.id] = tasks
          const revision = currentRevision + 1
          db.revisions.personal[user.id] = revision
          store.save()

          send(res, 200, { tasks, revision }, { ETag: `"${revision}"` })
          return true
        }

        case 'POST /api/predict': {
          const user = userFromRequest(req)
          if (!user) {
            send(res, 401, { error: 'Not signed in' })
            return true
          }
          const body = await readJsonBody(req)
          assertObjectBody(body)
          const prediction = predictTaskDelay(body, db.tasks[user.id] ?? [])
          send(res, 200, { prediction })
          return true
        }
      }

      /* ------------------------------ teams ------------------------------ */

      if (url.pathname === '/api/teams') {
        const user = userFromRequest(req)
        if (!user) {
          send(res, 401, { error: 'Not signed in' })
          return true
        }

        if (req.method === 'GET') {
          send(res, 200, { teams: teamsForUser(user.id) })
          return true
        }

        if (req.method === 'POST') {
          const body = await readJsonBody(req)
          const name = validateTeamName(body.name)

          const owned = db.teams.filter((team) => team.ownerId === user.id).length
          if (owned >= MAX_TEAMS_PER_USER) {
            send(res, 400, { error: `You can host at most ${MAX_TEAMS_PER_USER} teams` })
            return true
          }

          const team = { id: randomUUID(), name, ownerId: user.id, createdAt: Date.now() }
          db.teams.push(team)
          db.memberships.push({ teamId: team.id, userId: user.id, joinedAt: Date.now() })
          store.save()

          send(res, 201, { team: teamView(team, user.id) })
          return true
        }
      }

      let match = url.pathname.match(/^\/api\/teams\/([^/]+)$/)
      if (match) {
        const user = userFromRequest(req)
        if (!user) {
          send(res, 401, { error: 'Not signed in' })
          return true
        }
        const team = teamForMember(match[1], user.id)

        if (req.method === 'PATCH') {
          requireHost(team, user)
          const body = await readJsonBody(req)
          team.name = validateTeamName(body.name)
          store.save()
          send(res, 200, { team: teamView(team, user.id) })
          return true
        }

        if (req.method === 'DELETE') {
          requireHost(team, user)
          db.teams = db.teams.filter((entry) => entry.id !== team.id)
          db.memberships = db.memberships.filter((entry) => entry.teamId !== team.id)
          db.teamInvites = db.teamInvites.filter((entry) => entry.teamId !== team.id)
          delete db.teamTasks[team.id]
          if (db.teamActivity) delete db.teamActivity[team.id]
          store.save()
          send(res, 200, { ok: true })
          return true
        }
      }

      match = url.pathname.match(/^\/api\/teams\/([^/]+)\/members$/)
      if (match && req.method === 'POST') {
        const user = userFromRequest(req)
        if (!user) {
          send(res, 401, { error: 'Not signed in' })
          return true
        }
        const team = teamForMember(match[1], user.id)
        requireHost(team, user)

        const body = await readJsonBody(req)
        const email = normalizeEmail(body.email)
        if (!EMAIL_RE.test(email)) throw httpError(400, 'Enter a valid email address')
        if (email === user.email) throw httpError(400, 'You are already on this team')

        const existingUser = db.users.find((entry) => entry.email === email)
        if (existingUser && membershipFor(team.id, existingUser.id)) {
          throw httpError(409, 'That person is already on this team')
        }
        if (db.teamInvites.some((entry) => entry.teamId === team.id && entry.email === email)) {
          throw httpError(409, 'That email has already been invited')
        }

        const seats = memberIds(team.id).size + db.teamInvites.filter((entry) => entry.teamId === team.id).length
        if (seats >= MAX_TEAM_MEMBERS) {
          throw httpError(400, `A team can have at most ${MAX_TEAM_MEMBERS} people`)
        }

        if (existingUser) {
          db.memberships.push({ teamId: team.id, userId: existingUser.id, joinedAt: Date.now() })
          recordTeamActivity(team.id, user, 'added member', undefined, email)
        } else {
          db.teamInvites.push({
            id: randomUUID(),
            teamId: team.id,
            email,
            invitedBy: user.id,
            createdAt: Date.now(),
          })
        }

        store.save()
        send(res, 200, {
          team: teamView(team, user.id),
          status: existingUser ? 'member' : 'invited',
        })
        return true
      }

      match = url.pathname.match(/^\/api\/teams\/([^/]+)\/members\/([^/]+)$/)
      if (match && req.method === 'DELETE') {
        const user = userFromRequest(req)
        if (!user) {
          send(res, 401, { error: 'Not signed in' })
          return true
        }
        const team = teamForMember(match[1], user.id)
        requireHost(team, user)

        const targetId = match[2]
        if (targetId === team.ownerId) throw httpError(400, 'The host cannot be removed')
        if (!membershipFor(team.id, targetId)) throw httpError(404, 'That person is not on this team')

        db.memberships = db.memberships.filter(
          (entry) => !(entry.teamId === team.id && entry.userId === targetId),
        )
        // Keep their work on the board, but free it up for reassignment.
        for (const task of db.teamTasks[team.id] ?? []) {
          if (task.assigneeId === targetId) task.assigneeId = team.ownerId
          if (Array.isArray(task.assigneeIds)) {
            task.assigneeIds = task.assigneeIds.filter((id) => id !== targetId)
            if (task.assigneeIds.length === 0) task.assigneeIds = [team.ownerId]
            task.assigneeId = task.assigneeIds[0]
          }
        }
        store.save()
        send(res, 200, { team: teamView(team, user.id) })
        return true
      }

      match = url.pathname.match(/^\/api\/teams\/([^/]+)\/invites\/([^/]+)$/)
      if (match && req.method === 'DELETE') {
        const user = userFromRequest(req)
        if (!user) {
          send(res, 401, { error: 'Not signed in' })
          return true
        }
        const team = teamForMember(match[1], user.id)
        requireHost(team, user)

        const before = db.teamInvites.length
        db.teamInvites = db.teamInvites.filter(
          (entry) => !(entry.teamId === team.id && entry.id === match[2]),
        )
        if (db.teamInvites.length !== before) store.save()
        send(res, 200, { team: teamView(team, user.id) })
        return true
      }

      match = url.pathname.match(/^\/api\/teams\/([^/]+)\/leave$/)
      if (match && req.method === 'POST') {
        const user = userFromRequest(req)
        if (!user) {
          send(res, 401, { error: 'Not signed in' })
          return true
        }
        const team = teamForMember(match[1], user.id)
        if (team.ownerId === user.id) {
          throw httpError(400, 'The host cannot leave. Delete the team instead.')
        }

        db.memberships = db.memberships.filter(
          (entry) => !(entry.teamId === team.id && entry.userId === user.id),
        )
        for (const task of db.teamTasks[team.id] ?? []) {
          if (task.assigneeId === user.id) task.assigneeId = team.ownerId
          if (Array.isArray(task.assigneeIds)) {
            task.assigneeIds = task.assigneeIds.filter((id) => id !== user.id)
            if (task.assigneeIds.length === 0) task.assigneeIds = [team.ownerId]
            task.assigneeId = task.assigneeIds[0]
          }
        }
        store.save()
        send(res, 200, { ok: true })
        return true
      }

      match = url.pathname.match(/^\/api\/teams\/([^/]+)\/tasks$/)
      if (match) {
        const user = userFromRequest(req)
        if (!user) {
          send(res, 401, { error: 'Not signed in' })
          return true
        }
        const team = teamForMember(match[1], user.id)

        if (req.method === 'GET') {
          const currentTasks = db.teamTasks[team.id] ?? []
          const rolled = rolloverRecurringTasksOnServer(currentTasks, new Date(), { isTeam: true })
          if (rolled.changed) {
            db.teamTasks[team.id] = rolled.tasks
            bumpTeamRevision(team.id)
            store.save()
          }
          send(res, 200, { tasks: db.teamTasks[team.id] ?? [] })
          return true
        }

        if (req.method === 'POST') {
          const body = await readJsonBody(req)
          assertObjectBody(body)
          assertKnownKeys(body, TEAM_TASK_CREATE_KEYS)

          let assigneeIds = [user.id]
          if (body.assigneeIds !== undefined || body.assigneeId !== undefined) {
            const validated = validateAssigneeIds(team.id, body.assigneeIds, body.assigneeId)
            if (validated) assigneeIds = validated
          }
          const assigneeId = assigneeIds[0] || user.id

          const text = validateText(body.text)
          const priority = body.priority === undefined ? 'medium' : validatePriority(body.priority)
          const dueDate = body.dueDate === undefined ? null : validateDueDate(body.dueDate)
          const dueTime = body.dueTime === undefined ? null : validateDueTime(body.dueTime, dueDate)
          const notes = body.notes === undefined ? '' : validateNotes(body.notes)
          const progress = body.progress === undefined ? 0 : validateProgress(body.progress)

          const tasks = db.teamTasks[team.id] ?? []
          if (tasks.length >= MAX_TASKS) {
            throw httpError(400, `A team can have at most ${MAX_TASKS} tasks`)
          }

          const now = Date.now()
          const newTaskId = generateTaskId()
          const task = {
            id: newTaskId,
            taskId: newTaskId,
            text,
            done: progress === 100,
            priority,
            dueDate,
            dueTime,
            progress,
            notes,
            createdAt: now,
            version: 1,
            createdBy: user.id,
            assigneeId,
            assigneeIds,
            updatedAt: now,
          }
          const dueAt = validateDueAt(body.dueAt, dueDate, dueTime)
          if (dueAt !== undefined) task.dueAt = dueAt
          const dueTimeZone = validateDueTimeZone(body.dueTimeZone, dueDate, dueTime)
          if (dueTimeZone !== undefined) task.dueTimeZone = dueTimeZone
          const subtasks = validateSubtasks(body.subtasks, 'Subtasks')
          if (subtasks !== undefined) task.subtasks = subtasks
          const tags = validateTags(body.tags, 'Tags')
          if (tags !== undefined) task.tags = tags

          if (typeof body.category === 'string') task.category = body.category.slice(0, 100)
          if (typeof body.originalDueDate === 'string') task.originalDueDate = body.originalDueDate
          if (typeof body.dateShifted === 'string') task.dateShifted = body.dateShifted
          if (typeof body.deadline === 'string') task.deadline = body.deadline
          if (typeof body.completedAt === 'string') task.completedAt = body.completedAt
          if (typeof body.repeatedTask === 'string') {
            task.repeatedTask = RECURRENCE_CADENCES.has(body.repeatedTask) ? body.repeatedTask : 'None'
            if (task.repeatedTask !== 'None') {
              task.recurrenceId =
                typeof body.recurrenceId === 'string' && body.recurrenceId.trim()
                  ? body.recurrenceId.slice(0, 64)
                  : newTaskId
            }
          }
          if (typeof body.recurrenceId === 'string' && !task.recurrenceId) {
            task.recurrenceId = body.recurrenceId.slice(0, 64)
          }
          if (typeof body.recurrenceSpawned === 'boolean') task.recurrenceSpawned = body.recurrenceSpawned
          if (typeof body.shiftCount === 'number') task.shiftCount = body.shiftCount
          if (typeof body.shiftDays === 'number') task.shiftDays = body.shiftDays
          if (typeof body.shiftReason === 'string') task.shiftReason = body.shiftReason.slice(0, 100)

          tasks.push(task)
          db.teamTasks[team.id] = tasks
          bumpTeamRevision(team.id)
          recordTeamActivity(team.id, user, 'created task', task.text)
          store.save()

          send(res, 201, { task })
          return true
        }
      }

      match = url.pathname.match(/^\/api\/teams\/([^/]+)\/activity$/)
      if (match && req.method === 'GET') {
        const user = userFromRequest(req)
        if (!user) {
          send(res, 401, { error: 'Not signed in' })
          return true
        }
        const team = teamForMember(match[1], user.id)
        send(res, 200, { activity: (db.teamActivity && db.teamActivity[team.id]) ?? [] })
        return true
      }

      match = url.pathname.match(/^\/api\/teams\/([^/]+)\/tasks\/([^/]+)$/)
      if (match) {
        const user = userFromRequest(req)
        if (!user) {
          send(res, 401, { error: 'Not signed in' })
          return true
        }
        const team = teamForMember(match[1], user.id)
        const tasks = db.teamTasks[team.id] ?? []
        const taskId = match[2]
        const task = findTeamTask(tasks, taskId)

        if (!task) {
          if (req.method === 'DELETE') {
            send(res, 200, { ok: true, deleted: true })
            return true
          }
          throw httpError(404, 'Task not found')
        }

        if (req.method === 'PATCH') {
          const expectedVersion = parseIfMatch(req.headers['if-match'])
          if (expectedVersion === null) throw httpError(428, 'A current version is required')
          if (expectedVersion !== task.version) {
            throw httpError(409, 'This task changed elsewhere', { task })
          }
        }

        if (req.method === 'PATCH') {
          const body = await readJsonBody(req)
          assertObjectBody(body)
          assertKnownKeys(body, TEAM_TASK_PATCH_KEYS)
          if (!canEditTask(team, task, user.id) && !isProgressPatch(body)) {
            throw httpError(403, 'Only the assignee or the team host can change task details')
          }
          const next = patchTeamTask(team, task, body, user)
          const index = tasks.findIndex((entry) => entry.id === task.id)
          tasks[index] = next
          db.teamTasks[team.id] = tasks
          bumpTeamRevision(team.id)

          let action = 'updated task'
          let detail
          if (!task.done && next.done) {
            action = 'completed task'
          } else if (task.done && !next.done) {
            action = 'reopened task'
          } else if (body.shiftReason || (body.dueDate && body.dueDate !== task.dueDate)) {
            action = 'shifted deadline'
            detail = next.dueDate ? `due ${next.dueDate}` : undefined
          } else if (body.assigneeIds !== undefined || body.assigneeId !== undefined) {
            action = 'reassigned task'
          } else if (body.progress !== undefined && body.progress !== task.progress) {
            action = 'updated progress'
            detail = `${next.progress}%`
          } else if (body.priority !== undefined && body.priority !== task.priority) {
            action = 'changed priority'
            detail = next.priority
          } else if (body.category !== undefined && body.category !== task.category) {
            action = 'changed category'
            detail = next.category
          }
          recordTeamActivity(team.id, user, action, next.text, detail)

          store.save()
          send(res, 200, { task: next }, { ETag: `"${next.version}"` })
          return true
        }

        if (req.method === 'DELETE') {
          if (!canDeleteTask(team, task, user.id)) {
            throw httpError(403, 'Only team members can delete this task')
          }
          db.teamTasks[team.id] = tasks.filter((entry) => {
            if (entry === task || entry.id === task.id) return false
            if (taskId && (entry.id === taskId || entry.taskId === taskId)) return false
            if (taskId && typeof entry.id === 'string' && formatTaskId(entry.id) === taskId) return false
            if (taskId && typeof entry.taskId === 'string' && formatTaskId(entry.taskId) === taskId) return false
            return true
          })
          bumpTeamRevision(team.id)
          recordTeamActivity(team.id, user, 'deleted task', task.text)
          store.save()
          send(res, 200, { ok: true })
          return true
        }
      }

      if (url.pathname.startsWith('/api/')) {
        send(res, 404, { error: 'Not found' })
        return true
      }
      return false
    } catch (error) {
      // The client may have disconnected while an async handler was running.
      const canRespond = responseWritable(res)
      if (error && typeof error.status === 'number') {
        if (canRespond) send(res, error.status, { ...(error.details ?? {}), error: error.message })
        return true
      }
      if (error?.message && error.message.includes('Database is locked')) {
        if (canRespond) {
          send(res, 503, {
            error: 'Database is locked by another server process. Please stop any duplicate server instances.',
          })
        }
        return true
      }
      console.error('[api] unexpected error', error)
      if (canRespond) send(res, 500, { error: 'Something went wrong on the server' })
      return true
    }
  }

  return { handle, store }
}
