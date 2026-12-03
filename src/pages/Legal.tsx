import { motion } from 'framer-motion'
import { Link } from 'react-router-dom'
import { usePageTitle } from '../lib/usePageTitle'

/* Legal copy — production-tone with the owner's contact details waiting as
   placeholders before go-live (DPDP Act 2023, India + GDPR-aligned). */

const CONTACT = '[CONTACT EMAIL]'
const BUSINESS = 'MED Health Locker'
const LAST_UPDATED = '7 October 2026'

const H = ({ children }: { children: React.ReactNode }) => (
  <h2 className="section-title" style={{ fontSize: '1.05rem', margin: '22px 0 6px' }}>{children}</h2>
)
const P = ({ children }: { children: React.ReactNode }) => (
  <p className="muted" style={{ margin: 0, fontSize: 13.5, lineHeight: 1.7 }}>{children}</p>
)

const PAGES: Record<string, { title: string; body: React.ReactNode }> = {
  privacy: {
    title: 'Privacy Policy',
    body: (
      <>
        <P><em>Last updated: {LAST_UPDATED}</em></P>
        <P>{BUSINESS} ("we") stores the medical reports and details you upload, strictly to show them back to you. We never sell, share or monetise your health data. This policy follows the India Digital Personal Data Protection Act, 2023 (DPDP) and GDPR principles.</P>
        <H>What we store</H>
        <P>Account details (name, email or phone), your uploaded reports (PDF/JPG/PNG), doctor consult requests, AI chat history (if used) and a security audit trail.</P>
        <H>Where it lives</H>
        <P>On this server only — encrypted in transit (when HTTPS is on) and at rest for secrets. Uploads are stored outside the public web root and are only ever readable by your signed-in account.</P>
        <H>Cookies</H>
        <P>One strictly-essential session cookie (HttpOnly, SameSite=Strict) keeps you signed in. We use no analytics, advertising or tracking cookies.</P>
        <H>Your rights (DPDP/GDPR)</H>
        <P>Access, correct, export or delete your data anytime from <Link to="/profile" className="link-underline" style={{ color: 'var(--green)' }}>Profile → Your data</Link>. Deletion removes everything, including files, permanently.</P>
        <H>Retention</H>
        <P>Active-account data stays until you delete it or your account. Audit logs of security events are retained for abuse prevention.</P>
        <H>Contact</H>
        <P>Privacy questions or requests: {CONTACT}</P>
      </>
    ),
  },
  terms: {
    title: 'Terms of Service',
    body: (
      <>
        <P><em>Last updated: {LAST_UPDATED}</em></P>
        <H>The service</H>
        <P>{BUSINESS} is a private medical-report locker: upload, organise, preview and discuss your own health documents.</P>
        <H>Not medical advice</H>
        <P>Content in the Health Library and in the AI assistant is educational only and <strong>not medical advice</strong>. Always consult a qualified clinician about your health.</P>
        <H>Your account</H>
        <P>Keep your sign-in credentials safe. You are responsible for what you upload: only share documents you own or are entitled to. Misuse may suspend the account.</P>
        <H>Availability</H>
        <P>Provided "as is" with best-effort uptime. Keep your own copies of critical records — we also do daily encrypted backups, but cannot guarantee against all loss.</P>
        <H>Changes</H>
        <P>We may update these terms; continued use means acceptance. Questions: {CONTACT}</P>
      </>
    ),
  },
  cookies: {
    title: 'Cookie Policy',
    body: (
      <>
        <P><em>Last updated: {LAST_UPDATED}</em></P>
        <H>What we set</H>
        <P><strong>med_token</strong> — your session (HttpOnly, SameSite=Strict, expires 7 days, rotated every 12 hours).<br />
        <strong>mfa_pending</strong> — a 5-minute proof cookie during two-factor sign-in (path-scoped).<br />
        <strong>g_state</strong> — Google sign-in CSRF nonce, 10 minutes, path-scoped to the OAuth callback.</P>
        <H>Nothing else</H>
        <P>No analytics cookies, no advertising cookies, no cross-site tracking. Your theme preference lives in this browser's localStorage and never leaves your device.</P>
        <H>Control</H>
        <P>Blocking the session cookie signs you out. Everything still works offline-ish thanks to the service worker cache of static assets.</P>
      </>
    ),
  },
  contact: {
    title: 'Contact',
    body: (
      <>
        <H>Get in touch</H>
        <P>Product, privacy or security questions about {BUSINESS}:</P>
        <P>📧 Email: <strong>{CONTACT}</strong></P>
        <P>🛡️ Security reports: see <code>/.well-known/security.txt</code> for our security contact and policy. We reply to responsible disclosure as fast as we can.</P>
        <P>⏱️ Support hours: best-effort, usually within 2 business days.</P>
      </>
    ),
  },
}

export default function LegalPage({ page }: { page: keyof typeof PAGES }) {
  const p = PAGES[page]
  usePageTitle(p.title)
  return (
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: 'easeOut' }} className="card" style={{ padding: 'clamp(22px, 4vw, 34px)', maxWidth: 720, margin: '0 auto' }}>
      <span className="overline quiet">Legal</span>
      <h1 className="section-title" style={{ fontSize: '1.55rem', margin: '0 0 4px' }}>{p.title}</h1>
      <div style={{ display: 'grid', gap: 10, marginTop: 14 }}>{p.body}</div>
      <p className="muted" style={{ marginTop: 22, fontSize: 12, borderTop: '1px solid var(--line)', paddingTop: 12 }}>
        Also read: <Link to="/privacy" className="link-underline" style={{ color: 'var(--green)', textDecoration: 'none' }}>Privacy</Link> · <Link to="/terms" className="link-underline" style={{ color: 'var(--green)', textDecoration: 'none' }}>Terms</Link> · <Link to="/cookies" className="link-underline" style={{ color: 'var(--green)', textDecoration: 'none' }}>Cookies</Link> · <Link to="/contact" className="link-underline" style={{ color: 'var(--green)', textDecoration: 'none' }}>Contact</Link>
      </p>
    </motion.div>
  )
}
