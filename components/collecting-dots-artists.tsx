"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { useGSAP } from "@gsap/react"
import { gsap } from "gsap"
import { ScrollTrigger } from "gsap/ScrollTrigger"
import { dotFlight } from "@/lib/dot-flight"
import { cancelRefresh, refreshSections } from "@/lib/refresh-sections"
import { sectionScrub } from "@/lib/scroll-feel"
import { ArrowDown, ArrowLeft, ArrowUp, ArrowUpRight, Search, X } from "lucide-react"
import { fetchLabelArtists, type LabelArtist } from "@/lib/artists"
import styles from "./collecting-dots-artists.module.css"

gsap.registerPlugin(useGSAP, ScrollTrigger)

// The roster rises with the scroll at nearly the same pace (a touch faster, so 43 artists don't take forever)
// The wall follows the finger exactly. The other sections ease behind a touch scroll (sectionScrub), but here the
// cards are what the finger is moving: a delay reads as lag while dragging and as a wobble after a flick settles.
const artistScrub = () => { sectionScrub(); return true as const }
const ARTIST_SCROLL_RATIO = .82
// Every other column starts lower by this share of a card and catches up by the end, so the columns drift
// past each other at slightly different speeds
const COLUMN_LAG = .38
const DOTS = [[9,18,6],[88,9,3],[92,41,8],[14,58,3],[84,77,5],[22,91,9],[49,7,2],[6,79,2],[96,91,3]]
const clamp = gsap.utils.clamp(0, 1)
// The wall shows a selection and ends on a View all card, so it stays the same size however many artists
// join: three rows of seven on desktop, three of five on tablets, six pairs on phones (the CSS hides the rest).
const WALL_MOST = 20
const wallLimit = (columns: number) => columns >= 5 ? columns * 3 - 1 : columns * 6 - 1
const SMALLEST_WALL = wallLimit(2)
const initial = (name: string) => /^[a-z]/i.test(name) ? name[0].toUpperCase() : "#"

function Portrait({ artist, onOpen }: { artist: LabelArtist; onOpen: (artist: LabelArtist, origin: HTMLButtonElement) => void }) {
  const buttonRef = useRef<HTMLButtonElement>(null)
  const surfaceRef = useRef<HTMLSpanElement>(null)
  const foregroundRef = useRef<HTMLSpanElement>(null)
  const [broken, setBroken] = useState<Set<string>>(new Set())


  useGSAP(() => {
    const button = buttonRef.current, surface = surfaceRef.current, foreground = foregroundRef.current
    if (!button || !surface || !foreground) return
    const media = gsap.matchMedia()
    media.add("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)", () => {
      const point = { left: 0, top: 0, width: 1, height: 1 }
      const measure = () => {
        const rect = button.getBoundingClientRect()
        Object.assign(point, { left: rect.left, top: rect.top, width: rect.width, height: rect.height })
      }
      const x = gsap.quickTo(surface, "x", { duration: .3, ease: "power3.out" })
      const y = gsap.quickTo(surface, "y", { duration: .3, ease: "power3.out" })
      const rotateY = gsap.quickTo(surface, "rotationY", { duration: .3, ease: "power3.out" })
      const rotateX = gsap.quickTo(surface, "rotationX", { duration: .3, ease: "power3.out" })
      const foregroundX = gsap.quickTo(foreground, "x", { duration: .35, ease: "power3.out" })
      const foregroundY = gsap.quickTo(foreground, "y", { duration: .35, ease: "power3.out" })
      const lensX = gsap.quickTo(surface, "--lens-x", { duration: .2, ease: "power2.out" })
      const lensY = gsap.quickTo(surface, "--lens-y", { duration: .2, ease: "power2.out" })
      const radius = gsap.quickTo(surface, "--lens-radius", { duration: .24, ease: "power2.out" })
      const move = (event: PointerEvent) => {
        if (event.pointerType !== "mouse") return
        const px = clamp((event.clientX - point.left) / point.width)
        const py = clamp((event.clientY - point.top) / point.height)
        x((px - .5) * 10); y((py - .5) * 8)
        rotateY((px - .5) * 10); rotateX((.5 - py) * 8)
        foregroundX((px - .5) * -20); foregroundY((py - .5) * -16)
        lensX(px * 100); lensY(py * 100); radius(point.width * .34)
      }
      const enter = (event: PointerEvent) => { measure(); move(event) }
      const leave = () => { x(0); y(0); rotateY(0); rotateX(0); foregroundX(0); foregroundY(0); radius(0) }
      button.addEventListener("pointerenter", enter)
      button.addEventListener("pointermove", move)
      button.addEventListener("pointerleave", leave)
      // Re-cache bounds on scrolling; pointer movement never reads layout.
      button.addEventListener("focus", measure)
      const update = () => { if (button.matches(":hover")) measure() }
      window.addEventListener("scroll", update, { passive: true })
      const observer = new ResizeObserver(measure)
      observer.observe(button)
      return () => {
        button.removeEventListener("pointerenter", enter)
        button.removeEventListener("pointermove", move)
        button.removeEventListener("pointerleave", leave)
        button.removeEventListener("focus", measure)
        window.removeEventListener("scroll", update)
        observer.disconnect()
      }
    })
    return () => media.revert()
  }, { scope: buttonRef })

  const image = artist?.image && !broken.has(artist.id)
  const imageSizes = artist.editorial ? "(max-width: 699px) 80vw, 45vw" : "(max-width: 699px) 44vw, (max-width: 1099px) 20vw, 14vw"
  return <button ref={buttonRef} className={styles.portrait} data-editorial={artist?.editorial || false} data-artist-portrait={artist.name}
    aria-haspopup="dialog" aria-label={`Explore ${artist.name}`}
    onClick={event => onOpen(artist, event.currentTarget)}>
    <span className={styles.photoSurface} ref={surfaceRef} data-portrait-frame>
      {image ? <>
        <img className={styles.monochrome} src={artist.image} srcSet={artist.imageSet} sizes={imageSizes} alt={`Portrait of ${artist.name}`} width={720} height={960} decoding="async" draggable={false}
          onError={() => setBroken(previous => new Set([...previous, artist.id]))} />
        <span className={styles.colourLayer} aria-hidden="true"><img src={artist.image} srcSet={artist.imageSet} sizes={imageSizes} alt="" width={720} height={960} decoding="async" draggable={false} /></span>
      </> : <span className={styles.monogram} aria-hidden="true">{artist?.name.slice(0, 2) || "CD"}<span>.</span></span>}
      <span className={styles.focusRing} aria-hidden="true" />
      <span className={styles.sheen} aria-hidden="true" /><span className={styles.photoFrame} aria-hidden="true" />
    </span>
    <span className={styles.foreground} ref={foregroundRef} aria-hidden="true">{DOTS.map(([left, top, size], index) => <i key={index} style={{ left: `${left}%`, top: `${top}%`, width: size, height: size }} />)}</span>
    <span className={styles.portraitHint} aria-hidden="true"><span className={styles.hoverHint}>Explore artist</span><span className={styles.touchHint}>Explore</span><ArrowUpRight size={14} /></span>
  </button>
}

// Deterministic, code-native contour artwork; no texture downloads or perpetual render loop.
const CONTOURS = Array.from({ length: 24 }, (_, index) => {
  const cluster = index % 2, radius = 90 + Math.floor(index / 2) * 78
  return Array.from({ length: 121 }, (_, point) => {
    const angle = point / 120 * Math.PI * 2
    const wave = 1 + .16 * Math.sin(angle * 3 + cluster) + .08 * Math.cos(angle * 5 - radius / 350)
    const x = (cluster ? 1350 : 60) + Math.cos(angle) * radius * wave * 1.2
    const y = (cluster ? 680 : 220) + Math.sin(angle) * radius * wave * .85
    return `${point ? "L" : "M"}${x.toFixed(2)},${y.toFixed(2)}`
  }).join(" ") + " Z"
})

function GalleryAtmosphere() {
  const fieldRef = useRef<HTMLDivElement>(null)
  const contoursRef = useRef<SVGGElement>(null)
  const nameRef = useRef<HTMLSpanElement>(null)
  useGSAP(() => {
    const field = fieldRef.current, panel = field?.parentElement, contours = contoursRef.current, name = nameRef.current
    if (!panel || !field || !contours || !name) return
    const media = gsap.matchMedia()
    media.add("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)", () => {
      let bounds = panel.getBoundingClientRect(), active = ""
      const measure = () => { bounds = panel.getBoundingClientRect() }
      const x = gsap.quickTo(contours, "x", { duration: .8, ease: "power3.out" })
      const y = gsap.quickTo(contours, "y", { duration: .8, ease: "power3.out" })
      const rotate = gsap.quickTo(contours, "rotation", { duration: 1, ease: "power3.out" })
      const scale = gsap.quickTo(contours, "scale", { duration: .8, ease: "power3.out" })
      const lightX = gsap.quickTo(panel, "--field-x", { duration: .5, ease: "power2.out" })
      const lightY = gsap.quickTo(panel, "--field-y", { duration: .5, ease: "power2.out" })
      gsap.set(contours, { transformOrigin: "50% 50%" })
      const move = (event: PointerEvent) => {
        const tile = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-artist-portrait]") : null
        if (!tile || event.pointerType !== "mouse") { leave(); return }
        if (active !== tile.dataset.artistPortrait) {
          active = tile.dataset.artistPortrait || ""
          name.textContent = active
          panel.dataset.immersed = "true"
          measure()
        }
        const px = clamp((event.clientX - bounds.left) / bounds.width), py = clamp((event.clientY - bounds.top) / bounds.height)
        lightX(px * 100); lightY(py * 100)
        x((px - .5) * -180); y((py - .5) * -120); rotate((px - .5) * 12); scale(1.04 + py * .08)
      }
      const leave = () => { if (!active) return; active = ""; panel.dataset.immersed = "false"; x(0); y(0); rotate(0); scale(1) }
      panel.addEventListener("pointermove", move)
      panel.addEventListener("pointerleave", leave)
      window.addEventListener("resize", measure)
      return () => { panel.removeEventListener("pointermove", move); panel.removeEventListener("pointerleave", leave); window.removeEventListener("resize", measure); delete panel.dataset.immersed }
    })
    return () => media.revert()
  }, { scope: fieldRef })
  return <div ref={fieldRef} className={styles.atmosphere} aria-hidden="true"><div className={styles.fieldLight} /><div className={styles.fieldDots} /><svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice"><g ref={contoursRef}>{CONTOURS.map((path, index) => <path key={index} d={path} />)}</g></svg><span ref={nameRef} className={styles.fieldName} /></div>
}

interface ArtistSelection {
  artist: LabelArtist
  origin: HTMLButtonElement
  bounds: { left: number; top: number; width: number; height: number }
}

function ArtistDetails({ selection, onClose }: { selection: ArtistSelection; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const imageRef = useRef<HTMLDivElement>(null)
  const backdropRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const requestClose = useRef<() => void>(() => undefined)
  const [broken, setBroken] = useState(false)
  const { artist, origin, bounds } = selection

  useGSAP((context, contextSafe) => {
    const dialog = dialogRef.current, image = imageRef.current, backdrop = backdropRef.current, content = contentRef.current
    if (!dialog || !image || !backdrop || !content || !contextSafe) return
    const body = document.body
    const original = { overflow: body.style.overflow, paddingRight: body.style.paddingRight }
    const originalVisibility = origin.style.visibility
    const gutter = window.innerWidth - document.documentElement.clientWidth
    const padding = Number.parseFloat(getComputedStyle(body).paddingRight) || 0
    body.style.overflow = "hidden"
    if (gutter > 0) body.style.paddingRight = `${padding + gutter}px`
    dialog.showModal()
    closeRef.current?.focus({ preventScroll: true })
    const target = image.getBoundingClientRect()
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const pieces = Array.from(content.querySelectorAll<HTMLElement>("[data-detail-reveal]"))
    let closing = false
    origin.style.visibility = "hidden"
    // Rising lines briefly overflow the panel; keep its scrollbar hidden until they settle.
    const settle = () => content.style.removeProperty("overflow-y")
    const timeline = gsap.timeline({ defaults: { ease: "power3.inOut" }, onComplete: settle })
    if (!reduced) {
      content.style.overflowY = "hidden"
      timeline.fromTo(backdrop, { opacity: 0 }, { opacity: 1, duration: .55 }, 0)
        .fromTo(image, { x: bounds.left - target.left, y: bounds.top - target.top, scaleX: bounds.width / target.width, scaleY: bounds.height / target.height, transformOrigin: "0 0" }, { x: 0, y: 0, scaleX: 1, scaleY: 1, duration: .8 }, 0)
        .fromTo(pieces, { y: 24, opacity: 0 }, { y: 0, opacity: 1, duration: .5, stagger: .065, ease: "power2.out" }, .3)
    }
    const finish = () => { origin.style.visibility = originalVisibility; dialog.close(); onClose() }
    requestClose.current = contextSafe(() => {
      if (closing) return
      closing = true
      timeline.kill()
      if (reduced) { finish(); return }
      content.style.overflowY = "hidden"
      // Page scroll stays locked: measure the same tile and return the photograph to it.
      const tile = origin.querySelector<HTMLElement>("[data-portrait-frame]")?.getBoundingClientRect()
      const destination = tile || bounds
      // offset geometry is independent of any in-flight entrance transform.
      const layout = { left: image.offsetLeft, top: image.offsetTop, width: image.offsetWidth, height: image.offsetHeight }
      gsap.timeline({ onComplete: finish, defaults: { ease: "power3.inOut" } })
        .to(pieces, { opacity: 0, y: 16, duration: .22, stagger: .025 }, 0)
        .to(image, { x: destination.left - layout.left, y: destination.top - layout.top, scaleX: destination.width / layout.width, scaleY: destination.height / layout.height, duration: .65 }, .06)
        .to(backdrop, { opacity: 0, duration: .4 }, .25)
    })
    const resize = () => {
      if (closing) return
      timeline.progress(1)
      gsap.set(image, { x: 0, y: 0, scaleX: 1, scaleY: 1 })
    }
    window.addEventListener("resize", resize)
    return () => {
      window.removeEventListener("resize", resize)
      requestClose.current = () => undefined
      settle()
      origin.style.visibility = originalVisibility
      body.style.overflow = original.overflow; body.style.paddingRight = original.paddingRight
      dialog.close()
      // Native dialogs restore focus; prevent a viewport jump from an explicit fallback.
      if (origin.isConnected) origin.focus({ preventScroll: true })
    }
  }, { scope: dialogRef })

  return <dialog ref={dialogRef} className={styles.detailDialog} aria-labelledby="cd-artist-detail-name"
    onCancel={event => { event.preventDefault(); requestClose.current() }}>
    <div ref={backdropRef} className={styles.detailBackdrop} onClick={() => requestClose.current()} aria-hidden="true" />
    <button ref={closeRef} className={styles.detailClose} onClick={() => requestClose.current()} autoFocus><ArrowLeft size={17} /><span>Back to artists</span><X size={18} /></button>
    <div ref={imageRef} className={styles.detailImage} data-editorial={artist.editorial}>
      {!broken && artist.image ? <img src={artist.image} srcSet={artist.imageSet} sizes={artist.editorial ? "(max-width: 699px) 110vw, 80vw" : "(max-width: 699px) 65vw, 42vw"} alt={`Portrait of ${artist.name}`} width={720} height={960} decoding="async" onError={() => setBroken(true)} /> : <span className={styles.monogram}>{artist.name.slice(0, 2)}<span>.</span></span>}
    </div>
    <div ref={contentRef} className={styles.detailContent}>
      <p className={styles.detailKicker} data-detail-reveal><span />Collecting Dots Records</p>
      <p className={styles.detailRole} data-detail-reveal>{artist.editorial ? "Founder & curator" : "Label artist"}</p>
      <h3 id="cd-artist-detail-name" data-detail-reveal>{artist.name}</h3>
      <div className={styles.detailLinks}>{artist.links.map((link, index) => <a key={link.label} href={link.url} target="_blank" rel="noopener noreferrer" aria-label={`${artist.name} on ${link.label}`} data-detail-reveal><span className={styles.linkNumber}>0{index + 1}</span><span>{link.label}</span><ArrowUpRight size={23} /></a>)}</div>
      <p className={styles.detailFootnote} data-detail-reveal>Part of the collection<span aria-hidden="true">.</span></p>
    </div>
  </dialog>
}

export default function CollectingDotsArtists() {
  const sectionRef = useRef<HTMLElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const titleRef = useRef<HTMLDivElement>(null)
  const titleDotRef = useRef<HTMLSpanElement>(null)
  const connectorRef = useRef<HTMLSpanElement>(null)
  const indexRef = useRef<HTMLDivElement>(null)
  const identityRef = useRef<HTMLDivElement>(null)
  const portraitEntryRef = useRef<HTMLDivElement>(null)
  const [artists, setArtists] = useState<LabelArtist[]>([])
  const [selection, setSelection] = useState<ArtistSelection | null>(null)
  const [query, setQuery] = useState("")
  const trackRef = useRef<HTMLUListElement>(null)
  const galleryViewportRef = useRef<HTMLDivElement>(null)
  const moveGallery = useRef<(direction: number) => void>(() => undefined)
  // Phones: re-measure the wall and bring its start back into view when the search changes it
  const searchChanged = useRef<() => void>(() => undefined)
  const [range, setRange] = useState({ start: 0, end: 4, atStart: true, atEnd: false })
  const [loadKey, setLoadKey] = useState(0)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const filtered = useMemo(() => artists.filter(artist => artist.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())), [artists, query])
  // A search looks through every artist; otherwise the wall shows its selection
  const searching = query.trim().length > 0
  const shown = searching ? filtered : artists.slice(0, WALL_MOST)
  const showMore = !searching && artists.length > SMALLEST_WALL
  const rosterRef = useRef<HTMLDialogElement>(null)
  const [rosterOpen, setRosterOpen] = useState(false)
  const [rosterQuery, setRosterQuery] = useState("")
  // The full roster, A to Z under its letters
  const groups = useMemo(() => {
    const search = rosterQuery.trim().toLocaleLowerCase(), letters = new Map<string, LabelArtist[]>()
    artists.filter(artist => artist.name.toLocaleLowerCase().includes(search))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }))
      .forEach(artist => { const letter = initial(artist.name); letters.set(letter, [...letters.get(letter) ?? [], artist]) })
    return [...letters]
  }, [artists, rosterQuery])
  const rosterCount = groups.reduce((total, [, list]) => total + list.length, 0)

  useEffect(() => {
    if (!rosterOpen) return
    const body = document.body
    const original = { overflow: body.style.overflow, paddingRight: body.style.paddingRight }
    const gutter = window.innerWidth - document.documentElement.clientWidth
    const padding = Number.parseFloat(getComputedStyle(body).paddingRight) || 0
    body.style.overflow = "hidden"
    if (gutter > 0) body.style.paddingRight = `${padding + gutter}px`
    return () => { body.style.overflow = original.overflow; body.style.paddingRight = original.paddingRight }
  }, [rosterOpen])

  const searched = useRef(query)
  useEffect(() => {
    if (searched.current === query) return
    searched.current = query
    searchChanged.current()
  }, [query])

  function openRoster() { setRosterQuery(""); rosterRef.current?.showModal(); rosterRef.current?.scrollTo(0, 0); setRosterOpen(true) }


  useEffect(() => {
    const controller = new AbortController()
    setLoading(true); setFailed(false)
    fetchLabelArtists(controller.signal).then(setArtists).catch(() => { if (!controller.signal.aborted) setFailed(true) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [loadKey])

  const openArtist = (artist: LabelArtist, origin: HTMLButtonElement) => {
    const frame = origin.querySelector<HTMLElement>("[data-portrait-frame]") || origin
    const { left, top, width, height } = frame.getBoundingClientRect()
    setSelection({ artist, origin, bounds: { left, top, width, height } })
  }

  useGSAP(() => {
    const section = sectionRef.current, stage = stageRef.current, panel = panelRef.current
    const heading = titleRef.current, period = titleDotRef.current, connector = connectorRef.current
    const index = indexRef.current, identity = identityRef.current, portrait = portraitEntryRef.current
    const viewport = galleryViewportRef.current, track = trackRef.current
    if (!section || !stage || !panel || !heading || !period || !connector || !index || !identity || !portrait || !viewport || !track) return
    const header = document.querySelector<HTMLElement>("[data-story-header]")
    const source = document.querySelector<HTMLElement>("[data-release-handoff-dot]")
    const rail = stage.querySelector<HTMLElement>("[data-artist-rail]")
    const top = stage.querySelector<HTMLElement>("[data-artist-top]")
    // The small and large viewports (Safari's bar shown and hidden), for the phone layout
    const probe = document.createElement("div")
    probe.style.cssText = "position:absolute;top:0;left:0;width:0;height:100svh;visibility:hidden;pointer-events:none"
    section.append(probe)
    const geometry = { width: 1, height: 1, range: 1, intro: 1, travel: 0, fullTravel: 0, columns: 1, lag: 0, view: 1, top: 0, above: 1, sourceSize: 10, sourceX: 0, sourceY: 0, targetX: 0, targetY: 0, targetSize: 10, headerHeight: 80 }
    let disposed = false, reduced = false, native = false
    let cards: HTMLElement[] = [], tops: number[] = [], heights: number[] = [], lagged: ((value: number) => void)[] = []
    const measure = () => {
      geometry.width = stage.clientWidth
      probe.style.height = "100svh"; geometry.height = native ? probe.offsetHeight : stage.clientHeight
      geometry.headerHeight = header?.offsetHeight || 80
      // Cards the layout hides (past the wall's selection) take no part
      cards = Array.from(track.querySelectorAll<HTMLElement>("[data-artist-card]")).filter(card => card.offsetParent !== null)
      const grid = getComputedStyle(track)
      geometry.columns = Math.max(1, grid.gridTemplateColumns.split(" ").filter(Boolean).length)
      const rowGap = Number.parseFloat(grid.rowGap) || 0
      const cardHeight = cards[0]?.offsetHeight || 1
      geometry.lag = cardHeight * COLUMN_LAG
      tops = cards.map(card => card.offsetTop); heights = cards.map(card => card.offsetHeight)
      geometry.view = viewport.clientHeight
      const padding = Number.parseFloat(grid.paddingTop) + Number.parseFloat(grid.paddingBottom) || 0
      geometry.travel = Math.max(0, track.scrollHeight + geometry.lag - geometry.view)
      // Keep the document's scroll budget stable while filtering the roster.
      const rows = Math.ceil((Math.min(artists.length, wallLimit(geometry.columns)) + (artists.length > SMALLEST_WALL ? 1 : 0)) / geometry.columns)
      geometry.fullTravel = Math.max(0, rows * (cardHeight + rowGap) - rowGap + padding + geometry.lag - geometry.view)
      // The panel arrives with the page itself: the section follows Releases in the normal flow, so the
      // browser scrolls it up over one screen height (the intro) before its stage pins. Nothing chases the finger.
      geometry.intro = geometry.height
      geometry.range = geometry.intro + geometry.fullTravel * ARTIST_SCROLL_RATIO + geometry.height * .2
      if (native) {
        // Phones: the page scrolls the wall itself. Every other column sits lower by a fixed share of a card,
        // and the wall keeps the length of the whole selection while a search shows fewer cards.
        lagged = []
        cards.forEach((card, index) => gsap.set(card, { y: index % geometry.columns % 2 ? geometry.lag : 0 }))
        track.style.minHeight = `${rows * (cardHeight + rowGap) - rowGap + padding + geometry.lag}px`
        // The stage scrolls up until its end meets the bottom of the screen (Safari's bar hidden), then holds
        // still there for the Events doors; Events starts them when that hold begins (data-hold-above)
        probe.style.height = "100lvh"
        const large = probe.offsetHeight, length = stage.offsetHeight
        stage.style.top = `${large - length}px`
        stage.dataset.holdAbove = String(large)
        section.style.height = `calc(${length}px + var(--next-hold, 0px))`
      } else {
        track.style.removeProperty("min-height"); stage.style.removeProperty("top"); delete stage.dataset.holdAbove
        // Plus the hold Events asks for: the stage stays pinned while the Events doors close over it
        section.style.height = reduced ? "auto" : `calc(${geometry.height + geometry.range - geometry.intro}px + var(--next-hold, 0px))`
      }
      geometry.top = section.getBoundingClientRect().top + window.scrollY
      const release = source?.closest<HTMLElement>("[data-release-stage]")
      const masthead = source?.closest<HTMLElement>("[data-release-heading]")
      const origin = source?.getBoundingClientRect(), boundsBefore = release?.getBoundingClientRect()
      geometry.above = release?.offsetHeight || geometry.height
      geometry.sourceX = origin && boundsBefore ? origin.left - boundsBefore.left + origin.width / 2 - (masthead ? Number(gsap.getProperty(masthead, "x")) || 0 : 0) : geometry.width * .4
      geometry.sourceY = origin && boundsBefore ? origin.top - boundsBefore.top + origin.height / 2 : geometry.height * .2
      geometry.sourceSize = origin?.width || 10
      const dot = period.getBoundingClientRect(), bounds = stage.getBoundingClientRect()
      geometry.targetX = dot.left - bounds.left + dot.width / 2 - Number(gsap.getProperty(heading, "x"))
      // On phones the title block stays at the top of the screen: the dot lands where it sits in that block
      const anchor = native && top ? top.getBoundingClientRect() : bounds
      geometry.targetY = dot.top - anchor.top + dot.height / 2 - (native ? 0 : Number(gsap.getProperty(panel, "y")))
      geometry.targetSize = dot.width
      // Every other column drifts: its cards get their own setter
      if (!native) lagged = cards.map((card, index) => index % geometry.columns % 2 ? gsap.quickSetter(card, "y", "px") as (value: number) => void : () => undefined)
      if (!native) cards.forEach((card, index) => { if (!(index % geometry.columns % 2)) gsap.set(card, { y: 0 }) })
    }
    // The artists between the top and bottom edges of the window, for the counter and the arrows
    const updateRange = (travelled: number, progress: number) => {
      const shift = (index: number) => index % geometry.columns % 2 ? geometry.lag * (1 - progress) : 0
      const visible = (index: number) => {
        const top = tops[index] + shift(index) - travelled
        return top + heights[index] * .5 > 0 && top + heights[index] * .5 < geometry.view
      }
      let first = cards.findIndex((_, index) => visible(index)), last = first
      if (first < 0) first = last = 0
      for (let index = first; index < cards.length; index++) if (visible(index)) last = index
      const next = { start: first, end: cards.length ? last + 1 : 0, atStart: travelled <= 1, atEnd: travelled >= geometry.travel - 1 }
      setRange(previous => previous.start === next.start && previous.end === next.end && previous.atStart === next.atStart && previous.atEnd === next.atEnd ? previous : next)
      // On the rail itself: a custom property on the stage would restyle every portrait on every frame
      rail?.style.setProperty("--artist-travel", String(geometry.travel ? travelled / geometry.travel : 0))
    }
    const media = gsap.matchMedia()
    const tone = () => ScrollTrigger.create({ trigger: section,
      start: () => `top top+=${geometry.headerHeight / 2}`,
      end: () => `bottom top+=${geometry.headerHeight / 2}`,
      onToggle: self => { if (header) header.dataset.artistTone = self.isActive ? "light" : "" },
      onRefresh: self => { if (header) header.dataset.artistTone = self.isActive ? "light" : "" },
    })
    media.add({ reduced: "(prefers-reduced-motion: reduce)", native: "(max-width: 699px) and (prefers-reduced-motion: no-preference)", standard: "(min-width: 700px) and (prefers-reduced-motion: no-preference)" }, context => {
      reduced = Boolean(context.conditions?.reduced)
      native = Boolean(context.conditions?.native)
      measure()
      if (reduced) {
        gsap.set(panel, { clipPath: "none" })
        gsap.set(connector, { opacity: 0 })
        gsap.set(cards, { y: 0 })
        moveGallery.current = direction => window.scrollBy({ top: direction * geometry.height * .7, behavior: "instant" })
        tone()
        setRange({ start: 0, end: cards.length, atStart: true, atEnd: true })
        return
      }
      const headingX = gsap.quickSetter(heading, "x", "px"), headingOpacity = gsap.quickSetter(heading, "opacity")
      const indexX = gsap.quickSetter(index, "x", "px"), indexOpacity = gsap.quickSetter(index, "opacity")
      // On phones the counter's paper stays solid over the cards scrolling under it: only its contents fade
      const identityOpacity = native ? (value: number) => identity.style.setProperty("--artist-reveal", String(value)) : gsap.quickSetter(identity, "opacity")
      const portraitY = gsap.quickSetter(portrait, "y", "px"), portraitOpacity = gsap.quickSetter(portrait, "opacity")
      // The title, search, wall and counter fade in as the panel arrives (reveal 0 → 1)
      const reveal = (amount: number) => {
        const titleProgress = clamp(amount / .25)
        headingX(-36 * (1 - titleProgress)); headingOpacity(titleProgress)
        const indexProgress = clamp((amount - .12) / .5)
        indexX(-24 * (1 - indexProgress)); indexOpacity(indexProgress)
        identityOpacity(clamp((amount - .35) / .55))
        portraitOpacity(clamp(amount / .45))
        const bridge = String(amount > 0 && amount < 1)
        if (header && header.dataset.artistBridge !== bridge) header.dataset.artistBridge = bridge
      }
      gsap.set(panel, { clipPath: "none", y: 0 })
      gsap.set([heading, index, portrait], { opacity: 0 })
      if (native) gsap.set(identity, { opacity: 1 })
      identityOpacity(0)
      gsap.set([heading, index], { x: 0 })
      gsap.set(portrait, { x: 0, y: 0, rotation: 0, scale: 1 })
      if (native && top) {
        // Phones: the browser scrolls the cards. Code only fades the panel in as it arrives, flies the dot
        // and keeps the counter: the artists whose middle is between the title block and the counter.
        gsap.set(track, { clearProps: "transform" })
        const clock = { progress: 0 }
        const flight = dotFlight(geometry, [.73, .44, .28, .55], connector, source, period)
        context.add(() => flight.dispose)
        const render = () => reveal(clock.progress)
        let counting = 0
        const count = () => {
          counting = 0
          const upper = top.getBoundingClientRect().bottom, lower = identity.getBoundingClientRect().top
          let first = -1, last = -1, bottom = -Infinity
          cards.forEach((card, position) => {
            if (!card.isConnected) return
            const box = card.getBoundingClientRect(), middle = box.top + box.height * .5
            bottom = Math.max(bottom, box.bottom)
            if (middle > upper && middle < lower) { if (first < 0) first = position; last = position }
          })
          if (first < 0) first = last = 0
          const next = { start: first, end: cards.length ? last + 1 : 0, atStart: track.getBoundingClientRect().top >= upper - 1, atEnd: bottom <= lower + 1 }
          setRange(previous => previous.start === next.start && previous.end === next.end && previous.atStart === next.atStart && previous.atEnd === next.atEnd ? previous : next)
        }
        const scrolled = () => { if (!counting) counting = requestAnimationFrame(count) }
        window.addEventListener("scroll", scrolled, { passive: true })
        const animation = gsap.to(clock, { progress: 1, duration: 1, ease: "none", paused: true, onUpdate: render })
        const trigger = ScrollTrigger.create({ trigger: section, start: () => `top top+=${geometry.above}`, end: () => `+=${geometry.intro}`, scrub: artistScrub(), animation,
          onRefreshInit: measure, onRefresh: () => { flight.refresh(); render(); count() }, onUpdate: flight.update,
        })
        tone()
        // A screen of cards at a time, by the page's own scroll
        moveGallery.current = direction => {
          const upper = top.getBoundingClientRect().bottom, lower = identity.getBoundingClientRect().top
          window.scrollBy({ top: direction * Math.max(1, lower - upper) * .8, behavior: "smooth" })
        }
        // The search narrows the wall from its first card: bring that start back into view
        searchChanged.current = () => { schedule(); if (window.scrollY > geometry.top + 1) window.scrollTo({ top: geometry.top, behavior: "instant" }) }
        animation.progress(trigger.progress); render(); count()
        return () => {
          window.removeEventListener("scroll", scrolled); cancelAnimationFrame(counting)
          searchChanged.current = () => undefined
          gsap.set(cards, { clearProps: "transform" })
          track.style.removeProperty("min-height"); stage.style.removeProperty("top"); delete stage.dataset.holdAbove
          identity.style.removeProperty("--artist-reveal")
        }
      }
      const clock = { progress: 0 }
      gsap.set(track, { y: 0, x: 0 })
      const trackY = gsap.quickSetter(track, "y", "px")
      const flight = dotFlight(geometry, [.73, .44, .28, .55], connector, source, period)
      context.add(() => flight.dispose)
      const travelProgress = () => clamp((clock.progress * geometry.range - geometry.intro) / (geometry.fullTravel * ARTIST_SCROLL_RATIO || 1))
      const travelAt = () => travelProgress() * geometry.travel
      const goTo = (offset: number) => {
        const progress = geometry.travel ? clamp(offset / geometry.travel) : 0
        window.scrollTo({ top: geometry.top + progress * geometry.fullTravel * ARTIST_SCROLL_RATIO, behavior: "instant" })
      }
      const render = () => {
        const arrived = clamp(clock.progress * geometry.range / geometry.intro)
        reveal(arrived)
        // The portraits rise a little further than the panel as it arrives
        portraitY(60 * (1 - clamp((arrived - .12) / .85)))
        const progress = travelProgress(), travelled = progress * geometry.travel
        trackY(-travelled)
        const lag = geometry.lag * (1 - progress)
        lagged.forEach(set => set(lag))
        updateRange(travelled, progress)
      }
      const animation = gsap.to(clock, { progress: 1, duration: 1, ease: "none", paused: true, onUpdate: render })
      const trigger = ScrollTrigger.create({ trigger: section, start: () => `top top+=${geometry.above}`, end: () => `+=${geometry.range}`, scrub: artistScrub(), animation,
        onRefreshInit: measure, onRefresh: () => { flight.refresh(); render() }, onUpdate: flight.update,
      })
      tone()
      // Keyboard focus brings the artist's row into the window
      const focus = (event: FocusEvent) => {
        if (!(event.target instanceof HTMLElement) || !event.target.matches(":focus-visible")) return
        const card = event.target.closest<HTMLElement>("[data-artist-card]")
        const position = card ? cards.indexOf(card) : -1, travelled = travelAt()
        if (clock.progress * geometry.range < geometry.intro) { goTo(position >= 0 ? tops[position] - geometry.view * .25 : 0); return }
        if (position >= 0 && (tops[position] < travelled || tops[position] + heights[position] > travelled + geometry.view)) {
          goTo(tops[position] - geometry.view * .25)
        }
      }
      panel.addEventListener("focusin", focus)
      moveGallery.current = direction => goTo(travelAt() + direction * geometry.view * .8)
      animation.progress(trigger.progress); render()
      return () => panel.removeEventListener("focusin", focus)
    })
    const schedule = () => {
      if (!disposed) refreshSections(measure)
    }
    const observer = new ResizeObserver(schedule)
    observer.observe(stage); observer.observe(heading); observer.observe(track)
    void document.fonts.ready.then(schedule)
    return () => {
      disposed = true; cancelRefresh(measure); observer.disconnect(); media.revert(); probe.remove()
      section.style.removeProperty("height")
      moveGallery.current = () => undefined
      if (header) { delete header.dataset.artistTone; delete header.dataset.artistBridge }
    }
  }, { scope: sectionRef, dependencies: [artists], revertOnUpdate: true })

  // The counter changes while the cards scroll by; the cards themselves only change with the list
  const wall = useMemo(() => <>{shown.map(artist => <li key={artist.id} className={styles.artistCard} data-artist-card>
              <Portrait artist={artist} onOpen={openArtist} />
              <div className={styles.cardCaption}><span className={styles.cardNumber}>{String(artists.indexOf(artist) + 1).padStart(2, "0")}</span><h3>{artist.name}</h3><ArrowUpRight size={17} aria-hidden="true" /></div>
            </li>)}
            {/* The wall ends on a card that opens the whole roster */}
            {showMore && <li className={`${styles.artistCard} ${styles.moreCard}`} data-artist-card>
              <button className={styles.moreButton} onClick={openRoster} aria-haspopup="dialog" aria-label={`View all ${artists.length} artists`}>
                <span className={styles.moreMosaic} aria-hidden="true">{artists.slice(WALL_MOST, WALL_MOST + 9).map(artist => <img key={artist.id} src={artist.image} alt="" loading="lazy" decoding="async" />)}</span>
                <span className={styles.moreText}>
                  <span className={styles.moreKicker}>The roster</span>
                  <span className={styles.moreTitle}>View all<br />artists<i>.</i></span>
                  <span className={styles.moreCount}>{artists.length} artists<ArrowUpRight size={16} /></span>
                </span>
              </button>
              <div className={styles.cardCaption}><span className={styles.cardNumber}>A–Z</span><h3>All Artists</h3><ArrowUpRight size={17} aria-hidden="true" /></div>
            </li>}</>,
  // shown and searching follow from the artists and the query
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [artists, query])

  return <>
    <section id="artists" ref={sectionRef} className={styles.section} aria-labelledby="cd-artists-title" aria-describedby="cd-artists-instructions" aria-busy={loading}>
      <p className={styles.srOnly} id="cd-artists-instructions">Scroll down to move through the artists. Use the arrow buttons or search to reach an artist directly. Select a portrait for details.</p>
      <div className={styles.stage} ref={stageRef} data-artist-stage>
        <div className={styles.panel} ref={panelRef} data-artist-panel>
          <GalleryAtmosphere />
          {/* A box of its own only on phones, where it stays at the top while the cards scroll under it */}
          <div className={styles.top} data-artist-top>
          <div className={styles.heading} ref={titleRef} data-artist-heading><p className={styles.kicker}>The people behind the dots</p><h2 id="cd-artists-title">ARTISTS<span ref={titleDotRef} data-artist-handoff-dot aria-hidden="true">.</span></h2></div>
          <div className={styles.index} ref={indexRef}>
            <p className={styles.galleryInstruction}>Different minds. A shared frequency.<span>Choose a portrait to explore.</span></p>
            <label className={styles.search}><Search size={14} aria-hidden="true" /><span className={styles.srOnly}>Find an artist</span><input type="search" placeholder="Find an artist" value={query} onChange={event => setQuery(event.target.value)} /></label>
          </div>
          </div>
          <div className={styles.gallery} ref={portraitEntryRef}>
            <div className={styles.galleryViewport} ref={galleryViewportRef}><ul ref={trackRef} className={styles.roster} data-limited={!searching} aria-label="Label artists">{wall}</ul></div>
            {loading && <p className={styles.empty} role="status">Gathering the artists…</p>}
            {!loading && !failed && !filtered.length && <p className={styles.empty} role="status">No artists found. Try another name.</p>}
            {!loading && failed && <p className={styles.empty} role="status">The roster is taking a moment. <button onClick={() => setLoadKey(value => value + 1)}>Try again</button></p>}
          </div>
          <div className={styles.footer} ref={identityRef}>
            <p className={styles.collectionCount}>{artists.length} artists<span>One collection.</span></p>
            <div className={styles.railProgress} data-artist-rail aria-hidden="true"><span /></div>
            <div className={styles.pagination}><p role="status">{shown.length ? `${String(range.start + 1).padStart(2, "0")}—${String(Math.min(shown.length, range.end)).padStart(2, "0")} / ${String(searching ? filtered.length : artists.length).padStart(2, "0")}` : "00 / 00"}</p><div><button disabled={range.atStart} onClick={() => moveGallery.current(-1)} aria-label="Previous artists"><ArrowUp size={19} /></button><button disabled={range.atEnd || !filtered.length} onClick={() => moveGallery.current(1)} aria-label="More artists"><ArrowDown size={19} /></button></div></div>
          </div>
        </div>
      </div>
      <span ref={connectorRef} className={styles.connector} aria-hidden="true" />
    </section>
    <dialog ref={rosterRef} className={styles.rosterDialog} aria-labelledby="cd-roster-title" onClose={() => setRosterOpen(false)}>
      <div className={styles.rosterTop}>
      <header className={styles.rosterHeader}>
        <div><p className={styles.kicker}>Collecting Dots Records</p><h2 id="cd-roster-title">THE ROSTER<span aria-hidden="true">.</span></h2></div>
        <button onClick={() => rosterRef.current?.close()} aria-label="Close the roster"><X size={24} /></button>
      </header>
      <div className={styles.rosterTools}>
        <label className={styles.rosterSearch}><Search size={18} aria-hidden="true" /><span className={styles.srOnly}>Find an artist</span><input type="search" placeholder="Find an artist" value={rosterQuery} onChange={event => setRosterQuery(event.target.value)} /></label>
        <nav className={styles.letters} aria-label="Jump to a letter">{groups.map(([letter]) => <button key={letter} onClick={() => rosterRef.current?.querySelector(`[data-roster-letter="${letter}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" })}>{letter}</button>)}</nav>
        <span className={styles.rosterCount} role="status">{rosterCount} {rosterCount === 1 ? "artist" : "artists"} · A–Z</span>
      </div>
      </div>
      <div className={styles.rosterGroups}>{rosterOpen && groups.map(([letter, list]) => <div key={letter} className={styles.rosterGroup} data-roster-letter={letter} role="group" aria-label={letter}>
        <p className={styles.rosterLetter} aria-hidden="true">{letter}</p>
        <ul>{list.map(artist => <li key={artist.id}><button onClick={event => openArtist(artist, event.currentTarget)} aria-haspopup="dialog">
          <span className={styles.rosterAvatar} data-portrait-frame>{artist.image ? <img src={artist.image} alt="" loading="lazy" decoding="async" width={48} height={64} /> : <span>{artist.name.slice(0, 2)}</span>}</span>
          <span className={styles.rosterName}>{artist.name}</span>
          <ArrowUpRight size={16} aria-hidden="true" />
        </button></li>)}</ul>
      </div>)}</div>
      {!rosterCount && <p className={styles.rosterEmpty}>No artists found. Try another name.</p>}
    </dialog>
    {selection && <ArtistDetails selection={selection} onClose={() => setSelection(null)} />}
  </>
}
