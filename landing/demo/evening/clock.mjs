// Preloaded (node --import) into the recorder and its private api: Date starts
// at DEMO_AT and ticks from there, so every answer belongs to that evening.
const at = Date.parse(process.env.DEMO_AT)
const began = performance.now()
const Real = Date
const now = () => at + Math.round(performance.now() - began)
globalThis.Date = class Date extends Real {
  constructor(...args) { super(...(args.length ? args : [now()])) }
  static now() { return now() }
}
