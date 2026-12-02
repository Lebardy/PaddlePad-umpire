// The video bucket, for the demos: the one sample film, a plain file beside
// the page (evening/film.mp4, served as /demo/film.mp4). Nothing is sent or kept:
// filming is not in the demos (gate.js), so no form is ever signed.
export const MAX_VIDEO_BYTES = 2 * 1024 ** 3
const CONFIG = { bucket: 'demo' }
export const bucketConfig = () => CONFIG
// A whole address, as the bucket's are (the apps read its path): the worker's own origin, a stand-in one in Node.
export const signedReadUrl = (config, key) => `${globalThis.location?.origin ?? 'http://localhost'}/demo/${key}`
export function signedUploadForm() { throw new Error('Not in this demo.') }
export const fileSize = async () => null
export const deleteFile = async () => {}
export const listFiles = async () => []
