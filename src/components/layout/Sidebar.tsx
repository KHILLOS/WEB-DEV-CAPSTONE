import { useEffect } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { Home, FileText, Sparkles, Stethoscope, BookOpen, User, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
import { Logo } from './TopBar'

const items = [
  { to: '/', icon: Home, label: 'Home', end: true },
  { to: '/reports', icon: FileText, label: 'Reports' },
  { to: '/ask-ai', icon: Sparkles, label: 'Ask AI' },
  { to: '/consult', icon: Stethoscope, label: 'Consult Doctor' },
  { to: '/learn', icon: BookOpen, label: 'Health Library' },
  { to: '/profile', icon: User, label: 'Profile' },
]

function NavItems({ collapsed, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  return (
    <>
      {items.map(({ to, icon: Icon, label, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          onClick={onNavigate}
          className="nav-item"
          title={label}
          style={({ isActive }) => ({
            display: 'flex', alignItems: 'center', gap: 12,
            padding: '11px 14px', borderRadius: 13, textDecoration: 'none',
            fontWeight: isActive ? 700 : 500, fontSize: 14,
            color: isActive ? 'var(--green)' : 'var(--muted)',
            position: 'relative',
            transition: 'color .15s ease',
          })}
        >
          {({ isActive }) => (
            <>
              {isActive && (
                <motion.span
                  layoutId={collapsed ? 'sidebar-pill-c' : 'sidebar-pill'}
                  style={{ position: 'absolute', inset: 0, borderRadius: 13, background: 'var(--mint)', border: '1px solid var(--glass-border)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,.25)' }}
                  transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                />
              )}
              <span style={{ position: 'relative', zIndex: 1, display: 'flex', alignItems: 'center', gap: 12 }}>
                <span className="nav-icon"><Icon size={19} strokeWidth={2} /></span>
                <span className="sidebar-label">{label}</span>
              </span>
            </>
          )}
        </NavLink>
      ))}
    </>
  )
}

export default function Sidebar({ mobileOpen, onCloseMobile, collapsed, onToggleCollapse }: {
  mobileOpen: boolean
  onCloseMobile: () => void
  collapsed: boolean
  onToggleCollapse: () => void
}) {
  const { pathname } = useLocation()

  // Close the mobile drawer on every navigation.
  useEffect(() => { onCloseMobile() }, [pathname]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      {/* Desktop / tablet rail — collapsible */}
      <aside
        aria-label="Primary"
        className={`hidden md:flex glass sidebar-shell${collapsed ? ' collapsed' : ''}`}
        style={{
          position: 'fixed', top: 0, bottom: 0, left: 0, zIndex: 41,
          flexDirection: 'column', gap: 4, padding: '18px 14px',
          borderRight: '1px solid var(--glass-border)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: collapsed ? 'center' : 'space-between', padding: '6px 4px 16px', gap: 6 }}>
          {!collapsed && <div className="sidebar-logo"><Logo /></div>}
          <motion.button
            onClick={onToggleCollapse}
            whileTap={{ scale: 0.9 }}
            whileHover={{ scale: 1.06 }}
            aria-label={collapsed ? 'Expand menu' : 'Collapse menu'}
            title={collapsed ? 'Expand menu' : 'Collapse menu'}
            style={{
              width: 38, height: 38, borderRadius: 12, border: '1px solid var(--glass-border)',
              background: 'var(--surface-2)', color: 'var(--muted)', display: 'grid', placeItems: 'center', flexShrink: 0,
            }}
          >
            {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          </motion.button>
        </div>
        <NavItems collapsed={collapsed} />
      </aside>

      {/* Mobile slide-in drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div
              key="drawer-backdrop"
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              transition={{ duration: 0.22 }}
              onClick={onCloseMobile}
              style={{ position: 'fixed', inset: 0, background: 'rgba(6, 14, 5, .42)', backdropFilter: 'blur(3px)', WebkitBackdropFilter: 'blur(3px)', zIndex: 58 }}
              aria-hidden
            />
            <motion.aside
              key="drawer"
              aria-label="Menu"
              initial={{ x: '-104%' }}
              animate={{ x: 0 }}
              exit={{ x: '-104%' }}
              transition={{ type: 'spring', stiffness: 380, damping: 34 }}
              className="glass md:hidden sidebar-drawer"
              style={{
                position: 'fixed', top: 0, bottom: 0, left: 0, zIndex: 59,
                width: 'min(82vw, 300px)',
                display: 'flex', flexDirection: 'column', gap: 4, padding: '18px 14px',
                borderRight: '1px solid var(--glass-border)',
                borderRadius: '0 22px 22px 0',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 4px 16px' }}>
                <Logo />
                <button
                  onClick={onCloseMobile}
                  aria-label="Close menu"
                  style={{ width: 38, height: 38, borderRadius: 12, border: '1px solid var(--glass-border)', background: 'var(--surface-2)', color: 'var(--muted)', display: 'grid', placeItems: 'center' }}
                >
                  <X size={18} />
                </button>
              </div>
              <NavItems onNavigate={onCloseMobile} />
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  )
}
