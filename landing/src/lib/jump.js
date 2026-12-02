// ============================================================
// The bar's app switch: from one app's demo to another's. The tab
// changes, and the other demo opens the way this one was (on the page or
// full screen), taking over this one's step in the browser's history.
// ============================================================

let wanted = null
const listeners = new Set()

export const subscribeJump = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
/** The jump waiting to be taken, or null: { tab, full }. */
export const jumping = () => wanted

export function jump(tab, full) {
  wanted = { tab, full }
  for (const fn of listeners) fn()
}

/** The jump for this tab, once: the demo that takes it opens. */
export function take(tab) {
  if (wanted?.tab !== tab) return null
  const it = wanted
  wanted = null
  return it
}
