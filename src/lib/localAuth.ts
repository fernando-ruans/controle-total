import {
  flushLocalDb,
  getActiveUserId,
  getSetting,
  kvRemovePrefix,
  removeSetting,
  setActiveUserId,
  setSetting,
  sqlGet,
  sqlRun,
} from './localDb'
import type { UserProfile } from './types'

interface LocalUserRow {
  id: string
  name: string
  email: string
  password_hash: string
  salt: string
  created_at: string
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2)
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = parseInt(hex.slice(index * 2, index * 2 + 2), 16)
  }
  return bytes
}

function randomHex(size = 16): string {
  const bytes = new Uint8Array(size)
  crypto.getRandomValues(bytes)
  return bytesToHex(bytes)
}

async function derivePasswordHash(password: string, saltHex: string): Promise<string> {
  const encoder = new TextEncoder()
  const keyMaterial = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: hexToBytes(saltHex) as never, iterations: 120_000, hash: 'SHA-256' },
    keyMaterial,
    256,
  )
  return bytesToHex(new Uint8Array(bits))
}

function toProfile(row: LocalUserRow): UserProfile {
  return { id: row.id, name: row.name, email: row.email, photoUrl: null }
}

export function getActiveLocalProfile(): UserProfile | null {
  const id = getActiveUserId()
  if (!id) return null
  const row = sqlGet<LocalUserRow>('SELECT * FROM local_users WHERE id = ?', [id])
  return row ? toProfile(row) : null
}

export async function registerLocalUser(name: string, email: string, password: string): Promise<UserProfile> {
  const cleanName = name.trim()
  const cleanEmail = normalizeEmail(email)
  if (cleanName.length < 2) throw new Error('Informe seu nome.')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) throw new Error('Informe um e-mail válido.')
  if (password.length < 6) throw new Error('A senha precisa ter pelo menos 6 caracteres.')
  if (sqlGet('SELECT id FROM local_users WHERE email = ?', [cleanEmail])) {
    throw new Error('Já existe uma conta local com esse e-mail.')
  }
  const salt = randomHex(16)
  const hash = await derivePasswordHash(password, salt)
  const id = crypto.randomUUID()
  const createdAt = new Date().toISOString()
  sqlRun(
    'INSERT INTO local_users (id, name, email, password_hash, salt, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [id, cleanName, cleanEmail, hash, salt, createdAt],
  )
  setSetting('session_user_id', id)
  setActiveUserId(id)
  await flushLocalDb()
  return { id, name: cleanName, email: cleanEmail, photoUrl: null }
}

export async function loginLocalUser(email: string, password: string): Promise<UserProfile> {
  const cleanEmail = normalizeEmail(email)
  const row = sqlGet<LocalUserRow>('SELECT * FROM local_users WHERE email = ?', [cleanEmail])
  if (!row) throw new Error('E-mail ou senha incorretos.')
  const hash = await derivePasswordHash(password, row.salt)
  if (hash !== row.password_hash) throw new Error('E-mail ou senha incorretos.')
  setSetting('session_user_id', row.id)
  setActiveUserId(row.id)
  await flushLocalDb()
  return toProfile(row)
}

export function restoreLocalSession(): UserProfile | null {
  const id = getSetting('session_user_id')
  if (!id) {
    setActiveUserId(null)
    return null
  }
  const row = sqlGet<LocalUserRow>('SELECT * FROM local_users WHERE id = ?', [id])
  if (!row) {
    removeSetting('session_user_id')
    setActiveUserId(null)
    return null
  }
  setActiveUserId(row.id)
  return toProfile(row)
}

export function logoutLocalUser(): void {
  removeSetting('session_user_id')
  setActiveUserId(null)
  void flushLocalDb()
}

/** Removes the signed-in local account and all financial data stored for it. */
export function deleteLocalAccount(): void {
  const id = getActiveUserId()
  if (!id) return
  kvRemovePrefix('u:' + id + ':')
  sqlRun('DELETE FROM local_users WHERE id = ?', [id])
  removeSetting('session_user_id')
  setActiveUserId(null)
  void flushLocalDb()
}
