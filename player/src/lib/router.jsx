// ============================================================
// A tiny path router.
//
// Hand-rolled rather than react-router, which would be the app's first
// runtime dependency and larger than the routing it replaced. There are
// six route patterns here, no nested layouts, no data loaders, no server
// rendering -- nothing react-router exists to solve.
//
// Paths, not hashes. The claim flow already depends on the deploy
// serving index.html for unknown paths (a QR code opens /claim/CODE and
// Claim.jsx reads it off location.pathname), so history routing is
// already proven in production here.
// ============================================================

import { useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { claimFromPath } from './claimPath.js'

const listeners = new Set()

// Where the app is. The landing page's demo keeps its own history in the frame (demo/boot.js), so the page's Back is never used up by it; a normal build reads the address.
const here = import.meta.env.MODE === 'demo' ? () => window.history.path : () => window.location.pathname

// The match page last opened from a row in a list, and the path last
// shown. The score and the names travel between that row and the page
// (the `travels` rules in App.css), in both directions.
let travelling = null
let shown = here()

const rowFor = (path) => document.querySelector(`.mrow[href="${path}"]`)

function notify() {
  shown = here()
  for (const listener of listeners) listener()
}

// Where the browser can animate between two states of the page, the
// change is made inside one; everyone else, and anyone who asked for
// less motion, gets the new screen at once.
function change(travels) {
  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  if (!travels || !document.startViewTransition || calm) return notify()
  document.startViewTransition(() => {
    flushSync(notify)
    // Coming back, the list is new: name the row before the browser looks.
    rowFor(travelling)?.classList.add('travels')
  })
}

// One screen may refuse the phone's own Back: it sets a function that says whether leaving is fine.
let backGuard = null

/** Sets the guard and returns a function that clears it. */
export function guardBack(mayLeave) {
  backGuard = mayLeave
  return () => {
    if (backGuard === mayLeave) backGuard = null
  }
}

window.addEventListener('popstate', () => {
  // Refused: the browser has already moved, so put the address back.
  if (backGuard && !backGuard()) {
    window.history.pushState(window.history.state, '', shown)
    return
  }
  change([shown, here()].includes(travelling))
})

function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function getSnapshot() {
  return here()
}

/**
 * The current path, as a subscription rather than component state.
 *
 * useSyncExternalStore matters here: pushState does NOT fire popstate,
 * so navigate() has to tell React itself. A useState/useEffect pair
 * would work most of the time and tear under StrictMode's double
 * invoke, which is exactly the kind of bug that only shows up in a
 * demo.
 */
export function useRoute() {
  return useSyncExternalStore(subscribe, getSnapshot, () => '/')
}

/**
 * Moves to a new path.
 *
 * The outgoing entry's scroll position is written into its history
 * state first, so going back to a long match list returns you to where
 * you were rather than to the top. Browsers do this for real navigations
 * and not for pushState, so it has to be done by hand.
 */
export function navigate(to, { replace = false } = {}) {
  if (to === here()) return
  const row = rowFor(to)
  if (row) {
    travelling = to
    // Only one row at a time may carry the travelling names.
    document.querySelector('.mrow.travels')?.classList.remove('travels')
    row.classList.add('travels')
  }

  try {
    window.history.replaceState(
      { ...window.history.state, scrollY: window.scrollY },
      '',
      here(),
    )
  } catch {
    // Some privacy modes throttle history writes. Losing the scroll
    // position is not worth failing the navigation over.
  }

  const method = replace ? 'replaceState' : 'pushState'
  window.history[method]({ scrollY: 0 }, '', to)
  change(Boolean(row))
}

/** The scroll position stored for the entry now being displayed. */
export function restoreScroll() {
  const y = window.history.state?.scrollY ?? 0
  window.scrollTo(0, y)
}

/**
 * Matches a pattern like '/matches/:id' against a path.
 *
 * @returns {object|null} the captured params, or null if it doesn't match
 */
/**
 * The claim code a QR landed on, or '' for any other URL.
 *
 * A QR encodes the claim URL rather than the raw code, so a phone's
 * camera opens it directly and no scanner is needed inside the app.
 * Lives here with the other reads of location: the code panel prefills
 * from it, and `claimPanelFromUrl` below decides whether the gate opens
 * on that panel.
 */
export function claimCodeFromUrl() {
  return claimFromPath(here()).code
}

/**
 * True on any claim path, with or without a code. The sign-in screen
 * opens on the code panel because of it.
 */
export function claimPanelFromUrl() {
  return claimFromPath(here()).open
}

export function matchPath(pattern, path) {
  const patternParts = pattern.split('/').filter(Boolean)
  const pathParts = path.split('/').filter(Boolean)
  if (patternParts.length !== pathParts.length) return null

  const params = {}
  for (let i = 0; i < patternParts.length; i += 1) {
    const expected = patternParts[i]
    const actual = pathParts[i]
    if (expected.startsWith(':')) {
      params[expected.slice(1)] = decodeURIComponent(actual)
    } else if (expected !== actual) {
      return null
    }
  }
  return params
}
