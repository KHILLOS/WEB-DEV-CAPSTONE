import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { Cross, KeyRound } from 'lucide-react'
import { useAuth } from '../../lib/auth'

/**
 * CurtainGate — the theatre veil.
 *
 * The website lives BEHIND the curtain:
 * - Signed out (any app route) → full-screen closed curtain + floating sign-in
 *   card. The app is not visible until you enter. (/login & /register exempt —
 *   their own card sits on the closed-curtain backdrop.)
 * - Sign in  → the curtain parts (opening_*.mp4) and the site is revealed.
 * - Sign out → the reversed clip (closing_*.mp4) draws the curtain back over
 *   the app, then the gate settles on the closed poster.
 * - Fresh load with a live session → the reveal replays once per load
 *   (skippable by tapping the curtain).
 * - reduced-motion / Save-Data → instant poster swaps, no video.
 */

type Phase = 'closed' | 'opening' | 'fading' | 'gone' | 'closing'
type Orientation = 'desktop' | 'mobile'

const OPEN_HOLD_SECONDS = 7.6   // fully open in the source clip
const CLOSE_SKIP_SECONDS = 2.2  // reversed clip's static open-hold head
const PLAYBACK_RATE = 1.2

const AUTH_ROUTES = ['/login', '/register']
const portraitQuery = '(max-aspect-ratio: 4/5)'

function currentOrientation(): Orientation {
  if (typeof window === 'undefined') return 'desktop'
  return window.matchMedia(portraitQuery).matches ? 'mobile' : 'desktop'
}

export default function CurtainGate() {
  const { user, loading } = useAuth()
  const { pathname } = useLocation()
  const location = useLocation()
  const fromRedirect = !AUTH_ROUTES.includes(pathname) ? (location.state as { from?: string } | null)?.from : undefined
  const reduceMotion = useReducedMotion()
  const saveData =
    typeof navigator !== 'undefined' &&
    (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true
  const freezeVideo = reduceMotion || saveData

  const [orientation, setOrientation] = useState<Orientation>(currentOrientation)
  const [phase, setPhase] = useState<Phase>('closed')
  const [videoKind, setVideoKind] = useState<'opening' | 'closing'>('opening')
  const [take, setTake] = useState(0)
  /** True while the clip dissolves into its matching poster (soft landing). */
  const [dissolving, setDissolving] = useState(false)
  const dissolveStarted = useRef(false)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const phaseRef = useRef<Phase>(phase)
  phaseRef.current = phase
  const onAuthRoute = AUTH_ROUTES.includes(pathname)

  useEffect(() => {
    const mq = window.matchMedia(portraitQuery)
    const onChange = () => setOrientation(mq.matches ? 'mobile' : 'desktop')
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  // Drive the transition clip while mounted.
  useEffect(() => {
    if (phase !== 'opening' && phase !== 'closing') return
    const v = videoRef.current
    if (!v) return
    let cancelled = false
    dissolveStarted.current = false
    setDissolving(false)
    const start = () => {
      if (cancelled) return
      if (phaseRef.current === 'closing') {
        try { v.currentTime = Math.min(CLOSE_SKIP_SECONDS, Math.max(0, (v.duration || 0) - 0.2)) } catch { /* not ready */ }
      }
      v.playbackRate = PLAYBACK_RATE
      void v.play().catch(() => {
        if (!cancelled) setPhase(phaseRef.current === 'opening' ? 'gone' : 'closed')
      })
    }
    if (v.readyState >= HTMLMediaElement.HAVE_METADATA) start()
    else v.addEventListener('loadedmetadata', start, { once: true })
    return () => { cancelled = true }
  }, [phase, take])

  // Auth → curtain choreography.
  useEffect(() => {
    if (loading) return
    if (user && phaseRef.current === 'closed') {
      if (freezeVideo) { setPhase('gone'); return }
      setVideoKind('opening')
      setTake((t) => t + 1)
      setPhase('opening')
    } else if (!user && (phaseRef.current === 'gone' || phaseRef.current === 'opening')) {
      if (freezeVideo) { setPhase('closed'); return }
      if (onAuthRoute) { setPhase('closed'); return } // no drama needed on the auth pages themselves
      setVideoKind('closing')
      setTake((t) => t + 1)
      setPhase('closing')
    }
  }, [user, loading, freezeVideo, onAuthRoute])

  const finishOpening = useCallback(() => setPhase('fading'), [])
  const finishClosing = useCallback(() => setPhase('closed'), [])

  /* While the closed gate covers the site, the page behind must NOT scroll —
     html overflow:hidden alone is ignored by some Chromium builds, so pin the
     body fixed and restore the exact scroll offset when the gate lifts. */
  const lockScroll = !user && phase !== 'fading' && phase !== 'opening'
  useEffect(() => {
    if (!lockScroll) return
    const scrollY = window.scrollY
    const body = document.body
    const prev = { position: body.style.position, top: body.style.top, left: body.style.left, right: body.style.right, width: body.style.width, overflow: body.style.overflow }
    Object.assign(body.style, { position: 'fixed', top: `-${scrollY}px`, left: 0, right: 0, width: '100%', overflow: 'hidden' })
    return () => {
      Object.assign(body.style, prev)
      window.scrollTo(0, scrollY)
    }
  }, [lockScroll])

  /* The soft landing: after the clip holds, the gate DISSOLVES out over ~1.15s
     (no hard cut) while the ambient meadow loop is already playing beneath. */
  useEffect(() => {
    if (phase !== 'fading') return
    const t = window.setTimeout(() => setPhase('gone'), 1250)
    return () => window.clearTimeout(t)
  }, [phase])

  /** Begin the soft video→poster dissolve a beat before the hold frame. */
  const beginDissolve = useCallback(() => {
    if (dissolveStarted.current) return
    dissolveStarted.current = true
    setDissolving(true)
  }, [])

  const handleTimeUpdate = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    const v = e.currentTarget
    if (phaseRef.current === 'opening') {
      if (v.currentTime >= OPEN_HOLD_SECONDS - 0.4) beginDissolve()
      if (v.currentTime >= OPEN_HOLD_SECONDS) {
        v.pause()
        finishOpening()
      }
    } else if (phaseRef.current === 'closing') {
      const d = v.duration || 10
      if (v.currentTime >= d - 0.85) beginDissolve()
    }
  }

  const transitioning = phase === 'opening' || phase === 'closing'
  // Auth pages must always stay interactive — the gate never covers/blocks them
  // (during the login reveal the gate still plays OVER them, then exits).
  if (onAuthRoute && !transitioning) return null

  // Mount veil: while covering, or while a transition runs, or while fading out.
  const cover = !user && !onAuthRoute && phase !== 'fading'
  const shown = cover || transitioning || loading || phase === 'fading'

  if (!shown) return null

  const posterState: 'closed' | 'open' = phase === 'closed' || phase === 'closing' ? 'closed' : 'open'
  // While the closing clip runs we must stand on the OPEN frame behind it; the
  // closing video itself carries the motion. In the last beat the dissolve
  // swaps the base poster to the closed frame so the landing is seamless.
  const basePoster: 'closed' | 'open' =
    phase === 'closing' ? (dissolving ? 'closed' : 'open') : posterState
  const showCard = cover && !loading

  return (
    <motion.div
      aria-hidden={!showCard}
      initial={false}
      animate={{
        opacity: phase === 'fading' ? 0 : 1,
        scale: phase === 'fading' ? 1.035 : 1,
      }}
      transition={
        phase === 'fading'
          ? { opacity: { duration: 1.1, ease: [0.4, 0, 0.2, 1] }, scale: { duration: 1.25, ease: [0.22, 0.61, 0.36, 1] } }
          : { duration: 0.6, ease: 'easeOut' }
      }
      style={{
        position: 'fixed', inset: 0, zIndex: 80, overflow: 'hidden',
        pointerEvents: cover && !loading ? 'auto' : 'none',
        background: 'var(--page)',
        transformOrigin: 'center',
      }}
      // Tap anywhere to skip the reveal.
      onClick={phase === 'opening' ? finishOpening : undefined}
    >
      {/* Warm daylight seeping through the curtain seam — the closed gate stays alive */}
      {(phase === 'closed' || phase === 'closing') && !freezeVideo && (
        <div className="curtain-gap-glow" aria-hidden />
      )}

      {/* Poster base — instant first frame / final settle */}
      <img
        key={`${basePoster}-${orientation}`}
        src={`/curtain_${basePoster}_${orientation}.jpg`}
        alt=""
        draggable={false}
        className={dissolving ? undefined : 'curtain-breathe'}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
      />

      {/* The moving curtains (dissolve into the identical poster at the end) */}
      {transitioning && (
        <video
          key={`${videoKind}-${orientation}-${take}`}
          ref={videoRef}
          src={`/${videoKind}_${orientation}.mp4`}
          muted
          playsInline
          preload="auto"
          disablePictureInPicture
          disableRemotePlayback
          onTimeUpdate={handleTimeUpdate}
          onEnded={() => { if (phaseRef.current === 'closing') finishClosing() }}
          style={{
            position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover',
            opacity: dissolving ? 0 : 1, transition: 'opacity .45s ease-out',
          }}
        />
      )}

      {/* Sunlight flash as the reveal lands */}
      {phase === 'fading' && (
        <motion.div
          key={`bloom-${take}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: [0, 0.55, 0] }}
          transition={{ duration: 1.25, ease: 'easeOut' }}
          style={{
            position: 'absolute', inset: 0, pointerEvents: 'none',
            background: 'radial-gradient(60% 55% at 50% 42%, rgba(255,250,225,.55), rgba(168,217,126,.22) 55%, transparent 78%)',
          }}
        />
      )}

      {/* Legibility + frame melt */}
      <div className="curtain-vignette" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} />

      {/* The gate card — only when covering with the curtain closed */}
      <AnimatePresence>
        {showCard && (
          <motion.div
            key="gate-card"
            initial={{ opacity: 0, y: 26, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.5, ease: [0.22, 0.61, 0.36, 1], delay: 0.15 } }}
            exit={{ opacity: 0, y: 14, scale: 0.98, transition: { duration: 0.25 } }}
            style={{
              position: 'absolute', inset: 0, display: 'grid', placeItems: 'center',
              padding: 20, pointerEvents: 'none',
            }}
          >
            <div
              className="modal-panel"
              style={{
                pointerEvents: 'auto',
                width: 'min(92vw, 400px)', borderRadius: 24, padding: '30px 26px',
                textAlign: 'center', boxShadow: 'var(--shadow-panel)',
              }}
            >
              <motion.span
                initial={{ scale: 0.6, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: 'spring', stiffness: 300, damping: 18, delay: 0.3 }}
                style={{
                  width: 54, height: 54, margin: '0 auto 14px', borderRadius: 16,
                  background: 'var(--btn-grad)', display: 'grid', placeItems: 'center',
                  boxShadow: '0 12px 26px -10px var(--green-glow), inset 0 1px 0 rgba(255,255,255,.2)',
                }}
              >
                <Cross size={26} color="#E8F5F0" fill="#E8F5F0" />
              </motion.span>
              <p className="font-display" style={{ margin: 0, fontWeight: 800, fontSize: 22, letterSpacing: '-0.02em' }}>
                MED Health Locker
              </p>
              <p className="muted" style={{ margin: '8px 0 0', fontSize: 13.5, lineHeight: 1.6 }}>
                Your health, behind closed curtains. Sign in and the window opens.
              </p>
              <div style={{ marginTop: 20, display: 'grid', gap: 10 }}>
                <Link to="/login" state={fromRedirect ? { from: fromRedirect } : undefined} className="btn-primary" style={{ textDecoration: 'none', padding: 13 }}>
                  <KeyRound size={15} /> Sign in
                </Link>
                <Link to="/register" className="btn-ghost" style={{ textDecoration: 'none', padding: 12 }}>
                  Create free account
                </Link>
              </div>
              <p className="muted" style={{ margin: '16px 0 0', fontSize: 11.5 }}>
                Server-side storage · nothing leaves this server
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  )
}
