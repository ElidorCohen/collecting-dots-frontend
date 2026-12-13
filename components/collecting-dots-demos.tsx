"use client"

import { useEffect, useRef, useState } from "react"
import { useGSAP } from "@gsap/react"
import { gsap } from "gsap"
import { ScrollTrigger } from "gsap/ScrollTrigger"
import { sectionScrub } from "@/lib/scroll-feel"
import { ArrowUpRight } from "lucide-react"
import DemoSubmissionForm from "./demo-submission-form"
import { DEMO_ACCEPT } from "@/lib/demo-submission"
import { SLEEVE_DOT } from "@/lib/demo-sleeve"
import styles from "./collecting-dots-demos.module.css"

gsap.registerPlugin(useGSAP, ScrollTrigger)
const clamp = gsap.utils.clamp(0, 1)
const smooth = (value: number) => { const t = clamp(value); return t * t * (3 - 2 * t) }
const FINE_POINTER = "(hover: hover) and (pointer: fine)"
const carriesFiles = (event: React.DragEvent) => Array.from(event.dataTransfer.types).includes("Files")

export default function CollectingDotsDemos() {
  const sectionRef = useRef<HTMLElement>(null), stageRef = useRef<HTMLDivElement>(null), matteRef = useRef<HTMLDivElement>(null), roomRef = useRef<HTMLDivElement>(null)
  const sleeveRef = useRef<HTMLDivElement>(null), coverRef = useRef<HTMLSpanElement>(null), holeRef = useRef<HTMLSpanElement>(null), connectorRef = useRef<HTMLSpanElement>(null), footerRef = useRef<HTMLElement>(null)
  const enter = useRef<() => void>(() => undefined)
  const [open, setOpen] = useState(false), [incoming, setIncoming] = useState<File[]>([]), [dragging, setDragging] = useState(false)
  const pickerRef = useRef<HTMLInputElement>(null), dragDepth = useRef(0)
  const [loading, setLoading] = useState(true), [enabled, setEnabled] = useState(true)
  useEffect(() => {
    const controller = new AbortController()
    void fetch("/api/settings/demo-submission-enabled", { cache: "no-store", signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error("Could not load submission availability")
      const data = await response.json(); setEnabled(Boolean(data.enabled))
    })// If the check fails the uploads would fail too, so show the closed state rather than a form that cannot send
    .catch(() => { if (!controller.signal.aborted) setEnabled(false) }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [])

  useGSAP(() => {
    const section = sectionRef.current, stage = stageRef.current, matte = matteRef.current, room = roomRef.current
    const sleeve = sleeveRef.current, cover = coverRef.current, hole = holeRef.current, connector = connectorRef.current, footer = footerRef.current
    if (!section || !stage || !matte || !room || !sleeve || !cover || !hole || !connector || !footer) return
    const sleeveButton = sleeve.querySelector("button")
    if (!sleeveButton) return
    const header = document.querySelector<HTMLElement>("[data-story-header]")
    const source = document.querySelector<HTMLElement>("[data-merch-handoff-dot]")
    const lines = Array.from(stage.querySelectorAll<HTMLElement>("[data-demo-line]"))
    const geometry = { width: 1, height: 1, top: 0, intro: 1, range: 1, above: 1, sourceX: 0, sourceY: 0, sourceSize: 8, targetX: 0, targetY: 0 }
    let disposed = false, reduced = false, refreshFrame = 0
    const measure = () => {
      geometry.width = stage.clientWidth; geometry.height = stage.clientHeight
      // Demos arrives with the page itself: it follows Merch in the normal flow, and its entrance runs while the
      // browser scrolls it up over the Merch stage (the intro); then its stage pins. Nothing chases the finger.
      const merchStage = source?.closest<HTMLElement>("[data-merch-stage]")
      geometry.above = merchStage?.offsetHeight || geometry.height
      geometry.intro = geometry.above; geometry.range = geometry.intro + geometry.height * .12
      section.style.height = reduced ? "auto" : `${geometry.height + geometry.range - geometry.intro}px`
      geometry.top = section.getBoundingClientRect().top + window.scrollY
      const bounds = stage.getBoundingClientRect(), frame = sleeve.getBoundingClientRect()
      geometry.targetX = frame.left - bounds.left + frame.width * SLEEVE_DOT.x; geometry.targetY = frame.top - bounds.top + frame.width * SLEEVE_DOT.y - SLEEVE_DOT.lift
      // The flying dot lives on the section, which rides directly below the Merch stage while it arrives, so its
      // start is the tag's hole one Merch stage height up: both move with the page and the dot never leaves it.
      const origin = source?.getBoundingClientRect(), merch = merchStage?.getBoundingClientRect()
      geometry.sourceX = origin && merch ? origin.left - merch.left + origin.width / 2 : geometry.width * .5
      geometry.sourceY = (origin && merch ? origin.top - merch.top + origin.height / 2 : geometry.height * .2) - geometry.above
      geometry.sourceSize = origin?.width || 8
    }
    const media = gsap.matchMedia()
    media.add({ reduced: "(prefers-reduced-motion: reduce)", standard: "(prefers-reduced-motion: no-preference)" }, context => {
      reduced = Boolean(context.conditions?.reduced); measure()
      let focus: ((event: FocusEvent) => void) | undefined
      if (reduced) {
        gsap.set([matte, room, ...lines, sleeveButton, cover, hole, footer], { clearProps: "transform,opacity" })
        gsap.set(connector, { opacity: 0 }); stage.dataset.demoReady = "true"; enter.current = () => undefined
        if (source) delete source.dataset.demoDeparted
        if (header) delete header.dataset.demoBridge
      } else {
        const clock = { progress: 0 }
        gsap.set(matte, { y: 0 })
        const roomX = gsap.quickSetter(room, "x", "px")
        const text = lines.map(line => ({ x: gsap.quickSetter(line, "x", "px"), opacity: gsap.quickSetter(line, "opacity") }))
        const coverY = gsap.quickSetter(sleeveButton, "y", "px"), coverRotation = gsap.quickSetter(cover, "rotation", "deg"), coverOpacity = gsap.quickSetter(cover, "opacity"), footerOpacity = gsap.quickSetter(footer, "opacity")
        const dotX = gsap.quickSetter(connector, "x", "px"), dotY = gsap.quickSetter(connector, "y", "px"), dotScaleX = gsap.quickSetter(connector, "scaleX"), dotScaleY = gsap.quickSetter(connector, "scaleY"), dotOpacity = gsap.quickSetter(connector, "opacity"), holeOpacity = gsap.quickSetter(hole, "opacity")
        const render = () => {
          const intro = clamp(clock.progress * geometry.range / geometry.intro)
          roomX(geometry.width * .48 * (1 - smooth((intro - .12) / .54)))
          text.forEach((set, index) => { const t = clamp((intro - .3 - index * .06) / .3); set.x(-55 * (1 - smooth(t))); set.opacity(t) })
          const arrival = smooth((intro - .28) / .62)
          coverY(geometry.height * .32 * (1 - arrival)); coverRotation(-16 * (1 - arrival)); coverOpacity(clamp((intro - .28) / .3))
          // The sleeve answers clicks and dropped files once clearly visible, not only after the entrance.
          const live = String(clamp((intro - .28) / .3) >= .5)
          if (sleeve.dataset.live !== live) sleeve.dataset.live = live
          footerOpacity(clamp((intro - .7) / .3))
          // The dot follows the scroll itself, not the smoothed clock: it leaves the tag exactly when the Merch stage
          // lets go and starts moving with Demos, read from where Demos is now (Safari's bars change the window
          // height without a refresh). It rides on the tag for the first stretch, then flies.
          const handoff = clamp((geometry.above - (geometry.top - window.scrollY)) / geometry.intro)
          const t = clamp((handoff - .14) / .82), inverse = 1 - t
          dotX(inverse ** 3 * geometry.sourceX + 3 * inverse ** 2 * t * geometry.width * .7 + 3 * inverse * t ** 2 * geometry.width * .92 + t ** 3 * geometry.targetX)
          dotY(inverse ** 3 * geometry.sourceY + 3 * inverse ** 2 * t * (geometry.sourceY + geometry.height * .2) + 3 * inverse * t ** 2 * geometry.height * .22 + t ** 3 * geometry.targetY)
          const scale = (geometry.sourceSize + (16 - geometry.sourceSize) * t) / 10
          // The record's hole takes over only once the sleeve has settled under it
          const seated = t >= 1 && arrival >= .999
          dotScaleX(scale); dotScaleY(scale)
          dotOpacity(handoff > 0 && !seated ? 1 : 0); holeOpacity(seated ? 1 : 0)
          if (source) source.dataset.demoDeparted = String(handoff > 0)
          // Clickable as soon as the orange matte covers the screen (intro .64), not only once the entrance ends;
          // before that the section underneath still shows and keeps its clicks
          stage.dataset.demoReady = String(intro >= .64); stage.dataset.demoProgress = String(clock.progress)
          if (header) header.dataset.demoBridge = String(intro > 0 && intro < .65)
        }
        const animation = gsap.to(clock, { progress: 1, duration: 1, paused: true, ease: "none", onUpdate: render })
        const trigger = ScrollTrigger.create({ trigger: section, start: () => `top top+=${geometry.above}`, end: () => `+=${geometry.range}`, animation, scrub: sectionScrub(), onRefreshInit: measure, onRefresh: render, onToggle: render, onUpdate: render })
        enter.current = () => window.scrollTo({ top: geometry.top, behavior: "instant" })
        focus = event => { if (event.target instanceof HTMLElement && event.target.matches(":focus-visible") && clock.progress * geometry.range < geometry.intro) enter.current() }
        stage.addEventListener("focusin", focus); animation.progress(trigger.progress); render()
      }
      ScrollTrigger.create({ trigger: section, start: () => reduced ? geometry.top : geometry.top - geometry.intro * .4, end: "bottom top+=40", onToggle: self => { if (header) header.dataset.demoTone = self.isActive ? "split" : "" }, onRefresh: self => { if (header) header.dataset.demoTone = self.isActive ? "split" : "" } })
      return () => { if (focus) stage.removeEventListener("focusin", focus) }
    })
    const schedule = () => { if (disposed || refreshFrame) return; refreshFrame = requestAnimationFrame(() => { refreshFrame = 0; if (!disposed) { measure(); ScrollTrigger.refresh() } }) }
    const observer = new ResizeObserver(schedule); observer.observe(stage); observer.observe(sleeve)
    void document.fonts.ready.then(schedule)
    return () => { disposed = true; cancelAnimationFrame(refreshFrame); observer.disconnect(); media.revert(); section.style.removeProperty("height"); enter.current = () => undefined; if (source) delete source.dataset.demoDeparted; if (header) { delete header.dataset.demoTone; delete header.dataset.demoBridge } }
  }, { scope: sectionRef })

  useEffect(() => {
    if (window.location.hash !== "#demo-submission") return
    let cancelled = false, completed = false, fontsReady = false, first = 0, second = 0
    const upstream = ["releases", "artists", "events"].map(id => document.getElementById(id)).filter((node): node is HTMLElement => Boolean(node))
    const cancel = () => { cancelled = true; observer.disconnect(); cancelAnimationFrame(first); cancelAnimationFrame(second) }
    const settle = () => {
      if (cancelled || completed || !fontsReady || upstream.some(node => node.getAttribute("aria-busy") === "true")) return
      cancelAnimationFrame(first); cancelAnimationFrame(second)
      first = requestAnimationFrame(() => { second = requestAnimationFrame(() => {
        const section = sectionRef.current
        if (cancelled || completed || !section || window.location.hash !== "#demo-submission") return
        completed = true; observer.disconnect(); ScrollTrigger.refresh()
        window.scrollTo({ top: window.scrollY + section.getBoundingClientRect().top - (parseFloat(getComputedStyle(section).scrollMarginTop) || 0), behavior: "instant" })
      }) })
    }
    const observer = new MutationObserver(settle); upstream.forEach(node => observer.observe(node, { attributes: true, attributeFilter: ["aria-busy"] }))
    const inputs = ["wheel", "touchstart", "pointerdown", "keydown"] as const
    inputs.forEach(type => window.addEventListener(type, cancel, { once: true, passive: true })); void document.fonts.ready.then(() => { fontsReady = true; settle() })
    return () => { cancel(); inputs.forEach(type => window.removeEventListener(type, cancel)) }
  }, [])

  // Choosing or dropping tracks opens the form with them already in it; while closed or loading the form explains why
  function chooseTracks() {
    if (loading || !enabled) { setOpen(true); return }
    pickerRef.current?.click()
  }
  function receive(files: File[]) {
    if (!files.length) return
    setIncoming(files); setOpen(true)
  }
  // With a mouse, the whole arrived section is the button; on touch a stray tap while scrolling must not open the picker
  function stageClick(event: React.MouseEvent<HTMLDivElement>) {
    if (event.currentTarget.dataset.demoReady !== "true" || !window.matchMedia(FINE_POINTER).matches) return
    if ((event.target as HTMLElement).closest("a, button, input")) return
    chooseTracks()
  }
  const dragHandlers = {
    onDragEnter: (event: React.DragEvent) => { if (!carriesFiles(event)) return; event.preventDefault(); dragDepth.current++; setDragging(true) },
    onDragOver: (event: React.DragEvent) => { if (!carriesFiles(event)) return; event.preventDefault(); event.dataTransfer.dropEffect = "copy" },
    onDragLeave: (event: React.DragEvent) => { if (!carriesFiles(event)) return; dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setDragging(false) },
    onDrop: (event: React.DragEvent) => {
      if (!carriesFiles(event)) return
      event.preventDefault(); dragDepth.current = 0; setDragging(false)
      // While the check is still running the tracks are kept; the form shows them once the inbox turns out open
      if (!loading && !enabled) { setOpen(true); return }
      receive(Array.from(event.dataTransfer.files))
    },
  }

  return <>
    <section id="demo-submission" className={styles.section} ref={sectionRef} aria-labelledby="cd-demo-title">
      <div className={styles.stage} ref={stageRef} data-demo-stage onClick={stageClick} {...dragHandlers}>
        <div className={styles.matte} ref={matteRef} aria-hidden="true" /><div className={styles.room} ref={roomRef} aria-hidden="true"><span>Every record<br />starts somewhere.</span></div>
        <div className={styles.heading}><p className={styles.micro} data-demo-line>The next dot could be yours / Demos</p><h2 id="cd-demo-title"><span data-demo-line>DROP IT</span><span data-demo-line>LIKE IT’S</span><span data-demo-line>DOT</span></h2><p className={styles.introduction} data-demo-line>A new sound. A different perspective.<br /> Send us something only you could make.</p></div>
        <div className={styles.sleeve} ref={sleeveRef} data-demo-sleeve data-dragging={dragging}>
          <button className={styles.sleeveButton} aria-label={enabled ? "Choose your demo tracks" : "Demo submissions are closed — find out more"} onClick={chooseTracks}>
            <span className={styles.cover} ref={coverRef}><span className={styles.coverShadow} aria-hidden="true"><i /></span><span className={styles.coverFace} /><span className={styles.recordHole} ref={holeRef} data-demo-handoff-dot aria-hidden="true" /></span>
            <span className={styles.sleeveCaption} data-demo-line><span>{loading ? "Opening the inbox…" : enabled ? <><span className={styles.fineOnly}>Click anywhere or drop your tracks</span><span className={styles.touchOnly}>Choose your tracks</span></> : "Submissions are closed"}<small>{enabled || loading ? "MP3 / WAV · Up to 10 tracks · 150 MB each" : "Back for more soon"}</small></span><ArrowUpRight size={23} /></span>
          </button>
        </div>
        <footer className={styles.footer} ref={footerRef}><p>Independent minds.<br /><span>A shared frequency.</span></p><span className={styles.dotSignature} aria-hidden="true">{[0, 1, 2, 3, 4, 5, 6].map(dot => <i key={dot} />)}<span>→</span></span><p>From your studio<br /><span>to our collection.</span></p></footer>
        {dragging && <div className={styles.dropOverlay} aria-hidden="true"><div>{enabled ? <><strong>Drop your tracks</strong><span>MP3 / WAV · Up to 10 tracks · 150 MB each</span></> : <><strong>Submissions are closed</strong><span>Back for more soon</span></>}</div></div>}
        <input ref={pickerRef} type="file" accept={DEMO_ACCEPT} multiple hidden aria-label="Choose demo audio files" onChange={event => { receive(Array.from(event.target.files || [])); event.target.value = "" }} />
      </div>
      {/* Outside the clipped stage: while Demos arrives the dot starts on the Merch tag, above the stage's top edge */}
      <span ref={connectorRef} className={styles.connector} data-demo-connector aria-hidden="true" />
    </section>
    <DemoSubmissionForm open={open} onClose={() => setOpen(false)} incoming={incoming} loading={loading} enabled={enabled} />
  </>
}
