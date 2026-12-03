import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { Cookie, X } from 'lucide-react'

const KEY = 'med-cookie-consent'

/** Essential-only cookie consent — honest copy: we literally set no other cookies.
    Non-blocking: appears after a beat, tucks into the corner, one tap dismiss. */
export default function CookieConsent() {
  const [show, setShow] = useState(false)
  useEffect(() => {
    try {
      if (!localStorage.getItem(KEY)) {
        const t = window.setTimeout(() => setShow(true), 1600)
        return () => window.clearTimeout(t)
      }
    } catch { /* ignore */ }
  }, [])
  const accept = () => {
    try { localStorage.setItem(KEY, 'ok') } catch { /* ignore */ }
    setShow(false)
  }
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 24 }}
          transition={{ duration: 0.35, ease: 'easeOut' }}
          role="dialog" aria-label="Cookie notice"
          className="modal-panel"
          style={{
            position: 'fixed', bottom: 'max(16px, env(safe-area-inset-bottom))', left: 16,
            zIndex: 70, maxWidth: 'min(400px, calc(100vw - 32px))', borderRadius: 18, padding: '14px 18px',
            display: 'flex', gap: 12, alignItems: 'center',
          }}
        >
          <Cookie size={18} color="var(--green)" style={{ flexShrink: 0 }} />
          <p style={{ flex: 1, margin: 0, fontSize: 12.5, lineHeight: 1.55 }}>
            We set one essential sign-in cookie only — nothing tracks you.{' '}
            <Link to="/cookies" style={{ color: 'var(--green)', fontWeight: 600 }}>Cookie policy</Link>
          </p>
          <motion.button whileTap={{ scale: 0.96 }} onClick={accept} className="btn-primary" style={{ padding: '8px 16px', fontSize: 12.5 }}>
            Got it
          </motion.button>
          <button onClick={accept} aria-label="Dismiss cookie notice" style={{ background: 'none', border: 'none', color: 'var(--muted)', fontSize: 16, padding: 2 }}><X size={15} /></button>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
