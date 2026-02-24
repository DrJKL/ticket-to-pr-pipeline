import { cors } from 'hono/cors'

const ALLOWED_ORIGINS = [
  'https://ticket-pipeline-dashboard.web.app',
  'https://ticket-pipeline-dashboard.firebaseapp.com',
  'https://ticket-pipeline-486202-ec4a0.web.app',
  'https://ticket-pipeline-486202-ec4a0.firebaseapp.com',
  'http://localhost:5173',
  'http://localhost:4173',
]

export const corsMiddleware = cors({
  origin: (origin) => {
    if (!origin) return '*'
    if (ALLOWED_ORIGINS.includes(origin)) return origin
    if (origin.endsWith('.web.app') || origin.endsWith('.firebaseapp.com')) {
      return origin
    }
    return null
  },
  allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  exposeHeaders: ['Content-Length', 'X-Request-Id'],
  maxAge: 86400,
  credentials: true,
})
