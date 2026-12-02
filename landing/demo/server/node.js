// The rest of what server/src takes from Node and npm, as the demos need it.
import schema from '../../../server/schema.sql?raw'

export const readFile = async () => schema
export const dirname = () => '/'
export const join = (...parts) => parts.join('/')
export const fileURLToPath = () => '/'
export const promisify = (fn) => (...args) => new Promise((yes, no) => fn(...args, (error, value) => (error ? no(error) : yes(value))))
// cors and web-push
export default Object.assign(() => (_req, _res, next) => next(), { setVapidDetails() {}, async sendNotification() {} })
