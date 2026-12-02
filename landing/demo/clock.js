// Sets this page's or worker's clock: the demo's evening, ticking from the
// moment the demos were started. `clock` is { at, began }, both in ms.
export function setClock({ at, began }) {
  const Real = Date
  const now = () => at + Math.round(Real.now() - began)
  globalThis.Date = class Date extends Real {
    constructor(...args) { super(...(args.length ? args : [now()])) }
    static now() { return now() }
  }
}
