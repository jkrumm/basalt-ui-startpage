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
  void import('./report-send.ts').then(({ sendPaint }) => sendPaint(entry.startTime))
}
