import { useEffect, useState, type FormEvent } from 'react'
import { motion } from 'framer-motion'
import toast from 'react-hot-toast'
import { User, Save, FileText, CalendarClock, Bell, ShieldCheck, Lock, LogOut, Phone, CalendarDays, AtSign, MailCheck, Smartphone, Download, Trash2 } from 'lucide-react'
import { CountUp, AnimatedCheck, Modal } from '../components/ui'
import { useAuth } from '../lib/auth'
import { asList, apiGet, apiPost, apiPut, apiDelete, ApiError, type Report, type ConsultRequest, type NotificationRow } from '../lib/api'
import { usePageTitle } from '../lib/usePageTitle'
import { formatDate } from '../lib/store'

export default function Profile() {
  usePageTitle('Profile')
  const { user, refresh, logout } = useAuth()
  const [profile, setProfile] = useState({ name: '', phone: '', age: '' })
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' })
  const [pwBusy, setPwBusy] = useState(false)
  const [busy, setBusy] = useState(false)
  const [savedFlash, setSavedFlash] = useState(false)
  const [counts, setCounts] = useState({ reports: 0, consults: 0, notifications: 0 })

  /* MFA + data rights state */
  const [mfaQr, setMfaQr] = useState<{ qr: string; secret: string } | null>(null)
  const [mfaCode, setMfaCode] = useState('')
  const [mfaBusy, setMfaBusy] = useState(false)
  const [delCode, setDelCode] = useState('')
  const [delOpen, setDelOpen] = useState(false)
  const [delBusy, setDelBusy] = useState(false)

  useEffect(() => {
    if (user) setProfile({ name: user.name, phone: user.phone ?? '', age: user.age ?? '' })
  }, [user])

  useEffect(() => {
    if (!user) return
    Promise.allSettled([
      apiGet<Report[] | { data: Report[] }>('/reports').then((r) => setCounts((c) => ({ ...c, reports: asList(r).length }))),
      apiGet<ConsultRequest[] | { data: ConsultRequest[] }>('/consults').then((r) => setCounts((c) => ({ ...c, consults: asList(r).length }))),
      apiGet<NotificationRow[] | { data: NotificationRow[] }>('/notifications').then((r) => setCounts((c) => ({ ...c, notifications: asList(r).length }))),
    ])
  }, [user])

  const saveDetails = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      await apiPut('/auth/me', profile)
      await refresh()
      toast.success('Profile saved')
      setSavedFlash(true)
      window.setTimeout(() => setSavedFlash(false), 1400)
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Save failed')
    } finally {
      setBusy(false)
    }
  }

  const changePassword = async (e: FormEvent) => {
    e.preventDefault()
    if (pw.next !== pw.confirm) { toast.error('New passwords do not match'); return }
    if (pw.next.length < 8) { toast.error('New password must be at least 8 characters'); return }
    setPwBusy(true)
    try {
      await apiPost('/auth/change-password', { current: pw.current, next: pw.next })
      toast.success('Password updated')
      setPw({ current: '', next: '', confirm: '' })
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : 'Failed to change password')
    } finally {
      setPwBusy(false)
    }
  }

  const doLogout = async () => {
    await logout()                        // session clears; the protected page lands on '/' and the curtain closes there
    toast.success('Signed out')
  }

  /* ---- email verification ---- */
  const resendVerify = async () => {
    try {
      await apiPost('/auth/resend-verification', {})
      toast.success('Verification email sent — check inbox')
    } catch (e) { toast.error(e instanceof ApiError ? e.message : 'Failed') }
  }

  /* ---- data export ---- */
  const exportData = () => {
    window.open('/api/auth/export', '_blank')
    toast.success('Export downloading…')
  }

  /* ---- MFA ---- */
  const startMfa = async () => {
    setMfaBusy(true)
    try {
      const d = await apiGet<{ qr: string; secret: string }>('/mfa/setup')
      setMfaQr(d)
    } catch (e) { toast.error(e instanceof ApiError ? e.message : 'Failed') }
    finally { setMfaBusy(false) }
  }
  const enableMfa = async (e: FormEvent) => {
    e.preventDefault()
    setMfaBusy(true)
    try {
      await apiPost('/mfa/enable', { code: mfaCode })
      toast.success('Two-factor authentication on 🔐')
      setMfaQr(null); setMfaCode('')
      await refresh()
    } catch (err) { toast.error(err instanceof ApiError ? err.message : 'Wrong code') }
    finally { setMfaBusy(false) }
  }
  const disableMfa = async () => {
    const code = window.prompt('Authenticator code to confirm:')
    if (!code) return
    try {
      await apiPost('/mfa/disable', { code })
      toast.success('MFA disabled')
      await refresh()
    } catch (e) { toast.error(e instanceof ApiError ? e.message : 'Failed') }
  }

  /* ---- account deletion ---- */
  const requestDelete = async () => {
    setDelBusy(true)
    try {
      const r = await apiPost<{ dev_code?: string }>('/auth/delete-account/request', {})
      if (r.dev_code) setDelCode(r.dev_code)
      toast.success('Deletion code sent to your sign-in channel')
    } catch (e) { toast.error(e instanceof ApiError ? e.message : 'Failed') }
    finally { setDelBusy(false) }
  }
  const confirmDelete = async () => {
    setDelBusy(true)
    try {
      await apiPost('/auth/delete-account/confirm', { code: delCode })
      toast.success('Account deleted — take care')
      await logout().catch(() => {})
      window.location.href = '/'
    } catch (e) { toast.error(e instanceof ApiError ? e.message : 'Failed') }
    finally { setDelBusy(false) }
  }

  const initials = (user?.name ?? 'U').split(' ').map((p) => p[0]).join('').slice(0, 2).toUpperCase()
  const memberSince = user?.created_at ? formatDate(user.created_at) : ''

  return (
    <div>
      {/* Cover + identity header — real account-page style */}
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: 'easeOut' }}
        className="card card-glow"
        style={{ padding: 0, overflow: 'hidden' }}
      >
        <div style={{
          height: 108,
          background: `linear-gradient(120deg, rgba(74,122,40,.55), rgba(124,179,66,.35)), url('/ambient_first_desktop.jpg') center/cover`,
          position: 'relative',
        }}>
          <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, transparent 20%, rgba(20,34,12,.28))' }} />
        </div>
        <div style={{ padding: '0 22px 20px', marginTop: -36, position: 'relative', display: 'flex', gap: 16, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <motion.div
            className="avatar-ring"
            whileHover={{ scale: 1.05, rotate: -2 }}
            transition={{ type: 'spring', stiffness: 350, damping: 16 }}
            style={{
              width: 84, height: 84, borderRadius: '50%',
              background: 'var(--btn-grad)', color: '#E8F5F0',
              display: 'grid', placeItems: 'center', fontWeight: 800, fontSize: 28,
              border: '4px solid var(--page-elevated)',
              boxShadow: '0 16px 30px -10px var(--green-glow), inset 0 1px 0 rgba(255,255,255,.25)',
            }}
          >
            {initials}
          </motion.div>
          <div style={{ flex: 1, minWidth: 0, paddingTop: 8 }}>
            <p className="font-display" style={{ margin: 0, fontWeight: 800, fontSize: 22, letterSpacing: '-0.02em', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {user?.name}
              {user?.role === 'admin' && <span className="chip chip-amber" style={{ fontSize: 10 }}><ShieldCheck size={10} /> Admin</span>}
            </p>
            <p className="muted" style={{ margin: '4px 0 0', fontSize: 13, display: 'flex', gap: 14, flexWrap: 'wrap', overflowWrap: 'anywhere' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><AtSign size={13} /> {user?.email}</span>
              {user?.phone && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Phone size={13} /> {user.phone}</span>}
              {memberSince && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><CalendarDays size={13} /> Member since {memberSince}</span>}
            </p>
          </div>
        </div>
        {/* Stat ribbon */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', borderTop: '1px solid var(--line)' }}>
          {[
            { icon: FileText, label: 'Reports', value: counts.reports },
            { icon: CalendarClock, label: 'Consults', value: counts.consults },
            { icon: Bell, label: 'Notifications', value: counts.notifications },
          ].map(({ icon: Icon, label, value }, i) => (
            <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '13px 18px', borderRight: i < 2 ? '1px solid var(--line)' : 'none' }}>
              <span className="icon-bubble" style={{ width: 34, height: 34, borderRadius: 11 }}><Icon size={16} /></span>
              <span>
                <strong className="font-display" style={{ display: 'block', fontSize: 16, fontVariantNumeric: 'tabular-nums' }}><CountUp value={value} /></strong>
                <span className="muted" style={{ fontSize: 11 }}>{label}</span>
              </span>
            </div>
          ))}
        </div>
      </motion.div>

      <div style={{ display: 'grid', gap: 18, gridTemplateColumns: 'repeat(auto-fit, minmax(min(300px, 100%), 1fr))', alignItems: 'start', marginTop: 18 }}>
        {/* Account details */}
        <motion.div initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-40px' }} transition={{ duration: 0.45, delay: 0.06 }} className="card card-glow" style={{ padding: 22 }}>
          {/* Email verification banner */}
          {user && !user.email_verified && (
            <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}
              style={{ marginBottom: 14, padding: '11px 14px', borderRadius: 13, display: 'flex', gap: 10, alignItems: 'center', background: 'var(--amber-soft)', border: '1px solid var(--amber)', color: 'var(--ink)', fontSize: 12.5 }}>
              <MailCheck size={16} color="var(--amber)" style={{ flexShrink: 0 }} />
              <span style={{ flex: 1 }}>Verify your email to secure recovery.</span>
              <button onClick={() => void resendVerify()} className="chip chip-amber" style={{ border: 'none', cursor: 'pointer', fontWeight: 700 }}>Resend</button>
            </motion.div>
          )}
          <h2 className="section-title" style={{ margin: '0 0 14px', display: 'flex', alignItems: 'center', gap: 8 }}>
            <User size={18} color="var(--green)" /> Account details
          </h2>
          <form onSubmit={saveDetails} style={{ display: 'grid', gap: 12 }}>
            <div>
              <label htmlFor="name" style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6, color: 'var(--muted)' }}>Full name</label>
              <input id="name" className="input" value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} required />
            </div>
            <div>
              <label htmlFor="email" style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6, color: 'var(--muted)' }}>Email (read-only)</label>
              <input id="email" className="input" value={user?.email ?? ''} disabled style={{ opacity: 0.7 }} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label htmlFor="phone" style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6, color: 'var(--muted)' }}>Phone (optional)</label>
                <input id="phone" className="input" value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} />
              </div>
              <div>
                <label htmlFor="age" style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6, color: 'var(--muted)' }}>Age (optional)</label>
                <input id="age" className="input" inputMode="numeric" value={profile.age} onChange={(e) => setProfile({ ...profile, age: e.target.value })} />
              </div>
            </div>
            <motion.button whileTap={{ scale: 0.97 }} className="btn-primary" type="submit" disabled={busy}>
              {savedFlash
                ? <><AnimatedCheck size={17} /> Saved</>
                : busy ? 'Saving…' : <><Save size={16} /> Save changes</>}
            </motion.button>
          </form>
        </motion.div>

        <div style={{ display: 'grid', gap: 18 }}>
          <motion.div initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-40px' }} transition={{ duration: 0.45, delay: 0.12 }} className="card" style={{ padding: 22 }}>
            <h2 className="section-title" style={{ margin: '0 0 12px', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Lock size={18} color="var(--green)" /> Change password
            </h2>
            <form onSubmit={changePassword} style={{ display: 'grid', gap: 12 }}>
              <input className="input" type="password" placeholder="Current password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} required autoComplete="current-password" />
              <input className="input" type="password" placeholder="New password (min 12 chars)" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} required autoComplete="new-password" />
              <input className="input" type="password" placeholder="Confirm new password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} required autoComplete="new-password" />
              <motion.button whileTap={{ scale: 0.97 }} className="btn-soft" type="submit" disabled={pwBusy}>
                {pwBusy
                  ? <><span className="btn-spinner btn-spinner-soft" aria-hidden /> Updating…</>
                  : <>Update password</>}
              </motion.button>
            </form>
          </motion.div>

          <motion.div initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-40px' }} transition={{ duration: 0.45, delay: 0.18 }} className="card card-danger" style={{ padding: 22 }}>
            <h2 className="section-title" style={{ margin: '0 0 8px', color: 'var(--danger)', display: 'flex', alignItems: 'center', gap: 8 }}>
              <LogOut size={17} /> Session
            </h2>
            <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.6 }}>End this session on this device. You can sign back in anytime.</p>
            <motion.button
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.97 }}
              className="btn-danger"
              style={{ marginTop: 14 }}
              onClick={() => void doLogout()}
            >
              <LogOut size={16} /> Sign out
            </motion.button>
          </motion.div>

          {/* Two-factor authentication */}
          <motion.div initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-40px' }} transition={{ duration: 0.45, delay: 0.22 }} className="card" style={{ padding: 22 }}>
            <h2 className="section-title" style={{ margin: '0 0 8px', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Smartphone size={18} color="var(--green)" /> Two-factor authentication
            </h2>
            {user?.mfa_enabled ? (
              <>
                <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.6 }}>
                  <span className="chip chip-green" style={{ marginRight: 6 }}>Enabled ✓</span>
                  Your sign-ins need the authenticator code.
                </p>
                {user.role !== 'admin' && (
                  <button onClick={() => void disableMfa()} className="btn-ghost" style={{ marginTop: 12, fontSize: 12.5 }}>Disable MFA</button>
                )}
                {user.role === 'admin' && <p className="muted" style={{ margin: '10px 0 0', fontSize: 11.5 }}>Admins can't disable MFA.</p>}
              </>
            ) : mfaQr ? (
              <form onSubmit={enableMfa} style={{ marginTop: 12, display: 'grid', gap: 12, justifyItems: 'center' }}>
                <img src={mfaQr.qr} alt="Scan with your authenticator app" style={{ width: 170, height: 170, borderRadius: 14, border: '1px solid var(--line)' }} />
                <p className="muted" style={{ margin: 0, fontSize: 12, textAlign: 'center' }}>
                  Can't scan? Enter this key manually:<br />
                  <code style={{ fontSize: 12, background: 'var(--mint-2)', padding: '3px 8px', borderRadius: 8, userSelect: 'all' }}>{mfaQr.secret}</code>
                </p>
                <input className="input otp-input" inputMode="numeric" maxLength={6} value={mfaCode} onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, ''))} placeholder="6-digit code" aria-label="Authenticator code" autoComplete="one-time-code" />
                <motion.button whileTap={{ scale: 0.97 }} className="btn-primary" type="submit" disabled={mfaBusy || mfaCode.length !== 6} style={{ padding: 11 }}>
                  {mfaBusy ? 'Checking…' : 'Turn MFA on'}
                </motion.button>
              </form>
            ) : (
              <>
                <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.6 }}>Add an authenticator app (Google Authenticator, Bitwarden, 1Password…) as a second sign-in factor.</p>
                <motion.button whileTap={{ scale: 0.97 }} onClick={() => void startMfa()} className="btn-soft" style={{ marginTop: 12 }} disabled={mfaBusy}>
                  <ShieldCheck size={15} /> {mfaBusy ? 'Preparing…' : 'Set up MFA'}
                </motion.button>
              </>
            )}
          </motion.div>

          {/* Data rights: export + delete */}
          <motion.div initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-40px' }} transition={{ duration: 0.45, delay: 0.26 }} className="card" style={{ padding: 22 }}>
            <h2 className="section-title" style={{ margin: '0 0 8px', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Download size={18} color="var(--green)" /> Your data
            </h2>
            <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.6 }}>Everything we store about you — profile, report list, consults, notifications — as one JSON file.</p>
            <button onClick={exportData} className="btn-ghost" style={{ marginTop: 12, display: 'inline-flex', gap: 7, alignItems: 'center' }}>
              <Download size={15} /> Export my data
            </button>
            <div style={{ borderTop: '1px solid var(--line)', marginTop: 16, paddingTop: 16 }}>
              <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.6 }}>Deleting your account removes your profile, reports and files permanently.</p>
              <button onClick={() => setDelOpen(true)} className="btn-danger" style={{ marginTop: 10, display: 'inline-flex', gap: 7, alignItems: 'center' }}>
                <Trash2 size={15} /> Delete account
              </button>
            </div>
          </motion.div>
        </div>
      </div>

      {/* Delete-account modal — needs the code we just sent to the sign-in channel */}
      <Modal open={delOpen} onClose={() => setDelOpen(false)} title="Delete account permanently?">
        <p className="muted" style={{ margin: 0, fontSize: 13.5, lineHeight: 1.65 }}>
          This is forever. Enter the code we sent to your {user?.phone ? 'phone' : 'email'} to confirm.
        </p>
        <div style={{ display: 'grid', gap: 12, marginTop: 14 }}>
          <button onClick={() => void requestDelete()} className="btn-soft" disabled={delBusy} style={{ justifySelf: 'start' }}>
            {delBusy ? 'Sending…' : 'Send me the code'}
          </button>
          <input className="input otp-input" inputMode="numeric" maxLength={6} value={delCode} onChange={(e) => setDelCode(e.target.value.replace(/\D/g, ''))} placeholder="6-digit code" aria-label="Deletion code" autoComplete="one-time-code" />
          <div style={{ display: 'flex', gap: 10 }}>
            <button onClick={() => void confirmDelete()} className="btn-danger" disabled={delBusy || delCode.length !== 6} style={{ flex: 1 }}>
              {delBusy ? 'Deleting…' : 'Delete my account'}
            </button>
            <button onClick={() => setDelOpen(false)} className="btn-ghost">Cancel</button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
