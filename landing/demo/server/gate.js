// What the demos leave out: signing in, everything about accounts (an admin's own too: password, Google,
// backup codes, name), setup links' sign-in page, and filming. The rest is the real server's to answer.
export const NOT_IN_DEMO = 'Not in this demo.'

const KEPT = [['GET', /^\/auth\/me\/?$/i], ['GET', /^\/auth\/player\/me\/?$/i], ['GET', /^\/admin\/auth\/me\/?$/i]]
const OUT = [/^\/auth(\/|$)/i, /^\/admin\/auth(\/|$)/i, /^\/internal(\/|$)/i, ['DELETE', /^\/player\/me\/?$/i], ['POST', /^\/player\/link\/?$/i],
  // Filming: the demos have the sample film only.
  ['POST', /^\/(player\/)?video\/camera\/beat\/?$/i], ['POST', /^\/video\/matches\/[^/]+\/(claim|upload|done)\/?$/i], ['POST', /^\/player\/matches\/[^/]+\/video\/(claim|upload|done)\/?$/i]]

export function leftOut(method, path) {
  if (KEPT.some(([m, at]) => m === method && at.test(path))) return false
  return OUT.some((at) => (Array.isArray(at) ? at[0] === method && at[1].test(path) : at.test(path)))
}
