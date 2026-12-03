import { motion } from 'framer-motion'
import { Link } from 'react-router-dom'
import { Compass } from 'lucide-react'
import { usePageTitle } from '../lib/usePageTitle'

/** Friendly 404 — keeps the shell chrome, points home. */
export default function NotFound() {
  usePageTitle('Page not found')
  return (
    <div style={{ minHeight: '70vh', display: 'grid', placeItems: 'center' }}>
      <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: 'easeOut' }} style={{ textAlign: 'center', padding: 20 }}>
        <div className="icon-bubble floaty empty-orbit" style={{ margin: '0 auto 14px', width: 58, height: 58, borderRadius: 18 }}>
          <Compass size={25} />
        </div>
        <p className="font-display" style={{ margin: 0, fontWeight: 800, fontSize: 44, color: 'var(--green)', letterSpacing: '-0.02em' }}>404</p>
        <h1 className="section-title" style={{ margin: '4px 0 6px' }}>This shelf is empty</h1>
        <p className="muted" style={{ margin: '0 auto 18px', maxWidth: 380, fontSize: 14, lineHeight: 1.65 }}>
          The page you asked for doesn't exist (or moved). Your locker is one tap away.
        </p>
        <Link to="/" className="btn-primary" style={{ textDecoration: 'none', padding: 13 }}>Back home</Link>
      </motion.div>
    </div>
  )
}
