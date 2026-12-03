import '@testing-library/jest-dom/vitest'

/* jsdom gaps used by the app (matchMedia, observers, media playback). */
if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
}

class NoopObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() { return [] }
}
if (!('IntersectionObserver' in window)) {
  ;(window as unknown as { IntersectionObserver: typeof NoopObserver }).IntersectionObserver = NoopObserver
}
if (!('ResizeObserver' in window)) {
  ;(window as unknown as { ResizeObserver: typeof NoopObserver }).ResizeObserver = NoopObserver
}

// Media elements: jsdom can't play, make play() resolve and pause() no-op.
Object.defineProperty(HTMLMediaElement.prototype, 'play', {
  configurable: true,
  value() { return Promise.resolve() },
})
Object.defineProperty(HTMLMediaElement.prototype, 'pause', {
  configurable: true,
  value() {},
})
// fastSeek used by scrub engines.
Object.defineProperty(HTMLMediaElement.prototype, 'fastSeek', {
  configurable: true,
  value() {},
})

if (!window.scrollTo) {
  window.scrollTo = () => {}
}
Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {})
