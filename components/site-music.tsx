"use client"

import { useEffect, useRef, useState } from "react"
import { fetchLabelReleases, selectFeaturedReleases, sharedLabelReleases, type LabelRelease } from "@/lib/releases"
import styles from "./site-music.module.css"

// Deezer preview links are signed and expire about 15 minutes after the playlist is fetched.
const expiry = (url: string) => {
  const match = decodeURIComponent(url).match(/exp=(\d+)/)
  return match ? Number(match[1]) * 1000 : Infinity
}
// A visitor who pauses keeps the site quiet on later visits until they press play again.
const PAUSED_KEY = "cd-music-paused"
const VOLUME = 0.55

/**
 * Label music for the whole site: 30-second previews from the Collecting Dots playlist, one after another.
 * Browsers only allow sound after the visitor's first click, tap or key press, so it starts on the
 * first of those (or straight away where the browser allows it). Other sound on the page, such as a
 * release preview, holds it, and it carries on when that stops.
 */
export default function SiteMusic() {
  const audioRef = useRef<HTMLAudioElement>(null), buttonRef = useRef<HTMLButtonElement>(null)
  const queue = useRef<LabelRelease[]>([]), index = useRef(0), retried = useRef<string | null>(null)
  const wanted = useRef(false), held = useRef<HTMLMediaElement | null>(null), fade = useRef(0)
  const [track, setTrack] = useState<LabelRelease | null>(null)
  const [playing, setPlaying] = useState(false), [ready, setReady] = useState(false)

  async function refresh() {
    const latest = selectFeaturedReleases(await fetchLabelReleases(new AbortController().signal), 40)
    const id = queue.current[index.current]?.id
    queue.current = latest
    index.current = Math.max(0, latest.findIndex(release => release.id === id))
  }

  // A timer rather than animation frames, so the fade also finishes in a background tab
  function fadeIn(audio: HTMLAudioElement) {
    window.clearInterval(fade.current)
    const start = performance.now()
    audio.volume = 0
    fade.current = window.setInterval(() => {
      const t = Math.min(1, (performance.now() - start) / 1600)
      audio.volume = VOLUME * t
      if (t === 1) window.clearInterval(fade.current)
    }, 50)
  }

  async function start(fresh = false) {
    const audio = audioRef.current
    if (!audio) return false
    let release = queue.current[index.current]
    if (!release?.previewUrl) return false
    if (fresh || expiry(release.previewUrl) - Date.now() < 10_000) {
      try { await refresh() } catch { return false }
      release = queue.current[index.current]
      if (!release?.previewUrl) return false
    }
    if (audio.src !== release.previewUrl) audio.src = release.previewUrl
    setTrack(release)
    try { await audio.play(); fadeIn(audio); return true } catch { return false }
  }

  function next() {
    if (!queue.current.length) return
    index.current = (index.current + 1) % queue.current.length
    retried.current = null
    void start()
  }

  function pause(byVisitor: boolean) {
    audioRef.current?.pause()
    if (byVisitor) { wanted.current = false; held.current = null; localStorage.setItem(PAUSED_KEY, "1") }
  }

  function toggle() {
    if (playing) { pause(true); return }
    wanted.current = true; held.current = null
    localStorage.removeItem(PAUSED_KEY)
    void start()
  }

  // Load the playlist, then try to start: right away if the browser allows it, otherwise on the first interaction.
  useEffect(() => {
    const controller = new AbortController()
    let armed = false
    const events = ["pointerdown", "keydown", "touchend"] as const
    const disarm = () => { if (armed) events.forEach(type => window.removeEventListener(type, onFirstGesture, true)); armed = false }
    function onFirstGesture(event: Event) {
      // The music button handles itself; pressing it first should not start and then stop the music.
      if (buttonRef.current?.contains(event.target as Node)) { disarm(); return }
      disarm()
      if (wanted.current && !held.current) void start()
    }
    let attempts = 0, retry = 0
    const load = () => sharedLabelReleases().then(async releases => {
      if (controller.signal.aborted) return
      queue.current = selectFeaturedReleases(releases, 40)
      if (!queue.current.length) return
      setTrack(queue.current[0]); setReady(true)
      if (localStorage.getItem(PAUSED_KEY)) return
      wanted.current = true
      if (await start()) return
      armed = true
      events.forEach(type => window.addEventListener(type, onFirstGesture, { capture: true, passive: true }))
    }).catch(() => { if (!controller.signal.aborted && ++attempts < 4) retry = window.setTimeout(load, 4000 * attempts) })
    void load()
    return () => { controller.abort(); window.clearTimeout(retry); disarm(); window.clearInterval(fade.current); audioRef.current?.pause() }
  }, [])

  // Any other sound on the page (a release preview, a video with sound) holds the music until it stops.
  useEffect(() => {
    const onPlay = (event: Event) => {
      const media = event.target as HTMLMediaElement, own = audioRef.current
      if (media === own || media.muted || !own) return
      if (!own.paused) { held.current = media; own.pause() }
    }
    const onStop = (event: Event) => {
      if (event.target !== held.current) return
      held.current = null
      if (wanted.current) void start()
    }
    document.addEventListener("play", onPlay, true)
    document.addEventListener("pause", onStop, true)
    document.addEventListener("ended", onStop, true)
    return () => {
      document.removeEventListener("play", onPlay, true)
      document.removeEventListener("pause", onStop, true)
      document.removeEventListener("ended", onStop, true)
    }
  }, [])

  const label = track ? `${track.title} — ${track.artist}` : "Collecting Dots"
  return <>
    <audio ref={audioRef} preload="none" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={next}
      onError={() => {
        const release = queue.current[index.current]
        // An expired link gets one fresh try; a track that still fails is skipped.
        if (release && retried.current !== release.id) { retried.current = release.id; void start(true) } else next()
      }} />
    {ready && <button ref={buttonRef} type="button" className={styles.music} data-playing={playing} onClick={toggle}
      aria-label={playing ? `Pause music: ${label}` : `Play music: ${label}`} aria-pressed={playing}>
      <span className={styles.icon} aria-hidden="true">
        {playing ? <span className={styles.bars}><i /><i /><i /><i /></span> : <svg viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5z" /></svg>}
      </span>
      <span className={styles.text} aria-hidden="true">
        <span className={styles.state}>{playing ? "Now playing" : "Play music"}</span>
        <span className={styles.title}>{label}</span>
      </span>
    </button>}
  </>
}
