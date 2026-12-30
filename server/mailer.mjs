import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createConnection } from 'node:net'
import { join } from 'node:path'
import { connect as connectTls } from 'node:tls'

const DEFAULT_TIMEOUT_MS = 15_000
const SMTP_CONFIG_FILE = 'smtp.json'

/** Strips/rejects CRLF characters to prevent SMTP header or command injection. */
function assertSingleLine(value, label) {
  const str = String(value ?? '').trim()
  if (!str || /[\r\n\0]/.test(str)) {
    throw new Error(`Invalid ${label}`)
  }
  return str
}

/** Extracts bare mailbox address (`user@example.com`) from `Name <user@example.com>`. */
export function extractEmailAddress(value) {
  const clean = assertSingleLine(value, 'email address')
  const match = /<([^<>@\s]+@[^<>@\s]+)>/.exec(clean)
  const raw = match ? match[1] : clean
  if (!/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(raw)) {
    throw new Error('Invalid email address format')
  }
  return raw
}

/** Dot-stuffs SMTP DATA body lines and normalizes line endings to CRLF. */
export function formatMimeMessage({ from, to, subject, text }) {
  const safeFrom = assertSingleLine(from, 'From header')
  const safeTo = assertSingleLine(to, 'To header')
  const safeSubject = assertSingleLine(subject, 'Subject header')
  const body = String(text ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => (line.startsWith('.') ? `.${line}` : line))
    .join('\r\n')

  return [
    `From: ${safeFrom}`,
    `To: ${safeTo}`,
    `Subject: ${safeSubject}`,
    `Date: ${new Date().toUTCString()}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    body,
    '.',
  ].join('\r\n')
}

/** Validates and normalizes an SMTP configuration object for persistence or runtime use. */
export function normalizeSmtpConfig(raw) {
  if (!raw || typeof raw !== 'object') return null
  const host = typeof raw.host === 'string' ? raw.host.trim() : ''
  if (!host || /[\s\r\n\0]/.test(host)) {
    throw new Error('Enter a valid SMTP host (e.g. smtp.gmail.com)')
  }

  const parsedPort = Number(raw.port || (raw.secure === true ? 465 : 587))
  if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
    throw new Error('Enter a valid SMTP port (1–65535)')
  }

  const secure =
    typeof raw.secure === 'boolean' ? raw.secure : parsedPort === 465
  const user = typeof raw.user === 'string' ? raw.user.trim() : ''
  if (/[\r\n\0]/.test(user)) throw new Error('Invalid SMTP username')

  const pass = typeof raw.pass === 'string' ? raw.pass : ''
  if (/[\r\n\0]/.test(pass)) throw new Error('Invalid SMTP password')

  const fromInput =
    typeof raw.from === 'string' && raw.from.trim()
      ? raw.from.trim()
      : user
        ? `SAATHI <${user}>`
        : 'SAATHI <no-reply@localhost>'
  extractEmailAddress(fromInput)

  return { host, port: parsedPort, secure, user, pass, from: fromInput }
}

/** Reads optional SMTP settings from environment variables. Returns null if unconfigured. */
export function readSmtpConfig(env = process.env) {
  const host = typeof env.SMTP_HOST === 'string' ? env.SMTP_HOST.trim() : ''
  if (!host) return null

  return normalizeSmtpConfig({
    host,
    port: Number(env.SMTP_PORT) || (env.SMTP_SECURE === 'true' ? 465 : 587),
    secure:
      env.SMTP_SECURE === 'true' ? true : env.SMTP_SECURE === 'false' ? false : undefined,
    user: env.SMTP_USER,
    pass: env.SMTP_PASS,
    from: env.SMTP_FROM,
  })
}

/** Loads persisted local SMTP configuration from `dataDir/smtp.json` if present. */
export function loadSavedSmtpConfig(dataDir) {
  if (!dataDir) return null
  const file = join(dataDir, SMTP_CONFIG_FILE)
  if (!existsSync(file)) return null
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    return normalizeSmtpConfig(parsed)
  } catch {
    return null
  }
}

/** Persists validated local SMTP settings inside `dataDir/smtp.json` with strict mode. */
export function saveSmtpConfig(dataDir, rawConfig) {
  const normalized = normalizeSmtpConfig(rawConfig)
  if (!normalized) throw new Error('SMTP host is required')
  mkdirSync(dataDir, { recursive: true })
  const file = join(dataDir, SMTP_CONFIG_FILE)
  writeFileSync(file, `${JSON.stringify(normalized, null, 2)}\n`, { mode: 0o600 })
  return normalized
}

/** Wraps a net/tls socket in a simple line-oriented SMTP reply reader. */
function createSmtpReader(socket, timeoutMs) {
  let buffer = ''
  let closed = false
  const queue = []
  const waiters = []

  function flushWaiters(err) {
    while (waiters.length > 0) {
      const { resolve, reject, timer } = waiters.shift()
      clearTimeout(timer)
      if (err) reject(err)
      else if (queue.length > 0) resolve(queue.shift())
      else reject(new Error('SMTP connection closed unexpectedly'))
    }
  }

  function attach(sock) {
    sock.setEncoding('utf8')
    sock.on('data', (chunk) => {
      buffer += chunk
      while (true) {
        const idx = buffer.indexOf('\n')
        if (idx === -1) break
        const line = buffer.slice(0, idx).replace(/\r$/, '')
        buffer = buffer.slice(idx + 1)
        if (waiters.length > 0) {
          const { resolve, timer } = waiters.shift()
          clearTimeout(timer)
          resolve(line)
        } else {
          queue.push(line)
        }
      }
    })
    sock.on('error', (err) => {
      closed = true
      flushWaiters(err)
    })
    sock.on('close', () => {
      closed = true
      flushWaiters(null)
    })
  }

  attach(socket)

  function nextLine() {
    if (queue.length > 0) return Promise.resolve(queue.shift())
    if (closed) return Promise.reject(new Error('SMTP connection closed'))
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = waiters.findIndex((w) => w.resolve === resolve)
        if (idx !== -1) waiters.splice(idx, 1)
        reject(new Error('SMTP response timed out'))
      }, timeoutMs)
      waiters.push({ resolve, reject, timer })
    })
  }

  async function readResponse() {
    const lines = []
    while (true) {
      const line = await nextLine()
      lines.push(line)
      if (/^\d{3}(?: |$)/.test(line)) {
        return {
          code: Number(line.slice(0, 3)),
          lines,
          text: lines.join('\n'),
        }
      }
    }
  }

  function reattach(newSocket) {
    buffer = ''
    queue.length = 0
    attach(newSocket)
  }

  return { readResponse, reattach }
}

function writeCmd(socket, line) {
  return new Promise((resolve, reject) => {
    socket.write(`${line}\r\n`, 'utf8', (err) => {
      if (err) reject(err)
      else resolve()
    })
  })
}

function assertCode(resp, expectedCodes, step) {
  if (!expectedCodes.includes(resp.code)) {
    throw new Error(`SMTP ${step} failed (${resp.code}): ${resp.text}`)
  }
}

/** Sends a plain-text transactional email over standard SMTP (TLS 465 or STARTTLS 587). */
export async function sendMail({
  config = readSmtpConfig(),
  to,
  subject,
  text,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  rejectUnauthorized = true,
}) {
  if (!config || !config.host) {
    throw new Error('SMTP is not configured')
  }

  const envelopeFrom = extractEmailAddress(config.from)
  const envelopeTo = extractEmailAddress(to)
  const mime = formatMimeMessage({ from: config.from, to: envelopeTo, subject, text })

  let socket = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      sock.destroy()
      reject(new Error('SMTP connection timed out'))
    }, timeoutMs)

    const onConnect = () => {
      clearTimeout(timer)
      resolve(sock)
    }

    const sock = config.secure
      ? connectTls({ host: config.host, port: config.port, servername: config.host, rejectUnauthorized }, onConnect)
      : createConnection({ host: config.host, port: config.port }, onConnect)

    sock.once('error', (err) => {
      clearTimeout(timer)
      reject(err)
    })
  })

  const reader = createSmtpReader(socket, timeoutMs)

  try {
    assertCode(await reader.readResponse(), [220], 'greeting')

    await writeCmd(socket, 'EHLO saathi.local')
    let ehlo = await reader.readResponse()
    assertCode(ehlo, [250], 'EHLO')

    if (!config.secure && /STARTTLS/i.test(ehlo.text)) {
      await writeCmd(socket, 'STARTTLS')
      assertCode(await reader.readResponse(), [220], 'STARTTLS')
      socket.removeAllListeners('data')
      socket.removeAllListeners('error')
      socket.removeAllListeners('close')

      socket = await new Promise((resolve, reject) => {
        const tlsSock = connectTls(
          { socket, servername: config.host, rejectUnauthorized },
          () => resolve(tlsSock),
        )
        tlsSock.once('error', reject)
      })
      reader.reattach(socket)

      await writeCmd(socket, 'EHLO saathi.local')
      ehlo = await reader.readResponse()
      assertCode(ehlo, [250], 'post-STARTTLS EHLO')
    }

    if (config.user) {
      if (/\bPLAIN\b/i.test(ehlo.text)) {
        const token = Buffer.from(`\u0000${config.user}\u0000${config.pass}`, 'utf8').toString('base64')
        await writeCmd(socket, `AUTH PLAIN ${token}`)
        assertCode(await reader.readResponse(), [235], 'AUTH PLAIN')
      } else {
        await writeCmd(socket, 'AUTH LOGIN')
        assertCode(await reader.readResponse(), [334], 'AUTH LOGIN')
        await writeCmd(socket, Buffer.from(config.user, 'utf8').toString('base64'))
        assertCode(await reader.readResponse(), [334], 'AUTH USER')
        await writeCmd(socket, Buffer.from(config.pass, 'utf8').toString('base64'))
        assertCode(await reader.readResponse(), [235], 'AUTH PASS')
      }
    }

    await writeCmd(socket, `MAIL FROM:<${envelopeFrom}>`)
    assertCode(await reader.readResponse(), [250], 'MAIL FROM')

    await writeCmd(socket, `RCPT TO:<${envelopeTo}>`)
    assertCode(await reader.readResponse(), [250, 251], 'RCPT TO')

    await writeCmd(socket, 'DATA')
    assertCode(await reader.readResponse(), [354], 'DATA')

    await writeCmd(socket, mime)
    assertCode(await reader.readResponse(), [250], 'message body')

    await writeCmd(socket, 'QUIT')
  } finally {
    if (!socket.destroyed) socket.end()
  }
}

export function buildResetEmail({ to, resetLink, token, ttlMinutes }) {
  return {
    to,
    subject: 'SAATHI — Password Reset Instructions',
    text: [
      'A password reset was requested for your SAATHI account.',
      '',
      `Open this link within ${ttlMinutes} minutes to choose a new password:`,
      resetLink,
      '',
      `Or paste this single-use reset token into the app:`,
      token,
      '',
      'Security notice:',
      '- Never share this link or token with anyone.',
      '- All existing sessions will be signed out once you set a new password.',
      '- If you did not request this reset, you can safely ignore this email — your password has not changed.',
    ].join('\n'),
  }
}

export function buildPasswordChangedEmail({ to }) {
  return {
    to,
    subject: 'SAATHI — Security Alert: Password Changed',
    text: [
      `The password for your SAATHI account (${to}) was just changed.`,
      '',
      'All active sessions were signed out for your protection.',
      'If this was not you, reset your password immediately and review your email account security.',
    ].join('\n'),
  }
}
