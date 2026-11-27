import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000 // 30 days
export const RESET_TTL_MS = 30 * 60 * 1000 // 30 minutes
export const MIN_PASSWORD_LENGTH = 8

const KEY_LENGTH = 64

/** scrypt with a per-user random salt. Returns hex strings. */
export function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const hash = scryptSync(password, salt, KEY_LENGTH).toString('hex')
  return { salt, hash }
}

export function verifyPassword(password, salt, expectedHash) {
  try {
    const actual = scryptSync(password, salt, KEY_LENGTH)
    const expected = Buffer.from(expectedHash, 'hex')
    if (expected.length !== actual.length) return false
    return timingSafeEqual(actual, expected)
  } catch {
    return false
  }
}

/** Opaque token that is handed to the client. */
export function newToken() {
  return randomBytes(32).toString('base64url')
}

/** What we store instead of the token itself. */
export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex')
}
