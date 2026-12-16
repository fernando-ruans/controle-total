import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js'
import { isLocalMode } from './env'

const IDB_NAME = 'controle-total-sqlite'
const IDB_STORE = 'files'
const IDB_KEY = 'main.sqlite'

let SQL: SqlJsStatic | null = null
let database: Database | null = null
let initPromise: Promise<void> | null = null
let persistTimer: number | null = null
let dirty = false
let activeUserId: string | null = null

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(IDB_NAME, 1)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(IDB_STORE)) request.result.createObjectStore(IDB_STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB indisponível.'))
  })
}

async function readPersisted(): Promise<Uint8Array | null> {
  try {
    const idb = await openIdb()
    return await new Promise((resolve) => {
      const tx = idb.transaction(IDB_STORE, 'readonly')
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY)
      req.onsuccess = () => {
        const value = req.result
        if (value instanceof Uint8Array) resolve(value)
        else if (value instanceof ArrayBuffer) resolve(new Uint8Array(value))
        else resolve(null)
      }
      req.onerror = () => resolve(null)
    })
  } catch {
    return null
  }
}

async function writePersisted(bytes: Uint8Array): Promise<void> {
  try {
    const idb = await openIdb()
    await new Promise<void>((resolve) => {
      const tx = idb.transaction(IDB_STORE, 'readwrite')
      tx.objectStore(IDB_STORE).put(bytes, IDB_KEY)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
      tx.onabort = () => resolve()
    })
  } catch {
    // Persistência falhou (ex.: IndexedDB indisponível); o banco segue em memória.
  }
}

export function schedulePersist(delay = 100): void {
  dirty = true
  if (persistTimer !== null) window.clearTimeout(persistTimer)
  persistTimer = window.setTimeout(() => {
    persistTimer = null
    void flushLocalDb()
  }, delay)
}

export async function flushLocalDb(): Promise<void> {
  if (!database || !dirty) return
  dirty = false
  const bytes = database.export()
  await writePersisted(bytes)
}

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
  "CREATE TABLE IF NOT EXISTS local_users (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL COLLATE NOCASE UNIQUE, password_hash TEXT NOT NULL, salt TEXT NOT NULL, created_at TEXT NOT NULL)",
  'CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
]

/** Loads sql.js and opens (or creates) the on-device SQLite database. */
export function initLocalDb(): Promise<void> {
  if (!isLocalMode) return Promise.resolve()
  if (!initPromise) {
    initPromise = (async () => {
      SQL = await initSqlJs({ locateFile: () => '/sql-wasm.wasm' })
      const saved = await readPersisted()
      database = saved && saved.length ? new SQL.Database(saved) : new SQL.Database()
      for (const statement of SCHEMA) database.run(statement)
      window.addEventListener('pagehide', () => {
        void flushLocalDb()
      })
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') void flushLocalDb()
      })
    })().catch((error) => {
      initPromise = null
      throw error
    })
  }
  return initPromise
}

export function isLocalDbReady(): boolean {
  return database !== null
}

function ready(): Database {
  if (!database) throw new Error('Banco local ainda não foi inicializado.')
  return database
}

export function sqlAll<T = Record<string, unknown>>(query: string, params: unknown[] = []): T[] {
  const stmt = ready().prepare(query)
  try {
    stmt.bind(params as never[])
    const rows: T[] = []
    while (stmt.step()) rows.push(stmt.getAsObject() as T)
    return rows
  } finally {
    stmt.free()
  }
}

export function sqlGet<T = Record<string, unknown>>(query: string, params: unknown[] = []): T | null {
  const rows = sqlAll<T>(query, params)
  return rows.length ? rows[0] : null
}

export function sqlRun(query: string, params: unknown[] = []): void {
  ready().run(query, params as never[])
  schedulePersist()
}

export function kvGet(key: string): string | null {
  if (!database) return null
  const row = sqlGet<{ value: string }>('SELECT value FROM kv WHERE key = ?', [key])
  return row ? row.value : null
}

export function kvSet(key: string, value: string): void {
  sqlRun('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, value])
}

export function kvRemove(key: string): void {
  sqlRun('DELETE FROM kv WHERE key = ?', [key])
}

export function kvRemovePrefix(prefix: string): void {
  const keys = sqlAll<{ key: string }>('SELECT key FROM kv').map((row) => row.key).filter((key) => key.startsWith(prefix))
  for (const key of keys) sqlRun('DELETE FROM kv WHERE key = ?', [key])
}

export function getSetting(key: string): string | null {
  if (!database) return null
  const row = sqlGet<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', [key])
  return row ? row.value : null
}

export function setSetting(key: string, value: string): void {
  sqlRun('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, value])
}

export function removeSetting(key: string): void {
  sqlRun('DELETE FROM app_settings WHERE key = ?', [key])
}

export function setActiveUserId(id: string | null): void {
  activeUserId = id
}

export function getActiveUserId(): string | null {
  return activeUserId
}

export function scopedKey(key: string): string {
  return 'u:' + (activeUserId ?? 'anon') + ':' + key
}
