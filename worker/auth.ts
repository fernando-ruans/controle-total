import type { Context, Next } from 'hono'
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose'
import type { AppEnv } from './db'

type ApiEnv = {
  Bindings: AppEnv
  Variables: {
    uid: string
    authProfile: { email: string; name: string | null; picture: string | null }
  }
}

const JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'),
)

export async function requireAuth(c: Context<ApiEnv>, next: Next) {
  const header = c.req.header('Authorization')
  if (!header?.startsWith('Bearer ')) {
    return c.json({ error: { code: 'unauthorized', message: 'Entre novamente para continuar.' } }, 401)
  }
  const token = header.slice(7)
  try {
    const projectId = c.env.FIREBASE_PROJECT_ID
    if (!projectId) throw new Error('FIREBASE_PROJECT_ID ausente')
    const { payload } = await jwtVerify(token, JWKS, {
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
      algorithms: ['RS256'],
    })
    const uid = typeof payload.sub === 'string' ? payload.sub : ''
    if (!uid) throw new Error('Token sem uid')
    c.set('uid', uid)
    c.set('authProfile', {
      email: claimString(payload, 'email'),
      name: claimString(payload, 'name') || null,
      picture: claimString(payload, 'picture') || null,
    })
    await next()
  } catch {
    return c.json({ error: { code: 'invalid_token', message: 'Sua sessão expirou. Entre novamente.' } }, 401)
  }
}

function claimString(payload: JWTPayload, key: string): string {
  const value = payload[key]
  return typeof value === 'string' ? value : ''
}

export type { ApiEnv }
