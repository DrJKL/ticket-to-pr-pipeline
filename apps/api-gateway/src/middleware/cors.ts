import { cors } from 'hono/cors'

const ALLOWED_ORIGINS = [
  'https://dashboard-ticket-pipeline.web.app',
  'https://dashboard-ticket-pipeline.firebaseapp.com',
  'https://ticket-pipeline-486202.web.app',
  'https://ticket-pipeline-486202.firebaseapp.com',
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
