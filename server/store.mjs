import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const EMPTY_DB = () => ({
  users: [],
  sessions: [],
  resets: [],
  tasks: {},
  teams: [],
  memberships: [],
  teamInvites: [],
  teamTasks: {},
})

function asArray(value) {
  return Array.isArray(value) ? value : []
}

function asObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

/**
 * Tiny JSON-file database. Everything lives in one file; writes are atomic
 * (write to a temp file, then rename) so a crash mid-save cannot corrupt it.
 */
export function createStore({ dataDir }) {
  const file = join(dataDir, 'db.json')

  function read() {
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8'))
      return {
        users: asArray(parsed.users),
        sessions: asArray(parsed.sessions),
        resets: asArray(parsed.resets),
        tasks: asObject(parsed.tasks),
        teams: asArray(parsed.teams),
        memberships: asArray(parsed.memberships),
        teamInvites: asArray(parsed.teamInvites),
        teamTasks: asObject(parsed.teamTasks),
      }
    } catch {
      return EMPTY_DB()
    }
  }

  const data = read()

  return {
    data,
    save() {
      mkdirSync(dirname(file), { recursive: true })
      const tmp = `${file}.${process.pid}.tmp`
      writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 })
      renameSync(tmp, file)
    },
    path: file,
  }
}
