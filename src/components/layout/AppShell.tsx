import { useEffect, useRef, useState } from 'react'
import { useLocation, useOutlet, Link } from 'react-router-dom'
import { motion, AnimatePresence, useScroll, useSpring } from 'framer-motion'
import TopBar from './TopBar'
import Sidebar from './Sidebar'
import AmbientBackground from './AmbientBackground'
import CurtainGate from './CurtainGate'
import BackToTop from './BackToTop'
import CookieConsent from '../CookieConsent'
import GrassStrip from '../GrassStrip'
import { useTheme } from '../../lib/theme'

/** One-shot soft flash from the toggle corner when the theme changes. */
function ThemeSwitchFlash() {
  const { resolvedTheme } = useTheme()
  const [flash, setFlash] = useState(0)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    setFlash((k) => k + 1)
  }, [resolvedTheme])
  if (flash === 0) return null
  return <div key={flash} className="theme-flash" aria-hidden />
}

const RAIL_W = 76
const FULL_W = 240

export default function AppShell() {
  const { pathname } = useLocation()
  const outlet = useOutlet()
  const { scrollYProgress } = useScroll()
  const scaleX = useSpring(scrollYProgress, { stiffness: 120, damping: 26, mass: 0.4 })

  // Sidebar: collapsed rail ⇄ full drawer (persisted); mobile slide-in drawer.
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem('med-sidebar') === 'collapsed' } catch { return false }
  })
  const [mobileOpen, setMobileOpen] = useState(false)
  const toggleCollapsed = () => setCollapsed((c) => {
    const next = !c
    try { localStorage.setItem('med-sidebar', next ? 'collapsed' : 'expanded') } catch { /* ignore */ }
    return next
  })

  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)')
    const onChange = () => setWide(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  useEffect(() => { window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior }) }, [pathname])

  const sidebarW = collapsed ? RAIL_W : FULL_W
  const contentMargin = wide ? sidebarW : undefined

  return (
    <div style={{ minHeight: '100svh' }}>
      <a href="#main-content" className="skip-link">Skip to content</a>
      <AmbientBackground />
      <ThemeSwitchFlash />
      <motion.div className="scroll-progress" style={{ scaleX }} />
      <Sidebar
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        collapsed={wide ? collapsed : true}
        onToggleCollapse={toggleCollapsed}
      />
      <div
        className="md:ml-[76px]"
        style={{ position: 'relative', marginLeft: contentMargin, transition: 'margin-left .32s cubic-bezier(.22,.61,.36,1)' }}
      >
        <TopBar onMenuPress={() => setMobileOpen(true)} />
        <main id="main-content" className="app-main md:pb-10">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={pathname}
              initial={{ opacity: 0, y: 22 }}
              animate={{ opacity: 1, y: 0, transition: { duration: 0.45, ease: [0.22, 0.61, 0.36, 1] } }}
              exit={{ opacity: 0, y: -14, transition: { duration: 0.22, ease: 'easeIn' } }}
            >
              {outlet}
            </motion.div>
          </AnimatePresence>
        </main>
        <div className="footer-meadow-wrap" aria-hidden>
          <GrassStrip height={64} blades={36} />
        </div>
        {/* Slim legal strip — required links only, no clutter */}
        <footer className="site-footer" aria-label="Legal">
          <nav style={{ display: 'flex', gap: 14, fontSize: 12, justifyContent: 'center', width: '100%' }}>
            <Link to="/privacy" className="link-underline" style={{ color: 'var(--muted)', textDecoration: 'none', fontWeight: 600 }}>Privacy</Link>
            <Link to="/terms" className="link-underline" style={{ color: 'var(--muted)', textDecoration: 'none', fontWeight: 600 }}>Terms</Link>
            <Link to="/cookies" className="link-underline" style={{ color: 'var(--muted)', textDecoration: 'none', fontWeight: 600 }}>Cookies</Link>
            <Link to="/contact" className="link-underline" style={{ color: 'var(--muted)', textDecoration: 'none', fontWeight: 600 }}>Contact</Link>
          </nav>
        </footer>
      </div>
      <CookieConsent />
      <CurtainGate />
      <BackToTop />
    </div>
  )
}
