"use client"

import { useEffect, useRef, useState } from "react"
import styles from "./site-music.module.css"
import snapshot from "@/lib/data/music-queue-snapshot.json"

// Deezer preview links are signed and expire about 15 minutes after the playlist is fetched.
const expiry = (url: string) => {
  const match = decodeURIComponent(url).match(/exp=(\d+)/)
  return match ? Number(match[1]) * 1000 : Infinity
}
// A visitor who pauses keeps the site quiet on later visits until they press play again.
const PAUSED_KEY = "cd-music-paused"
const VOLUME = 0.55

type Track = { title: string; artist: string; deezerId: number }

/**
 * Label music for the whole site: 30-second previews from the Collecting Dots playlist, one after another.
 * Only the short track list (cached at the edge) and the first track's link are needed to start; the next
 * track's link and audio are fetched while the current one plays.
 * Browsers only allow sound after the visitor's first click, tap or key press, so it starts on the
 * first of those (or straight away where the browser allows it). Other sound on the page, such as a
 * release preview, holds it, and it carries on when that stops.
 */
export default function SiteMusic() {
  const audioRef = useRef<HTMLAudioElement>(null), dockRef = useRef<HTMLDivElement>(null), progressRef = useRef<HTMLSpanElement>(null)
  const queue = useRef<Track[]>([]), index = useRef(0), retried = useRef<number | null>(null)
  const links = useRef(new Map<number, Promise<string | null>>()), warm = useRef<HTMLAudioElement | null>(null), skips = useRef(0)
  const wanted = useRef(false), held = useRef<HTMLMediaElement | null>(null), fade = useRef(0)
  const [track, setTrack] = useState<Track | null>(null)
  const [playing, setPlaying] = useState(false), [ready, setReady] = useState(false)
  // Sound is waiting for the visitor's first tap (phones never allow it earlier; a scroll does not count)
  const [waiting, setWaiting] = useState(false)

  // Fresh signed link for a track, fetched once and reused until it is close to expiring
  const resolved = useRef(new Map<number, string>())
  function link(track: Track, fresh = false): Promise<string | null> {
    const known = resolved.current.get(track.deezerId)
    if (!fresh && known && expiry(known) - Date.now() > 30_000) return Promise.resolve(known)
    let pending = fresh ? undefined : links.current.get(track.deezerId)
    if (!pending) {
      pending = fetch(`/api/music/preview?id=${track.deezerId}`).then(response => response.ok ? response.json() : { url: null })
        .then(({ url }: { url: string | null }) => { if (url) resolved.current.set(track.deezerId, url); return url })
        .catch(() => null).finally(() => links.current.delete(track.deezerId))
      links.current.set(track.deezerId, pending)
    }
    return pending
  }
  // While one track plays, the next one's link and first seconds of audio are fetched
  function prepareNext() {
    const upcoming = queue.current[(index.current + 1) % queue.current.length]
    if (!upcoming) return
    void link(upcoming).then(url => {
      if (!url) return
      warm.current ??= new Audio()
      warm.current.preload = "auto"; warm.current.muted = true
      if (warm.current.src !== url) warm.current.src = url
    })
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
    const audio = audioRef.current, current = queue.current[index.current]
    if (!audio || !current) return false
    setTrack(current)
    // A link already in hand plays without waiting, which keeps Safari's permission from the click
    const known = resolved.current.get(current.deezerId)
    const url = !fresh && known && expiry(known) - Date.now() > 10_000 ? known : await link(current, fresh)
    // A track with no preview is skipped, but a list where nothing loads stops instead of spinning
    if (!url) { if (++skips.current < queue.current.length) next(); return false }
    if (current !== queue.current[index.current]) return false
    if (audio.src !== url) audio.src = url
    try { await audio.play(); skips.current = 0; setWaiting(false); fadeIn(audio); prepareNext(); return true } catch { return false }
  }

  function next() {
    if (!queue.current.length) return
    index.current = (index.current + 1) % queue.current.length
    retried.current = null
    void start()
  }

  function pause(byVisitor: boolean) {
    audioRef.current?.pause()
    if (byVisitor) { wanted.current = false; held.current = null; setWaiting(false); localStorage.setItem(PAUSED_KEY, "1") }
  }

  // Skipping ahead always plays, even after a pause
  function skip() {
    wanted.current = true; held.current = null
    localStorage.removeItem(PAUSED_KEY)
    next()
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
      // The player handles its own buttons; pressing one first should not start and then stop the music.
      if (dockRef.current?.contains(event.target as Node)) { disarm(); return }
      disarm()
      if (wanted.current && !held.current) void start()
    }
    // Start from the list saved with the site, so the first track's link is asked for straight away;
    // the current list (rebuilt hourly) replaces it in the background.
    const begin = async (tracks: Track[]) => {
      queue.current = tracks
      if (!tracks.length || controller.signal.aborted) return
      setTrack(tracks[0]); setReady(true)
      // With the link in hand the audio can start buffering, so the first tap plays at once
      void link(tracks[0]).then(url => {
        const audio = audioRef.current
        if (url && audio && !audio.src && queue.current[index.current] === tracks[0]) { audio.preload = "auto"; audio.src = url }
      })
      if (localStorage.getItem(PAUSED_KEY)) return
      wanted.current = true
      if (await start()) return
      if (controller.signal.aborted || !wanted.current) return
      setWaiting(true)
      armed = true
      events.forEach(type => window.addEventListener(type, onFirstGesture, { capture: true, passive: true }))
    }
    void begin(snapshot as Track[])
    let attempts = 0, retry = 0
    const refresh = () => fetch("/api/music/queue", { signal: controller.signal }).then(async response => {
      const { tracks } = await response.json() as { tracks: Track[] }
      if (!response.ok || !Array.isArray(tracks)) throw new Error("Music unavailable")
      if (controller.signal.aborted || !tracks.length) return
      // Keep whatever is playing in place: the new list carries on from the same track
      const current = queue.current[index.current], at = current ? tracks.findIndex(t => t.deezerId === current.deezerId) : -1
      queue.current = at >= 0 ? tracks : current ? [current, ...tracks] : tracks
      index.current = at >= 0 ? at : 0
    }).catch(() => { if (!controller.signal.aborted && ++attempts < 3) retry = window.setTimeout(refresh, 4000 * attempts) })
    void refresh()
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
      // The 30-second preview's progress runs along the top edge of the player, written straight to the DOM
      onTimeUpdate={event => {
        const { currentTime, duration } = event.currentTarget
        if (progressRef.current) progressRef.current.style.transform = `scaleX(${duration ? Math.min(1, currentTime / duration) : 0})`
      }}
      onError={() => {
        const current = queue.current[index.current]
        // An expired link gets one fresh try; a track that still fails is skipped.
        if (current && retried.current !== current.deezerId) { retried.current = current.deezerId; void start(true) } else next()
      }} />
    {ready && <div ref={dockRef} className={styles.dock} data-playing={playing} data-waiting={waiting && !playing} role="region" aria-label="Site music">
      <span className={styles.progress} aria-hidden="true"><span ref={progressRef} /></span>
      <button type="button" className={styles.play} onClick={toggle} aria-pressed={playing}
        aria-label={playing ? `Pause music: ${label}` : `Play music: ${label}`}>
        {playing ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /></svg>
          : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" /></svg>}
      </button>
      <span className={styles.text} aria-live="polite">
        <span className={styles.state}>
          {playing && <span className={styles.bars} aria-hidden="true"><i /><i /><i /><i /></span>}
          {playing ? "Now playing" : waiting ? (typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches ? "Tap for sound" : "Click for sound") : "Paused"}
        </span>
        <span className={styles.title}>{label}</span>
      </span>
      <button type="button" className={styles.next} onClick={skip} aria-label="Next track">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5.5v13l9-6.5zM16 5.5h2.5v13H16z" /></svg>
      </button>
    </div>}
  </>
}
