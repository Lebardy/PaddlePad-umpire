// web-push: an alert goes to the page (the worker's postMessage), which
// draws it over the player's demo. No push service is ever reached.
export default {
  setVapidDetails() {},
  async sendNotification({ endpoint }, payload) { globalThis.postMessage?.({ alert: { endpoint, ...JSON.parse(payload) } }) },
}
