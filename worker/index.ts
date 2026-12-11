import { Hono } from 'hono'
import { apiRoutes } from './api'
import type { AppEnv } from './db'

const app = new Hono<{ Bindings: AppEnv }>()

app.route('/api', apiRoutes)

app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw))

export default app
