import { randomUUID } from 'node:crypto'
import { createStore } from './store.mjs'
import {
  MIN_PASSWORD_LENGTH,
  RESET_TTL_MS,
  SESSION_TTL_MS,
  hashPassword,
  hashToken,
  newToken,
  verifyPassword,
} from './auth.mjs'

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
const PRIORITIES = new Set(['low', 'medium', 'high'])

function httpError(status, message) {
  const error = new Error(message)
  error.status = status
  return error
}

function send(res, status, payload, headers = {}) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
    ...headers,
  })
  res.end(body)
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
  return { id: user.id, email: user.email, createdAt: user.createdAt }
}

/** Mirrors the client's parser so stored data can never drift out of shape. */
function sanitizeTask(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.text !== 'string') return null

  const text = raw.text.trim().slice(0, MAX_TEXT)
  if (!text) return null

  const dueDate = typeof raw.dueDate === 'string' && DATE_RE.test(raw.dueDate) ? raw.dueDate : null

  const progress =
    typeof raw.progress === 'number' && Number.isFinite(raw.progress)
      ? Math.min(100, Math.max(0, Math.round(raw.progress)))
      : raw.done
        ? 100
        : 0

  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 64) : randomUUID(),
    text,
    done: progress === 100,
    priority: PRIORITIES.has(raw.priority) ? raw.priority : 'medium',
    dueDate,
    dueTime: dueDate && typeof raw.dueTime === 'string' && TIME_RE.test(raw.dueTime) ? raw.dueTime : null,
    progress,
    notes: typeof raw.notes === 'string' ? raw.notes.slice(0, MAX_NOTES) : '',
    createdAt:
      typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt)
        ? raw.createdAt
        : Date.now(),
  }
}

function coerceProgress(task, body) {
  let progress =
    typeof task.progress === 'number' ? task.progress : task.done ? 100 : 0

  if (body.progress !== undefined) {
    if (typeof body.progress !== 'number' || !Number.isFinite(body.progress)) {
      throw httpError(400, 'Progress must be a number')
    }
    progress = Math.min(100, Math.max(0, Math.round(body.progress)))
  } else if (body.done !== undefined) {
    progress = body.done ? 100 : 0
  }

  return progress
}

/**
 * @param {{ dataDir: string, appOrigin?: string, onResetToken?: (token: string, email: string) => void }} options
 */
export function createApi({ dataDir, appOrigin = 'http://localhost:5173', onResetToken } = {}) {
  const store = createStore({ dataDir })
  const db = store.data
  const loginAttempts = new Map()

  function prune() {
    const now = Date.now()
    const sessions = db.sessions.filter((session) => session.expiresAt > now)
    const resets = db.resets.filter((reset) => reset.expiresAt > now)
    const changed = sessions.length !== db.sessions.length || resets.length !== db.resets.length
    db.sessions = sessions
    db.resets = resets
    return changed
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

  function isThrottled(email) {
    const entry = loginAttempts.get(email)
    if (!entry) return false
    if (Date.now() > entry.resetAt) {
      loginAttempts.delete(email)
      return false
    }
    return entry.count >= MAX_ATTEMPTS
  }

  function noteFailure(email) {
    const entry = loginAttempts.get(email)
    if (!entry || Date.now() > entry.resetAt) {
      loginAttempts.set(email, { count: 1, resetAt: Date.now() + ATTEMPT_WINDOW_MS })
    } else {
      entry.count += 1
    }
  }

  function validateCredentials(email, password) {
    if (!EMAIL_RE.test(email)) throw httpError(400, 'Enter a valid email address')
    if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
      throw httpError(400, `Password must be at least ${MIN_PASSWORD_LENGTH} characters`)
    }
    if (password.length > MAX_PASSWORD) throw httpError(400, 'Password is too long')
  }

  function deliverResetToken(token, email) {
    if (onResetToken) {
      onResetToken(token, email)
      return
    }
    const link = `${appOrigin}/?reset=${encodeURIComponent(token)}`
    console.log(
      `\n  Password reset for ${email}\n  Open this link to choose a new password:\n  ${link}\n` +
        `  (valid for ${Math.round(RESET_TTL_MS / 60000)} minutes)\n`,
    )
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

  function taskForTeam(teamId, taskId) {
    const tasks = db.teamTasks[teamId] ?? []
    const task = tasks.find((entry) => entry.id === taskId)
    if (!task) throw httpError(404, 'Task not found')
    return task
  }

  function canEditTask(team, task, userId) {
    return team.ownerId === userId || task.assigneeId === userId
  }

  /** Any team member may tick a task or move its progress bar. */
  function isProgressPatch(body) {
    if (!body || typeof body !== 'object') return false
    const keys = Object.keys(body)
    return keys.length > 0 && keys.every((key) => key === 'progress' || key === 'done')
  }

  function patchTeamTask(team, task, body, user) {
    const host = team.ownerId === user.id
    const next = { ...task }

    if (body.text !== undefined) {
      if (typeof body.text !== 'string' || !body.text.trim()) {
        throw httpError(400, 'Task text cannot be empty')
      }
      next.text = body.text.trim().slice(0, MAX_TEXT)
    }

    if (body.priority !== undefined) {
      if (!PRIORITIES.has(body.priority)) throw httpError(400, 'Invalid priority')
      next.priority = body.priority
    }

    if (body.dueDate !== undefined) {
      if (body.dueDate !== null && !(typeof body.dueDate === 'string' && DATE_RE.test(body.dueDate))) {
        throw httpError(400, 'Invalid deadline')
      }
      next.dueDate = body.dueDate
      if (body.dueDate === null) next.dueTime = null
    }

    if (body.dueTime !== undefined) {
      if (body.dueTime !== null && !(typeof body.dueTime === 'string' && TIME_RE.test(body.dueTime))) {
        throw httpError(400, 'Invalid deadline time')
      }
      // A time only makes sense alongside a date.
      next.dueTime = next.dueDate ? body.dueTime : null
    }

    if (body.notes !== undefined) {
      if (typeof body.notes !== 'string') throw httpError(400, 'Notes must be text')
      next.notes = body.notes.slice(0, MAX_NOTES)
    }

    const progress = coerceProgress(task, body)
    next.progress = progress
    next.done = progress === 100
    next.updatedAt = Date.now()

    if (body.assigneeId !== undefined) {
      if (!host) throw httpError(403, 'Only the team host can reassign tasks')
      if (typeof body.assigneeId !== 'string' || !memberIds(team.id).has(body.assigneeId)) {
        throw httpError(400, 'That person is not on this team')
      }
      next.assigneeId = body.assigneeId
    }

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
          db.users.push(user)
          claimInvites(user)
          const token = startSession(user)
          store.save()

          send(res, 201, { user: publicUser(user) }, { 'Set-Cookie': sessionCookie(token, SESSION_TTL_MS / 1000) })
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
          if (isThrottled(email)) {
            send(res, 429, { error: 'Too many attempts. Try again in a few minutes.' })
            return true
          }

          const user = db.users.find((entry) => entry.email === email)
          if (!user || !verifyPassword(password, user.salt, user.hash)) {
            noteFailure(email)
            send(res, 401, { error: 'Incorrect email or password' })
            return true
          }

          loginAttempts.delete(email)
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

        case 'POST /api/auth/forgot': {
          const body = await readJsonBody(req)
          const email = normalizeEmail(body.email)
          const user = db.users.find((entry) => entry.email === email)

          // Always report success so the endpoint cannot be used to probe for accounts.
          if (user) {
            const token = newToken()
            db.resets = db.resets.filter((reset) => reset.userId !== user.id)
            db.resets.push({
              id: randomUUID(),
              userId: user.id,
              tokenHash: hashToken(token),
              createdAt: Date.now(),
              expiresAt: Date.now() + RESET_TTL_MS,
              used: false,
            })
            store.save()
            deliverResetToken(token, user.email)
          }

          send(res, 200, { ok: true })
          return true
        }

        case 'POST /api/auth/reset': {
          const body = await readJsonBody(req)
          const token = typeof body.token === 'string' ? body.token.trim() : ''
          const password = typeof body.password === 'string' ? body.password : ''

          if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
            send(res, 400, { error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` })
            return true
          }

          const tokenHash = token ? hashToken(token) : ''
          const reset = db.resets.find((entry) => entry.tokenHash === tokenHash)
          if (!reset || reset.used || reset.expiresAt <= Date.now()) {
            send(res, 400, { error: 'That reset link is invalid or has expired' })
            return true
          }

          const user = db.users.find((entry) => entry.id === reset.userId)
          if (!user) {
            send(res, 400, { error: 'That reset link is invalid or has expired' })
            return true
          }

          const { salt, hash } = hashPassword(password)
          user.salt = salt
          user.hash = hash

          // A reset invalidates every existing session and pending reset link.
          db.sessions = db.sessions.filter((session) => session.userId !== user.id)
          db.resets = db.resets.filter((entry) => entry.userId !== user.id)
          store.save()

          send(res, 200, { ok: true })
          return true
        }

        case 'GET /api/tasks': {
          const user = userFromRequest(req)
          if (!user) {
            send(res, 401, { error: 'Not signed in' })
            return true
          }
          send(res, 200, { tasks: db.tasks[user.id] ?? [] })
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

          const tasks = body.tasks.map(sanitizeTask).filter(Boolean)
          db.tasks[user.id] = tasks
          store.save()

          send(res, 200, { tasks })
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
          send(res, 200, { tasks: db.teamTasks[team.id] ?? [] })
          return true
        }

        if (req.method === 'POST') {
          const body = await readJsonBody(req)
          const host = team.ownerId === user.id

          let assigneeId = user.id
          if (body.assigneeId !== undefined && body.assigneeId !== user.id) {
            if (!host) throw httpError(403, 'Only the team host can assign tasks to other people')
            if (typeof body.assigneeId !== 'string' || !memberIds(team.id).has(body.assigneeId)) {
              throw httpError(400, 'That person is not on this team')
            }
            assigneeId = body.assigneeId
          }

          const base = sanitizeTask({
            text: body.text,
            priority: body.priority,
            dueDate: body.dueDate,
            dueTime: body.dueTime,
            progress: body.progress ?? 0,
            notes: body.notes,
          })
          if (!base) throw httpError(400, 'Task text is required')

          const tasks = db.teamTasks[team.id] ?? []
          if (tasks.length >= MAX_TASKS) {
            throw httpError(400, `A team can have at most ${MAX_TASKS} tasks`)
          }

          const task = {
            ...base,
            id: randomUUID(),
            createdBy: user.id,
            assigneeId,
            updatedAt: Date.now(),
          }
          tasks.push(task)
          db.teamTasks[team.id] = tasks
          store.save()

          send(res, 201, { task })
          return true
        }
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
        const task = taskForTeam(team.id, match[2])

        if (req.method === 'PATCH') {
          const body = await readJsonBody(req)
          if (!canEditTask(team, task, user.id) && !isProgressPatch(body)) {
            throw httpError(403, 'Only the assignee or the team host can change task details')
          }
          const next = patchTeamTask(team, task, body, user)
          const index = tasks.findIndex((entry) => entry.id === task.id)
          tasks[index] = next
          db.teamTasks[team.id] = tasks
          store.save()
          send(res, 200, { task: next })
          return true
        }

        if (req.method === 'DELETE') {
          if (!canEditTask(team, task, user.id)) {
            throw httpError(403, 'Only the assignee or the team host can delete this task')
          }
          db.teamTasks[team.id] = tasks.filter((entry) => entry.id !== task.id)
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
      if (error && typeof error.status === 'number') {
        send(res, error.status, { error: error.message })
        return true
      }
      console.error('[api] unexpected error', error)
      send(res, 500, { error: 'Something went wrong on the server' })
      return true
    }
  }

  return { handle, store }
}
