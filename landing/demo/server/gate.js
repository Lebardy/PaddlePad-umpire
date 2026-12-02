// What the demos leave out: signing in and everything about accounts. The
// rest is the real server's to answer.
export const NOT_IN_DEMO = 'Not in this demo.'

const KEPT = [['GET', /^\/auth\/me\/?$/i], ['GET', /^\/auth\/player\/me\/?$/i]]
const OUT = [/^\/auth(\/|$)/i, /^\/internal(\/|$)/i, ['DELETE', /^\/player\/me\/?$/i], ['POST', /^\/player\/link\/?$/i]]

export function leftOut(method, path) {
  if (KEPT.some(([m, at]) => m === method && at.test(path))) return false
  return OUT.some((at) => (Array.isArray(at) ? at[0] === method && at[1].test(path) : at.test(path)))
}
