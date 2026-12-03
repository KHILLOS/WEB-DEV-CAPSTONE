import { Component, type ErrorInfo, type ReactNode } from 'react'

/** App-wide error boundary — a crash shows a gentle recovery card instead of a blank page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ui error boundary]', error, info.componentStack)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div style={{ minHeight: '100svh', display: 'grid', placeItems: 'center', padding: 24, fontFamily: 'Inter, system-ui, sans-serif' }}>
        <div style={{ textAlign: 'center', maxWidth: 360 }}>
          <div style={{ fontSize: 42, marginBottom: 10 }}>🌿</div>
          <h1 style={{ fontSize: 20, margin: '0 0 8px' }}>Something slipped</h1>
          <p style={{ color: '#647554', fontSize: 14, lineHeight: 1.6, margin: '0 0 18px' }}>
            The page hit an unexpected snag. Your data on the server is safe.
          </p>
          <button
            onClick={() => window.location.reload()}
            style={{
              background: 'linear-gradient(135deg, #7CB342, #4E7A26)', color: '#fff',
              border: 'none', borderRadius: 14, padding: '12px 24px', fontSize: 14, fontWeight: 600, cursor: 'pointer',
            }}
          >
            Reload MED Locker
          </button>
        </div>
      </div>
    )
  }
}
