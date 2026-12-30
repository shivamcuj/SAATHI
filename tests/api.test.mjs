import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApi } from '../server/api.mjs'

const dataDir = mkdtempSync(join(tmpdir(), 'saathi-api-test-'))
const api = createApi({ dataDir, appOrigin: 'http://localhost' })
const server = createServer(api.handle)
let base = ''

beforeAll(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${server.address().port}`
})

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve))
  rmSync(dataDir, { recursive: true, force: true })
})

async function call(path, { method = 'GET', cookie, body, headers = {} } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  return {
    status: response.status,
    etag: response.headers.get('etag'),
    cookie: (response.headers.getSetCookie?.()[0] ?? '').split(';')[0],
    json: text ? JSON.parse(text) : null,
  }
}

async function register(email) {
  const result = await call('/api/auth/register', {
    method: 'POST',
    body: { email, password: 'password-1234' },
  })
  expect(result.status).toBe(201)
  return result.cookie
}

async function me(cookie) {
  const result = await call('/api/auth/me', { cookie })
  expect(result.status).toBe(200)
  return result.json.user
}

describe('personal task revisions', () => {
  it('requires a current revision and returns one', async () => {
    const cookie = await register('revision@example.com')

    const initial = await call('/api/tasks', { cookie })
    expect(initial.status).toBe(200)
    expect(initial.json.revision).toBe(0)

    const missing = await call('/api/tasks', {
      method: 'PUT',
      cookie,
      body: { tasks: [] },
    })
    expect(missing.status).toBe(428)

    const saved = await call('/api/tasks', {
      method: 'PUT',
      cookie,
      headers: { 'If-Match': '"0"' },
      body: {
        tasks: [
          {
            id: 't1',
            text: 'First task',
            priority: 'high',
            dueDate: null,
            dueTime: null,
            progress: 0,
            notes: '',
            createdAt: 1700000000000,
          },
        ],
      },
    })
    expect(saved.status).toBe(200)
    expect(saved.json.revision).toBe(1)
    expect(saved.etag).toBe('"1"')

    const stale = await call('/api/tasks', {
      method: 'PUT',
      cookie,
      headers: { 'If-Match': '"0"' },
      body: { tasks: [] },
    })
    expect(stale.status).toBe(409)
    expect(stale.json.revision).toBe(1)
    expect(stale.json.tasks).toHaveLength(1)
  })

  it('rejects invalid tasks instead of silently dropping them', async () => {
    const cookie = await register('validation@example.com')
    const badDate = await call('/api/tasks', {
      method: 'PUT',
      cookie,
      headers: { 'If-Match': '"0"' },
      body: {
        tasks: [
          {
            text: 'Impossible date',
            dueDate: '2026-02-31',
            dueTime: null,
            progress: 0,
            notes: '',
          },
        ],
      },
    })
    expect(badDate.status).toBe(422)

    const badNotes = await call('/api/tasks', {
      method: 'PUT',
      cookie,
      headers: { 'If-Match': '"0"' },
      body: { tasks: [{ text: 'Too long', notes: 'x'.repeat(2001), progress: 0 }] },
    })
    expect(badNotes.status).toBe(422)
  })

  it('accepts client-shaped undated tasks with null deadline metadata', async () => {
    const cookie = await register('client-shape@example.com')
    const saved = await call('/api/tasks', {
      method: 'PUT',
      cookie,
      headers: { 'If-Match': '"0"' },
      body: {
        tasks: [
          {
            id: 'client-1',
            text: 'From the browser',
            done: false,
            priority: 'medium',
            dueDate: null,
            dueTime: null,
            dueAt: null,
            dueTimeZone: null,
            progress: 0,
            notes: '',
            createdAt: 1700000000000,
          },
        ],
      },
    })
    expect(saved.status).toBe(200)
    expect(saved.json.tasks[0]).toMatchObject({ text: 'From the browser', done: false })
    expect(saved.json.tasks[0].dueAt).toBeUndefined()
  })
})

describe('team task versions and permissions', () => {
  it('rejects stale writes while preserving the permission model', async () => {
    const host = await register('host@example.com')
    const created = await call('/api/teams', {
      method: 'POST',
      cookie: host,
      body: { name: 'Version Crew' },
    })
    expect(created.status).toBe(201)
    const teamId = created.json.team.id

    const added = await call(`/api/teams/${teamId}/tasks`, {
      method: 'POST',
      cookie: host,
      body: { text: 'Shared work', priority: 'medium', dueDate: null, dueTime: null },
    })
    expect(added.status).toBe(201)
    expect(added.json.task.version).toBe(1)

    const missing = await call(`/api/teams/${teamId}/tasks/${added.json.task.id}`, {
      method: 'PATCH',
      cookie: host,
      body: { progress: 25 },
    })
    expect(missing.status).toBe(428)

    const stale = await call(`/api/teams/${teamId}/tasks/${added.json.task.id}`, {
      method: 'PATCH',
      cookie: host,
      headers: { 'If-Match': '"99"' },
      body: { progress: 25 },
    })
    expect(stale.status).toBe(409)

    const updated = await call(`/api/teams/${teamId}/tasks/${added.json.task.id}`, {
      method: 'PATCH',
      cookie: host,
      headers: { 'If-Match': '"1"' },
      body: { progress: 25 },
    })
    expect(updated.status).toBe(200)
    expect(updated.json.task.version).toBe(2)
    expect(updated.json.task.progress).toBe(25)

    const mate = await register('mate@example.com')
    const joined = await call(`/api/teams/${teamId}/members`, {
      method: 'POST',
      cookie: host,
      body: { email: 'mate@example.com' },
    })
    expect(joined.status).toBe(200)

    const memberEdit = await call(`/api/teams/${teamId}/tasks/${added.json.task.id}`, {
      method: 'PATCH',
      cookie: mate,
      headers: { 'If-Match': '"2"' },
      body: { text: 'hijacked' },
    })
    expect(memberEdit.status).toBe(403)

    const memberTrack = await call(`/api/teams/${teamId}/tasks/${added.json.task.id}`, {
      method: 'PATCH',
      cookie: mate,
      headers: { 'If-Match': '"2"' },
      body: { progress: 75 },
    })
    expect(memberTrack.status).toBe(200)
    expect(memberTrack.json.task.version).toBe(3)
  })
})

describe('assigned tasks across teams', () => {
  it('returns only tasks assigned to the signed-in member, with team context', async () => {
    const host = await register('assigned-host@example.com')
    const mate = await register('assigned-mate@example.com')
    const mateId = (await me(mate)).id

    const created = await call('/api/teams', {
      method: 'POST',
      cookie: host,
      body: { name: 'Assigned Crew' },
    })
    expect(created.status).toBe(201)
    const teamId = created.json.team.id

    const addedMate = await call(`/api/teams/${teamId}/members`, {
      method: 'POST',
      cookie: host,
      body: { email: 'assigned-mate@example.com' },
    })
    expect(addedMate.status).toBe(200)

    const mine = await call(`/api/teams/${teamId}/tasks`, {
      method: 'POST',
      cookie: host,
      body: {
        text: 'Handed to mate',
        priority: 'high',
        dueDate: null,
        dueTime: null,
        assigneeId: mateId,
      },
    })
    expect(mine.status).toBe(201)

    const theirs = await call(`/api/teams/${teamId}/tasks`, {
      method: 'POST',
      cookie: host,
      body: { text: 'Kept by host', priority: 'low', dueDate: null, dueTime: null },
    })
    expect(theirs.status).toBe(201)

    const mateView = await call('/api/me/assigned-tasks', { cookie: mate })
    expect(mateView.status).toBe(200)
    expect(mateView.json.tasks).toHaveLength(1)
    expect(mateView.json.tasks[0]).toMatchObject({
      id: mine.json.task.id,
      teamId,
      teamName: 'Assigned Crew',
    })

    const hostView = await call('/api/me/assigned-tasks', { cookie: host })
    expect(hostView.status).toBe(200)
    expect(hostView.json.tasks.map((task) => task.id)).not.toContain(mine.json.task.id)
  })
})

describe('task tags in API', () => {
  it('accepts and persists tags on personal tasks', async () => {
    const cookie = await register('tags-personal@example.com')
    const saved = await call('/api/tasks', {
      method: 'PUT',
      cookie,
      headers: { 'If-Match': '"0"' },
      body: {
        tasks: [
          {
            id: 't-tags',
            text: 'Tagged personal task',
            priority: 'medium',
            dueDate: null,
            dueTime: null,
            progress: 0,
            notes: '',
            createdAt: 1700000000000,
            tags: ['frontend', 'Bug', 'frontend'],
          },
        ],
      },
    })
    expect(saved.status).toBe(200)
    expect(saved.json.tasks[0].tags).toEqual(['frontend', 'Bug'])
  })

  it('accepts and patches tags on team tasks', async () => {
    const host = await register('tags-team@example.com')
    const createdTeam = await call('/api/teams', {
      method: 'POST',
      cookie: host,
      body: { name: 'Tags Team' },
    })
    const teamId = createdTeam.json.team.id

    const createdTask = await call(`/api/teams/${teamId}/tasks`, {
      method: 'POST',
      cookie: host,
      body: {
        text: 'Initial team task',
        priority: 'high',
        dueDate: null,
        dueTime: null,
        tags: ['v2', 'urgent'],
      },
    })
    expect(createdTask.status).toBe(201)
    expect(createdTask.json.task.tags).toEqual(['v2', 'urgent'])

    const patched = await call(`/api/teams/${teamId}/tasks/${createdTask.json.task.id}`, {
      method: 'PATCH',
      cookie: host,
      headers: { 'If-Match': '"1"' },
      body: {
        tags: ['v2', 'released'],
      },
    })
    expect(patched.status).toBe(200)
    expect(patched.json.task.tags).toEqual(['v2', 'released'])
  })
})

describe('multi-member assignment and team task deletion', () => {
  it('supports assigning tasks to multiple members or all members, and allows any member to delete tasks', async () => {
    const host = await register('multi-host@example.com')
    const hostId = (await me(host)).id
    const mate1 = await register('mate1@example.com')
    const mate1Id = (await me(mate1)).id
    const mate2 = await register('mate2@example.com')
    const mate2Id = (await me(mate2)).id

    const createdTeam = await call('/api/teams', {
      method: 'POST',
      cookie: host,
      body: { name: 'Collaborative Squad' },
    })
    const teamId = createdTeam.json.team.id

    await call(`/api/teams/${teamId}/members`, {
      method: 'POST',
      cookie: host,
      body: { email: 'mate1@example.com' },
    })
    await call(`/api/teams/${teamId}/members`, {
      method: 'POST',
      cookie: host,
      body: { email: 'mate2@example.com' },
    })

    // 1. Task assigned to multiple specific members (mate1 and mate2) created by mate1
    const multiTaskRes = await call(`/api/teams/${teamId}/tasks`, {
      method: 'POST',
      cookie: mate1,
      body: {
        text: 'Multi-member feature task',
        priority: 'high',
        assigneeIds: [mate1Id, mate2Id],
      },
    })
    expect(multiTaskRes.status).toBe(201)
    expect(multiTaskRes.json.task.assigneeIds).toEqual([mate1Id, mate2Id])

    // Verify both mate1 and mate2 see it in assigned tasks
    const mate1Assigned = await call('/api/me/assigned-tasks', { cookie: mate1 })
    expect(mate1Assigned.json.tasks.map((t) => t.id)).toContain(multiTaskRes.json.task.id)

    const mate2Assigned = await call('/api/me/assigned-tasks', { cookie: mate2 })
    expect(mate2Assigned.json.tasks.map((t) => t.id)).toContain(multiTaskRes.json.task.id)

    // Host was not in [mate1, mate2], so host should not see this specific task in assigned-tasks
    const hostAssigned1 = await call('/api/me/assigned-tasks', { cookie: host })
    expect(hostAssigned1.json.tasks.map((t) => t.id)).not.toContain(multiTaskRes.json.task.id)

    // 2. Task assigned to all members
    const allTaskRes = await call(`/api/teams/${teamId}/tasks`, {
      method: 'POST',
      cookie: mate2,
      body: {
        text: 'All hands on deck task',
        priority: 'urgent',
        assigneeIds: ['all'],
      },
    })
    expect(allTaskRes.status).toBe(201)
    expect(allTaskRes.json.task.assigneeIds).toEqual(['all'])

    // Every member (host, mate1, mate2) should see the "all" task in their assigned tasks
    const hostAssigned2 = await call('/api/me/assigned-tasks', { cookie: host })
    expect(hostAssigned2.json.tasks.map((t) => t.id)).toContain(allTaskRes.json.task.id)

    const mate1Assigned2 = await call('/api/me/assigned-tasks', { cookie: mate1 })
    expect(mate1Assigned2.json.tasks.map((t) => t.id)).toContain(allTaskRes.json.task.id)

    // 3. Any team member can delete a task from the shared board
    const deleteRes = await call(`/api/teams/${teamId}/tasks/${allTaskRes.json.task.id}`, {
      method: 'DELETE',
      cookie: mate1,
      headers: { 'If-Match': '"1"' },
    })
    expect(deleteRes.status).toBe(200)

    // Verify it is gone from the team board
    const listRes = await call(`/api/teams/${teamId}/tasks`, { cookie: host })
    expect(listRes.json.tasks.map((t) => t.id)).not.toContain(allTaskRes.json.task.id)

    // 4. Deleting an already-deleted or non-existent task is idempotent and succeeds without 404
    const repeatDeleteRes = await call(`/api/teams/${teamId}/tasks/${allTaskRes.json.task.id}`, {
      method: 'DELETE',
      cookie: mate1,
      headers: { 'If-Match': '"1"' },
    })
    expect(repeatDeleteRes.status).toBe(200)
  })
})

describe('recurring tasks rollover in API', () => {
  it('rolls over a completed Daily task from yesterday on GET /api/tasks without duplicating', async () => {
    const cookie = await register('daily-streak@example.com')

    const d = new Date()
    d.setDate(d.getDate() - 1)
    const yesterday = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const nowDate = new Date()
    const today = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}-${String(nowDate.getDate()).padStart(2, '0')}`

    const saved = await call('/api/tasks', {
      method: 'PUT',
      cookie,
      headers: { 'If-Match': '"0"' },
      body: {
        tasks: [
          {
            id: 'TSK-38916',
            taskId: 'TSK-38916',
            text: 'Matiks Streak On Samsung',
            priority: 'high',
            dueDate: null,
            dueTime: null,
            progress: 100,
            done: true,
            completedAt: yesterday,
            repeatedTask: 'Daily',
            notes: '',
            createdAt: d.getTime(),
          },
        ],
      },
    })
    expect(saved.status).toBe(200)

    const fetched1 = await call('/api/tasks', { cookie })
    expect(fetched1.status).toBe(200)
    expect(fetched1.json.tasks).toHaveLength(2)

    const completedParent = fetched1.json.tasks.find((t) => t.id === 'TSK-38916')
    const todayChild = fetched1.json.tasks.find((t) => t.id !== 'TSK-38916')
    expect(completedParent.recurrenceSpawned).toBe(true)
    expect(todayChild.text).toBe('Matiks Streak On Samsung')
    expect(todayChild.done).toBe(false)
    expect(todayChild.dueDate).toBe(today)
    expect(todayChild.repeatedTask).toBe('Daily')
    expect(todayChild.recurrenceId).toBe('TSK-38916')

    // Fetching again must NOT create a third copy
    const fetched2 = await call('/api/tasks', { cookie })
    expect(fetched2.status).toBe(200)
    expect(fetched2.json.tasks).toHaveLength(2)
  })
})

describe('team activity log and post-creation edits', () => {
  it('records team activity across task creation, progress completion, priority change, and deletion', async () => {
    const host = await register('activity-host@example.com')
    const mate = await register('activity-mate@example.com')
    const mateId = (await me(mate)).id

    const teamRes = await call('/api/teams', {
      method: 'POST',
      cookie: host,
      body: { name: 'Audit Squad' },
    })
    const teamId = teamRes.json.team.id

    await call(`/api/teams/${teamId}/members`, {
      method: 'POST',
      cookie: host,
      body: { email: 'activity-mate@example.com' },
    })

    const created = await call(`/api/teams/${teamId}/tasks`, {
      method: 'POST',
      cookie: host,
      body: { text: 'Ship v2 UX', priority: 'medium', category: 'Product Design' },
    })
    expect(created.status).toBe(201)
    const taskId = created.json.task.id

    const updated = await call(`/api/teams/${teamId}/tasks/${taskId}`, {
      method: 'PATCH',
      cookie: host,
      headers: { 'If-Match': '"1"' },
      body: { priority: 'urgent', category: 'Software Engineering', assigneeIds: [mateId] },
    })
    expect(updated.status).toBe(200)
    expect(updated.json.task.priority).toBe('urgent')
    expect(updated.json.task.category).toBe('Software Engineering')

    const completed = await call(`/api/teams/${teamId}/tasks/${taskId}`, {
      method: 'PATCH',
      cookie: mate,
      headers: { 'If-Match': '"2"' },
      body: { progress: 100 },
    })
    expect(completed.status).toBe(200)

    const activityRes = await call(`/api/teams/${teamId}/activity`, { cookie: mate })
    expect(activityRes.status).toBe(200)
    expect(activityRes.json.activity.length).toBeGreaterThanOrEqual(4)
    expect(activityRes.json.activity[0].action).toBe('completed task')
    expect(activityRes.json.activity[0].taskText).toBe('Ship v2 UX')
  })
})

describe('AI task delay prediction endpoint', () => {
  it('returns trained GBDT delay predictions and recommendations for signed-in users', async () => {
    const anon = await call('/api/predict', {
      method: 'POST',
      body: { priority: 'low', repeatedTask: 'None', allocatedLeadDays: 14 },
    })
    expect(anon.status).toBe(401)

    const cookie = await register('predict-user@example.com')
    const highRisk = await call('/api/predict', {
      method: 'POST',
      cookie,
      body: { priority: 'low', repeatedTask: 'None', allocatedLeadDays: 14 },
    })
    expect(highRisk.status).toBe(200)
    expect(highRisk.json.prediction.riskLevel).toBe('high')
    expect(highRisk.json.prediction.delayProbability).toBeCloseTo(0.9937, 3)
    expect(highRisk.json.prediction.recommendedPriority).toBe('urgent')
    expect(highRisk.json.prediction.recommendedPriorityRisk).toBeLessThan(0.1)
    expect(highRisk.json.prediction.suggestRecurringHabit).toBe(true)

    const lowRisk = await call('/api/predict', {
      method: 'POST',
      cookie,
      body: { priority: 'urgent', repeatedTask: 'Daily', allocatedLeadDays: 1 },
    })
    expect(lowRisk.status).toBe(200)
    expect(lowRisk.json.prediction.riskLevel).toBe('low')
    expect(lowRisk.json.prediction.delayProbability).toBeLessThan(0.01)
  })
})

describe('password reset security', () => {
  it('fails closed on non-loopback origins when no mailer is configured', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'saathi-reset-failclosed-'))
    const isolatedApi = createApi({
      dataDir: tmp,
      appOrigin: 'https://saathi.example.com',
      smtpConfig: null,
    })
    const isolatedServer = createServer(isolatedApi.handle)
    await new Promise((resolve) => isolatedServer.listen(0, '127.0.0.1', resolve))
    try {
      const isolatedBase = `http://127.0.0.1:${isolatedServer.address().port}`
      const res = await fetch(`${isolatedBase}/api/auth/forgot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'anyone@example.com' }),
      })
      expect(res.status).toBe(503)
    } finally {
      await new Promise((resolve) => isolatedServer.close(resolve))
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('enforces out-of-band delivery, anti-enumeration, cooldowns, session revocation, and lockouts', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'saathi-reset-sec-'))
    const sentEmails = []
    const isolatedApi = createApi({
      dataDir: tmp,
      appOrigin: 'https://saathi.example.com',
      smtpConfig: null,
      sendEmail: async (mail) => {
        sentEmails.push(mail)
      },
    })
    const isolatedServer = createServer(isolatedApi.handle)
    await new Promise((resolve) => isolatedServer.listen(0, '127.0.0.1', resolve))
    const isolatedBase = `http://127.0.0.1:${isolatedServer.address().port}`

    async function isoCall(path, { method = 'GET', cookie, body } = {}) {
      const response = await fetch(isolatedBase + path, {
        method,
        headers: {
          ...(cookie ? { Cookie: cookie } : {}),
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      const text = await response.text()
      return {
        status: response.status,
        cookie: (response.headers.getSetCookie?.()[0] ?? '').split(';')[0],
        json: text ? JSON.parse(text) : null,
      }
    }

    try {
      const reg = await isoCall('/api/auth/register', {
        method: 'POST',
        body: { email: 'victim@example.com', password: 'old-password-123' },
      })
      expect(reg.status).toBe(201)
      const sessionCookie = reg.cookie

      // Unknown email returns the same 200 shape and sends nothing (anti-enumeration)
      const unknownForgot = await isoCall('/api/auth/forgot', {
        method: 'POST',
        body: { email: 'missing@example.com' },
      })
      expect(unknownForgot.status).toBe(200)
      expect(unknownForgot.json.token).toBeUndefined()
      expect(sentEmails).toHaveLength(0)

      // Known email sends reset instructions out-of-band without exposing token in response
      const knownForgot = await isoCall('/api/auth/forgot', {
        method: 'POST',
        body: { email: 'victim@example.com' },
      })
      expect(knownForgot.status).toBe(200)
      expect(knownForgot.json.token).toBeUndefined()
      expect(sentEmails).toHaveLength(1)
      const resetMail = sentEmails[0]
      expect(resetMail.to).toBe('victim@example.com')
      expect(resetMail.text).toContain('https://saathi.example.com/?reset=')

      const tokenMatch = /\?reset=([^\s]+)/.exec(resetMail.text)
      expect(tokenMatch).not.toBeNull()
      const token = decodeURIComponent(tokenMatch[1])

      // Per-email cooldown prevents spam within 60s while still returning 200
      const repeatForgot = await isoCall('/api/auth/forgot', {
        method: 'POST',
        body: { email: 'victim@example.com' },
      })
      expect(repeatForgot.status).toBe(200)
      expect(sentEmails).toHaveLength(1)

      // Password bounds enforced on reset
      const tooLong = await isoCall('/api/auth/reset', {
        method: 'POST',
        body: { token, password: 'x'.repeat(201) },
      })
      expect(tooLong.status).toBe(400)

      // Valid reset updates password, burns single-use token, revokes existing sessions, alerts user
      const resetOk = await isoCall('/api/auth/reset', {
        method: 'POST',
        body: { token, password: 'new-strong-password-456' },
      })
      expect(resetOk.status).toBe(200)
      expect(sentEmails).toHaveLength(2)
      expect(sentEmails[1].subject).toContain('Password Changed')

      // Old session cookie is invalidated
      const staleSession = await isoCall('/api/auth/me', { cookie: sessionCookie })
      expect(staleSession.status).toBe(401)

      // Reusing the reset token is rejected
      const replay = await isoCall('/api/auth/reset', {
        method: 'POST',
        body: { token, password: 'attacker-password-789' },
      })
      expect(replay.status).toBe(400)

      // Old password fails; new password signs in
      const oldLogin = await isoCall('/api/auth/login', {
        method: 'POST',
        body: { email: 'victim@example.com', password: 'old-password-123' },
      })
      expect(oldLogin.status).toBe(401)

      const newLogin = await isoCall('/api/auth/login', {
        method: 'POST',
        body: { email: 'victim@example.com', password: 'new-strong-password-456' },
      })
      expect(newLogin.status).toBe(200)

      // Brute-forcing reset tokens triggers 429 lockout (9 more bad guesses after replay above = 10 total)
      for (let i = 0; i < 9; i++) {
        const bad = await isoCall('/api/auth/reset', {
          method: 'POST',
          body: { token: `wrong-token-${i}`, password: 'some-password-123' },
        })
        expect(bad.status).toBe(400)
      }
      const lockedReset = await isoCall('/api/auth/reset', {
        method: 'POST',
        body: { token: 'wrong-token-final', password: 'some-password-123' },
      })
      expect(lockedReset.status).toBe(429)

      // Flooding /api/auth/forgot from same IP triggers 429 (3 requests made above + 7 more = 10)
      for (let i = 0; i < 7; i++) {
        const extra = await isoCall('/api/auth/forgot', {
          method: 'POST',
          body: { email: `probe${i}@example.com` },
        })
        expect(extra.status).toBe(200)
      }
      const lockedForgot = await isoCall('/api/auth/forgot', {
        method: 'POST',
        body: { email: 'probe-final@example.com' },
      })
      expect(lockedForgot.status).toBe(429)
    } finally {
      await new Promise((resolve) => isolatedServer.close(resolve))
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('supports offline Recovery Keys and desktop SMTP configuration without a terminal', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'saathi-desktop-recovery-'))
    let dynamicOrigin = 'http://127.0.0.1'
    const isolatedApi = createApi({
      dataDir: tmp,
      appOrigin: () => dynamicOrigin,
      desktopApp: true,
    })
    const isolatedServer = createServer(isolatedApi.handle)
    await new Promise((resolve) => isolatedServer.listen(0, '127.0.0.1', resolve))
    dynamicOrigin = `http://127.0.0.1:${isolatedServer.address().port}`

    async function deskCall(path, { method = 'GET', cookie, body } = {}) {
      const response = await fetch(dynamicOrigin + path, {
        method,
        headers: {
          ...(cookie ? { Cookie: cookie } : {}),
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      const text = await response.text()
      return {
        status: response.status,
        cookie: (response.headers.getSetCookie?.()[0] ?? '').split(';')[0],
        json: text ? JSON.parse(text) : null,
      }
    }

    try {
      // Desktop build without SMTP advertises Recovery Key instead of terminal console output
      const capsBefore = await deskCall('/api/auth/reset-capabilities')
      expect(capsBefore.status).toBe(200)
      expect(capsBefore.json).toEqual({
        emailConfigured: false,
        loopbackConsole: false,
        desktopApp: true,
        canConfigureSmtp: true,
        recoveryKeySupported: true,
      })

      // Registration issues a one-time printable Recovery Key
      const reg = await deskCall('/api/auth/register', {
        method: 'POST',
        body: { email: 'desktop@example.com', password: 'desktop-pass-111' },
      })
      expect(reg.status).toBe(201)
      expect(reg.json.user.hasRecoveryKey).toBe(true)
      expect(reg.json.recoveryKey).toMatch(/^[2-9A-HJ-NP-Z]{4}(-[2-9A-HJ-NP-Z]{4}){5}$/)

      const initialKey = reg.json.recoveryKey
      const oldCookie = reg.cookie

      // /api/auth/forgot fails closed on desktop when no SMTP server is configured
      const noSmtpForgot = await deskCall('/api/auth/forgot', {
        method: 'POST',
        body: { email: 'desktop@example.com' },
      })
      expect(noSmtpForgot.status).toBe(503)

      // Wrong recovery key is rejected without revealing whether email exists
      const wrongRecover = await deskCall('/api/auth/recover', {
        method: 'POST',
        body: {
          email: 'desktop@example.com',
          recoveryKey: 'AAAA-BBBB-CCCC-DDDD-EEEE-FFFF',
          password: 'new-desktop-pass-222',
        },
      })
      expect(wrongRecover.status).toBe(400)

      // Valid recovery key resets password, invalidates old sessions, and rotates to a fresh key
      const recovered = await deskCall('/api/auth/recover', {
        method: 'POST',
        body: {
          email: 'desktop@example.com',
          recoveryKey: initialKey.toLowerCase().replace(/-/g, ' '),
          password: 'new-desktop-pass-222',
        },
      })
      expect(recovered.status).toBe(200)
      expect(recovered.json.recoveryKey).toMatch(/^[2-9A-HJ-NP-Z]{4}(-[2-9A-HJ-NP-Z]{4}){5}$/)
      expect(recovered.json.recoveryKey).not.toBe(initialKey)

      // Old session and old recovery key no longer work
      expect((await deskCall('/api/auth/me', { cookie: oldCookie })).status).toBe(401)
      expect(
        (
          await deskCall('/api/auth/recover', {
            method: 'POST',
            body: {
              email: 'desktop@example.com',
              recoveryKey: initialKey,
              password: 'hijack-pass-333',
            },
          })
        ).status,
      ).toBe(400)

      // New password logs in and can rotate recovery key + save desktop SMTP config
      const loginRes = await deskCall('/api/auth/login', {
        method: 'POST',
        body: { email: 'desktop@example.com', password: 'new-desktop-pass-222' },
      })
      expect(loginRes.status).toBe(200)
      const freshCookie = loginRes.cookie

      const badRotate = await deskCall('/api/auth/recovery-key', {
        method: 'POST',
        cookie: freshCookie,
        body: { currentPassword: 'wrong-password' },
      })
      expect(badRotate.status).toBe(401)

      const goodRotate = await deskCall('/api/auth/recovery-key', {
        method: 'POST',
        cookie: freshCookie,
        body: { currentPassword: 'new-desktop-pass-222' },
      })
      expect(goodRotate.status).toBe(200)
      expect(goodRotate.json.recoveryKey).not.toBe(recovered.json.recoveryKey)

      const savedSmtp = await deskCall('/api/auth/smtp', {
        method: 'PUT',
        cookie: freshCookie,
        body: {
          currentPassword: 'new-desktop-pass-222',
          host: 'smtp.gmail.com',
          port: 465,
          secure: true,
          user: 'desktop@example.com',
          pass: 'app-password-secret',
          verify: false,
        },
      })
      expect(savedSmtp.status).toBe(200)

      // SMTP password is never exposed over GET /api/auth/smtp, and capabilities now show email active
      const smtpStatus = await deskCall('/api/auth/smtp', { cookie: freshCookie })
      expect(smtpStatus.status).toBe(200)
      expect(smtpStatus.json.configured).toBe(true)
      expect(smtpStatus.json.pass).toBeUndefined()

      const capsAfter = await deskCall('/api/auth/reset-capabilities')
      expect(capsAfter.json.emailConfigured).toBe(true)
    } finally {
      await new Promise((resolve) => isolatedServer.close(resolve))
      rmSync(tmp, { recursive: true, force: true })
    }
  })
})
