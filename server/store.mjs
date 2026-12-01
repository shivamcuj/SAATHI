import {
  closeSync,
  constants,
  copyFileSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from 'node:fs'
import { dirname, join } from 'node:path'

const EMPTY_DB = () => ({
  schemaVersion: 1,
  users: [],
  sessions: [],
  resets: [],
  tasks: {},
  teams: [],
  memberships: [],
  teamInvites: [],
  teamTasks: {},
  teamActivity: {},
  revisions: { personal: {}, teamTasks: {} },
})

function asArray(value) {
  return Array.isArray(value) ? value : []
}

function asObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

const lockOwners = new Map()
let writeCounter = 0
let exitHandlerInstalled = false

function backupCorrupt(file, raw) {
  // ISO timestamps contain ':' which is not usable in filenames on Windows.
  const stamp = new Date().toISOString().replace(/:/g, '-')
  const base = `${file}.corrupt-${stamp}`
  let target = base

  for (let attempt = 0; ; attempt += 1) {
    try {
      if (raw === undefined) copyFileSync(file, target, constants.COPYFILE_EXCL)
      else writeFileSync(target, raw, { flag: 'wx', mode: 0o600 })
      return target
    } catch (error) {
      if (error.code === 'EEXIST') {
        target = `${base}.${attempt + 1}`
        continue
      }
      throw error
    }
  }
}

function describeBackup(backup, backupError) {
  if (backup) return ` A backup of the original file was saved to ${backup}.`
  return ` A backup could not be created: ${backupError?.message ?? 'unknown error'}.`
}

function normalizeDb(parsed) {
  const source = asObject(parsed)
  const teamTasks = asObject(source.teamTasks)

  // Older databases stored team tasks without a version or assigneeIds.
  // Bring them up to v1 and normalize assigneeIds without touching any of their other fields.
  for (const [teamId, tasks] of Object.entries(teamTasks)) {
    if (!Array.isArray(tasks)) continue
    teamTasks[teamId] = tasks.map((task) => {
      if (!task || typeof task !== 'object' || Array.isArray(task)) return task
      const current = task.version
      const version =
        typeof current === 'number' && Number.isFinite(current) && current >= 1 ? current : 1
      const rawAssigneeIds = Array.isArray(task.assigneeIds)
        ? task.assigneeIds.filter((id) => typeof id === 'string')
        : undefined
      const assigneeId = typeof task.assigneeId === 'string' ? task.assigneeId : ''
      const assigneeIds = rawAssigneeIds ?? (assigneeId ? [assigneeId] : [])
      const updated = version === current ? task : { ...task, version }
      if (!Array.isArray(updated.assigneeIds)) {
        updated.assigneeIds = assigneeIds
      }
      return updated
    })
  }

  const revisions = asObject(source.revisions)
  return {
    schemaVersion: 1,
    users: asArray(source.users),
    sessions: asArray(source.sessions),
    resets: asArray(source.resets),
    tasks: asObject(source.tasks),
    teams: asArray(source.teams),
    memberships: asArray(source.memberships),
    teamInvites: asArray(source.teamInvites),
    teamTasks,
    teamActivity: asObject(source.teamActivity),
    revisions: {
      personal: asObject(revisions.personal),
      teamTasks: asObject(revisions.teamTasks),
    },
  }
}

function pidFromLock(lockFile) {
  let content
  try {
    content = readFileSync(lockFile, 'utf8').trim()
  } catch (error) {
    if (error.code === 'ENOENT') return undefined
    throw new Error(`Cannot read database lock ${lockFile}: ${error.message}`, { cause: error })
  }
  if (!/^\d+$/.test(content)) return null
  const pid = Number(content)
  return Number.isSafeInteger(pid) && pid > 0 ? pid : null
}

function isLivePid(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false
  try {
    // Signal 0 only checks that the process exists; it does not signal it.
    process.kill(pid, 0)
    return true
  } catch (error) {
    // ESRCH means the process is gone. Anything else (e.g. EPERM on Windows)
    // means it exists but we are not allowed to signal it, so treat it as live.
    return error.code !== 'ESRCH'
  }
}

function installExitHandler() {
  if (exitHandlerInstalled) return
  exitHandlerInstalled = true
  process.once('exit', () => {
    for (const lockFile of [...lockOwners.keys()]) releaseLock(lockFile, true)
  })
}

function claimLock(lockFile) {
  writeFileSync(lockFile, String(process.pid), { flag: 'wx', mode: 0o600 })
  lockOwners.set(lockFile, { count: 1 })
  installExitHandler()
}

function releaseLock(lockFile, force = false) {
  const held = lockOwners.get(lockFile)
  if (!held) return
  held.count -= 1
  if (!force && held.count > 0) return
  lockOwners.delete(lockFile)
  try {
    if (pidFromLock(lockFile) === process.pid) unlinkSync(lockFile)
  } catch {
    // Cleanup is best effort and must never break process shutdown.
  }
}

function acquireLock(lockFile) {
  const held = lockOwners.get(lockFile)
  if (held) {
    held.count += 1
    return
  }

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const owner = pidFromLock(lockFile)

    if (owner === undefined) {
      try {
        claimLock(lockFile)
        return
      } catch (error) {
        if (error.code === 'EEXIST') continue
        throw new Error(`Cannot create database lock ${lockFile}: ${error.message}`, { cause: error })
      }
    }

    // A lock left by this process (including a reused pid after a crash) is
    // safe to take over; same-process stores are reentrant.
    if (owner === process.pid) {
      writeFileSync(lockFile, String(process.pid), { mode: 0o600 })
      lockOwners.set(lockFile, { count: 1 })
      installExitHandler()
      return
    }

    if (owner === null || !isLivePid(owner)) {
      try {
        unlinkSync(lockFile)
      } catch (error) {
        if (error.code !== 'ENOENT') {
          throw new Error(`Cannot clear stale database lock ${lockFile}: ${error.message}`, {
            cause: error,
          })
        }
      }
      continue
    }

    throw new Error(`Database is locked by another process (pid ${owner}): ${lockFile}`)
  }

  throw new Error(`Could not acquire database lock ${lockFile} after several attempts`)
}

function verifyLock(lockFile) {
  const owner = pidFromLock(lockFile)
  if (owner === process.pid) return
  if (owner === undefined || owner === null || !isLivePid(owner)) {
    writeFileSync(lockFile, String(process.pid), { mode: 0o600 })
    return
  }
  throw new Error(`Database is locked by another process (pid ${owner}): ${lockFile}`)
}

function ensureLock(lockFile) {
  if (lockOwners.has(lockFile)) {
    verifyLock(lockFile)
    return
  }
  acquireLock(lockFile)
}

/**
 * Tiny JSON-file database. Everything lives in one file; writes are atomic
 * (write to a temp file, fsync, then rename) so a crash mid-save cannot corrupt it.
 */
export function createStore({ dataDir }) {
  const file = join(dataDir, 'db.json')
  const lockFile = `${file}.lock`

  // Reading is safe without a lock; the lock guards writers and is taken on
  // the first save, then held until this process exits.
  const data = read()

  function read() {
    let raw
    try {
      raw = readFileSync(file, 'utf8')
    } catch (error) {
      if (error.code === 'ENOENT') return EMPTY_DB()

      let backup = null
      let backupError = null
      try {
        backup = backupCorrupt(file)
      } catch (errorWhileBackingUp) {
        backupError = errorWhileBackingUp
      }
      throw new Error(
        `Cannot read database ${file}: ${error.message}.${describeBackup(backup, backupError)}`,
        { cause: error },
      )
    }

    try {
      return normalizeDb(JSON.parse(raw))
    } catch (error) {
      let backup = null
      let backupError = null
      try {
        backup = backupCorrupt(file, raw)
      } catch (errorWhileBackingUp) {
        backupError = errorWhileBackingUp
      }
      throw new Error(
        `Database file ${file} contains invalid JSON: ${error.message}.${describeBackup(backup, backupError)}`,
        { cause: error },
      )
    }
  }

  return {
    data,
    save() {
      ensureLock(lockFile)
      const dir = dirname(file)
      mkdirSync(dir, { recursive: true })

      const tmp = `${file}.${process.pid}.${++writeCounter}.tmp`
      let fd = null
      let renamed = false
      try {
        fd = openSync(tmp, 'wx', 0o600)
        writeSync(fd, JSON.stringify(data, null, 2))
        fsyncSync(fd)
        closeSync(fd)
        fd = null
        renameSync(tmp, file)
        renamed = true
      } catch (error) {
        if (fd !== null) {
          try {
            closeSync(fd)
          } catch {
            // Keep the original error.
          }
        }
        if (!renamed) {
          try {
            unlinkSync(tmp)
          } catch {
            // Keep the original error.
          }
        }
        throw error
      }

      // Directory fsync is not supported on every platform; that is fine as
      // long as the file itself was fsynced before the atomic rename.
      let dirFd = null
      try {
        dirFd = openSync(dir, 'r')
        fsyncSync(dirFd)
      } catch {
        // Unsupported or forbidden on this platform.
      } finally {
        if (dirFd !== null) {
          try {
            closeSync(dirFd)
          } catch {
            // Ignore cleanup errors.
          }
        }
      }
    },
    path: file,
  }
}
