// What the demos leave out: signing in and everything about accounts. The
// rest is the real server's to answer.
export const NOT_IN_DEMO = 'Not in this demo.'

const KEPT = [['GET', /^\/auth\/me\/?$/i]]
const OUT = [/^\/auth(\/|$)/i]

export function leftOut(method, path) {
  if (KEPT.some(([m, at]) => m === method && at.test(path))) return false
  return OUT.some((at) => at.test(path))
}
