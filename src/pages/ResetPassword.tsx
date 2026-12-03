import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import toast from 'react-hot-toast'
import { ShieldCheck } from 'lucide-react'
import { apiPost, ApiError } from '../lib/api'
import { usePageTitle } from '../lib/usePageTitle'
import { useAuth } from '../lib/auth'

/** Consume a single-use reset token and set a new password (all sessions rotate). */
export default function ResetPassword() {
  usePageTitle('Set a new password')
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  const navigate = useNavigate()
  const { logout } = useAuth()
  const [pw, setPw] = useState({ next: '', confirm: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (pw.next !== pw.confirm) { setError('Passwords do not match'); return }
    setBusy(true); setError('')
    try {
      await apiPost('/auth/reset', { token, password: pw.next })
      await logout().catch(() => {}) // ensure local state matches (everything was rotated anyway)
      setDone(true)
      toast.success('Password updated — sign in with the new one')
      window.setTimeout(() => navigate('/login', { replace: true }), 1200)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Reset failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ minHeight: '82vh', display: 'grid', placeItems: 'center' }}>
      <motion.div initial={{ opacity: 0, y: 22 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: 'easeOut' }}
        className="card card-glow"
        style={{ width: 'min(92vw, 430px)', padding: '30px 28px' }}>
        <div className="icon-bubble" style={{ marginBottom: 14, width: 46, height: 46 }}><ShieldCheck size={21} /></div>
        <h1 className="section-title" style={{ fontSize: '1.35rem', margin: 0 }}>Set a new password</h1>
        {done ? (
          <p className="muted" style={{ margin: '14px 0 0', fontSize: 13.5 }}>Done — every session was signed out. Taking you to sign in…</p>
        ) : (
          <form onSubmit={submit} style={{ marginTop: 16, display: 'grid', gap: 14 }}>
            {!token && <p role="alert" style={{ margin: 0, fontSize: 13, color: 'var(--danger)', fontWeight: 600 }}>This link is missing its token — open it from the email.</p>}
            <div>
              <label htmlFor="rp-next" style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6, color: 'var(--muted)' }}>New password (min 12 chars)</label>
              <input id="rp-next" type="password" className="input" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} required autoComplete="new-password" style={{ padding: '13px 15px' }} />
            </div>
            <div>
              <label htmlFor="rp-confirm" style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6, color: 'var(--muted)' }}>Repeat it</label>
              <input id="rp-confirm" type="password" className="input" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} required autoComplete="new-password" style={{ padding: '13px 15px' }} />
            </div>
            {error && <motion.p role="alert" initial={{ opacity: 0 }} animate={{ opacity: 1 }} style={{ margin: 0, fontSize: 13, fontWeight: 600, color: 'var(--danger)' }}>{error}</motion.p>}
            <motion.button whileTap={{ scale: 0.97 }} className="btn-primary" type="submit" disabled={busy || !token} style={{ padding: 13 }}>
              {busy ? 'Updating…' : 'Update password'}
            </motion.button>
            <p className="muted" style={{ margin: 0, fontSize: 12, textAlign: 'center' }}>
              After this, all your existing sessions end everywhere. <Link to="/login" className="link-underline" style={{ color: 'var(--green)', textDecoration: 'none' }}>Sign in</Link>
            </p>
          </form>
        )}
      </motion.div>
    </div>
  )
}
