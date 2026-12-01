// ============================================================
// What a worker could use to reach beyond the page. Once the server has its
// files nothing it runs needs any of these, so they are refused.
// ============================================================

const SHUT = () => { throw new TypeError('Not in this demo.') }

export function cutOff(scope) {
  scope.fetch = async () => SHUT()
  for (const name of ['XMLHttpRequest', 'WebSocket', 'EventSource']) scope[name] = function () { SHUT() }
  scope.importScripts = SHUT
}
