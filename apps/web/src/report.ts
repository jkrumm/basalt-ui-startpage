import type { DeviceClass, Paint } from 'basalt-ui-startpage/core'

const WIDE_PX = 2200

/** By width, and a touch screen below a desk's width is a tablet. */
export function deviceClass(width: number, coarse: boolean): DeviceClass {
  if (width < 600) return 'phone'
  if (width >= WIDE_PX) return 'wide'
  return coarse && width < 1200 ? 'tablet' : 'desk'
}

let reported = false

// A tab opened in the background paints when it is first shown: that wait is no paint time.
let firstHiddenAt = Infinity
if (typeof document !== 'undefined') {
  if (document.visibilityState === 'hidden') firstHiddenAt = 0
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      firstHiddenAt = Math.min(firstHiddenAt, performance.now())
    }
  })
}

/** Once per page open: first contentful paint and the device class. */
export function reportPaint(): void {
  if (reported) return
  const entry = performance.getEntriesByName('first-contentful-paint')[0]
  if (entry === undefined || entry.startTime > firstHiddenAt) return
  reported = true
  const body: Paint = {
    ms: Math.round(entry.startTime),
    device: deviceClass(window.innerWidth, window.matchMedia('(pointer: coarse)').matches),
  }
  // Not a beacon: one cannot leave the browser extension, whose pages are not the server's. A timing that does not
  // arrive is dropped.
  void fetch('/api/paint', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    keepalive: true,
  }).catch(() => undefined)
}
