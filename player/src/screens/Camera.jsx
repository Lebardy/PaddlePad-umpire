import { useEffect, useRef, useState } from 'react'
import Icon from '../components/Icon'
import { createCameraSession } from '../lib/cameraSession'
import { addSignOutNotice, subscribeSessionEnded } from '../lib/api'
import { getDeviceId } from '../lib/filming'
import { guardBack, navigate } from '../lib/router'
import { clockText } from '../lib/videoClock'

/**
 * The camera screen, for a player's own phone on a tripod or a fence.
 *
 * The umpire app's Camera screen in this app's look: it films the next
 * match this player is in, by itself, and sends it when the match ends.
 * Where the facility films, or another player already is, it says so
 * and does not record. The working parts live in lib/cameraSession.js.
 */
const LEAVE_WARNING = 'Leave? Filming stops here. What was filmed is sent when you open Camera again.'
const LOST_ON_SIGN_OUT = 'You were signed out, so the video you were filming was not saved.'

function Camera() {
  const onBack = () => (window.history.length > 1 ? window.history.back() : navigate('/'))
  const [state, setState] = useState({
    phase: 'opening', stream: null, cameras: [], cameraId: null, picture: { width: 0, height: 0 }, wide: false,
    match: null, startedAt: null, sending: null, offline: false, covered: null,
  })
  const [now, setNow] = useState(() => Date.now())
  const session = useRef(null)
  const preview = useRef(null)
  const status = useRef(null)
  const leaving = useRef(false)

  useEffect(() => {
    const made = createCameraSession({ deviceId: getDeviceId(), onChange: setState })
    session.current = made
    made.open()
    return () => made.close()
  }, [])

  // The phone's own Back and a reload say the same thing the on-screen Back does.
  useEffect(() => {
    const mayLeave = () => leaving.current || !session.current?.isBusy() || confirm(LEAVE_WARNING)
    const warn = (event) => { if (session.current?.isBusy()) event.preventDefault() }
    const unguard = guardBack(mayLeave)
    window.addEventListener('beforeunload', warn)
    return () => {
      unguard()
      window.removeEventListener('beforeunload', warn)
    }
  }, [])

  // Signed out from elsewhere with a video in hand: it cannot be kept, so the sign-in screen says so.
  useEffect(() => subscribeSessionEnded(() => { if (session.current?.isBusy()) addSignOutNotice(LOST_ON_SIGN_OUT) }), [])

  // The preview is the one place that knows the picture's real shape as the phone turns.
  useEffect(() => {
    const video = preview.current
    if (!video || !state.stream) return undefined
    if (video.srcObject !== state.stream) video.srcObject = state.stream
    const shape = () => session.current?.setPicture(video.videoWidth, video.videoHeight)
    video.addEventListener('loadedmetadata', shape)
    video.addEventListener('resize', shape)
    return () => {
      video.removeEventListener('loadedmetadata', shape)
      video.removeEventListener('resize', shape)
    }
  }, [state.stream])

  useEffect(() => {
    if (state.phase !== 'filming') return undefined
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [state.phase])

  function leave() {
    if (session.current?.isBusy() && !confirm(LEAVE_WARNING)) return
    leaving.current = true
    onBack()
  }

  if (state.phase === 'unsupported' || state.phase === 'denied') {
    return (
      <div className="camera-note">
        <button className="back-link" onClick={onBack}><Icon name="chevron" size={18} className="icon-back" />Back</button>
        <span className="camera-note-mark" aria-hidden="true"><Icon name={state.phase === 'denied' ? 'lock' : 'alert'} size={34} /></span>
        {/* The demos refuse the camera (landing/demo/boot.js): they say so, not how to allow it. */}
        <h2>{import.meta.env.MODE === 'demo' ? 'Not in this demo' : state.phase === 'denied' ? 'The camera is not allowed' : "This browser can't film here"}</h2>
        <p>
          {import.meta.env.MODE === 'demo' ? 'One finished match has a sample film to watch.' : state.phase === 'denied'
            ? 'Allow the camera and the microphone for PaddlePad in the browser’s settings, then open this screen again.'
            : 'Filming needs a recent Chrome browser.'}
        </p>
      </div>
    )
  }

  const filming = state.phase === 'filming'
  const upright = state.phase === 'waiting' && !state.wide && !state.sending
  const quality = Math.min(state.picture.width, state.picture.height) >= 1080 ? '1080P' : '720P'
  const names = state.match ? [state.match.teamA.join(' & '), state.match.teamB.join(' & ')] : []
  const score = state.match?.score
  const covered = !filming && state.covered

  return (
    <div className="camera">
      <video ref={preview} className={covered ? 'camera-picture camera-picture--dim' : 'camera-picture'} muted playsInline autoPlay aria-label="Camera picture" />

      {upright && (
        <div className="camera-upright">
          <button className="back-link" onClick={leave}><Icon name="chevron" size={18} className="icon-back" />Back</button>
          <div className="camera-upright-body">
            <span className="camera-turn" aria-hidden="true"><Icon name="turn" size={72} /></span>
            <h2>Turn the phone sideways</h2>
            <p>The camera starts once the picture is wide.</p>
          </div>
          <p className="camera-hint"><Icon name="retry" size={18} />Still upright? Switch on <strong>auto-rotate</strong>.</p>
        </div>
      )}

      {!upright && (
        <div className="camera-over">
          <div className="camera-top">
            {filming ? (
              <span className="camera-chip"><Icon name="lock" size={18} />Stops when the match ends</span>
            ) : (
              <button className="camera-round" onClick={leave} aria-label="Back"><Icon name="chevron" size={22} className="icon-back" /></button>
            )}
            <span className="camera-top-right">
              {state.offline && <span className="camera-tag camera-tag--warn"><Icon name="offline" size={16} />No connection</span>}
              {state.phase !== 'opening' && <span className="camera-tag">{quality}</span>}
              {!filming && state.cameras.length > 1 && (
                <label className="camera-choice">
                  <Icon name="camera" size={20} />
                  <span className="visually-hidden">Camera</span>
                  <select value={state.cameraId ?? ''} onChange={(event) => session.current?.chooseCamera(event.target.value)}>
                    {state.cameras.map((camera) => <option key={camera.id} value={camera.id}>{camera.label}</option>)}
                  </select>
                </label>
              )}
            </span>
          </div>

          <div className="camera-status" role="status" tabIndex={-1} ref={status}>
            {covered && !state.sending && (
              <span className="camera-covered">
                <span className="camera-covered-mark" aria-hidden="true"><Icon name="cameraTick" size={34} /></span>
                <span className="camera-covered-words">
                  <strong>This match is covered</strong>
                  <span>{covered.name} is {covered.by === 'player' ? 'already filming' : 'filming'}</span>
                  <small>Your phone is not recording. The video will be on your match page.</small>
                </span>
              </span>
            )}
            {filming && (
              <>
                <span className="camera-line">
                  <span className="camera-dot" aria-hidden="true" />
                  <strong>Filming</strong>
                  <span className="camera-clock" role="timer">{state.startedAt ? clockText(now - state.startedAt) : '00:00'}</span>
                </span>
                {score ? (
                  <span className="camera-score">
                    {['A', 'B'].map((side, row) => (
                      <span key={side} className="camera-score-row">
                        <span className={score.serving === side ? 'camera-serve is-serving' : 'camera-serve'} aria-hidden="true" />
                        <span className="camera-score-name">
                          {score.serving === side && <span className="visually-hidden">serving </span>}
                          {names[row]}
                        </span>
                        <span className="camera-points">{score[side.toLowerCase()]}</span>
                        <span className="camera-server">
                          {score.serving === side && score.server && (
                            <>
                              <span className="visually-hidden">server </span>{score.server}
                            </>
                          )}
                        </span>
                      </span>
                    ))}
                  </span>
                ) : (
                  <span className="camera-names"><span>{names[0]}</span><span>{names[1]}</span></span>
                )}
              </>
            )}
            {!filming && state.sending && (
              <span className={state.sending.failed ? 'camera-sending camera-sending--failed' : 'camera-sending'}>
                <span className="camera-line">
                  <Icon name={state.sending.failed ? 'alert' : 'upload'} size={26} />
                  <strong>{state.sending.failed ? 'Not sent yet' : 'Sending'}</strong>
                  <span className="camera-clock">{state.sending.percent}%</span>
                </span>
                <span className="camera-bar" role="img" aria-label={`${state.sending.percent} percent sent`}>
                  <span style={{ width: `${state.sending.percent}%` }} />
                </span>
                <span className="camera-keep">
                  {!state.sending.failed && <Icon name="alert" size={18} />}Keep this screen open
                  {/* "Try now" goes once it is pressed: the keyboard's place moves to the line it changed. */}
                  {state.sending.failed && <button className="camera-again" onClick={() => { session.current?.retryNow(); status.current?.focus() }}>Try now</button>}
                </span>
              </span>
            )}
            {!filming && !state.sending && !covered && (
              <span className="camera-line">
                <Icon name="timer" size={26} />
                <strong>{state.phase === 'opening' ? 'Opening the camera' : 'Waiting for a match'}</strong>
              </span>
            )}
          </div>
          {filming && state.sending && (
            <span className="camera-tag camera-also">Sending the last match {state.sending.percent}%</span>
          )}
        </div>
      )}
    </div>
  )
}

export default Camera
