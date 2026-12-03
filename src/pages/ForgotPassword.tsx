import { useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import toast from 'react-hot-toast'
import { KeyRound, ArrowLeft, MailCheck } from 'lucide-react'
import Captcha from '../components/Captcha'
import { apiPost, ApiError } from '../lib/api'
import { usePageTitle } from '../lib/usePageTitle'

/** Request a password-reset email (always-ok — no account enumeration). */
export default function ForgotPassword() {
  usePageTitle('Reset password')
  const [email, setEmail] = useState('')
  const [captcha, setCaptcha] = useState({ token: '', answer: '' })
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const loadedAt = useRef(Date.now())
  const honeypot = useRef('')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      await apiPost('/auth/forgot', {
        email, captchaToken: captcha.token, captchaAnswer: captcha.answer,
        website: honeypot.current, formLoadedAt: loadedAt.current,
      })
      setSent(true)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ minHeight: '82vh', display: 'grid', placeItems: 'center' }}>
      <motion.div initial={{ opacity: 0, y: 22 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: 'easeOut' }}
        className="card card-glow"
        style={{ width: 'min(92vw, 430px)', padding: '30px 28px' }}>
        <div className="icon-bubble" style={{ marginBottom: 14, width: 46, height: 46 }}><KeyRound size={21} /></div>
        <h1 className="section-title" style={{ fontSize: '1.35rem', margin: 0 }}>Reset your password</h1>
        {sent ? (
          <motion.div initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} style={{ marginTop: 14, textAlign: 'center' }}>
            <MailCheck size={30} color="var(--green)" style={{ margin: '0 auto 8px' }} />
            <p className="muted" style={{ margin: '0 0 16px', fontSize: 13.5, lineHeight: 1.6 }}>
              If an account exists for <strong>{email}</strong>, a reset link just went to it (valid 30 minutes).
            </p>
            <Link to="/login" className="btn-primary" style={{ textDecoration: 'none', padding: 12 }}>Back to sign in</Link>
          </motion.div>
        ) : (
          <form onSubmit={submit} style={{ marginTop: 16, display: 'grid', gap: 14 }}>
            <p className="muted" style={{ margin: 0, fontSize: 13.5 }}>
              Enter the email on your account — we'll mail you a single-use reset link.
            </p>
            <input
              aria-hidden="true" tabIndex={-1} autoComplete="off" name="website"
              style={{ position: 'absolute', left: -9999, width: 1, height: 1, opacity: 0, pointerEvents: 'none' }}
              onChange={(e) => { honeypot.current = e.target.value }}
            />
            <div>
              <label htmlFor="fp-email" style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6, color: 'var(--muted)' }}>Email</label>
              <input id="fp-email" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" placeholder="you@domain.com" style={{ padding: '13px 15px' }} />
            </div>
            <Captcha value={captcha} onChange={setCaptcha} />
            {error && <motion.p role="alert" initial={{ opacity: 0 }} animate={{ opacity: 1 }} style={{ margin: 0, fontSize: 13, fontWeight: 600, color: 'var(--danger)' }}>{error}</motion.p>}
            <motion.button whileTap={{ scale: 0.97 }} className="btn-primary" type="submit" disabled={busy} style={{ padding: 13 }}>
              {busy ? 'Sending…' : 'Email me a reset link'}
            </motion.button>
            <Link to="/login" style={{ textAlign: 'center', color: 'var(--green)', fontWeight: 600, fontSize: 12.5, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5 }}>
              <ArrowLeft size={13} /> Back to sign in
            </Link>
          </form>
        )}
      </motion.div>
    </div>
  )
}
