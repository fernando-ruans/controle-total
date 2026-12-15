import { neon } from '@neondatabase/serverless'
import { drizzle } from 'drizzle-orm/neon-http'
import * as schema from './schema'

export interface AppEnv {
  DATABASE_URL: string
  FIREBASE_PROJECT_ID: string
  GEMINI_API_KEY: string
  KILO_API_KEY: string
  ASSETS: Fetcher
}

export function createDb(env: AppEnv) {
  const sql = neon(env.DATABASE_URL)
  return drizzle(sql, { schema })
}

export type Db = ReturnType<typeof createDb>
