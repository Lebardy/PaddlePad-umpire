// ============================================================
// api.js in a worker, shared by every demo on the page and gone when the
// page is. From the page: { start: { clock, image, people } },
// { signIn: { id, app, who } }, { connect } with a port. Over a port, from
// an app: { id, method, url, token, body }.
// ============================================================

import './env.js'
import { setClock } from '../clock.js'
import { answer, signIn, start, tonightsJob } from './api.js'
import { cutOff } from './lock.js'

let people
let prepared
let taken = false

onmessage = async ({ data, ports }) => {
  if (data.start) {
    try {
      setClock(data.start.clock)
      people = data.start.people
      prepared = data.start.tonightJob
      await start(data.start.image)
      // Its files are in; from here the server has no way out of the page.
      cutOff(globalThis)
      postMessage({ started: true })
    } catch (error) {
      postMessage({ started: false, error: String(error?.message ?? error) })
    }
  } else if (data.signIn) {
    const { id, app, who } = data.signIn
    try {
      postMessage({ signedIn: id, session: await signIn(app, people[app][who]) })
    } catch (error) {
      postMessage({ signedIn: id, error: String(error?.message ?? error) })
    }
  } else if (data.tonight) {
    if (taken) return postMessage({ tonight: data.tonight, ok: true })
    const { status, body } = await tonightsJob(prepared).catch((error) => ({ status: 500, body: { error: String(error?.message ?? error) } }))
    taken = status === 201 || status === 200
    postMessage({ tonight: data.tonight, ok: taken, error: body?.error })
  } else if (data.connect) {
    const [port] = ports
    port.onmessage = async ({ data: request }) => {
      const reply = await answer(request).catch((error) => ({ status: 500, body: { error: String(error?.message ?? error) } }))
      port.postMessage({ id: request.id, ...reply })
    }
  }
}
