"use client"

import { useEffect, useRef, useState } from "react"
import { useGSAP } from "@gsap/react"
import { gsap } from "gsap"
import { ScrollTrigger } from "gsap/ScrollTrigger"
import { sectionScrub } from "@/lib/scroll-feel"
import { ArrowDown, ArrowRight, ArrowUp, ArrowUpRight, Check, Pause, Play, Search, Share2, X } from "lucide-react"
import { fetchLabelReleases, sharedLabelReleases, selectFeaturedReleases, LABEL_PLAYLIST, type LabelRelease } from "@/lib/releases"
import styles from "./collecting-dots-releases.module.css"

gsap.registerPlugin(ScrollTrigger, useGSAP)

// Deezer preview links are signed and expire about 15 minutes after the playlist is fetched.
const previewExpiry = (url: string | null | undefined) => {
  const match = url ? decodeURIComponent(url).match(/exp=(\d+)/) : null
  return match ? Number(match[1]) * 1000 : Infinity
}
// A silent clip played inside the click keeps Safari's permission while fresh links load.
// The records form a vertical carousel: scrolling moves through them one at a time.
// STEP is the scrolling (in screen heights) from one record to the next; for HOLD of each step at either
// end the carousel rests on a record, so every release is held in place for a moment.
const STEP = .42, HOLD = .2
const clamp = (value: number) => Math.min(1, Math.max(0, value))
const settle = (raw: number) => {
  const whole = Math.floor(raw), t = clamp((raw - whole - HOLD) / (1 - 2 * HOLD))
  return whole + t * t * (3 - 2 * t)
}
const pad = (value: number) => String(value).padStart(2, "0")
const SILENCE = "data:audio/wav;base64,UklGRnQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YVAAAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA=="

export default function CollectingDotsReleases({ preview = false }: { preview?: boolean }) {
  const sectionRef = useRef<HTMLElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const connectorRef = useRef<HTMLSpanElement>(null)
  const titleDotRef = useRef<HTMLSpanElement>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const audioRef = useRef<HTMLAudioElement>(null)
  const playRequest = useRef(0)
  const freshPreviews = useRef(new Map<string, string>())
  const previewsExpire = useRef(Infinity)
  const refreshing = useRef<Promise<void> | null>(null)
  const retried = useRef<string | null>(null)
  const current = useRef<LabelRelease | null>(null)
  const moveTo = useRef<(index: number) => void>(() => undefined)
  const [releases, setReleases] = useState<LabelRelease[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [loadKey, setLoadKey] = useState(0)
  const [active, setActive] = useState(0)
  const [playing, setPlaying] = useState<string | null>(null)
  const [audioProgress, setAudioProgress] = useState(0)
  const [notice, setNotice] = useState("")
  const [copied, setCopied] = useState<string | null>(null)
  const [catalogueOpen, setCatalogueOpen] = useState(false)
  const [query, setQuery] = useState("")
  const selected = selectFeaturedReleases(releases)
  // After the featured records the carousel ends on a card that opens the whole catalogue
  const withCard = selected.length > 0 && releases.length > 0
  const stops = selected.length + (withCard ? 1 : 0)
  const crate = releases.filter(release => !selected.includes(release)).slice(0, 9)
  const search = query.trim().toLocaleLowerCase()
  const catalogue = releases.filter(release => `${release.title} ${release.artist} ${release.albumTitle}`.toLocaleLowerCase().includes(search))

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setFailed(false)
    sharedLabelReleases().then(latest => { if (!controller.signal.aborted) setReleases(latest) }).catch(() => {
      if (!controller.signal.aborted) setFailed(true)
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [loadKey])

  useEffect(() => {
    if (!catalogueOpen) return
    const body = document.body
    const original = { overflow: body.style.overflow, paddingRight: body.style.paddingRight }
    const gutter = window.innerWidth - document.documentElement.clientWidth
    const padding = Number.parseFloat(getComputedStyle(body).paddingRight) || 0
    // Keep the rail's measured width stable while the modal locks page scrolling.
    body.style.overflow = "hidden"
    if (gutter > 0) body.style.paddingRight = `${padding + gutter}px`
    return () => { body.style.overflow = original.overflow; body.style.paddingRight = original.paddingRight }
  }, [catalogueOpen])

  useEffect(() => {
    const audio = audioRef.current
    return () => { ++playRequest.current; audio?.pause() }
  }, [])

  // Replace preview links before they expire without touching the laid-out rail.
  function refreshPreviews() {
    refreshing.current ??= fetchLabelReleases(new AbortController().signal).then(latest => {
      latest.forEach(release => { if (release.previewUrl) freshPreviews.current.set(release.id, release.previewUrl) })
      previewsExpire.current = Math.min(...latest.map(release => previewExpiry(release.previewUrl)))
    }).finally(() => { refreshing.current = null })
    return refreshing.current
  }

  useEffect(() => {
    freshPreviews.current.clear()
    previewsExpire.current = Math.min(...releases.map(release => previewExpiry(release.previewUrl)))
    if (!releases.length) return
    let timer = 0
    const plan = () => {
      window.clearTimeout(timer)
      const wait = previewsExpire.current - Date.now() - 60_000
      if (!Number.isFinite(wait)) return
      if (wait > 0) { timer = window.setTimeout(plan, Math.min(wait, 2 ** 31 - 1)); return }
      // Hidden tabs wait; returning to the page refreshes straight away.
      if (document.visibilityState === "visible") refreshPreviews().then(plan, () => { timer = window.setTimeout(plan, 30_000) })
    }
    const returned = () => { if (document.visibilityState === "visible") plan() }
    plan()
    document.addEventListener("visibilitychange", returned)
    return () => { window.clearTimeout(timer); document.removeEventListener("visibilitychange", returned) }
  }, [releases])

  useGSAP(() => {
    const section = sectionRef.current, stage = stageRef.current, panel = panelRef.current, body = bodyRef.current
    if (!section || !stage || !panel || !body) return
    const header = document.querySelector<HTMLElement>("[data-story-header]")
    const rows = Array.from(body.querySelectorAll<HTMLElement>("[data-release-row]"))
    const covers = Array.from(body.querySelectorAll<HTMLElement>("[data-release-cover]"))
    const heading = panel.querySelector<HTMLElement>("[data-release-heading]")
    const connector = connectorRef.current, period = titleDotRef.current
    const source = document.querySelector<HTMLElement>("[data-story-handoff-dot]")
    const geometry = { startX: 0, startY: 0, startSize: 7, targetX: 0, targetY: 0, targetSize: 10, width: 1, height: 1, steps: 0, travel: 1, intro: 1, distance: 1, top: 0, rowHeight: 1, coverStep: 1 }
    let trigger: ScrollTrigger | undefined
    let frame = 0, disposed = false, reduced = false, lastActive = -1
    // The progress ruler is set directly: a custom property on the stage restyled every card each frame
    const ruler = panel.querySelector<HTMLElement>("[data-release-ruler] > span")
    const setRuler = ruler ? gsap.quickSetter(ruler, "scaleX") : () => undefined
    let lastBridging = "", lastBridge = "", lastClip = ""
    const measure = () => {
      geometry.width = stage.clientWidth
      geometry.height = stage.clientHeight
      geometry.steps = Math.max(0, covers.length - 1)
      geometry.rowHeight = rows[0]?.offsetHeight || 1
      // Neighbouring covers are drawn smaller, so they sit closer: the gap between them stays the same
      geometry.coverStep = (covers[0]?.offsetHeight || 1) * .93 + Math.min(32, Math.max(18, geometry.height * .03))
      geometry.intro = geometry.height * 0.85
      geometry.travel = Math.max(1, geometry.steps * geometry.height * STEP)
      geometry.distance = geometry.intro + geometry.steps * geometry.height * STEP + geometry.height * 0.22
      section.style.height = reduced ? "auto" : `${geometry.height + geometry.distance}px`
      geometry.top = section.getBoundingClientRect().top + window.scrollY
      // Measure within the settled About composition, independent of its sticky stage's current offset.
      const sourceBounds = source?.getBoundingClientRect(), storyBounds = source?.closest("[data-label-story]")?.getBoundingClientRect()
      if (sourceBounds && storyBounds) {
        geometry.startX = sourceBounds.left - storyBounds.left + sourceBounds.width / 2
        geometry.startY = sourceBounds.top - storyBounds.top + sourceBounds.height / 2
        geometry.startSize = sourceBounds.width
      }
      const target = period?.getBoundingClientRect(), stageBounds = stage.getBoundingClientRect()
      if (target) {
        geometry.targetX = target.left - stageBounds.left + target.width / 2 - (heading ? Number(gsap.getProperty(heading, "x")) || 0 : 0)
        geometry.targetY = target.top - stageBounds.top + target.height / 2
        geometry.targetSize = target.width
      }
    }
    const media = gsap.matchMedia()
    media.add({ reduced: "(prefers-reduced-motion: reduce)", standard: "(prefers-reduced-motion: no-preference)" }, context => {
      reduced = Boolean(context.conditions?.reduced)
      measure()
      if (reduced) {
        if (connector) gsap.set(connector, { opacity: 0 })
        gsap.set(panel, { clipPath: "none" })
        moveTo.current = () => undefined
        return
      }
      const clock = { progress: 0 }
      const handoff = Boolean(source && connector && period)
      if (source) gsap.set(source, { opacity: 1 })
      if (period) gsap.set(period, { opacity: 1 })
      if (connector) gsap.set(connector, { x: 0, y: 0, scale: 1, opacity: 0 })
      const sourceOpacity = source ? gsap.quickSetter(source, "opacity") : () => undefined
      const periodOpacity = period ? gsap.quickSetter(period, "opacity") : () => undefined
      const dotX = connector ? gsap.quickSetter(connector, "x", "px") : () => undefined
      const dotY = connector ? gsap.quickSetter(connector, "y", "px") : () => undefined
      const dotScaleX = connector ? gsap.quickSetter(connector, "scaleX") : () => undefined
      const dotScaleY = connector ? gsap.quickSetter(connector, "scaleY") : () => undefined
      const dotOpacity = connector ? gsap.quickSetter(connector, "opacity") : () => undefined
      gsap.set(panel, { clipPath: "inset(0% 0% 0% 100%)" })
      lastClip = ""; lastBridging = ""; lastBridge = ""; lastActive = -1
      if (heading) gsap.set(heading, { x: 0, opacity: 0 })
      gsap.set(body, { y: 0 })
      const setClip = gsap.quickSetter(panel, "clipPath")
      const setBodyY = gsap.quickSetter(body, "y", "px")
      const setHeadingX = heading ? gsap.quickSetter(heading, "x", "px") : () => undefined
      const setHeadingOpacity = heading ? gsap.quickSetter(heading, "opacity") : () => undefined
      const rowY = rows.map(row => gsap.quickSetter(row, "y", "px")), rowOpacity = rows.map(row => gsap.quickSetter(row, "opacity"))
      const coverY = covers.map(cover => gsap.quickSetter(cover, "y", "px"))
      const coverScale = covers.map(cover => { const x = gsap.quickSetter(cover, "scaleX"), y = gsap.quickSetter(cover, "scaleY"); return (value: number) => { x(value); y(value) } })
      const coverOpacity = covers.map(cover => gsap.quickSetter(cover, "opacity"))
      const coverTilt = covers.map(cover => gsap.quickSetter(cover, "rotationX", "deg"))
      gsap.set(covers, { transformPerspective: 1400, transformOrigin: "50% 50%" })
      // Each record sits at its distance from the current position: titles fade by a constant ratio per step,
      // and the covers either side of the current one stay just visible above and below it, tilted away like
      // sleeves in a record crate.
      const place = (position: number) => {
        rows.forEach((_, index) => {
          const offset = index - position, distance = Math.abs(offset)
          rowY[index](offset * geometry.rowHeight)
          rowOpacity[index](distance > 3.5 ? 0 : .38 ** distance)
        })
        covers.forEach((_, index) => {
          const offset = index - position, distance = Math.abs(offset), near = Math.min(1, distance)
          coverY[index](offset * geometry.coverStep)
          coverScale[index](1 - near * .14)
          coverTilt[index](Math.max(-1.6, Math.min(1.6, offset)) * -18)
          coverOpacity[index](distance >= 1.8 ? 0 : 1 - near * .74 - Math.max(0, distance - 1) * .32)
        })
        const index = Math.round(position)
        if (index !== lastActive) { lastActive = index; setActive(index) }
      }
      const render = () => {
        const distance = clock.progress * geometry.distance
        const intro = clamp(distance / geometry.intro)
        const travel = clamp((distance - geometry.intro) / geometry.travel)
        // The clip only changes during the wipe in; once the panel is open it is left alone
        const clip = `inset(0% 0% 0% ${100 * (1 - intro)}%)`
        if (clip !== lastClip) { setClip(clip); lastClip = clip }
        // The records rise into place as the panel opens
        setBodyY(geometry.height * 0.16 * (1 - intro) ** 2)
        const headingProgress = clamp(intro / 0.8)
        setHeadingX(geometry.width * 0.09 * (1 - headingProgress))
        setHeadingOpacity(headingProgress)
        if (handoff) {
          const t = intro, inverse = 1 - t
          dotX(inverse ** 3 * geometry.startX + 3 * inverse ** 2 * t * (geometry.startX + geometry.width * .45) + 3 * inverse * t ** 2 * (geometry.targetX + geometry.width * .12) + t ** 3 * geometry.targetX)
          dotY(inverse ** 3 * geometry.startY + 3 * inverse ** 2 * t * (geometry.startY + geometry.height * .08) + 3 * inverse * t ** 2 * (geometry.targetY + geometry.height * .23) + t ** 3 * geometry.targetY)
          const scale = (geometry.startSize + (geometry.targetSize - geometry.startSize) * t) / 10
          dotScaleX(scale); dotScaleY(scale)
          dotOpacity(intro > 0 && intro < 1 ? 1 : 0)
          sourceOpacity(intro > 0 ? 0 : 1)
          periodOpacity(intro >= 1 ? 1 : 0)
        }
        const position = settle(travel * geometry.steps)
        place(position)
        setRuler(geometry.steps ? position / geometry.steps : 0)
        // Attributes are only written when they change
        const bridging = String(intro > 0 && intro < 1), bridge = String(Boolean(trigger?.isActive))
        if (bridging !== lastBridging) panel.dataset.bridging = lastBridging = bridging
        if (header && bridge !== lastBridge) header.dataset.releaseBridge = lastBridge = bridge
      }
      // A normalized clock keeps resize geometry independent of animation duration.
      const timeline = gsap.to(clock, { progress: 1, duration: 1, paused: true, ease: "none", onUpdate: render })
      trigger = ScrollTrigger.create({
        trigger: section, animation: timeline, start: "top top", end: () => `+=${geometry.distance}`,
        scrub: sectionScrub(), invalidateOnRefresh: true, onRefreshInit: measure, onRefresh: render,
        onToggle: render,
      })
      moveTo.current = index => {
        const target = geometry.steps ? clamp(index / geometry.steps) : 0
        window.scrollTo({ top: geometry.top + geometry.intro + target * geometry.travel, behavior: "instant" })
      }
      // Only keyboard focus scrolls; a mouse press must not move the button out from under the cursor.
      const focusPanel = (event: FocusEvent) => {
        if (!(event.target instanceof HTMLElement) || !event.target.matches(":focus-visible")) return
        const row = event.target.closest<HTMLElement>("[data-release-row]")
        if (row) moveTo.current(rows.indexOf(row))
        else if (clock.progress * geometry.distance < geometry.intro) window.scrollTo({ top: geometry.top + geometry.intro, behavior: "instant" })
      }
      panel.addEventListener("focusin", focusPanel)
      timeline.progress(trigger.progress)
      render()
      return () => { trigger = undefined; panel.removeEventListener("focusin", focusPanel); if (header) delete header.dataset.releaseBridge }
    })
    const refresh = () => {
      frame = 0
      if (!disposed) { measure(); ScrollTrigger.refresh() }
    }
    const schedule = () => { if (!disposed && !frame) frame = requestAnimationFrame(refresh) }
    const observer = new ResizeObserver(schedule)
    observer.observe(stage)
    observer.observe(body)
    if (covers[0]) observer.observe(covers[0])
    if (rows[0]) observer.observe(rows[0])
    void document.fonts.ready.then(schedule)
    return () => {
      disposed = true
      cancelAnimationFrame(frame)
      observer.disconnect()
      media.revert()
      section.style.removeProperty("height")
      if (header) delete header.dataset.releaseBridge
      moveTo.current = () => undefined
    }
  }, { scope: sectionRef, dependencies: [releases], revertOnUpdate: true })

  async function playPreview(release: LabelRelease, retry = false) {
    const audio = audioRef.current
    if (!audio || !release.previewUrl) return
    setNotice("")
    const request = ++playRequest.current
    if (playing === release.id && !retry) { audio.pause(); setPlaying(null); return }
    audio.pause()
    current.current = release
    if (!retry) retried.current = null
    let url = freshPreviews.current.get(release.id) ?? release.previewUrl
    if (retry || previewExpiry(url) - Date.now() < 5000) {
      setPlaying(release.id)
      audio.src = SILENCE
      void audio.play().catch(() => undefined)
      try { await refreshPreviews() } catch { /* The retry below reports the failure. */ }
      if (request !== playRequest.current) return
      url = freshPreviews.current.get(release.id) ?? url
    }
    audio.src = url
    setAudioProgress(0)
    setPlaying(release.id)
    try { await audio.play() } catch {
      if (request === playRequest.current) { setPlaying(null); setNotice("Preview unavailable. You can listen on Spotify.") }
    }
  }

  // A link that expired despite the schedule (sleep, a wrong clock) gets one fresh retry.
  function previewFailed() {
    const release = current.current, audio = audioRef.current
    if (audio?.src === SILENCE) return
    if (release && retried.current !== release.id) { retried.current = release.id; void playPreview(release, true); return }
    setPlaying(null)
    setNotice("Preview unavailable. You can listen on Spotify.")
  }

  async function shareRelease(release: LabelRelease) {
    try {
      if (navigator.share) await navigator.share({ title: `${release.title} — ${release.artist}`, url: release.url })
      else { await navigator.clipboard.writeText(release.url); setCopied(release.id) }
    } catch { /* Cancelling the native share sheet leaves the section unchanged. */ }
  }

  function openCatalogue() { dialogRef.current?.showModal(); setCatalogueOpen(true) }
  function closeCatalogue() { dialogRef.current?.close() }

  function record(release: LabelRelease) {
    return <article className={styles.record} key={release.id}>
      <a className={styles.artwork} href={release.url} target="_blank" rel="noopener noreferrer" aria-label={`Listen to ${release.title} by ${release.artist} on Spotify`}>
        <img src={release.artwork} srcSet={release.artworkSet || undefined} sizes="(max-width: 600px) 80vw, 25vw" width="640" height="640" alt={`${release.title} — ${release.artist}`} loading="lazy" decoding="async" />
        <span className={styles.artworkLink} aria-hidden="true"><ArrowUpRight size={18} /></span>
      </a>
      <div className={styles.recordHeading}><h3>{release.title}</h3><span>{release.year}</span></div>
      <p className={styles.artist}>{release.artist}</p>
      <div className={styles.recordActions}>
        {release.previewUrl ? <button className={styles.preview} onClick={() => playPreview(release)} aria-label={`${playing === release.id ? "Pause" : "Play"} preview of ${release.title}`}>
          <span className={styles.playDot}>{playing === release.id ? <Pause size={11} fill="currentColor" /> : <Play size={11} fill="currentColor" />}</span>
          {playing === release.id ? "Pause" : "Preview"}
        </button> : <a className={styles.preview} href={release.url} target="_blank" rel="noopener noreferrer" aria-label={`Listen to ${release.title} on Spotify`}>Listen on Spotify <ArrowUpRight size={12} /></a>}
        <span className={styles.duration}>{release.duration}</span>
        <button className={styles.share} onClick={() => shareRelease(release)} aria-label={`Share ${release.title}`}>{copied === release.id ? <Check size={15} /> : <Share2 size={15} />}</button>
      </div>
      <div className={styles.audioProgress} aria-hidden="true"><span style={{ transform: `scaleX(${playing === release.id ? audioProgress : 0})` }} /></div>
    </article>
  }

  return <>
    <section id="releases" ref={sectionRef} className={styles.section} aria-labelledby="cd-releases-title" aria-describedby="cd-release-instructions" aria-busy={loading}>
      <div ref={stageRef} className={styles.stage}>
        <div ref={panelRef} className={styles.panel}>
          <div className={styles.masthead} data-release-heading>
            <div><p className={styles.kicker}>Most streamed from Collecting Dots</p><h2 id="cd-releases-title">RELEASES<span className={styles.titleDot} ref={titleDotRef} aria-hidden="true">.</span></h2></div>
            <a className={styles.spotify} href={LABEL_PLAYLIST} target="_blank" rel="noopener noreferrer">Listen on Spotify <ArrowUpRight size={16} /></a>
          </div>
          <p className={styles.srOnly} id="cd-release-instructions">Scroll down to move through the records one by one. Use the arrow buttons or open the full catalogue to browse every release.</p>
          <div ref={bodyRef} className={styles.body}>
            {/* The tracklist: the current record bright, the others fading with their distance from it */}
            <ol className={styles.reel} aria-label="Most streamed releases">{selected.map((release, index) => <li key={release.id} className={styles.row} data-release-row data-active={index === active}>
              <button onClick={() => moveTo.current(index)} aria-current={index === active ? "true" : undefined} aria-label={`${release.title} by ${release.artist}`}>
                <span className={styles.rowNumber}>{pad(index + 1)}</span>
                <span className={styles.rowText}><span className={styles.rowTitle}>{release.title}</span><span className={styles.rowArtist}>{release.artist}</span></span>
              </button>
            </li>)}{withCard && <li className={`${styles.row} ${styles.cardRow}`} data-release-row data-active={active === selected.length}>
              <button onClick={() => active === selected.length ? openCatalogue() : moveTo.current(selected.length)} aria-label={`View all ${releases.length} releases`}>
                <span className={styles.rowNumber}>{pad(selected.length + 1)}</span>
                <span className={styles.rowText}><span className={styles.rowTitle}>View all releases</span><span className={styles.rowArtist}>{releases.length} tracks · The catalogue</span></span>
              </button>
            </li>}</ol>
            <div className={styles.covers}>{selected.map((release, index) => <a key={release.id} className={styles.cover} data-release-cover data-active={index === active} href={release.url} target="_blank" rel="noopener noreferrer" tabIndex={index === active ? 0 : -1} aria-hidden={index !== active} aria-label={`Listen to ${release.title} by ${release.artist} on Spotify`}>
              <img src={release.artwork} srcSet={release.artworkSet || undefined} sizes="(max-width: 899px) 70vw, 34vw" width="640" height="640" alt="" loading={index < 3 ? "eager" : "lazy"} decoding="async" />
              <span className={styles.artworkLink} aria-hidden="true"><ArrowUpRight size={18} /></span>
            </a>)}{withCard && <button className={`${styles.cover} ${styles.crateCard}`} data-release-cover data-active={active === selected.length} onClick={openCatalogue} tabIndex={active === selected.length ? 0 : -1} aria-hidden={active !== selected.length} aria-label={`View all ${releases.length} releases`}>
              <span className={styles.crateMosaic} aria-hidden="true">{crate.map(release => <img key={release.id} src={release.artwork} alt="" loading="lazy" decoding="async" />)}</span>
              <span className={styles.crateText}>
                <span className={styles.crateKicker}>Collecting Dots Records</span>
                <span className={styles.crateTitle}>View all<br />releases<i>.</i></span>
                <span className={styles.crateCount}>{releases.length} tracks<ArrowUpRight size={18} /></span>
              </span>
            </button>}</div>
            {withCard && active === selected.length && <div className={styles.meta} key="catalogue" aria-live="polite">
              <p className={styles.metaNumber}>{pad(releases.length)}<span>tracks</span></p>
              <h3 className={styles.metaTitle}>The catalogue</h3>
              <p className={styles.metaArtist}>Every Collecting Dots release</p>
              <p className={styles.metaDetails}>Newest first · searchable</p>
              <button className={styles.catalogueOpen} onClick={openCatalogue}>View all releases<ArrowUpRight size={16} /></button>
            </div>}
            {selected[active] && (() => {
              const release = selected[active]
              return <div className={styles.meta} key={release.id} aria-live="polite">
                <p className={styles.metaNumber}>{pad(active + 1)}<span>/{pad(selected.length)}</span></p>
                <h3 className={styles.metaTitle}>{release.title}</h3>
                <p className={styles.metaArtist}>{release.artist}</p>
                <p className={styles.metaDetails}>{[release.year, release.duration].filter(Boolean).join(" · ")}</p>
                <div className={styles.recordActions}>
                  {release.previewUrl ? <button className={styles.preview} onClick={() => playPreview(release)} aria-label={`${playing === release.id ? "Pause" : "Play"} preview of ${release.title}`}>
                    <span className={styles.playDot}>{playing === release.id ? <Pause size={11} fill="currentColor" /> : <Play size={11} fill="currentColor" />}</span>
                    {playing === release.id ? "Pause" : "Preview"}
                  </button> : <a className={styles.preview} href={release.url} target="_blank" rel="noopener noreferrer">Listen on Spotify <ArrowUpRight size={12} /></a>}
                  <button className={styles.share} onClick={() => shareRelease(release)} aria-label={`Share ${release.title}`}>{copied === release.id ? <Check size={15} /> : <Share2 size={15} />}</button>
                </div>
                <div className={styles.audioProgress} aria-hidden="true"><span style={{ transform: `scaleX(${playing === release.id ? audioProgress : 0})` }} /></div>
              </div>
            })()}
            {loading && <p className={styles.state} role="status">Loading the catalogue…</p>}
            {!loading && (failed || !selected.length) && <div className={styles.state}><p>{failed ? "The catalogue is taking a moment." : releases.length ? "Explore the complete catalogue on Spotify." : "New releases are on their way."}</p><a href={LABEL_PLAYLIST} target="_blank" rel="noopener noreferrer">Explore on Spotify <ArrowUpRight size={16} /></a>{failed && <button onClick={() => setLoadKey(key => key + 1)}>Try again</button>}</div>}
          </div>
          {/* Without motion the records are a simple list */}
          <div className={styles.stillList}>{selected.map(release => record(release))}</div>
          <footer className={styles.footer}>
            <span className={styles.position}>{String(stops ? active + 1 : 0).padStart(2, "0")}<span> / {String(stops).padStart(2, "0")}</span></span>
            <div className={styles.ruler} data-release-ruler aria-hidden="true"><span /></div>
            <button className={styles.catalogueButton} disabled={!releases.length} onClick={openCatalogue}>View all releases <span>({releases.length})</span><ArrowUpRight size={16} /></button>
            <div className={styles.arrows}><button disabled={!selected.length || active === 0} onClick={() => moveTo.current(active - 1)} aria-label="Previous release"><ArrowUp size={20} /></button><button disabled={!stops || active === stops - 1} onClick={() => moveTo.current(active + 1)} aria-label="Next release"><ArrowDown size={20} /></button></div>
            <a className={styles.nextChapter} href="#artists">Artists <ArrowRight size={16} /></a>
          </footer>
          <p className={styles.notice} role="status">{notice || (copied ? "Release link copied." : "")}</p>
        </div>
        <span className={styles.connector} ref={connectorRef} data-about-release-dot aria-hidden="true" />
      </div>
    </section>
    <dialog ref={dialogRef} className={styles.catalogue} aria-labelledby="cd-catalogue-title" onClose={() => setCatalogueOpen(false)}>
      <header className={styles.catalogueHeader}><div><p className={styles.kicker}>Collecting Dots Records</p><h2 id="cd-catalogue-title">THE CATALOGUE<span>.</span></h2></div><button onClick={closeCatalogue} aria-label="Close catalogue"><X size={24} /></button></header>
      <div className={styles.catalogueTools}><label className={styles.search}><Search size={18} aria-hidden="true" /><span className={styles.srOnly}>Search releases or artists</span><input type="search" placeholder="Search a release or artist" value={query} onChange={event => setQuery(event.target.value)} /></label><span role="status">{catalogue.length} {catalogue.length === 1 ? "track" : "tracks"} · Newest first</span></div>
      <div className={styles.catalogueGrid}>{catalogue.map(release => record(release))}</div>
      {!catalogue.length && <p className={styles.emptySearch}>No releases found. Try a different title or artist.</p>}
      <a className={styles.catalogueSpotify} href={LABEL_PLAYLIST} target="_blank" rel="noopener noreferrer">Open the complete playlist on Spotify <ArrowUpRight size={16} /></a>
    </dialog>
    <audio ref={audioRef} preload="none" onEnded={() => { setPlaying(null); setAudioProgress(0) }} onTimeUpdate={() => { const audio = audioRef.current; if (audio?.duration) setAudioProgress(audio.currentTime / audio.duration) }} onError={previewFailed} />
  </>
}
