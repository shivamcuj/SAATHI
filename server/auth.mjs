import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000 // 30 days
export const RESET_TTL_MS = 30 * 60 * 1000 // 30 minutes
export const MIN_PASSWORD_LENGTH = 8

const KEY_LENGTH = 64
// Unambiguous Crockford-style base32 alphabet (32 chars -> 5 bits per char, 24 chars = 120 bits).
const RECOVERY_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'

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

/** Generates a printable 24-char recovery key formatted in 4-character groups. */
export function generateRecoveryKey() {
  const bytes = randomBytes(24)
  let raw = ''
  for (let i = 0; i < 24; i += 1) {
    raw += RECOVERY_ALPHABET[bytes[i] & 31]
  }
  return raw.match(/.{1,4}/g).join('-')
}

/** Canonicalizes user-entered recovery keys by stripping dashes/spaces and uppercasing. */
export function normalizeRecoveryKey(value) {
  return String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '')
}

/** What we store instead of the token itself. */
export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex')
}
