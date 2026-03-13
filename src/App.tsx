import { startTransition, useDeferredValue, useEffect, useRef, useState } from 'react'
import './App.css'
import {
  buildExcerpt,
  DEFAULT_TEXT,
  estimateMinutes,
  formatTime,
  rankSystemVoices,
  SAMPLE_PRESETS,
  snapToWordBoundary,
  countWords,
  type RankedSystemVoice,
} from './lib/speech'

type PlaybackState = 'idle' | 'loading' | 'ready' | 'playing' | 'paused' | 'error'

function App() {
  const preferredLocale =
    typeof navigator !== 'undefined' ? navigator.language || 'en-US' : 'en-US'

  const [text, setText] = useState(DEFAULT_TEXT)
  const [voices, setVoices] = useState<RankedSystemVoice[]>([])
  const [selectedVoiceName, setSelectedVoiceName] = useState('')
  const [playbackRate, setPlaybackRate] = useState(1)
  const [volume, setVolume] = useState(1)
  const [playbackState, setPlaybackState] = useState<PlaybackState>('idle')
  const [startIndex, setStartIndex] = useState(0)
  const [scrubIndex, setScrubIndex] = useState<number | null>(null)
  const [audioProgress, setAudioProgress] = useState(0)
  const [audioDuration, setAudioDuration] = useState(0)
  const [audioSeekValue, setAudioSeekValue] = useState<number | null>(null)
  const [statusMessage, setStatusMessage] = useState('Loading Windows voices...')
  const [errorMessage, setErrorMessage] = useState('')
  const [engineReady, setEngineReady] = useState(false)

  const deferredText = useDeferredValue(text)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const requestIdRef = useRef(0)
  const activeObjectUrlRef = useRef('')
  const activeSignatureRef = useRef('')
  const pendingAutoplayRef = useRef(false)

  const selectedVoice =
    voices.find(({ voice }) => voice.name === selectedVoiceName) ?? voices[0] ?? null
  const quickVoices = voices.filter(({ recommended }) => recommended).slice(0, 4)
  const startValue = scrubIndex ?? startIndex
  const liveAudioProgress = audioSeekValue ?? audioProgress
  const wordCount = countWords(deferredText)
  const readingMinutes = estimateMinutes(deferredText.slice(startIndex), playbackRate)
  const remainingLength = Math.max(text.length - startIndex, 0)
  const approximateTextIndex =
    audioDuration > 0
      ? Math.min(
          startIndex + Math.round((liveAudioProgress / audioDuration) * remainingLength),
          text.length,
        )
      : startValue
  const excerpt = buildExcerpt(text, approximateTextIndex)
  const textProgressPercent = text.length
    ? Math.min((startValue / text.length) * 100, 100)
    : 0
  const audioProgressPercent = audioDuration
    ? Math.min((liveAudioProgress / audioDuration) * 100, 100)
    : 0

  const releaseObjectUrl = () => {
    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current)
      activeObjectUrlRef.current = ''
    }
  }

  const clearPreparedAudio = (clearSignature: boolean) => {
    pendingAutoplayRef.current = false
    releaseObjectUrl()

    const audio = audioRef.current
    if (audio) {
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
    }

    if (clearSignature) {
      activeSignatureRef.current = ''
    }

    setAudioProgress(0)
    setAudioDuration(0)
    setAudioSeekValue(null)
  }

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) {
      return
    }

    const tryAutoplay = async () => {
      if (!pendingAutoplayRef.current) {
        return
      }

      pendingAutoplayRef.current = false

      try {
        await audio.play()
      } catch {
        setPlaybackState('ready')
        setStatusMessage('Audio is ready. Press Play once to start.')
      }
    }

    const handleLoadedMetadata = () => {
      setAudioDuration(Number.isFinite(audio.duration) ? audio.duration : 0)
      setAudioProgress(0)
      setPlaybackState('ready')
      setStatusMessage(
        pendingAutoplayRef.current ? 'Audio prepared. Starting playback...' : 'Audio prepared.',
      )
      void tryAutoplay()
    }

    const handleTimeUpdate = () => {
      setAudioProgress(audio.currentTime)
      setAudioDuration(Number.isFinite(audio.duration) ? audio.duration : 0)
    }

    const handlePlay = () => {
      setPlaybackState('playing')
      setStatusMessage('Playing generated audio.')
      setErrorMessage('')
    }

    const handlePause = () => {
      if (!audio.src) {
        return
      }

      if (audio.ended || (audio.duration && audio.currentTime >= audio.duration)) {
        return
      }

      setPlaybackState('paused')
      setStatusMessage('Paused. Resume whenever you are ready.')
    }

    const handleEnded = () => {
      setPlaybackState('ready')
      setAudioProgress(Number.isFinite(audio.duration) ? audio.duration : 0)
      setStatusMessage('Finished playback.')
    }

    const handleError = () => {
      setPlaybackState('error')
      setStatusMessage('The generated audio could not be played.')
      setErrorMessage('Audio playback failed after synthesis.')
    }

    audio.addEventListener('loadedmetadata', handleLoadedMetadata)
    audio.addEventListener('timeupdate', handleTimeUpdate)
    audio.addEventListener('play', handlePlay)
    audio.addEventListener('pause', handlePause)
    audio.addEventListener('ended', handleEnded)
    audio.addEventListener('error', handleError)

    return () => {
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata)
      audio.removeEventListener('timeupdate', handleTimeUpdate)
      audio.removeEventListener('play', handlePlay)
      audio.removeEventListener('pause', handlePause)
      audio.removeEventListener('ended', handleEnded)
      audio.removeEventListener('error', handleError)
    }
  }, [])

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) {
      return
    }

    audio.playbackRate = playbackRate
    audio.volume = volume
  }, [playbackRate, volume])

  useEffect(() => {
    let cancelled = false
    const audio = audioRef.current

    const loadVoices = async () => {
      try {
        const response = await fetch('/api/voices')
        if (!response.ok) {
          throw new Error('Voice service is unavailable.')
        }

        const payload = (await response.json()) as {
          voices: Array<{
            name: string
            culture: string
            gender: string
            age: string
            description?: string
          }>
        }

        if (cancelled) {
          return
        }

        const rankedVoices = rankSystemVoices(payload.voices, preferredLocale)
        setVoices(rankedVoices)
        setSelectedVoiceName(rankedVoices[0]?.voice.name ?? '')
        setEngineReady(true)
        setStatusMessage(
          rankedVoices.length
            ? 'Windows voices are ready. Generate audio when you are ready.'
            : 'No installed Windows voices were found.',
        )
      } catch (error) {
        if (cancelled) {
          return
        }

        setEngineReady(false)
        setPlaybackState('error')
        setStatusMessage('The local Windows voice backend is not available.')
        setErrorMessage(
          error instanceof Error ? error.message : 'Unable to load local voices.',
        )
      }
    }

    void loadVoices()

    return () => {
      cancelled = true
      pendingAutoplayRef.current = false
      releaseObjectUrl()

      if (audio) {
        audio.pause()
        audio.removeAttribute('src')
        audio.load()
      }
    }
  }, [preferredLocale])

  const getSignature = (nextStartIndex: number) =>
    `${selectedVoiceName}|${nextStartIndex}|${text}`

  const prepareAudio = async (autoplay: boolean, nextStartIndex = startIndex) => {
    if (!engineReady) {
      setPlaybackState('error')
      setStatusMessage('The local voice backend is not ready yet.')
      return
    }

    const sourceText = text.slice(nextStartIndex).trim()
    if (!sourceText) {
      setPlaybackState('error')
      setStatusMessage('Move the start cursor earlier or add more text.')
      setErrorMessage('There is no remaining text to turn into audio.')
      return
    }

    const signature = getSignature(nextStartIndex)
    const audio = audioRef.current

    if (audio?.src && activeSignatureRef.current === signature) {
      pendingAutoplayRef.current = false

      if (autoplay) {
        try {
          await audio.play()
        } catch {
          setPlaybackState('ready')
          setStatusMessage('Audio is ready. Press Play once to start.')
        }
      }

      return
    }

    requestIdRef.current += 1
    const requestId = requestIdRef.current

    clearPreparedAudio(true)
    pendingAutoplayRef.current = autoplay
    setPlaybackState('loading')
    setStatusMessage('Generating WAV audio from the local Windows voice engine...')
    setErrorMessage('')

    try {
      const response = await fetch('/api/synthesize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          text: text.slice(nextStartIndex),
          voiceName: selectedVoiceName,
        }),
      })

      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { error?: string } | null
        throw new Error(payload?.error ?? 'Synthesis failed.')
      }

      const audioBlob = await response.blob()
      if (requestId !== requestIdRef.current) {
        return
      }

      const nextObjectUrl = URL.createObjectURL(audioBlob)
      activeObjectUrlRef.current = nextObjectUrl
      activeSignatureRef.current = signature

      if (audioRef.current) {
        audioRef.current.src = nextObjectUrl
        audioRef.current.load()
        audioRef.current.playbackRate = playbackRate
        audioRef.current.volume = volume
      }
    } catch (error) {
      if (requestId !== requestIdRef.current) {
        return
      }

      pendingAutoplayRef.current = false
      setPlaybackState('error')
      setStatusMessage('The local voice engine could not generate audio.')
      setErrorMessage(error instanceof Error ? error.message : 'Synthesis failed.')
    }
  }

  const handlePlay = async () => {
    const audio = audioRef.current

    if (audio?.src && activeSignatureRef.current === getSignature(startIndex)) {
      try {
        if (audio.ended || (audio.duration && audio.currentTime >= audio.duration)) {
          audio.currentTime = 0
        }

        await audio.play()
      } catch {
        setPlaybackState('ready')
        setStatusMessage('Audio is ready. Press Play once to start.')
      }

      return
    }

    await prepareAudio(true)
  }

  const handlePause = () => {
    audioRef.current?.pause()
  }

  const handleResume = async () => {
    const audio = audioRef.current
    if (!audio?.src) {
      await prepareAudio(true)
      return
    }

    try {
      await audio.play()
    } catch {
      setPlaybackState('ready')
      setStatusMessage('Audio is ready. Press Play once to start.')
    }
  }

  const handleReset = () => {
    requestIdRef.current += 1
    clearPreparedAudio(true)
    setPlaybackState('idle')
    setStartIndex(0)
    setScrubIndex(null)
    setStatusMessage('Playback reset to the beginning.')
    setErrorMessage('')
  }

  const handleTextUpdate = (nextText: string) => {
    requestIdRef.current += 1
    clearPreparedAudio(true)
    setPlaybackState('idle')
    setStartIndex(0)
    setScrubIndex(null)
    setText(nextText)
    setStatusMessage('Text changed. Audio will be regenerated from the start.')
    setErrorMessage('')
  }

  const handleStartSeekCommit = async (value: number | null) => {
    if (value === null || !text.length) {
      setScrubIndex(null)
      return
    }

    const snappedValue =
      value >= text.length ? text.length : snapToWordBoundary(text, value)
    const wasActive = playbackState === 'playing' || playbackState === 'paused'

    requestIdRef.current += 1
    clearPreparedAudio(true)
    setPlaybackState('idle')
    setScrubIndex(null)
    setStartIndex(snappedValue)

    if (snappedValue >= text.length) {
      setStatusMessage('Start cursor moved to the end. Move it earlier to generate audio.')
      return
    }

    if (wasActive) {
      setStatusMessage('Start cursor moved. Regenerating audio from the new point...')
      await prepareAudio(true, snappedValue)
      return
    }

    setStatusMessage('Start cursor moved. Press Play to regenerate from here.')
  }

  const handleAudioSeekCommit = (value: number | null) => {
    const audio = audioRef.current
    if (value === null || !audio?.src) {
      setAudioSeekValue(null)
      return
    }

    audio.currentTime = value
    setAudioProgress(value)
    setAudioSeekValue(null)
  }

  const applyPreset = (presetText: string) => {
    requestIdRef.current += 1
    clearPreparedAudio(true)
    startTransition(() => {
      setText(presetText)
      setStartIndex(0)
      setScrubIndex(null)
      setPlaybackState('idle')
      setStatusMessage('Preset loaded. Press Play to generate audio.')
      setErrorMessage('')
    })
  }

  return (
    <div className="app-shell">
      <audio ref={audioRef} preload="metadata" hidden />

      <header className="hero-panel">
        <div className="eyebrow-row">
          <span className={`status-pill status-${playbackState}`}>{playbackState}</span>
          <span className="engine-pill">
            {engineReady ? 'Windows voices ready' : 'Backend unavailable'}
          </span>
        </div>

        <div className="hero-copy">
          <div>
            <p className="kicker">Open Reader</p>
            <h1>Reliable text-to-speech that plays as real audio instead of a fragile browser session.</h1>
          </div>

          <p className="hero-description">
            This build uses installed Windows voices to synthesize a WAV file locally, then
            plays it through a normal audio element. That makes pause, resume, replay, and
            progress scrubbing much more dependable inside the app.
          </p>
        </div>

        <div className="hero-metrics">
          <article>
            <span>Words</span>
            <strong>{wordCount}</strong>
          </article>
          <article>
            <span>Est. listen time</span>
            <strong>{readingMinutes ? `${readingMinutes.toFixed(1)} min` : '0.0 min'}</strong>
          </article>
          <article>
            <span>Audio progress</span>
            <strong>{audioDuration ? `${Math.round(audioProgressPercent)}%` : '0%'}</strong>
          </article>
        </div>

        <div className="preset-strip">
          {SAMPLE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="preset-chip"
              onClick={() => applyPreset(preset.text)}
            >
              <span>{preset.label}</span>
              <small>{preset.description}</small>
            </button>
          ))}
        </div>
      </header>

      <main className="workspace-grid">
        <section className="panel editor-panel">
          <div className="panel-heading">
            <div>
              <p className="section-label">Script</p>
              <h2>Text composer</h2>
            </div>
            <button
              type="button"
              className="ghost-button"
              onClick={() => handleTextUpdate('')}
            >
              Clear
            </button>
          </div>

          <label className="text-label" htmlFor="tts-text">
            Paste notes, articles, drafts, or anything else you want to hear out loud.
          </label>
          <textarea
            id="tts-text"
            className="text-area"
            value={text}
            onChange={(event) => handleTextUpdate(event.target.value)}
            placeholder="Paste text here..."
            spellCheck={false}
          />

          <div className="timeline-card">
            <div className="timeline-heading">
              <div>
                <p className="section-label">Start point</p>
                <h3>Generate from this word</h3>
              </div>
              <span>{`${startValue} / ${text.length || 0} chars`}</span>
            </div>

            <div className="progress-track" aria-hidden="true">
              <span style={{ width: `${textProgressPercent}%` }} />
            </div>

            <input
              className="progress-slider"
              type="range"
              min="0"
              max={Math.max(text.length, 1)}
              value={Math.min(startValue, Math.max(text.length, 1))}
              disabled={!text.length}
              onChange={(event) => setScrubIndex(Number(event.target.value))}
              onPointerUp={() => void handleStartSeekCommit(scrubIndex)}
              onKeyUp={() => void handleStartSeekCommit(scrubIndex)}
              onBlur={() => void handleStartSeekCommit(scrubIndex)}
            />

            <p className="timeline-note">
              Move this cursor to regenerate audio starting from a later point in the text.
            </p>
          </div>

          <div className="preview-card">
            <div className="panel-heading compact">
              <div>
                <p className="section-label">Now reading</p>
                <h3>Current phrase</h3>
              </div>
              <span>{statusMessage}</span>
            </div>

            {errorMessage ? <p className="error-banner">{errorMessage}</p> : null}

            <p className="excerpt">
              <span>{excerpt.before}</span>
              <mark>{excerpt.focus || 'Generate audio to preview the current word.'}</mark>
              <span>{excerpt.after}</span>
            </p>
          </div>
        </section>

        <aside className="panel control-panel">
          <div className="panel-heading">
            <div>
              <p className="section-label">Voice desk</p>
              <h2>Playback controls</h2>
            </div>
            <span className="quality-badge">
              {selectedVoice?.recommended ? 'Recommended' : 'Installed voice'}
            </span>
          </div>

          <div className="button-row">
            <button
              type="button"
              className="primary-button"
              onClick={() => void handlePlay()}
              disabled={!engineReady || !text.trim() || playbackState === 'loading'}
            >
              {playbackState === 'loading' ? 'Generating...' : 'Play from cursor'}
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={handlePause}
              disabled={playbackState !== 'playing'}
            >
              Pause
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={() => void handleResume()}
              disabled={!['paused', 'ready'].includes(playbackState)}
            >
              Resume
            </button>
            <button
              type="button"
              className="ghost-button strong"
              onClick={handleReset}
              disabled={!text.length}
            >
              Reset
            </button>
          </div>

          <div className="timeline-card audio-player-card">
            <div className="timeline-heading">
              <div>
                <p className="section-label">Playback</p>
                <h3>Audio timeline</h3>
              </div>
              <span>{`${formatTime(liveAudioProgress)} / ${formatTime(audioDuration)}`}</span>
            </div>

            <div className="progress-track" aria-hidden="true">
              <span style={{ width: `${audioProgressPercent}%` }} />
            </div>

            <input
              className="progress-slider"
              type="range"
              min="0"
              max={Math.max(audioDuration, 0.001)}
              step="0.01"
              value={Math.min(liveAudioProgress, Math.max(audioDuration, 0.001))}
              disabled={!audioDuration}
              onChange={(event) => setAudioSeekValue(Number(event.target.value))}
              onPointerUp={() => handleAudioSeekCommit(audioSeekValue)}
              onKeyUp={() => handleAudioSeekCommit(audioSeekValue)}
              onBlur={() => handleAudioSeekCommit(audioSeekValue)}
            />

            <p className="timeline-note">
              This slider seeks inside the generated audio without regenerating anything.
            </p>
          </div>

          <div className="control-block">
            <label className="field-label" htmlFor="voice-picker">
              Voice
            </label>
            <select
              id="voice-picker"
              className="voice-select"
              value={selectedVoiceName}
              onChange={(event) => {
                requestIdRef.current += 1
                clearPreparedAudio(true)
                setSelectedVoiceName(event.target.value)
                setPlaybackState('idle')
                setStatusMessage('Voice changed. Press Play to generate fresh audio.')
              }}
              disabled={!voices.length || playbackState === 'loading'}
            >
              {voices.map(({ voice, recommended }) => (
                <option key={voice.name} value={voice.name}>
                  {`${voice.name} | ${voice.culture} | ${voice.gender}${recommended ? ' | Recommended' : ''}`}
                </option>
              ))}
            </select>
            <p className="field-hint">
              {selectedVoice
                ? `${selectedVoice.voice.name} is installed locally on Windows, so playback is not relying on the browser speech engine.`
                : 'The app is waiting for the local Windows backend to return installed voices.'}
            </p>
          </div>

          {quickVoices.length ? (
            <div className="control-block">
              <p className="field-label">Quick picks</p>
              <div className="quick-picks">
                {quickVoices.map(({ voice }) => (
                  <button
                    key={voice.name}
                    type="button"
                    className={`quick-pick ${voice.name === selectedVoiceName ? 'active' : ''}`}
                    onClick={() => {
                      requestIdRef.current += 1
                      clearPreparedAudio(true)
                      setSelectedVoiceName(voice.name)
                      setPlaybackState('idle')
                      setStatusMessage('Voice changed. Press Play to generate fresh audio.')
                    }}
                  >
                    <span>{voice.name}</span>
                    <small>{`${voice.culture} | ${voice.gender}`}</small>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <div className="control-block">
            <div className="slider-label-row">
              <label className="field-label" htmlFor="rate">
                Playback speed
              </label>
              <span>{playbackRate.toFixed(2)}x</span>
            </div>
            <input
              id="rate"
              className="setting-slider"
              type="range"
              min="0.75"
              max="1.5"
              step="0.05"
              value={playbackRate}
              onChange={(event) => setPlaybackRate(Number(event.target.value))}
            />
          </div>

          <div className="control-block">
            <div className="slider-label-row">
              <label className="field-label" htmlFor="volume">
                Volume
              </label>
              <span>{Math.round(volume * 100)}%</span>
            </div>
            <input
              id="volume"
              className="setting-slider"
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={volume}
              onChange={(event) => setVolume(Number(event.target.value))}
            />
          </div>

          <div className="support-card">
            <p className="section-label">Why this works better</p>
            <h3>What changed in this build</h3>
            <ul>
              <li>Text is synthesized into a real WAV file by the local Windows voice engine.</li>
              <li>Pause, resume, and scrubbing are now handled by the audio player instead of the browser speech API.</li>
              <li>The app stays usable even when the embedded browser exposes voices but refuses direct synthesis.</li>
            </ul>
          </div>
        </aside>
      </main>
    </div>
  )
}

export default App
