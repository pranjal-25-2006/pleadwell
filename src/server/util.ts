import { sha256 } from '@noble/hashes/sha2.js'
import { scrypt } from '@noble/hashes/scrypt.js'
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js'

export const ZONE = 'Asia/Kolkata'
export const now = () => new Date().toISOString()
/** The calendar date at the firm, not on the server: at 02:00 in Mumbai it is still yesterday in UTC. */
export const today = (at = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: ZONE }).format(at)

export function addDays(date: string, n: number) {
  const d = new Date(date + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
/** Calendar months, clamped to the month's last day: 30 Nov + 3 months is 28 or 29 Feb. */
export function addMonths(date: string, n: number) {
  const [y, m, day] = date.split('-').map(Number) as [number, number, number]
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate()
  return new Date(Date.UTC(y, m - 1 + n, Math.min(day, last))).toISOString().slice(0, 10)
}
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000)
export const longDate = (d: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(d.slice(0, 10) + 'T00:00:00Z'))

const rand = (n: number) => crypto.getRandomValues(new Uint8Array(n))
export const id = (prefix: string) => `${prefix}-${bytesToHex(rand(6))}`
export const token = () => bytesToHex(rand(32))
export const hash = (s: string) => bytesToHex(sha256(utf8ToBytes(s)))

const N = 2 ** 14
export function hashPassword(password: string, salt = bytesToHex(rand(16))) {
  return `${salt}:${bytesToHex(scrypt(utf8ToBytes(password), hexToBytes(salt), { N, r: 8, p: 1, dkLen: 32 }))}`
}
export function checkPassword(password: string, stored: string) {
  const [salt = '', want = ''] = stored.split(':')
  const got = hashPassword(password, salt).split(':')[1]!
  let diff = got.length ^ want.length
  for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ want.charCodeAt(i)
  return diff === 0
}

export class HttpError extends Error {
  constructor(public status: 400 | 401 | 403 | 404 | 409 | 413 | 415 | 422 | 429, message: string) { super(message) }
}
