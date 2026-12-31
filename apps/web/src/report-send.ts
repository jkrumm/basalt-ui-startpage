/** The one timing a page open reports. It loads after the first load, which it is no part of. */
import type { DeviceClass, Paint } from 'basalt-ui-startpage/core'

const WIDE_PX = 2200

/** By width, and a touch screen below a desk's width is a tablet. */
export function deviceClass(width: number, coarse: boolean): DeviceClass {
  if (width < 600) return 'phone'
  if (width >= WIDE_PX) return 'wide'
  return coarse && width < 1200 ? 'tablet' : 'desk'
}

export function sendPaint(ms: number): void {
  const body: Paint = {
    ms: Math.round(ms),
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
