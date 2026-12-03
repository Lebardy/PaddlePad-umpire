import { useRef, useState } from 'react'
import Icon from './Icon.jsx'
import './Sections.css'

// The launch video. It loads nothing until the lamp button is pressed,
// and never autoplays or starts muted.
//
// Some hosts answer a request for part of a file with all of it
// (Cloudflare Pages): a video served that way cannot jump, and Safari
// will not play it at all. So the button fetches the whole film and the
// video plays it from memory.
export default function Watch() {
  const video = useRef(null)
  const [state, setState] = useState('idle') // idle, loading, started

  async function start() {
    const v = video.current
    setState('loading')
    // Asked inside the tap, so a phone lets it play once the film is here.
    v.play().catch(() => {})
    try {
      const answer = await fetch('/launch.mp4')
      if (!answer.ok) throw new Error(String(answer.status))
      v.src = URL.createObjectURL(await answer.blob())
    } catch {
      v.src = '/launch.mp4' // straight from the host: it plays, if it cannot jump
    }
    v.play().catch(() => setState('idle'))
    v.focus()
  }

  return (
    <section className="watch" aria-labelledby="watch-title">
      <div className="wrap">
        <h2 id="watch-title" className="watch-title">Watch</h2>
        <div className="watch-frame">
          <video ref={video} poster="/launch.jpg" controls={state === 'started'} playsInline width="1920" height="1080" onPlay={() => setState('started')} />
          {state !== 'started' && (
            <button type="button" className="watch-play" aria-label="Play the launch video" aria-busy={state === 'loading'} disabled={state === 'loading'} onClick={start}>
              <Icon name="play" size={44} />
            </button>
          )}
        </div>
        <p className="watch-line"><Icon name="film" size={22} /> One rally, three apps. 30 seconds.</p>
      </div>
    </section>
  )
}
