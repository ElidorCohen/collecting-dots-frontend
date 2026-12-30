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
// Previews are cut from the middle of a song: they start at full volume and stop dead, so the player makes its
// own transitions. The outgoing track fades out first, and the next one only comes in (after `delay` seconds)
// once the first is mostly gone, so two beats never clash at full volume. Times are in seconds.
type Transition = { out: number; delay: number; in: number }
const NEXT_TRACK: Transition = { out: 2.5, delay: 1.2, in: 3 }
const SKIP: Transition = { out: .6, delay: .25, in: 1.2 }
const CUT: Transition = { out: 0, delay: 0, in: .3 }
// The hand-over starts this long before a preview ends, so its last (often abrupt) seconds are never heard
const LEAD = 4
const FADE_IN = 1.6
// Each preview is measured and levelled to this loudness (K-weighted, gated, in dB), so a quiet preview doesn't
// follow a loud one at half the volume. Boosts are limited, and a limiter on the output catches any peaks.
const TARGET_LOUDNESS = -10.5
// A twentieth of a second of silence, played once on the second deck during the first tap so phones let it play later on its own
const SILENCE = "data:audio/wav;base64,UklGRrQBAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YZABAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICA"

type Track = { title: string; artist: string; deezerId: number }
type Mixer = { context: AudioContext; gains: GainNode[] }

function shuffle<T>(items: T[]) {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

// Fade shapes (0 → 1 over the fade): a fade-out drops quickly at first, a fade-in eases in and out
const fadeOutShape = (t: number) => 1 - (1 - t) ** 2
const fadeInShape = (t: number) => t * t * (3 - 2 * t)

// Loudness of an audio file, roughly as people hear it: K-weighted (less bass, more presence),
// averaged over 100 ms blocks, ignoring silence and quiet passages (like EBU R128).
async function loudnessOf(bytes: ArrayBuffer) {
  const Offline = window.OfflineAudioContext ?? (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext
  if (!Offline) return null
  const decoded = await new Offline(2, 1, 22050).decodeAudioData(bytes)
  const offline = new Offline(decoded.numberOfChannels, decoded.length, decoded.sampleRate)
  const source = offline.createBufferSource(), highpass = offline.createBiquadFilter(), shelf = offline.createBiquadFilter()
  source.buffer = decoded
  highpass.type = "highpass"; highpass.frequency.value = 60; highpass.Q.value = .5
  shelf.type = "highshelf"; shelf.frequency.value = 1500; shelf.gain.value = 4
  source.connect(highpass).connect(shelf).connect(offline.destination)
  source.start()
  const weighted = await offline.startRendering()
  const block = Math.round(weighted.sampleRate / 10), powers: number[] = []
  for (let begin = 0; begin + block <= weighted.length; begin += block) {
    let sum = 0
    for (let channel = 0; channel < weighted.numberOfChannels; channel++) {
      const data = weighted.getChannelData(channel)
      for (let i = begin; i < begin + block; i++) sum += data[i] * data[i]
    }
    powers.push(sum / (block * weighted.numberOfChannels))
  }
  const mean = (values: number[]) => values.reduce((total, value) => total + value, 0) / values.length
  const audible = powers.filter(power => power > 1e-7)
  if (!audible.length) return null
  const gated = audible.filter(power => power > mean(audible) / 10)
  return 10 * Math.log10(mean(gated))
}

/**
 * Label music for the whole site: 30-second previews from the Collecting Dots playlist in a random order.
 * Two decks take turns: a few seconds before a track ends it fades out and the next one fades in on the other
 * deck, so there is no silence between tracks. The fades run through Web Audio, because iPhones ignore an audio
 * element's volume (Deezer's preview files allow this).
 * Only the short track list (cached at the edge) and the first track's link are needed to start. The next
 * track is downloaded whole while the current one plays (so the hand-over never waits on the network) and
 * its loudness is measured from the same download.
 * Browsers only allow sound after the visitor's first click, tap or key press, so it starts on the
 * first of those (or straight away where the browser allows it). Other sound on the page, such as a
 * release preview, holds it, and it carries on when that stops.
 */
export default function SiteMusic() {
  const deckA = useRef<HTMLAudioElement>(null), deckB = useRef<HTMLAudioElement>(null)
  const dockRef = useRef<HTMLDivElement>(null), progressRef = useRef<HTMLSpanElement>(null)
  const queue = useRef<Track[]>([]), index = useRef(0), retried = useRef<number | null>(null)
  const links = useRef(new Map<number, Promise<string | null>>()), skips = useRef(0)
  const downloads = useRef(new Map<number, Promise<string | null>>()), levels = useRef(new Map<number, number>())
  const wanted = useRef(false), held = useRef<HTMLMediaElement | null>(null)
  // Which deck is playing now; the other one holds the next track (or is still fading out)
  const active = useRef(0), mixer = useRef<Mixer | null>(null), noMixer = useRef(false), unlocked = useRef(false)
  // The track loaded on each deck, and the next track waiting (downloaded) on the idle deck
  const deckTrack = useRef<(number | null)[]>([null, null]), prepared = useRef<{ id: number; src: string } | null>(null)
  const fades = useRef<number[]>([]), handover = useRef(0), switching = useRef(false), handedOver = useRef("")
  const [track, setTrack] = useState<Track | null>(null)
  const [playing, setPlaying] = useState(false), [ready, setReady] = useState(false)
  // Sound is waiting for the visitor's first tap (phones never allow it earlier; a scroll does not count)
  const [waiting, setWaiting] = useState(false)

  const decks = () => [deckA.current, deckB.current]
  const syncPlaying = () => setPlaying(Boolean(decks()[active.current] && !decks()[active.current]!.paused))
  const levelFor = (track: Track) => levels.current.get(track.deezerId) ?? VOLUME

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

  // Measures a preview's loudness once and works out the volume that brings it to the common level
  async function measure(id: number, bytes: ArrayBuffer) {
    if (levels.current.has(id)) return
    try {
      const loudness = await loudnessOf(bytes)
      if (loudness === null) return
      const boost = Math.min(6, Math.max(-9, TARGET_LOUDNESS - loudness))
      levels.current.set(id, Math.min(1, VOLUME * 10 ** (boost / 20)))
    } catch { /* the track plays at the standard volume */ }
  }

  // The whole preview as a local file (measured on the way), so the hand-over never waits on the network.
  // Where the download fails the signed link is used instead, which streams.
  function download(track: Track): Promise<string | null> {
    let pending = downloads.current.get(track.deezerId)
    if (!pending) {
      pending = link(track).then(async url => {
        if (!url) return null
        try {
          const response = await fetch(url)
          if (!response.ok) return url
          const bytes = await response.arrayBuffer()
          await measure(track.deezerId, bytes.slice(0))
          return URL.createObjectURL(new Blob([bytes], { type: response.headers.get("content-type") || "audio/mpeg" }))
        } catch { return url }
      }).finally(() => downloads.current.delete(track.deezerId))
      downloads.current.set(track.deezerId, pending)
    }
    return pending
  }

  // Loads a source on a deck, releasing the local file it held before
  function setSource(deck: number, src: string, id: number | null) {
    const audio = decks()[deck]
    if (!audio) return
    deckTrack.current[deck] = id
    const old = audio.getAttribute("src") || ""
    if (old === src) return
    audio.src = src
    if (prepared.current?.src === old) prepared.current = null
    if (old.startsWith("blob:")) URL.revokeObjectURL(old)
  }

  // The track after the current one; once the whole list has played it is shuffled again,
  // without repeating the track that just played.
  function nextIndex() {
    const list = queue.current
    if (index.current + 1 < list.length) return index.current + 1
    const current = list[index.current]
    queue.current = [current, ...shuffle(list.filter(item => item !== current))]
    index.current = 0
    return queue.current.length > 1 ? 1 : 0
  }

  // While one track plays, the next one downloads and waits on the idle deck
  function prepareNext() {
    if (!queue.current.length) return
    const upcoming = queue.current[nextIndex()]
    if (prepared.current?.id === upcoming.deezerId) return
    void download(upcoming).then(src => {
      const deck = 1 - active.current, idle = decks()[deck]
      if (!src || !idle || !idle.paused || switching.current || queue.current[index.current + 1] !== upcoming) return
      idle.preload = "auto"
      setSource(deck, src, upcoming.deezerId)
      prepared.current = { id: upcoming.deezerId, src }
    })
  }

  // Both decks run through a gain each, then a limiter; created on the first play (inside the visitor's tap where needed)
  function ensureMixer() {
    if (mixer.current || noMixer.current) return mixer.current
    const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    const elements = decks()
    if (!Context || !elements[0] || !elements[1]) { noMixer.current = true; return null }
    try {
      const context = new Context()
      const limiter = context.createDynamicsCompressor()
      limiter.threshold.value = -3; limiter.knee.value = 0; limiter.ratio.value = 20
      limiter.attack.value = .002; limiter.release.value = .2
      limiter.connect(context.destination)
      const gains = elements.map(element => {
        const gain = context.createGain()
        gain.gain.value = 0
        context.createMediaElementSource(element!).connect(gain).connect(limiter)
        return gain
      })
      mixer.current = { context, gains }
      // iPhones otherwise treat Web Audio as ringer sound and mute it with the silent switch
      const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession
      if (session) try { session.type = "playback" } catch { /* older Safari */ }
    } catch { noMixer.current = true }
    return mixer.current
  }

  // Moves a deck's volume to `to` over `seconds` along `shape`, starting after `delay` seconds
  function ramp(deck: number, to: number, seconds: number, shape = fadeInShape, delay = 0) {
    const element = decks()[deck]
    if (!element) return
    const mix = mixer.current
    if (mix) {
      const gain = mix.gains[deck].gain, now = mix.context.currentTime, from = gain.value, begin = now + delay
      gain.cancelScheduledValues(now)
      gain.setValueAtTime(from, now)
      if (seconds <= 0) { gain.setValueAtTime(to, begin); return }
      gain.setValueAtTime(from, begin)
      for (let step = 1; step <= 24; step++) gain.linearRampToValueAtTime(from + (to - from) * shape(step / 24), begin + seconds * step / 24)
      return
    }
    // Without Web Audio: a timer on the element's volume, which also finishes in a background tab
    window.clearInterval(fades.current[deck])
    const from = element.volume, begin = performance.now() + delay * 1000
    if (seconds <= 0 && delay <= 0) { element.volume = to; return }
    fades.current[deck] = window.setInterval(() => {
      const t = Math.min(1, Math.max(0, (performance.now() - begin) / (Math.max(seconds, .001) * 1000)))
      element.volume = Math.min(1, Math.max(0, from + (to - from) * shape(t)))
      if (t === 1) window.clearInterval(fades.current[deck])
    }, 50)
  }

  // Called inside the visitor's first tap: phones only let an audio element play later on its own
  // if it has played once during a tap, so the idle deck plays a moment of silence.
  function unlockIdle() {
    const idle = decks()[1 - active.current]
    if (unlocked.current || !idle || !idle.paused) return
    unlocked.current = true
    if (!mixer.current) idle.volume = 0
    if (!idle.getAttribute("src")) idle.src = SILENCE
    idle.play().then(() => { if (idle !== decks()[active.current]) { idle.pause(); prepareNext() } }).catch(() => { unlocked.current = false })
  }

  // Plays the current track on the active deck: the first start, a resume, or after a hard skip
  async function start(fresh = false) {
    const deck = active.current, audio = decks()[deck], current = queue.current[index.current]
    if (!audio || !current) return false
    setTrack(current)
    // Both of these must happen synchronously inside the visitor's tap
    const mix = ensureMixer(), resuming = mix?.context.resume().catch(() => undefined)
    unlockIdle()
    if (fresh || deckTrack.current[deck] !== current.deezerId || !audio.getAttribute("src")) {
      // A link already in hand plays without waiting, which keeps Safari's permission from the click
      const known = resolved.current.get(current.deezerId)
      const url = !fresh && known && expiry(known) - Date.now() > 10_000 ? known : await link(current, fresh)
      // A track with no preview is skipped, but a list where nothing loads stops instead of spinning
      if (!url) { if (++skips.current < queue.current.length) next(); return false }
      if (current !== queue.current[index.current] || deck !== active.current) return false
      setSource(deck, url, current.deezerId)
    }
    try {
      ramp(deck, 0, 0)
      await audio.play()
      // Sound routed through a mixer the browser has not allowed yet would play silently: wait for a tap instead
      if (mix && mix.context.state !== "running") {
        await Promise.race([resuming, new Promise(resolve => window.setTimeout(resolve, 600))])
        if ((mix.context.state as string) !== "running") { audio.pause(); return false }
      }
      skips.current = 0; setWaiting(false); ramp(deck, levelFor(current), FADE_IN); prepareNext(); return true
    } catch { return false }
  }

  // Hands over to the next track on the other deck
  async function crossfade(transition: Transition) {
    if (!queue.current.length || switching.current) return
    const from = active.current, to = 1 - from
    const outgoing = decks()[from], incoming = decks()[to]
    if (!outgoing || !incoming) return
    switching.current = true
    window.clearTimeout(handover.current)
    const begun = performance.now()
    // The outgoing track starts fading at once, whatever the next one still needs
    ramp(from, 0, transition.out, fadeOutShape)
    let upcoming: Track | undefined, src: string | null = null
    // A track with no preview is passed over, but a list where nothing loads stops
    for (let tries = 0; tries < queue.current.length && !src; tries++) {
      index.current = nextIndex(); retried.current = null
      upcoming = queue.current[index.current]
      setTrack(upcoming)
      src = prepared.current?.id === upcoming.deezerId ? prepared.current.src : await download(upcoming)
      if (active.current !== from || !wanted.current || held.current) { switching.current = false; return }
    }
    if (!src || !upcoming) { switching.current = false; return }
    prepared.current = null
    setSource(to, src, upcoming.deezerId)
    incoming.currentTime = 0
    ramp(to, 0, 0)
    active.current = to
    try { await incoming.play() } catch {
      // The browser refused the second deck: carry on with the first one instead
      active.current = from; switching.current = false; next(); return
    }
    skips.current = 0
    const waited = (performance.now() - begun) / 1000
    ramp(to, levelFor(upcoming), transition.in, fadeInShape, Math.max(0, transition.delay - waited))
    syncPlaying()
    handover.current = window.setTimeout(() => {
      switching.current = false
      if (active.current !== from) outgoing.pause()
      prepareNext()
    }, Math.max(0, transition.out - waited) * 1000 + 150)
  }

  // Straight to the next track on the active deck (after an error, or a skip while paused)
  function next() {
    if (!queue.current.length) return
    index.current = nextIndex()
    retried.current = null
    void start()
  }

  function pauseAll() {
    window.clearTimeout(handover.current)
    switching.current = false
    decks().forEach((deck, position) => {
      if (!deck) return
      deck.pause()
      // A deck caught mid-fade-out stays silent; the active one fades back in when it resumes
      if (position !== active.current) ramp(position, 0, 0)
    })
  }

  function pause(byVisitor: boolean) {
    pauseAll()
    if (byVisitor) { wanted.current = false; held.current = null; setWaiting(false); localStorage.setItem(PAUSED_KEY, "1") }
  }

  // Skipping ahead always plays, even after a pause
  function skip() {
    const wasPlaying = playing
    wanted.current = true; held.current = null
    localStorage.removeItem(PAUSED_KEY)
    if (wasPlaying) void crossfade(SKIP)
    else next()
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
    const events = ["pointerdown", "keydown", "touchstart", "touchmove", "touchend"] as const
    const disarm = () => { if (armed) events.forEach(type => window.removeEventListener(type, onFirstGesture, true)); armed = false }
    const arm = () => { if (!armed) events.forEach(type => window.addEventListener(type, onFirstGesture, { capture: true, passive: true })); armed = true }
    let scrolled = false
    function onFirstGesture(event: Event) {
      // A finger that scrolls may not start sound on a phone, and trying to (the audio system wakes up, plays
      // and is stopped again) stalled the very first scroll: only a tap counts, once the finger lifts.
      if (event.type === "touchstart") { scrolled = false; return }
      if (event.type === "touchmove") { scrolled = true; return }
      if (event.type === "touchend" && scrolled) return
      if (event.type === "pointerdown" && (event as PointerEvent).pointerType === "touch") return
      disarm()
      // The player handles its own buttons; pressing one first should not start and then stop the music.
      if (dockRef.current?.contains(event.target as Node)) return
      // A tap the browser did not accept leaves the next one its chance
      const silent = () => wanted.current && !held.current && !controller.signal.aborted && decks().every(deck => !deck || deck.paused)
      if (silent()) void start().then(started => { if (!started && silent()) arm() })
    }
    // Start from the list saved with the site (shuffled), so the first track's link is asked for straight away;
    // the current list (rebuilt hourly) replaces it in the background.
    const begin = async (tracks: Track[]) => {
      queue.current = tracks
      if (!tracks.length || controller.signal.aborted) return
      const first = tracks[0]
      setTrack(first); setReady(true)
      // With the link in hand the audio can start buffering, so the first tap plays at once. The first track
      // streams (it must start quickly) and is measured from a separate download, then levelled gently.
      void link(first).then(url => {
        const deck = active.current, audio = decks()[deck]
        if (!url) return
        if (audio && !audio.getAttribute("src") && queue.current[index.current] === first) { audio.preload = "auto"; setSource(deck, url, first.deezerId) }
        void fetch(url, { signal: controller.signal }).then(response => response.arrayBuffer()).then(bytes => measure(first.deezerId, bytes)).then(() => {
          const playingNow = decks()[active.current]
          if (!switching.current && deckTrack.current[active.current] === first.deezerId && playingNow && !playingNow.paused) ramp(active.current, levelFor(first), 2)
        }).catch(() => undefined)
      })
      if (localStorage.getItem(PAUSED_KEY)) return
      wanted.current = true
      if (await start()) return
      if (controller.signal.aborted || !wanted.current) return
      setWaiting(true)
      arm()
    }
    void begin(shuffle(snapshot as Track[]))
    let attempts = 0, retry = 0
    const refresh = () => fetch("/api/music/queue", { signal: controller.signal }).then(async response => {
      const { tracks } = await response.json() as { tracks: Track[] }
      if (!response.ok || !Array.isArray(tracks)) throw new Error("Music unavailable")
      if (controller.signal.aborted || !tracks.length) return
      // Keep whatever is playing in place; the rest of the new list follows in a random order
      const current = queue.current[index.current]
      queue.current = current ? [current, ...shuffle(tracks.filter(item => item.deezerId !== current.deezerId))] : shuffle(tracks)
      index.current = 0
      if (decks().some(deck => deck && !deck.paused)) prepareNext()
    }).catch(() => { if (!controller.signal.aborted && ++attempts < 3) retry = window.setTimeout(refresh, 4000 * attempts) })
    void refresh()
    return () => {
      controller.abort(); window.clearTimeout(retry); window.clearTimeout(handover.current); disarm()
      fades.current.forEach(fade => window.clearInterval(fade))
      decks().forEach(deck => deck?.pause())
      // The decks stay wired to this mixer for as long as they exist (an element can only be wired once), so it is
      // suspended rather than closed: React remounts the player in development and must find it working again.
      void mixer.current?.context.suspend().catch(() => undefined)
    }
  }, [])

  // Any other sound on the page (a release preview, a video with sound) holds the music until it stops.
  useEffect(() => {
    const own = (media: EventTarget | null) => decks().includes(media as HTMLAudioElement)
    const onPlay = (event: Event) => {
      const media = event.target as HTMLMediaElement
      if (own(media) || media.muted) return
      if (decks().some(deck => deck && !deck.paused)) { held.current = media; pauseAll() }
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

  const isActive = (element: HTMLAudioElement) => element === decks()[active.current]
  const deckProps = {
    crossOrigin: "anonymous" as const, preload: "none" as const, onPlay: syncPlaying, onPause: syncPlaying,
    onEnded: (event: React.SyntheticEvent<HTMLAudioElement>) => {
      // Normally the next track has already taken over; this covers a missed hand-over (such as a throttled tab)
      if (isActive(event.currentTarget) && wanted.current && !held.current) void crossfade(CUT)
    },
    // The 30-second preview's progress runs along the top edge of the player, written straight to the DOM;
    // a few seconds before the end the hand-over to the next track begins.
    onTimeUpdate: (event: React.SyntheticEvent<HTMLAudioElement>) => {
      const audio = event.currentTarget, { currentTime, duration } = audio
      if (!isActive(audio)) return
      if (progressRef.current) progressRef.current.style.transform = `scaleX(${duration ? Math.min(1, currentTime / duration) : 0})`
      if (duration > LEAD * 2 && duration - currentTime <= LEAD && !audio.paused && !switching.current && handedOver.current !== audio.src && wanted.current && !held.current) {
        handedOver.current = audio.src
        void crossfade(NEXT_TRACK)
      }
    },
    onError: (event: React.SyntheticEvent<HTMLAudioElement>) => {
      const audio = event.currentTarget
      // The idle deck failing doesn't matter: its track is fetched again when its turn comes
      if (!isActive(audio) || audio.src === SILENCE || !audio.getAttribute("src")) return
      const current = queue.current[index.current]
      // An expired link gets one fresh try; a track that still fails is skipped.
      if (current && retried.current !== current.deezerId) { retried.current = current.deezerId; void start(true) } else next()
    },
  }

  const label = track ? `${track.title} — ${track.artist}` : "Collecting Dots"
  return <>
    <audio ref={deckA} {...deckProps} />
    <audio ref={deckB} {...deckProps} />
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
