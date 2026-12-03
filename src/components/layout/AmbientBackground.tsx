import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { motion, useReducedMotion, useScroll, useTransform } from 'framer-motion'
import { useAuth } from '../../lib/auth'
import { useTheme } from '../../lib/theme'

/**
 * Ambient background — hii.com-style "cinematic one-shot handoff".
 *
 * On load: the REAL meadow clip plays ONCE (8s of true motion — leaves,
 * light, breeze). As it reaches its last 1.4s it dissolves into the
 * living-photograph frame (its loop-encoded end frame IS that poster, so the
 * handoff is frame-exact) — after which the CSS drift, falling leaves,
 * sunbeam, fireflies and grain keep the scene alive FOREVER.
 * The video never loops. The motion never stops. Zero restart feel.
 *
 * - light theme + signed in + motion OK → video one-shot + living layers
 * - dark theme → same living layers over the night-graded still (no video)
 * - signed out / reduced-motion / Save-Data → static frame only
 */

type Orientation = 'desktop' | 'mobile'

const portraitQuery = '(max-aspect-ratio: 4/5)'
function currentOrientation(): Orientation {
  if (typeof window === 'undefined') return 'desktop'
  return window.matchMedia(portraitQuery).matches ? 'mobile' : 'desktop'
}

/** Phones / touch / low-core devices skip the decorative firefly layer. */
const LITE = typeof window !== 'undefined' && (
  window.matchMedia('(max-width: 820px)').matches ||
  window.matchMedia('(pointer: coarse)').matches ||
  (navigator.hardwareConcurrency ?? 8) <= 4
)

/** Deterministic firefly field — scatter once, drift forever (transform-only). */
const FIREFLIES = [
  { x: '12%', y: '24%', dx: '26px', dy: '-34px', d: '9s', dl: '0s' },
  { x: '24%', y: '62%', dx: '18px', dy: '22px', d: '11s', dl: '1.2s' },
  { x: '38%', y: '18%', dx: '-22px', dy: '26px', d: '12s', dl: '0.6s' },
  { x: '52%', y: '70%', dx: '20px', dy: '-18px', d: '10s', dl: '2.1s' },
  { x: '64%', y: '30%', dx: '-16px', dy: '-24px', d: '13s', dl: '0.3s' },
  { x: '76%', y: '58%', dx: '24px', dy: '18px', d: '9.5s', dl: '1.7s' },
  { x: '86%', y: '20%', dx: '-20px', dy: '30px', d: '12.5s', dl: '0.9s' },
  { x: '90%', y: '76%', dx: '-26px', dy: '-16px', d: '10.8s', dl: '2.6s' },
] as const

/** Deterministic leaf-fall field — each leaf loops with opacity 0 at both ends,
    so nothing ever "resets" on screen. */
const LEAVES = [
  { x0: '4%',  drift: '10vw',  r0: '-30deg', r1: '300deg',  d: '13s',   dl: '0s',   s: 1.0 },
  { x0: '11%', drift: '-9vw',  r0: '40deg',  r1: '-260deg', d: '17s',   dl: '-4s',  s: 0.8 },
  { x0: '18%', drift: '11vw',  r0: '10deg',  r1: '330deg',  d: '15s',   dl: '-9s',  s: 1.15 },
  { x0: '25%', drift: '-11vw', r0: '-60deg', r1: '240deg',  d: '12s',   dl: '-2s',  s: 0.9 },
  { x0: '33%', drift: '12vw',  r0: '25deg',  r1: '-300deg', d: '18s',   dl: '-12s', s: 1.05 },
  { x0: '41%', drift: '-10vw', r0: '-15deg', r1: '290deg',  d: '14s',   dl: '-6s',  s: 0.85 },
  { x0: '49%', drift: '9vw',   r0: '50deg',  r1: '-240deg', d: '16s',   dl: '-10s', s: 1.1 },
  { x0: '57%', drift: '-12vw', r0: '-40deg', r1: '310deg',  d: '13.5s', dl: '-1s',  s: 0.9 },
  { x0: '63%', drift: '10vw',  r0: '15deg',  r1: '320deg',  d: '17.5s', dl: '-7s',  s: 1.0 },
  { x0: '70%', drift: '-9vw',  r0: '-25deg', r1: '270deg',  d: '12.5s', dl: '-3s',  s: 0.8 },
  { x0: '77%', drift: '11vw',  r0: '35deg',  r1: '-280deg', d: '15.5s', dl: '-11s', s: 1.1 },
  { x0: '84%', drift: '-10vw', r0: '-50deg', r1: '250deg',  d: '14.5s', dl: '-5s',  s: 0.95 },
  { x0: '90%', drift: '8vw',   r0: '20deg',  r1: '310deg',  d: '16.5s', dl: '-8s',  s: 0.85 },
  { x0: '96%', drift: '-8vw',  r0: '-35deg', r1: '280deg',  d: '13.2s', dl: '-13s', s: 1.0 },
] as const

/** Twinkling stars for the night meadow (dark theme). */
const STARS = [
  { x: '8%', y: '12%', d: '3.4s', dl: '0s' },
  { x: '19%', y: '7%', d: '4.6s', dl: '-1.1s' },
  { x: '31%', y: '16%', d: '5.2s', dl: '-2.4s' },
  { x: '44%', y: '9%', d: '3.9s', dl: '-0.7s' },
  { x: '55%', y: '20%', d: '4.9s', dl: '-3.1s' },
  { x: '67%', y: '11%', d: '3.2s', dl: '-1.9s' },
  { x: '76%', y: '18%', d: '5.7s', dl: '-0.4s' },
  { x: '87%', y: '8%', d: '4.1s', dl: '-2.8s' },
  { x: '93%', y: '21%', d: '3.7s', dl: '-1.3s' },
  { x: '24%', y: '25%', d: '5.4s', dl: '-3.7s' },
] as const

export default function AmbientBackground() {
  const { user } = useAuth()
  const { resolvedTheme } = useTheme()
  const reduceMotion = useReducedMotion()
  const saveData =
    typeof navigator !== 'undefined' &&
    (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true

  const [orientation, setOrientation] = useState<Orientation>(currentOrientation)
  /** light-theme one-shot clip: playing → dissolve → unmounted; the drifted still carries on */
  const [videoDone, setVideoDone] = useState(false)
  const videoRef = useRef<HTMLVideoElement | null>(null)

  useEffect(() => {
    const mq = window.matchMedia(portraitQuery)
    const onChange = () => setOrientation(mq.matches ? 'mobile' : 'desktop')
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  // Gentle scroll parallax on the whole scene (GPU transform).
  const { scrollYProgress } = useScroll()
  const y = useTransform(scrollYProgress, [0, 1], ['0%', '9%'])
  const scale = useTransform(scrollYProgress, [0, 1], [1.0, 1.07])
  const orbY = useTransform(scrollYProgress, [0, 1], ['0%', '5%'])

  const alive = Boolean(user) && !reduceMotion && !saveData
  const night = resolvedTheme === 'dark'
  const showVideo = alive && !night && !videoDone
  const poster = `/ambient_first_${orientation}.jpg`

  /* One-shot play: near the end of the clip (its tail already melts into the
     poster frame) we ease the video out; on 'ended' it unmounts entirely.
     The CSS drift/leaves/sunbeam layers were already alive beneath, so motion
     never stops and the wrap is invisible. */
  useEffect(() => {
    const v = videoRef.current
    if (!v || !showVideo) return
    let cancelled = false

    const onTime = () => {
      if (!v.duration) return
      if (v.currentTime >= v.duration - 1.5) v.style.opacity = '0'
    }
    const onEnd = () => { if (!cancelled) setVideoDone(true) }
    v.addEventListener('timeupdate', onTime)
    v.addEventListener('ended', onEnd)
    void v.play().catch(() => { if (!cancelled) setVideoDone(true) })

    const onVis = () => {
      if (document.visibilityState === 'hidden') v.pause()
      else if (!videoDone) void v.play().catch(() => {})
    }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      cancelled = true
      v.removeEventListener('timeupdate', onTime)
      v.removeEventListener('ended', onEnd)
      document.removeEventListener('visibilitychange', onVis)
      v.pause()
    }
  }, [showVideo, videoDone])

  return (
    <div aria-hidden style={{ position: 'fixed', inset: 0, zIndex: 0, pointerEvents: 'none', overflow: 'hidden' }}>
      <motion.div
        style={{
          position: 'absolute', inset: '-7%',
          ...(reduceMotion ? {} : { y, scale, willChange: 'transform' }),
        }}
      >
        {/* Base still — drifts forever (stays alive after the one-shot clip hands off) */}
        <img
          key={orientation + poster}
          src={poster}
          alt=""
          draggable={false}
          className={alive ? 'meadow-still' : undefined}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
        />
        {/* The cinematic one-shot — real meadow motion on load, dissolves into
            the still above at its final frame, then unmounts (never loops) */}
        {showVideo && (
          <video
            key={`oneshot-${orientation}`}
            ref={videoRef}
            src={`/ambient_${orientation}.mp4`}
            muted
            playsInline
            preload="auto"
            disablePictureInPicture
            disableRemotePlayback
            style={{
              position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover',
              transition: 'opacity 1.45s ease-in-out',
            }}
          />
        )}
        {/* Foreground grass sheet — drifts on its own rhythm = depth parallax */}
        {alive && (
          <img
            src={poster}
            alt=""
            aria-hidden
            draggable={false}
            className="meadow-grass"
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center bottom' }}
          />
        )}
      </motion.div>

      <div className="curtain-vignette" />
      {/* Night grade — the same meadow, moonlit, when the dark theme is on */}
      {alive && night && <div className="meadow-night" aria-hidden />}
      {/* Tiny stars twinkling over the night meadow (opacity-only, near-zero cost) */}
      {alive && night && (
        <div aria-hidden style={{ position: 'absolute', inset: 0 }}>
          {STARS.map((s, i) => (
            <span key={i} className="night-star" style={{ left: s.x, top: s.y, '--dl': s.dl, '--d': s.d } as CSSProperties} />
          ))}
        </div>
      )}
      <div className="bg-grid" aria-hidden />
      {/* Falling leaves / pollen — clearly visible life, spawns & fades at the edges
          so there is NO loop point and NO restart feel (transform/opacity only) */}
      {alive && LEAVES.map((f, i) => (
        <span key={i} className="leaffall" style={{
          '--x0': f.x0, '--drift': f.drift, '--r0': f.r0, '--r1': f.r1, '--d': f.d, '--dl': f.dl, '--s': f.s,
        } as CSSProperties} aria-hidden />
      ))}
      {/* Slow sunlight sweep (transform-only) */}
      {alive && <div className="amb-sunbeam" aria-hidden />}
      {/* Fireflies / drifting pollen — desktop-only sparkle */}
      {alive && !LITE && (
        <div className="fireflies" aria-hidden>
          {FIREFLIES.map((f, i) => (
            <span key={i} className="firefly" style={{ '--x': f.x, '--y': f.y, '--dx': f.dx, '--dy': f.dy, '--d': f.d, '--dl': f.dl } as CSSProperties} />
          ))}
        </div>
      )}
      <motion.div style={reduceMotion ? { position: 'absolute', inset: 0 } : { position: 'absolute', inset: 0, y: orbY }}>
        <div className="orb orb-1" aria-hidden />
        <div className="orb orb-2" aria-hidden />
        <div className="orb orb-3" aria-hidden />
      </motion.div>
      <div className="video-scrim" />
      {/* Static film grain — premium texture, painted once (no motion cost) */}
      <div className="grain" aria-hidden />
      <div className="page-wash" aria-hidden />
    </div>
  )
}


