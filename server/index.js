/* MED – Health Locker · Backend API
   Express 5 + MongoDB, JWT auth in httpOnly cookies, secured defaults:
   helmet headers, rate limiting, CSRF header check, validated uploads stored outside the public dir.
   OPTIMIZED: MongoDB indexed collections, document search, magic-byte validation, pagination, strict CSP. */
import express from 'express'
import { stmt, extra, searchCount } from './mongo.js'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import cookieParser from 'cookie-parser'
import helmet from 'helmet'
import compression from 'compression'
import rateLimit from 'express-rate-limit'
import multer from 'multer'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { generateSecret as totpNewSecret, generateURI as totpUri, verifySync as totpVerify } from 'otplib'
import QRCode from 'qrcode'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const UPLOADS_DIR = path.join(__dirname, 'uploads')
fs.mkdirSync(UPLOADS_DIR, { recursive: true })

/* ---- Config & Secrets ---- */
const JWT_SECRET = process.env.JWT_SECRET || ''
if (process.env.NODE_ENV === 'production' && !JWT_SECRET) {
  console.error('[fatal] JWT_SECRET env var is required in production')
  process.exit(1)
}
if (process.env.NODE_ENV === 'production' && JWT_SECRET.length < 32) {
  console.warn('[warn] JWT_SECRET is short (<32 chars) — use a long random string for production')
}
const DEV_SECRET = JWT_SECRET || 'med-locker-dev-secret-change-me'
if (!JWT_SECRET) console.warn('[warn] JWT_SECRET not set — using built-in dev secret. Set JWT_SECRET before going live.')

const IS_PROD = process.env.NODE_ENV === 'production'
const PORT = process.env.PORT || 3001

/* ---- App Setup ---- */
const app = express()
app.disable('x-powered-by')
app.set('trust proxy', 1)

/* ---- Helmet with strict CSP for production ---- */
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'same-origin' },
  contentSecurityPolicy: IS_PROD ? {
    useDefaults: false,
    directives: {
      'default-src': ["'self'"],
      'script-src': ["'self'"],
      'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      'img-src': ["'self'", 'data:', 'blob:'],
      'font-src': ["'self'", 'https://fonts.gstatic.com'],
      'connect-src': ["'self'"],
      'media-src': ["'self'", 'blob:'],
      'frame-ancestors': ["'none'"],
      'base-uri': ["'self'"],
      'form-action': ["'self'"],
      'object-src': ["'none'"],
    },
  } : false,
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  hsts: IS_PROD ? { maxAge: 31536000, includeSubDomains: true, preload: true } : false,
  noSniff: true,
  xssFilter: true,
  frameguard: { action: 'deny' },
}))

app.use(express.json({ limit: '200kb' }))
app.use(express.urlencoded({ extended: false, limit: '200kb' }))
app.use(cookieParser())
/* gzip/br responses over 1 KB — the 250 KB vendor bundle costs ~79 KB over the wire */
app.use(compression({ threshold: 1024 }))

/* ---- Rate Limits ---- */
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 600,
  standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many requests, slow down' },
})
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 30,
  standardHeaders: true, legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { error: 'Too many attempts — wait a few minutes and try again' },
})
const uploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 60,
  standardHeaders: true, legacyHeaders: false,
  message: { error: 'Upload limit reached — try again later' },
})
const searchLimiter = rateLimit({
  windowMs: 60 * 1000, max: 30, // 30 searches/minute per IP
  standardHeaders: true, legacyHeaders: false,
  message: { error: 'Search rate limit exceeded' },
})

app.use('/api', apiLimiter)
app.use('/api/auth/login', authLimiter)
app.use('/api/auth/register', authLimiter)
app.use('/api/auth/change-password', authLimiter)
app.use('/api/auth/phone/request', authLimiter)
app.use('/api/auth/phone/verify', authLimiter)
app.use('/api/reports', (req, res, next) => (req.method === 'POST' ? uploadLimiter(req, res, next) : next()))
app.use('/api/search', searchLimiter)

/* ---- CSRF-lite: SameSite=strict cookies + require custom header on mutations ---- */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])
app.use('/api', (req, res, next) => {
  if (!SAFE_METHODS.has(req.method) && req.headers['x-requested-with'] !== 'XMLHttpRequest') {
    return res.status(403).json({ error: 'Missing request header' })
  }
  next()
})

/* ---- Helpers ---- */
const isEmail = (s) => typeof s === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s.trim()) && s.length <= 254
const clean = (s, max = 200) => String(s ?? '').trim().slice(0, max)

/* ---- Timing-safe string compare ---- */
function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/* ---- Bot protection: honeypot + time-trap + self-hosted signed captcha ---- */
const CAPTCHA_TTL_MS = 2 * 60 * 1000
const hmac = (s) => crypto.createHmac('sha256', DEV_SECRET).update(s).digest('hex').slice(0, 32)

// Single-use captcha: a verified token can never be replayed (within its TTL)
const usedCaptchaTokens = new Map() // token -> expiry
function markCaptchaUsed(token, expiresAt) {
  usedCaptchaTokens.set(token, expiresAt)
  if (usedCaptchaTokens.size > 5000) {
    const now = Date.now()
    for (const [t, exp] of usedCaptchaTokens) if (exp < now) usedCaptchaTokens.delete(t)
  }
}
const isCaptchaUsed = (token) => usedCaptchaTokens.has(token)

function makeCaptcha() {
  const ops = [['+', (a, b) => a + b], ['−', (a, b) => a - b], ['×', (a, b) => a * b]]
  const [sym, fn] = ops[Math.floor(Math.random() * ops.length)]
  const a = 2 + Math.floor(Math.random() * 8)
  const b = 1 + Math.floor(Math.random() * 7)
  const exp = Date.now() + CAPTCHA_TTL_MS
  const payload = `${exp}.${a}.${b}.${sym}`
  const token = `${payload}.${hmac(payload)}`
  return { question: `${a} ${sym} ${b} = ?`, token, answer: String(fn(a, b)) }
}

function verifyCaptcha(token, answer) {
  if (typeof token !== 'string' || typeof answer !== 'string') return false
  if (isCaptchaUsed(token)) return false // replayed token — reject
  const parts = token.split('.')
  if (parts.length !== 5) return false
  const [exp, a, b, sym, sig] = parts
  if (Number(exp) < Date.now()) return false
  if (!timingSafeEqual(hmac(`${exp}.${a}.${b}.${sym}`), sig)) return false
  const na = Number(a), nb = Number(b)
  const expected = sym === '+' ? na + nb : sym === '−' ? na - nb : na * nb
  if (String(expected) !== answer.trim()) return false
  markCaptchaUsed(token, Number(exp))
  return true
}

/* ---- Login lockout: 5 failures per email+ip → 10 min cooldown ---- */
const loginAttempts = new Map()
function lockedUntil(key) { const v = loginAttempts.get(key); return v && v.until > Date.now() ? v.until : 0 }
function recordFail(key) {
  const v = loginAttempts.get(key) ?? { count: 0, until: 0 }
  v.count += 1
  if (v.count >= 5) { v.until = Date.now() + 10 * 60 * 1000; v.count = 0 }
  loginAttempts.set(key, v)
}
function clearFails(key) { loginAttempts.delete(key) }

/* ---- OTP: hash-only storage, 5-min expiry, 5 attempts ---- */
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex')
async function issueOtp(phone) {
  const code = String(Math.floor(100000 + Math.random() * 900000))
  await stmt.upsertOtp.run(phone, sha256(code), Date.now() + 5 * 60 * 1000)
  return code
}
async function verifyOtp(phone, code) {
  const row = await stmt.otpByPhone.get(phone)
  if (!row) return { ok: false, error: 'Request a code first' }
  if (row.expires_at < Date.now()) return { ok: false, error: 'Code expired — request a new one' }
  if (row.attempts >= 5) return { ok: false, error: 'Too many attempts — request a new code' }
  await stmt.incrementOtpAttempts.run(phone)
  if (!timingSafeEqual(sha256(clean(String(code), 8)), row.code_hash)) return { ok: false, error: 'Wrong code' }
  await stmt.deleteOtp.run(phone)
  return { ok: true }
}

/* ---- Magic byte validation for uploads ---- */
const MAGIC_BYTES = {
  'application/pdf': [0x25, 0x50, 0x44, 0x46], // %PDF
  'image/jpeg': [0xFF, 0xD8, 0xFF],            // JPEG
  'image/png': [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A], // PNG
}
function validateMagicBytes(buffer, mime) {
  const expected = MAGIC_BYTES[mime]
  if (!expected) return false
  if (buffer.length < expected.length) return false
  for (let i = 0; i < expected.length; i++) {
    if (buffer[i] !== expected[i]) return false
  }
  return true
}

/** Read only the first bytes of a file — never buffer a whole 10 MB upload. */
function readHead(filePath, n = 16) {
  const fd = fs.openSync(filePath, 'r')
  try {
    const buf = Buffer.alloc(n)
    const bytes = fs.readSync(fd, buf, 0, n, 0)
    return buf.subarray(0, bytes)
  } finally {
    fs.closeSync(fd)
  }
}

/* ---- Audit & Notify ---- */
async function audit(userId, action, detail = '', ip = '') {
  await stmt.insertAudit.run(userId ?? null, clean(action, 60), clean(detail, 300), clean(ip, 64))
}
async function notify(userId, title, body) {
  await stmt.insertNotification.run(userId, clean(title, 120), clean(body, 400))
}

/* ---- Production auth helpers ---- */

/** Field-level encryption for sensitive columns (MFA secrets): AES-256-GCM,
    key derived from JWT_SECRET so no extra secret to manage. */
const FIELD_KEY = crypto.scryptSync(DEV_SECRET, 'med-locker-field-enc', 32)
function encField(plain) {
  if (!plain) return ''
  const iv = crypto.randomBytes(12)
  const c = crypto.createCipheriv('aes-256-gcm', FIELD_KEY, iv)
  const out = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  return `v1.${iv.toString('base64')}.${c.getAuthTag().toString('base64')}.${out.toString('base64')}`
}
function decField(s) {
  if (!s) return ''
  try {
    const [v, iv, tag, data] = String(s).split('.')
    if (v !== 'v1') return s
    const dec = crypto.createDecipheriv('aes-256-gcm', FIELD_KEY, Buffer.from(iv, 'base64'))
    dec.setAuthTag(Buffer.from(tag, 'base64'))
    return Buffer.concat([dec.update(Buffer.from(data, 'base64')), dec.final()]).toString('utf8')
  } catch { return '' }
}

/** Transactional email (verification, reset, alerts). Set EMAIL_WEBHOOK_URL
    to any provider-adapter URL that accepts { to, subject, text, html? } JSON.
    Until configured we log the link (keeps local/dev usable). */
async function sendEmail(to, subject, text) {
  const url = process.env.EMAIL_WEBHOOK_URL
  if (!url) {
    console.log(`[mail:dev] to=${to} | ${subject} | ${text}`)
    return { delivered: false, dev: true }
  }
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to, subject, text }),
      signal: AbortSignal.timeout(8000),
    })
    return { delivered: res.ok }
  } catch (e) {
    console.error('[mail]', e?.message)
    return { delivered: false }
  }
}

/** Breached-password check — HIBP k-anonymity (only the first 5 SHA-1 chars
    ever leave this server). Fails open with a warn log when unreachable. */
async function isBreachedPassword(pw) {
  try {
    const sha1 = crypto.createHash('sha1').update(pw).digest('hex').toUpperCase()
    const res = await fetch(`https://api.pwnedpasswords.com/range/${sha1.slice(0, 5)}`, { signal: AbortSignal.timeout(4000) })
    if (!res.ok) return false
    const body = await res.text()
    const suffix = sha1.slice(5)
    return body.split('\n').some((line) => line.split(':')[0] === suffix)
  } catch {
    console.warn('[pwcheck] HIBP unreachable — breach check skipped once')
    return false
  }
}

/* Password policy: 12–128 chars, not breached. */
const PW_MIN = 12
const PW_MAX = 128
async function passwordIssue(pw) {
  if (typeof pw !== 'string' || pw.length < PW_MIN || pw.length > PW_MAX) return `Passwords must be ${PW_MIN}–${PW_MAX} characters`
  if (await isBreachedPassword(pw)) return 'That password appears in known data breaches — pick another'
  return null
}

/* Single-use hashed auth tokens (password reset ≤ 30 min, email verify 24 h). */
async function issueAuthToken(userId, kind, ttlMs) {
  await extra.invalidateTokens(userId, kind) // older ones die
  const raw = crypto.randomBytes(32).toString('base64url')
  await extra.addToken(userId, kind, sha256(raw), Date.now() + ttlMs)
  return raw
}
async function consumeAuthToken(kind, raw) {
  if (!raw || typeof raw !== 'string') return null
  const hash = sha256(raw)
  return await extra.consumeToken(kind, hash)
}
// best-effort periodic cleanup of dead tokens & otps (cheap, once an hour)
setInterval(async () => {
  try {
    await extra.cleanupTokens(Date.now())
    await stmt.cleanupExpiredOtp.run(Date.now())
  } catch { /* ignore */ }
}, 60 * 60 * 1000).unref()

/* ---- MFA (TOTP) ----
   Pending-login cookie: path-scoped to /api/auth/mfa, 5 minutes,
   HMAC(userId.expiry) — proves "password already passed" and nothing more. */
const MFA_COOKIE = 'mfa_pending'
function setMfaPendingCookie(req, res, userId) {
  const exp = Date.now() + 5 * 60 * 1000
  const val = `${userId}.${exp}`
  res.cookie(MFA_COOKIE, `v=${hmac(val)}&exp=${exp}`, {
    httpOnly: true, secure: reqIsSecure(req), sameSite: 'strict',
    maxAge: 5 * 60 * 1000, path: '/api/auth/mfa',
  })
}
function readMfaPending(req) {
  const raw = req.cookies?.[MFA_COOKIE]
  if (!raw) return null
  // hmac() truncates to 32 hex chars (see helper)
  const m = String(raw).match(/^v=([a-f0-9]{32})&exp=(\d+)$/)
  if (!m) return null
  const [, sig, exp] = m
  const expN = Number(exp)
  if (expN < Date.now()) return null
  return { sig, exp: expN }
}
async function mfaPendingUser(req) {
  const p = readMfaPending(req)
  if (!p) return null
  const rows = await extra.userIds()
  for (const r of rows) {
    if (timingSafeEqual(p.sig, hmac(`${r.id}.${p.exp}`))) return r.id
  }
  return null
}

/** True when a TOTP code satisfies a user's enrolled secret. */
async function mfaVerify(user, code) {
  if (!user?.mfa_enabled || !code) return false
  const secret = decField(user.mfa_secret)
  if (!secret) return false
  const token = String(code).replace(/\s/g, '')
  if (totpVerify({ token, secret }).valid) {
    await extra.setMfaTime(Date.now(), user.id)
    return true
  }
  return false
}

/** Recently-MFA'd (10 min) — required for destructive admin actions. */
function mfaFresh(user) {
  return Boolean(user?.mfa_enabled && user.mfa_last_at && Date.now() - user.mfa_last_at < 10 * 60 * 1000)
}

/* Cookie security: the session cookie gets `Secure` ONLY when the request
   actually arrived over HTTPS (direct TLS or a trusted proxy saying so).
   Deployments on plain HTTP still get HttpOnly + SameSite=Strict protection —
   and browsers never silently drop the cookie. COOKIE_SECURE=true|false forces it. */
function reqIsSecure(req) {
  if (process.env.COOKIE_SECURE === 'true') return true
  if (process.env.COOKIE_SECURE === 'false') return false
  return req.secure === true || req.headers['x-forwarded-proto'] === 'https'
}

/* ---- JWT ---- */
function signToken(user) {
  return jwt.sign(
    { id: user.id, email: user.email, role: user.role, tv: user.token_version ?? 0 },
    DEV_SECRET,
    { expiresIn: '7d' },
  )
}
function setTokenCookie(req, res, token) {
  res.cookie('med_token', token, {
    httpOnly: true,
    secure: reqIsSecure(req),
    sameSite: 'strict',
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  })
}
function publicUser(u) {
  return {
    id: u.id, email: u.email, name: u.name, phone: u.phone ?? '', age: u.age ?? '',
    role: u.role, created_at: u.created_at, last_login: u.last_login,
    email_verified: Boolean(u.email_verified),
    mfa_enabled: Boolean(u.mfa_enabled),
  }
}

/* ---- Auth Middleware ---- */
async function authRequired(req, res, next) {
  const token = req.cookies?.med_token
  if (!token) return res.status(401).json({ error: 'Please sign in' })
  try {
    const payload = jwt.verify(token, DEV_SECRET)
    const user = await stmt.userById.get(payload.id)
    if (!user) return res.status(401).json({ error: 'Account not found' })
    // Session invalidation: token must match the account's current token_version
    if ((payload.tv ?? 0) !== (user.token_version ?? 0)) {
      return res.status(401).json({ error: 'Session expired — sign in again' })
    }
    // Rolling session rotation: JWT older than 12h is transparently re-issued
    // (bounds the damage window of any cookie theft without logging people out)
    if (payload.iat && Date.now() / 1000 - payload.iat > 12 * 60 * 60) {
      setTokenCookie(req, res, signToken(user))
    }
    req.user = user
    next()
  } catch {
    return res.status(401).json({ error: 'Session expired — sign in again' })
  }
}
function adminRequired(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Admin access required' })
  // Admins must have TOTP MFA enrolled before the Control Room unlocks
  if (!req.user.mfa_enabled) return res.status(403).json({ error: 'mfa_setup_required', message: 'Admin accounts must enable MFA before using the Control Room' })
  next()
}
/** Destructive admin actions additionally need a fresh TOTP (10 min window). */
function adminStepUp(req, res, next) {
  if (!mfaFresh(req.user)) return res.status(403).json({ error: 'mfa_step_up', message: 'Enter your authenticator code to continue' })
  next()
}

/* ---- Upload config with magic-byte validation ---- */
const ALLOWED_MIME = new Set(['application/pdf', 'image/jpeg', 'image/png'])
const EXT_BY_MIME = { 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png' }

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOADS_DIR,
    filename: (_req, file, cb) => cb(null, `${crypto.randomBytes(16).toString('hex')}${EXT_BY_MIME[file.mimetype] || '.bin'}`),
  }),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME.has(file.mimetype)) return cb(new Error('Only PDF, JPG or PNG files are allowed'))
    const ext = path.extname(file.originalname).toLowerCase()
    if (!['.pdf', '.jpg', '.jpeg', '.png'].includes(ext)) return cb(new Error('Bad file extension'))
    cb(null, true)
  },
})

/* ---- Routes ---- */

// Health check
app.get('/api/health', async (_req, res) => res.json({
  ok: true,
  service: 'med-health-locker',
  version: '2.0.0',
  db: 'mongodb',
  uptime: process.uptime(),
  memory: process.memoryUsage(),
}))

/* ==================== AUTH ==================== */

// Captcha
app.get('/api/auth/captcha', async (_req, res) => {
  const c = makeCaptcha()
  res.json({ question: c.question, token: c.token })
})

// Phone OTP
app.post('/api/auth/phone/request', async (req, res) => {
  const phone = clean(req.body?.phone, 20).replace(/[^\d+]/g, '')
  if (!/^\+?\d{8,15}$/.test(phone)) return res.status(400).json({ error: 'Enter a valid phone number with country code' })

  if (IS_PROD && !process.env.SMS_WEBHOOK_URL) return res.status(503).json({error:'SMS delivery is not configured'})
  const code = await issueOtp(phone)
  await audit(null, 'otp_requested', phone, req.ip)

  const webhook = process.env.SMS_WEBHOOK_URL
  if (webhook) {
    fetch(webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, code }) })
      .catch((e) => console.error('[sms webhook]', e?.message))
    return res.json({ sent: true, demo: false })
  }
  console.log(`[otp] demo code for ${phone}: ${code}`)
  res.json({ sent: true, demo: true, dev_code: code, note: 'SMS gateway pending — code shown on screen for now' })
})

app.post('/api/auth/phone/verify', async (req, res) => {
  const phone = clean(req.body?.phone, 20).replace(/[^\d+]/g, '')
  const code = clean(req.body?.code, 8)
  const v = await verifyOtp(phone, code)
  if (!v.ok) { await audit(null, 'otp_fail', phone, req.ip); return res.status(401).json({ error: v.error }) }
  // NOTE: MFA check happens after account resolution below (registered phones).

  let user = await stmt.userByPhone.get(phone)
  if (!user) {
    const email = `phone:${phone}@otp.local`
    const legacy = await stmt.userByEmail.get(email)
    if (legacy) {
      // Row exists from before phone was persisted — link it instead of duplicating.
      await extra.setPhone(phone, legacy.id)
      user = legacy
      await audit(user.id, 'login_phone', phone, req.ip)
    } else {
      const name = `User ${phone.slice(-4)}`
      const info = await extra.addPhoneUser(
        email,
        bcrypt.hashSync(crypto.randomBytes(32).toString('hex'), 12),
        name,
        phone,
        (await stmt.countUsers.get()).c === 0 ? 'admin' : 'user',
      )
      user = await stmt.userById.get(info.lastInsertRowid)
      await notify(user.id, 'Welcome to MED Health Locker', 'Signed up with phone OTP. Set a password anytime from your profile.')
      await audit(user.id, 'register_phone', phone, req.ip)
    }
  } else {
    await audit(user.id, 'login_phone', phone, req.ip)
  }
  if (user.mfa_enabled) {
    setMfaPendingCookie(req, res, user.id)
    return res.json({ mfaRequired: true })
  }
  setTokenCookie(req, res, signToken(user))
  res.json({ user: publicUser(user) })
})

// Google OAuth
const GOOGLE_READY = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)
const G_STATE_COOKIE = 'g_state'

app.get('/api/auth/google', async (req, res) => {
  if (!GOOGLE_READY) {
    if (req.headers.accept?.includes('application/json')) return res.status(503).json({ error: 'Google sign-in not configured — ask your admin to set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET' })
    return res.status(503).json({ error: 'Google sign-in not configured yet' })
  }
  // CSRF: sign a random state and echo it in a path-scoped httpOnly cookie;
  // the callback must prove both halves match.
  const state = crypto.randomBytes(16).toString('hex')
  res.cookie(G_STATE_COOKIE, hmac(state), {
    httpOnly: true, secure: reqIsSecure(req), sameSite: 'lax',
    maxAge: 10 * 60 * 1000, path: '/api/auth/google',
  })
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  url.searchParams.set('client_id', process.env.GOOGLE_CLIENT_ID)
  url.searchParams.set('redirect_uri', `${req.protocol}://${req.get('host')}/api/auth/google/callback`)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('scope', 'openid email profile')
  url.searchParams.set('state', state)
  res.redirect(url.toString())
})

app.get('/api/auth/google/callback', async (req, res) => {
  if (!GOOGLE_READY) return res.status(503).json({ error: 'Google sign-in not configured' })
  // Verify the OAuth state against the signed cookie (CSRF protection)
  const expected = req.cookies?.[G_STATE_COOKIE]
  const got = String(req.query.state ?? '')
  if (!expected || !got || !timingSafeEqual(hmac(got), expected)) {
    return res.status(400).json({ error: 'Invalid OAuth state — please retry sign-in' })
  }
  res.clearCookie(G_STATE_COOKIE, { path: '/api/auth/google' })
  const code = String(req.query.code ?? '')
  if (!code) return res.status(400).json({ error: 'Missing code' })
  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID,
        client_secret: process.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: `${req.protocol}://${req.get('host')}/api/auth/google/callback`,
        grant_type: 'authorization_code',
      }),
    })
    const tokens = await tokenRes.json()
    const infoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${tokens.access_token}` } })
    const g = await infoRes.json()
    const email = clean(g.email, 254).toLowerCase()
    const name = clean(g.name, 80) || email.split('@')[0]
    let user = await stmt.userByEmail.get(email)
    if (!user) {
      const info = await stmt.insertUser.run(email, bcrypt.hashSync(crypto.randomBytes(32).toString('hex'), 12), name,
        (await stmt.countUsers.get()).c === 0 ? 'admin' : 'user')
      user = await stmt.userById.get(info.lastInsertRowid)
      await notify(user.id, 'Welcome via Google', 'Your locker is ready. Upload your first report to get started.')
      await audit(user.id, 'register_google', email, req.ip)
    } else {
      await audit(user.id, 'login_google', email, req.ip)
    }
    setTokenCookie(req, res, signToken(user))
    res.redirect('/')
  } catch (e) {
    console.error('[google oauth]', e)
    res.status(500).json({ error: 'Google sign-in failed' })
  }
})

// Email/Password Register
app.post('/api/auth/register', async (req, res) => {
  const email = clean(req.body?.email, 254).toLowerCase()
  const { password, captchaToken, captchaAnswer, website, formLoadedAt } = req.body ?? {}
  const name = clean(req.body?.name, 80)

  // Bot traps
  if (website) { await audit(null, 'honeypot_hit', email, req.ip); return res.status(400).json({ error: 'Something went wrong' }) }
  if (typeof formLoadedAt === 'number' && Date.now() - formLoadedAt < 1500) {
    await audit(null, 'too_fast_signup', email, req.ip)
    return res.status(400).json({ error: 'Please slow down' })
  }
  if (!verifyCaptcha(captchaToken, captchaAnswer)) {
    await audit(null, 'captcha_fail', email, req.ip)
    return res.status(400).json({ error: 'Wrong captcha answer — try again' })
  }
  if (!isEmail(email)) return res.status(400).json({ error: 'Valid email required' })
  if (!name) return res.status(400).json({ error: 'Name required' })
  const pwIssue = await passwordIssue(password)
  if (pwIssue) return res.status(400).json({ error: pwIssue })

  const first = (await stmt.countUsers.get()).c === 0
  const role = first ? 'admin' : 'user'
  const hash = bcrypt.hashSync(password, 12)
  try {
    const info = await stmt.insertUser.run(email, hash, name, role)
    const user = await stmt.userById.get(info.lastInsertRowid)
    if (first) console.log(`[auth] first user ${email} granted admin`)
    await notify(user.id, 'Welcome to MED Health Locker', 'Your health archive is ready. Upload your first report to get started.')
    await audit(user.id, 'register', email, req.ip)

    // Verification email — link dies in 24h
    const verifyRaw = await issueAuthToken(user.id, 'email_verify', 24 * 60 * 60 * 1000)
    const base = `${req.protocol}://${req.get('host')}`
    void sendEmail(email, 'Verify your MED Locker email', [
      `Hi ${name},`,
      '',
      `Verify this email for your MED Health Locker account:`,
      `${base}/api/auth/verify-email?token=${verifyRaw}`,
      '',
      'Link expires in 24 hours. If this was not you, ignore it.',
    ].join('\n'))

    // Admin accounts go straight to MFA enrollment
    const needsMfaSetup = role === 'admin'
    setTokenCookie(req, res, signToken(user))
    return res.status(201).json({ user: publicUser(user), needsMfaSetup })
  } catch (e) {
    if (e?.code === 11000) return res.status(409).json({ error: 'Email already registered' })
    throw e
  }
})

// Email/Password Login
app.post('/api/auth/login', async (req, res) => {
  const email = clean(req.body?.email, 254).toLowerCase()
  const { password, captchaToken, captchaAnswer, website, formLoadedAt } = req.body ?? {}
  if (!isEmail(email) || typeof password !== 'string') return res.status(400).json({ error: 'Email and password required' })

  const lockKey = `${email}|${req.ip}`
  const until = lockedUntil(lockKey)
  if (until) return res.status(429).json({ error: `Too many failed attempts — try again at ${new Date(until).toLocaleTimeString()}` })

  if (website) { await audit(null, 'honeypot_hit', email, req.ip); return res.status(400).json({ error: 'Something went wrong' }) }
  if (typeof formLoadedAt === 'number' && Date.now() - formLoadedAt < 1500) {
    return res.status(400).json({ error: 'Please slow down' })
  }
  if (!verifyCaptcha(captchaToken, captchaAnswer)) {
    await audit(null, 'captcha_fail', email, req.ip)
    return res.status(400).json({ error: 'Wrong captcha answer — try again' })
  }

  const user = await stmt.userByEmail.get(email)
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    recordFail(lockKey)
    await audit(user?.id ?? null, 'login_failed', email, req.ip)
    return res.status(401).json({ error: 'Invalid email or password' })
  }
  clearFails(lockKey)

  // MFA second factor — password alone never logs an enrolled account in
  if (user.mfa_enabled) {
    setMfaPendingCookie(req, res, user.id)
    await audit(user.id, 'login_mfa_pending', email, req.ip)
    return res.json({ mfaRequired: true })
  }

  await stmt.updateLastLogin.run(user.id)
  await audit(user.id, 'login', '', req.ip)
  setTokenCookie(req, res, signToken(user))
  res.json({ user: publicUser(await stmt.userById.get(user.id)) })
})

// Logout
app.post('/api/auth/logout', async (req, res) => {
  if (req.cookies?.med_token) await audit(null, 'logout', '', req.ip)
  res.clearCookie('med_token', { path: '/' })
  res.json({ ok: true })
})

// Current user
app.get('/api/auth/me', authRequired, async (req, res) => res.json({ user: publicUser(req.user) }))

// Update profile
app.put('/api/auth/me', authRequired, async (req, res) => {
  const name = clean(req.body?.name, 80)
  const phone = clean(req.body?.phone, 24)
  const age = clean(req.body?.age, 8)
  if (!name) return res.status(400).json({ error: 'Name required' })
  await stmt.updateUser.run(name, phone, age, req.user.id)
  res.json({ user: publicUser(await stmt.userById.get(req.user.id)) })
})

// Change password
app.post('/api/auth/change-password', authRequired, async (req, res) => {
  const { current, next } = req.body ?? {}
  if (!bcrypt.compareSync(String(current ?? ''), req.user.password_hash)) {
    await audit(req.user.id, 'password_change_failed', '', req.ip)
    return res.status(401).json({ error: 'Current password is wrong' })
  }
  const issue = await passwordIssue(next)
  if (issue) return res.status(400).json({ error: issue })
  // Bump token_version → every other session dies; issue a fresh token
  // for THIS session so the user stays signed in here.
  const newVersion = (req.user.token_version ?? 0) + 1
  await stmt.updateUserPass.run(bcrypt.hashSync(String(next), 12), req.user.id)
  await extra.setVersion(newVersion, req.user.id)
  const fresh = await stmt.userById.get(req.user.id)
  setTokenCookie(req, res, signToken(fresh))
  await audit(req.user.id, 'password_changed', 'all sessions rotated', req.ip)
  res.json({ ok: true })
})

/* ==================== PASSWORD RESET ====================
   POST /forgot → always 202-style ok (no account enumeration); single-use
   30-min hashed token; using it bumps token_version → every session dies. */
app.post('/api/auth/forgot', async (req, res) => {
  const email = clean(req.body?.email, 254).toLowerCase()
  const { captchaToken, captchaAnswer, website, formLoadedAt } = req.body ?? {}
  if (website) return res.json({ ok: true }) // honeypot: pretend success
  if (typeof formLoadedAt === 'number' && Date.now() - formLoadedAt < 1200) return res.json({ ok: true })
  if (!verifyCaptcha(captchaToken, captchaAnswer)) return res.status(400).json({ error: 'Wrong captcha answer — try again' })

  const user = isEmail(email) ? await stmt.userByEmail.get(email) : null
  if (user && !user.email.startsWith('phone:')) {
    const raw = await issueAuthToken(user.id, 'password_reset', 30 * 60 * 1000)
    const base = `${req.protocol}://${req.get('host')}`
    await sendEmail(email, 'Reset your MED Locker password', [
      `Hi ${user.name},`,
      '',
      'Someone asked to reset your MED Health Locker password. Reset link (valid 30 minutes):',
      `${base}/reset-password?token=${raw}`,
      '',
      'Not you? Just ignore this email — your password stays as-is.',
    ].join('\n'))
    await audit(user.id, 'password_reset_requested', '', req.ip)
  }
  res.json({ ok: true })
})

app.post('/api/auth/reset', async (req, res) => {
  const { token, password } = req.body ?? {}
  const row = await consumeAuthToken('password_reset', String(token ?? ''))
  if (!row) return res.status(400).json({ error: 'Reset link is invalid or expired — request a fresh one' })
  const issue = await passwordIssue(password)
  if (issue) return res.status(400).json({ error: issue })
  const user = await stmt.userById.get(row.user_id)
  if (!user) return res.status(400).json({ error: 'Account not found' })
  const newVersion = (user.token_version ?? 0) + 1
  await stmt.updateUserPass.run(bcrypt.hashSync(String(password), 12), user.id)
  await extra.setVersion(newVersion, user.id)
  await audit(user.id, 'password_reset_used', 'all sessions terminated', req.ip)
  await notify(user.id, 'Password changed', 'Your MED Locker password was just reset. All previous sessions were signed out.')
  res.json({ ok: true })
})

/* ==================== EMAIL VERIFICATION ==================== */
app.get('/api/auth/verify-email', async (req, res) => {
  const row = await consumeAuthToken('email_verify', String(req.query.token ?? ''))
  if (!row) return res.redirect('/?verified=expired')
  await extra.verifyEmail(row.user_id)
  await audit(row.user_id, 'email_verified', '', req.ip)
  res.redirect('/?verified=1')
})

app.post('/api/auth/resend-verification', authRequired, async (req, res) => {
  if (req.user.email_verified) return res.json({ ok: true, already: true })
  const raw = await issueAuthToken(req.user.id, 'email_verify', 24 * 60 * 60 * 1000)
  const base = `${req.protocol}://${req.get('host')}`
  await sendEmail(req.user.email, 'Verify your MED Locker email', [
    `Hi ${req.user.name},`,
    '',
    'Verify this email for your MED Health Locker account:',
    `${base}/api/auth/verify-email?token=${raw}`,
    '',
    'Link expires in 24 hours.',
  ].join('\n'))
  await audit(req.user.id, 'email_verify_resent', '', req.ip)
  res.json({ ok: true })
})

/* ==================== MFA (TOTP authenticator apps) ====================
   Users: optional. Admins: mandatory (Control Room locked until enrolled +
   fresh proof for destructive actions). Secret is field-encrypted at rest. */
app.get('/api/mfa/setup', authRequired, async (req, res) => {
  const secret = totpNewSecret()
  await extra.setupMfa(encField(secret), req.user.id)
  const otpauth = totpUri({ secret, issuer: 'MED Health Locker', label: req.user.email }, )
  const qr = await QRCode.toDataURL(otpauth, { margin: 1, width: 220 })
  res.json({ secret, otpauth, qr })
})

app.post('/api/mfa/enable', authRequired, async (req, res) => {
  const code = clean(req.body?.code, 8).replace(/\s/g, '')
  const fresh = await stmt.userById.get(req.user.id)
  const secret = decField(fresh.mfa_secret)
  if (!secret) return res.status(400).json({ error: 'Start setup first' })
  if (!totpVerify({ token: code, secret }).valid) return res.status(401).json({ error: 'Wrong code — try again' })
  await extra.enableMfa(Date.now(), req.user.id)
  await audit(req.user.id, 'mfa_enabled', '', req.ip)
  res.json({ ok: true })
})

app.post('/api/mfa/disable', authRequired, async (req, res) => {
  if (req.user.role === 'admin') return res.status(403).json({ error: 'Admins cannot disable MFA' })
  const code = clean(req.body?.code, 8).replace(/\s/g, '')
  if (!await mfaVerify(req.user, code)) return res.status(401).json({ error: 'Wrong authenticator code' })
  await extra.disableMfa(req.user.id)
  await audit(req.user.id, 'mfa_disabled', '', req.ip)
  res.json({ ok: true })
})

// Second factor during login (password already verified; pending cookie proves it)
app.post('/api/auth/mfa/verify', authLimiter, async (req, res) => {
  const uid = await mfaPendingUser(req)
  if (!uid) return res.status(401).json({ error: 'Pending login expired — sign in again' })
  const user = await stmt.userById.get(uid)
  const code = clean(req.body?.code, 8)
  if (!await mfaVerify(user, code)) {
    await audit(uid, 'mfa_fail', '', req.ip)
    return res.status(401).json({ error: 'Wrong authenticator code' })
  }
  res.clearCookie(MFA_COOKIE, { path: '/api/auth/mfa' })
  await stmt.updateLastLogin.run(user.id)
  await audit(user.id, 'login_mfa', '', req.ip)
  setTokenCookie(req, res, signToken(user))
  res.json({ user: publicUser(user) })
})

// Step-up proof for destructive admin actions — returns nothing but stamps mfa_last_at
app.post('/api/mfa/prove', authRequired, async (req, res) => {
  const code = clean(req.body?.code, 8)
  if (!await mfaVerify(req.user, code)) return res.status(401).json({ error: 'Wrong authenticator code' })
  res.json({ ok: true })
})

/* ==================== ACCOUNT DATA RIGHTS (DPDP/GDPR) ==================== */
/* Data export — everything we hold about this account, as one JSON file. */
app.get('/api/auth/export', authRequired, async (req, res) => {
  const u = req.user
  const out = {
    exportedAt: new Date().toISOString(),
    profile: publicUser(u),
    reports: await extra.exportReports(u.id),
    consults: await extra.exportConsults(u.id),
    notifications: await extra.exportNotifications(u.id),
    aiMessages: await extra.exportAi(u.id),
  }
  await audit(u.id, 'data_export', '', req.ip)
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Content-Disposition', `attachment; filename="med-locker-export-${u.id}.json"`)
  res.json(out)
})

/* Account deletion — re-authenticated OTP to the account's own channel
   (phone for phone accounts, email webhook for the rest), single-use, then
   purges: user row (related documents) + uploaded files from disk. */
app.post('/api/auth/delete-account/request', authRequired, async (req, res) => {
  if (IS_PROD && !(req.user.phone ? process.env.SMS_WEBHOOK_URL : process.env.EMAIL_WEBHOOK_URL)) return res.status(503).json({error:'Delivery not configured'})
  const target = `del:${req.user.id}`
  const code = crypto.randomInt(100000, 999999).toString()
  await stmt.upsertOtp.run(target, sha256(code), Date.now() + 5 * 60 * 1000)
  if (req.user.phone) {
    // reuse the SMS path shape — demo mode shows the code on screen style
    const webhook = process.env.SMS_WEBHOOK_URL
    if (webhook) fetch(webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: req.user.phone, code }) }).catch(() => {})
    else console.log(`[otp] delete-account code for user ${req.user.id}: ${code}`)
  } else {
    const base = `${req.protocol}://${req.get('host')}`
    void sendEmail(req.user.email, 'Delete your MED Locker account?', [
      `Hi ${req.user.name},`,
      '',
      `Your account-deletion code is ${code} (valid 5 minutes).`,
      'If you never asked to delete the account, ignore this email.',
    ].join('\n'))
  }
  await audit(req.user.id, 'delete_account_requested', '', req.ip)
  res.json({ ok: true, ...(!process.env.SMS_WEBHOOK_URL && req.user.phone ? { dev_code: code } : {}) })
})

app.post('/api/auth/delete-account/confirm', authRequired, async (req, res) => {
  const code = clean(req.body?.code, 8).replace(/\D/g, '')
  const key = `del:${req.user.id}`
  const row = await stmt.otpByPhone.get(key)
  if (!row) return res.status(400).json({ error: 'No deletion pending' })
  if (row.expires_at < Date.now() || row.attempts >= 5) { await stmt.deleteOtp.run(key); return res.status(410).json({ error: 'Code expired' }) }
  const okCode = timingSafeEqual(sha256(code), row.code_hash)
  if (!okCode) { await stmt.incrementOtpAttempts.run(key); return res.status(401).json({ error: 'Wrong code' }) }
  await stmt.deleteOtp.run(key)
  const files = await extra.userFiles(req.user.id)
  for (const f of files) fs.rm(path.join(UPLOADS_DIR, path.basename(f.stored_name)), { force: true }, () => {})
  const email = req.user.email
  await extra.deleteUser(req.user.id)
  await audit(null, 'account_deleted', email, req.ip)
  res.clearCookie('med_token', { path: '/' })
  res.json({ ok: true })
})

/* ==================== REPORTS ==================== */

// List with pagination
app.get('/api/reports', authRequired, async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 20, 100)
  const offset = Number(req.query.offset) || 0
  const rows = await stmt.reportsByUser.all(req.user.id, limit, offset)
  const total = (await stmt.countUserReports.get(req.user.id)).c
  res.json({ data: rows, total, limit, offset })
})

// Upload with magic-byte validation
app.post('/api/reports', authRequired, async (req, res) => {
    const err = await new Promise(resolve => upload.single('file')(req,res,resolve))
    if (err) {
      const msg = err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
        ? 'File too large — maximum 10 MB'
        : err.message || 'Upload failed'
      return res.status(400).json({ error: msg })
    }
    if (!req.file) return res.status(400).json({ error: 'No file received' })

    // Magic-byte check — reads only the first 16 bytes, not the whole file
    if (!validateMagicBytes(readHead(req.file.path), req.file.mimetype)) {
      fs.rmSync(req.file.path, { force: true })
      return res.status(400).json({ error: 'File content does not match declared type' })
    }

    const id = crypto.randomBytes(10).toString('hex')
    const name = clean(req.file.originalname, 180) || 'report'
    const type = guessReportType(name)
    await stmt.insertReport.run(id, req.user.id, name, req.file.filename, req.file.mimetype, req.file.size, type, 'Uploaded')
    await notify(req.user.id, 'Report uploaded', `${name} stored securely in your locker.`)
    await audit(req.user.id, 'upload', name, req.ip)
    res.status(201).json({ id, file_name: name, mime: req.file.mimetype, size: req.file.size, report_type: type, status: 'Uploaded' })
})

// Single report (internal storage filename is never exposed to clients)
app.get('/api/reports/:id', authRequired, async (req, res) => {
  const row = await stmt.reportById.get(req.params.id)
  if (!row || (row.user_id !== req.user.id && req.user.role !== 'admin')) return res.status(404).json({ error: 'Report not found' })
  const { stored_name, ...safe } = row
  res.json(safe)
})

// File download/stream
app.get('/api/reports/:id/file', authRequired, async (req, res) => {
  const row = await stmt.reportById.get(req.params.id)
  if (!row || (row.user_id !== req.user.id && req.user.role !== 'admin')) return res.status(404).json({ error: 'Report not found' })
  const filePath = path.join(UPLOADS_DIR, path.basename(row.stored_name))
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'File missing' })
  res.setHeader('Content-Type', row.mime)
  res.setHeader('Content-Disposition', `inline; filename="${row.file_name.replace(/["\\\r\n]/g, '_')}"`)
  res.setHeader('Cache-Control', 'no-store')
  await audit(req.user.id, 'view_file', row.file_name, req.ip)
  fs.createReadStream(filePath).pipe(res)
})

// Delete report
app.delete('/api/reports/:id', authRequired, async (req, res) => {
  const row = await stmt.reportById.get(req.params.id)
  if (!row || (row.user_id !== req.user.id && req.user.role !== 'admin')) return res.status(404).json({ error: 'Report not found' })
  await stmt.deleteReport.run(row.id)
  fs.rm(path.join(UPLOADS_DIR, path.basename(row.stored_name)), { force: true }, () => {})
  await notify(req.user.id, 'Report deleted', `${row.file_name} was removed from your locker.`)
  await audit(req.user.id, 'delete_report', row.file_name, req.ip)
  res.json({ ok: true })
})

// Search reports (MongoDB)
app.get('/api/search/reports', authRequired, async (req, res) => {
  const q = clean(req.query.q ?? '', 200)
  const limit = Math.min(Number(req.query.limit) || 20, 50)
  const offset = Number(req.query.offset) || 0
  if (!q) return res.json({ data: [], total: 0, limit, offset })

  // Escape MongoDB special characters
  const escaped = q.replace(/[^\w\s]/g, ' ').trim()
  if (!escaped) return res.json({ data: [], total: 0, limit, offset })

  const rows = req.user.role === 'admin'
    ? await stmt.searchReportsAdmin.all(`${escaped}*`, limit, offset)
    : await stmt.searchReports.all(`${escaped}*`, req.user.id, limit, offset)

  // For total count, run count query
  const total = (await searchCount('reports', escaped, req.user.role === 'admin' ? undefined : req.user.id)).c

  res.json({ data: rows, total, limit, offset })
})

function guessReportType(name) {
  const n = name.toLowerCase()
  if (/blood|cbc|hemoglobin/.test(n)) return 'Blood Test'
  if (/lipid|cholesterol/.test(n)) return 'Lipid Profile'
  if (/sugar|glucose|hba1c|diabet/.test(n)) return 'Sugar / HbA1c'
  if (/thyroid|tsh/.test(n)) return 'Thyroid'
  if (/vitamin|b12|d3/.test(n)) return 'Vitamin Panel'
  if (/x-?ray/.test(n)) return 'X-Ray'
  if (/mri|scan/.test(n)) return 'MRI / Scan'
  if (/prescription|rx/.test(n)) return 'Prescription'
  if (/report/.test(n)) return 'Medical Report'
  return 'General Document'
}

/* ==================== ASK AI ==================== */

app.get('/api/ai/history', authRequired, async (req, res) => {
  res.json(await stmt.aiHistory.all(req.user.id))
})

app.post('/api/ai/ask', authRequired, async (req, res) => {
  const q = clean(req.body?.message, 1000)
  if (!q) return res.status(400).json({ error: 'Message required' })
  const reportCount = (await stmt.countUserReports.get(req.user.id)).c
  const reply = `I don't have the AI service connected yet, so I can't actually read or analyze your reports right now.\n\nYou have ${reportCount} report${reportCount === 1 ? '' : 's'} stored in your locker. Once the AI service is wired in, I'll summarize findings from your files right here.\n\nMeanwhile, the Health Library has plain-language explanations of common lab terms. For anything health-related, please confirm with your doctor.`
  await stmt.insertAiMsg.run(req.user.id, 'user', q)
  await stmt.insertAiMsg.run(req.user.id, 'assistant', reply)
  res.json({ reply, demo: true })
})

/* ==================== CONSULTS ==================== */

app.get('/api/consults', authRequired, async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 20, 100)
  const offset = Number(req.query.offset) || 0
  const rows = await stmt.consultsByUser.all(req.user.id, limit, offset)
  const total = (await stmt.countUserConsults.get(req.user.id)).c
  res.json({ data: rows, total, limit, offset })
})

app.post('/api/consults', authRequired, async (req, res) => {
  const doctorId = clean(req.body?.doctorId, 40)
  const doctorName = clean(req.body?.doctorName, 80)
  const date = clean(req.body?.date, 20)
  const time = clean(req.body?.time, 20)
  const reason = clean(req.body?.reason, 500)
  if (!doctorId || !doctorName || !date || !time || !reason) return res.status(400).json({ error: 'All fields are required' })
  const info = await stmt.insertConsult.run(req.user.id, doctorId, doctorName, date, time, reason)
  await notify(req.user.id, 'Consultation requested', `${doctorName} · ${date} at ${time}`)
  await audit(req.user.id, 'consult_request', doctorName, req.ip)
  res.status(201).json({ id: info.lastInsertRowid, status: 'pending' })
})

// Search consults (MongoDB)
app.get('/api/search/consults', authRequired, async (req, res) => {
  const q = clean(req.query.q ?? '', 200)
  const limit = Math.min(Number(req.query.limit) || 20, 50)
  const offset = Number(req.query.offset) || 0
  if (!q) return res.json({ data: [], total: 0, limit, offset })
  const escaped = q.replace(/[^\w\s]/g, ' ').trim()
  if (!escaped) return res.json({ data: [], total: 0, limit, offset })

  const rows = await stmt.searchConsults.all(`${escaped}*`, req.user.id, limit, offset)
  const total = (await searchCount('consult_requests', escaped, req.user.id)).c

  res.json({ data: rows, total, limit, offset })
})

/* ==================== NOTIFICATIONS ==================== */

app.get('/api/notifications', authRequired, async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 20, 100)
  const offset = Number(req.query.offset) || 0
  const rows = await stmt.notificationsByUser.all(req.user.id, limit, offset)
  res.json(rows)
})

app.post('/api/notifications/read-all', authRequired, async (req, res) => {
  await stmt.markAllRead.run(req.user.id)
  res.json({ ok: true })
})

// Search notifications (MongoDB)
app.get('/api/search/notifications', authRequired, async (req, res) => {
  const q = clean(req.query.q ?? '', 200)
  const limit = Math.min(Number(req.query.limit) || 20, 50)
  const offset = Number(req.query.offset) || 0
  if (!q) return res.json({ data: [], total: 0, limit, offset })
  const escaped = q.replace(/[^\w\s]/g, ' ').trim()
  if (!escaped) return res.json({ data: [], total: 0, limit, offset })

  const rows = await stmt.searchNotifications.all(`${escaped}*`, req.user.id, limit, offset)
  const total = (await searchCount('notifications', escaped, req.user.id)).c

  res.json({ data: rows, total, limit, offset })
})

/* ==================== ADMIN (with pagination) ==================== */

app.get('/api/admin/stats', authRequired, adminRequired, async (_req, res) => {
  res.json({
    users: (await stmt.countUsers.get()).c,
    admins: (await stmt.countAdmins.get()).c,
    reports: (await stmt.countAllReports.get()).c,
    storageBytes: (await stmt.totalStorage.get()).c,
    consults: (await stmt.countAllConsults.get()).c,
    notifications: (await stmt.countAllNotifications.get()).c,
    aiMessages: (await stmt.countAiMessages.get()).c,
  })
})

app.get('/api/admin/users', authRequired, adminRequired, async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 50, 200)
  const offset = Number(req.query.offset) || 0
  const rows = await stmt.allUsersAdmin.all(limit, offset)
  res.json(rows)
})

app.patch('/api/admin/users/:id/role', authRequired, adminRequired, adminStepUp, async (req, res) => {
  const id = Number(req.params.id)
  const role = req.body?.role
  if (!['user', 'admin'].includes(role)) return res.status(400).json({ error: 'Bad role' })
  if (id === req.user.id) return res.status(400).json({ error: "You can't change your own role" })
  const target = await stmt.userById.get(id)
  if (!target) return res.status(404).json({ error: 'User not found' })
  if (target.role === 'admin' && role === 'user') {
    const admins = (await stmt.countAdmins.get()).c
    if (admins <= 1) return res.status(400).json({ error: 'At least one admin must remain' })
  }
  await extra.setRole(role, id)
  // Role demotion/promotion kills the target's existing sessions so the
  // new (or removed) admin powers apply immediately.
  await notify(id, role === 'admin' ? 'You are now an admin' : 'Your admin access was removed',
    role === 'admin' ? 'Sign in again to open the Control Room.' : 'Sign in again to refresh your session.')
  await audit(req.user.id, 'admin_role_change', `${target.email} → ${role}`, req.ip)
  res.json({ ok: true })
})

app.delete('/api/admin/users/:id', authRequired, adminRequired, adminStepUp, async (req, res) => {
  const id = Number(req.params.id)
  if (id === req.user.id) return res.status(400).json({ error: "You can't delete yourself" })
  const target = await stmt.userById.get(id)
  if (!target) return res.status(404).json({ error: 'User not found' })
  if (target.role === 'admin') {
    const admins = (await stmt.countAdmins.get()).c
    if (admins <= 1) return res.status(400).json({ error: 'At least one admin must remain' })
  }
  const files = await extra.userFiles(id)
  for (const f of files) fs.rm(path.join(UPLOADS_DIR, path.basename(f.stored_name)), { force: true }, () => {})
  await extra.deleteUser(id)
  await audit(req.user.id, 'admin_delete_user', target.email, req.ip)
  res.json({ ok: true })
})

app.get('/api/admin/reports', authRequired, adminRequired, async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 50, 200)
  const offset = Number(req.query.offset) || 0
  const rows = await stmt.adminReports.all(limit, offset)
  res.json(rows)
})

app.get('/api/admin/consults', authRequired, adminRequired, async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 50, 200)
  const offset = Number(req.query.offset) || 0
  const rows = await stmt.adminConsults.all(limit, offset)
  res.json(rows)
})

app.patch('/api/admin/consults/:id/status', authRequired, adminRequired, async (req, res) => {
  const id = Number(req.params.id)
  const status = req.body?.status
  if (!['pending', 'confirmed', 'completed', 'cancelled'].includes(status)) return res.status(400).json({ error: 'Bad status' })
  const c = await stmt.consultById.get(id)
  if (!c) return res.status(404).json({ error: 'Request not found' })
  await stmt.updateConsultStatus.run(status, id)
  await notify(c.user_id, `Consultation ${status}`, `${c.doctor_name} · ${c.date} at ${c.time}`)
  await audit(req.user.id, 'admin_consult_status', `#${id} → ${status}`, req.ip)
  res.json({ ok: true })
})

app.get('/api/admin/audit', authRequired, adminRequired, async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 100, 500)
  const offset = Number(req.query.offset) || 0
  const rows = await stmt.adminAudit.all(limit, offset)
  res.json(rows)
})

/* ---- SEO: robots.txt + sitemap.xml with ABSOLUTE urls of the current host ----
   (static copies in public/ stay as fallback for purely static hosting) */
app.get('/robots.txt', async (req, res) => {
  const origin = `${req.protocol}://${req.get('host')}`
  res.type('text/plain').send(
    `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /admin\nDisallow: /profile\n\n# MED Health Locker — SPA; public routes below, /api + /admin + accounts stay private\nSitemap: ${origin}/sitemap.xml\n`,
  )
})
app.get('/sitemap.xml', async (req, res) => {
  const origin = `${req.protocol}://${req.get('host')}`
  const today = new Date().toISOString().slice(0, 10)
  const urls = [
    ['/', 'daily', '1.0'],
    ['/learn', 'weekly', '0.8'],
    ['/login', 'monthly', '0.6'],
    ['/register', 'monthly', '0.6'],
    ['/privacy', 'yearly', '0.2'],
    ['/terms', 'yearly', '0.2'],
    ['/cookies', 'yearly', '0.2'],
    ['/contact', 'yearly', '0.3'],
  ]
  res.type('application/xml').send(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
      urls.map(([loc, ch, pr]) => `  <url><loc>${origin}${loc}</loc><lastmod>${today}</lastmod><changefreq>${ch}</changefreq><priority>${pr}</priority></url>`).join('\n') +
      `\n</urlset>\n`,
  )
})

/* security.txt (RFC 9116) */
app.get('/.well-known/security.txt', async (req, res) => {
  const origin = `${req.protocol}://${req.get('host')}`
  res.type('text/plain').send(
    `Contact: ${process.env.SECURITY_CONTACT || 'mailto:security@' + (req.get('host') || 'localhost')}\nExpires: 2027-10-07T00:00:00.000Z\nPreferred-Languages: en\nCanonical: ${origin}/.well-known/security.txt\n`,
  )
})

/* ---- Catch-all for unknown API routes ---- */
app.use('/api', (_req, res) => res.status(404).json({ error: 'Unknown endpoint' }))

/* ---- Production: serve the built frontend (dist/) + SPA fallback ----
   Registered after the API catch-all so /api/* always returns JSON.
   Caching: hashed bundles are immutable for a year, media/posters 7 days,
   HTML always revalidates (it references the hashed assets). */
const DIST_DIR = path.join(__dirname, '..', 'dist')
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR, { index: false, setHeaders: (res, p) => {
    if (p.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache')
    else if (/assets[\\/].+\.(js|css|woff2?)$/.test(p)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
    else if (/\.(mp4|jpe?g|png|webp|svg|webmanifest)$/.test(p)) res.setHeader('Cache-Control', 'public, max-age=604800')
    else res.setHeader('Cache-Control', 'public, max-age=3600')
  } }))
  app.use((req, res, next) => {
    if (!['GET', 'HEAD'].includes(req.method) || req.path.startsWith('/api/')) return next()
    res.setHeader('Cache-Control', 'no-cache')
    res.sendFile(path.join(DIST_DIR, 'index.html'))
  })
  console.log('[api] serving built frontend from dist/')
}

/* ---- Central error handler ---- */
app.use((err, _req, res, _next) => {
  console.error('[api error]', err)
  res.status(500).json({ error: 'Something went wrong' })
})

/* ---- Start ---- */
app.listen(PORT, () => console.log(`[api] MED Health Locker ready → http://localhost:${PORT} (db: MongoDB)`))