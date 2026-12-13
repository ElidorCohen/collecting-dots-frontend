"use client"

import { useEffect, useRef, useState } from "react"
import { useGSAP } from "@gsap/react"
import { gsap } from "gsap"
import { ScrollTrigger } from "gsap/ScrollTrigger"
import { sectionScrub } from "@/lib/scroll-feel"
import { ArrowLeft, ArrowRight, ArrowUpRight } from "lucide-react"
import { BUNDLED_MERCH, fetchMerch, type MerchImage, type MerchProduct } from "@/lib/merchandise"
import styles from "./collecting-dots-merchandise.module.css"

gsap.registerPlugin(useGSAP, ScrollTrigger)
const clamp = gsap.utils.clamp(0, 1)
const smooth = (value: number) => { const t = clamp(value); return t * t * (3 - 2 * t) }
const numberLabel = (n: number) => String(n).padStart(2, "0")
const PHOTO_SIZES = "(max-width: 699px) 92vw, min(75vw, 65vh)"
// Shopify image links accept a width; anything else is used as it is
function sized(src: string, width: number) {
  try { const url = new URL(src); if (url.hostname !== "cdn.shopify.com" && !url.pathname.includes("/cdn/shop/")) return src; url.searchParams.set("width", String(width)); return url.href } catch { return src }
}
function imageSet(image: MerchImage) { return [360, 720, 1080, image.width].filter((width, index, all) => width <= image.width && all.indexOf(width) === index).map(width => `${sized(image.src, width)} ${width}w`).join(", ") }

export default function CollectingDotsMerchandise() {
  const sectionRef = useRef<HTMLElement>(null), stageRef = useRef<HTMLDivElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null), contentRef = useRef<HTMLDivElement>(null)
  const holeRef = useRef<HTMLSpanElement>(null), connectorRef = useRef<HTMLSpanElement>(null)
  const enter = useRef<() => void>(() => undefined)
  const [products, setProducts] = useState<MerchProduct[]>(BUNDLED_MERCH)
  const [selected, setSelected] = useState(0), [view, setView] = useState(0)
  // The dashboard's list replaces the bundled pieces; it keeps their order and look
  useEffect(() => {
    const controller = new AbortController()
    fetchMerch(controller.signal).then(list => {
      if (JSON.stringify(list) === JSON.stringify(BUNDLED_MERCH)) return
      setProducts(list); setSelected(0); setView(0)
    }).catch(() => { /* The bundled pieces stay. */ })
    return () => controller.abort()
  }, [])
  const product = products[selected]
  const image = product.images[view]
  const multiple = products.length > 1
  // Which way the last change went: the new photo slides in from that side
  const [direction, setDirection] = useState(0)
  function browse(step: number) {
    setDirection(step)
    setSelected(index => (index + step + products.length) % products.length)
    setView(0)
  }
  // A sideways swipe on the photo browses; a mostly vertical one is left to the page scroll
  const swipe = useRef<{ x: number; y: number; id: number } | null>(null)
  function swipeStart(event: React.PointerEvent) {
    if (event.pointerType === "mouse" || !multiple) return
    swipe.current = { x: event.clientX, y: event.clientY, id: event.pointerId }
  }
  function swipeEnd(event: React.PointerEvent) {
    const start = swipe.current; swipe.current = null
    if (!start || start.id !== event.pointerId) return
    const dx = event.clientX - start.x, dy = event.clientY - start.y
    if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.4) { swiped.current = true; browse(dx < 0 ? 1 : -1) }
  }
  // A tap on the photo shows the piece's next angle (the click after a swipe is ignored)
  const swiped = useRef(false)
  function choose(index: number) {
    if (index === selected) return
    setDirection(index > selected ? 1 : -1); setSelected(index); setView(0)
  }
  function showAngle(index: number) {
    if (index === view) return
    setDirection(index > view ? 1 : -1); setView(index)
  }
  function tapPhoto(event: React.MouseEvent) {
    if (swiped.current) { swiped.current = false; return }
    if ((event.target as HTMLElement).closest("button") || product.images.length < 2) return
    showAngle((view + 1) % product.images.length)
  }

  // Once the section is close, the photos a tap away (both neighbours and this piece's other angles) load ahead,
  // so browsing never shows an empty frame on a phone connection
  const [near, setNear] = useState(false)
  useEffect(() => {
    const section = sectionRef.current
    if (!section || near) return
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) setNear(true) }, { rootMargin: "150% 0px" })
    observer.observe(section)
    return () => observer.disconnect()
  }, [near])
  useEffect(() => {
    if (!near) return
    const count = products.length
    const ahead = [products[(selected + 1) % count].images[0], products[(selected - 1 + count) % count].images[0], ...products[selected].images]
    ahead.filter(Boolean).forEach(photo => {
      const loader = new Image()
      loader.decoding = "async"; loader.sizes = PHOTO_SIZES; loader.srcset = imageSet(photo); loader.src = photo.src
    })
  }, [near, selected, products])

  useGSAP(() => {
    const section = sectionRef.current, stage = stageRef.current, content = contentRef.current
    const title = titleRef.current, hole = holeRef.current, connector = connectorRef.current
    if (!section || !stage || !content || !title || !hole || !connector) return
    const header = document.querySelector<HTMLElement>("[data-story-header]")
    const source = document.querySelector<HTMLElement>("[data-archive-handoff-dot]")
    const geometry = { width: 1, height: 1, top: 0, intro: 1, range: 1, above: 1, sourceX: 0, sourceY: 0, sourceSize: 6, targetX: 0, targetY: 0, targetSize: 8 }
    let disposed = false, reduced = false, refreshFrame = 0
    const measure = () => {
      geometry.width = stage.clientWidth; geometry.height = stage.clientHeight
      // Merch arrives with the page itself: it follows Archive in the normal flow, and its entrance runs while the
      // browser scrolls it up over the Archive stage (the intro); then its stage pins. Nothing chases the finger.
      const archiveStage = source?.closest<HTMLElement>("[data-archive-stage]")
      geometry.above = archiveStage?.offsetHeight || geometry.height
      geometry.intro = geometry.above; geometry.range = geometry.intro + geometry.height * .12
      section.style.height = reduced ? "auto" : `${geometry.height + geometry.range - geometry.intro}px`
      geometry.top = section.getBoundingClientRect().top + window.scrollY
      const bounds = stage.getBoundingClientRect(), target = hole.getBoundingClientRect()
      geometry.targetX = target.left - bounds.left + target.width / 2; geometry.targetY = target.top - bounds.top + target.height / 2; geometry.targetSize = target.width
      // The flying dot lives on the section, directly below the Archive stage while Merch arrives: its start is the
      // archive's light one Archive stage height up, so both move with the page and the dot never leaves it.
      const origin = source?.getBoundingClientRect(), archive = archiveStage?.getBoundingClientRect()
      geometry.sourceX = origin && archive ? origin.left - archive.left + origin.width / 2 : geometry.width * .04
      geometry.sourceY = (origin && archive ? origin.top - archive.top + origin.height / 2 : geometry.height * .28) - geometry.above
      geometry.sourceSize = origin?.width || 6
    }
    const media = gsap.matchMedia()
    media.add({ reduced: "(prefers-reduced-motion: reduce)", standard: "(prefers-reduced-motion: no-preference)" }, context => {
      reduced = Boolean(context.conditions?.reduced); measure()
      let focus: ((event: FocusEvent) => void) | undefined
      if (reduced) {
        gsap.set([content, title, hole], { clearProps: "opacity" })
        if (header) delete header.dataset.merchBridge
        if (source) delete source.dataset.merchDeparted
        gsap.set(connector, { opacity: 0 }); stage.dataset.merchReady = "true"; enter.current = () => undefined
      } else {
        const clock = { progress: 0 }
        const titleOpacity = gsap.quickSetter(title, "opacity")
        const contentOpacity = gsap.quickSetter(content, "opacity")
        const dotX = gsap.quickSetter(connector, "x", "px"), dotY = gsap.quickSetter(connector, "y", "px"), dotOpacity = gsap.quickSetter(connector, "opacity")
        const dotScaleX = gsap.quickSetter(connector, "scaleX"), dotScaleY = gsap.quickSetter(connector, "scaleY"), holeOpacity = gsap.quickSetter(hole, "opacity")
        const render = () => {
          const intro = clamp(clock.progress * geometry.range / geometry.intro)
          titleOpacity(smooth((intro - .15) / .35))
          contentOpacity(smooth((intro - .22) / .5))
          // The dot follows the scroll itself, not the smoothed clock: it leaves the light exactly when the Archive
          // stage lets go and starts moving with Merch, read from where Merch is now (Safari's bars change the
          // window height without a refresh). It rides on the light for the first stretch, then flies.
          const handoff = clamp((geometry.above - (geometry.top - window.scrollY)) / geometry.intro)
          const t = clamp((handoff - .14) / .8), inverse = 1 - t
          dotX(inverse ** 3 * geometry.sourceX + 3 * inverse ** 2 * t * geometry.width * .22 + 3 * inverse * t ** 2 * geometry.width * .48 + t ** 3 * geometry.targetX)
          dotY(inverse ** 3 * geometry.sourceY + 3 * inverse ** 2 * t * (geometry.sourceY + geometry.height * .3) + 3 * inverse * t ** 2 * geometry.height * .08 + t ** 3 * geometry.targetY)
          const scale = (geometry.sourceSize + (geometry.targetSize - geometry.sourceSize) * t) / 10
          dotScaleX(scale); dotScaleY(scale); dotOpacity(handoff > 0 && t < 1 ? 1 : 0); holeOpacity(t >= 1 ? 1 : 0)
          if (source) source.dataset.merchDeparted = String(handoff > 0)
          stage.dataset.merchReady = String(intro >= .47); stage.dataset.merchProgress = String(clock.progress)
          if (header) header.dataset.merchBridge = String(intro > 0 && intro < .97)
        }
        const animation = gsap.to(clock, { progress: 1, duration: 1, paused: true, ease: "none", onUpdate: render })
        const trigger = ScrollTrigger.create({ trigger: section, start: () => `top top+=${geometry.above}`, end: () => `+=${geometry.range}`, animation, scrub: sectionScrub(), onRefreshInit: measure, onRefresh: render, onToggle: render, onUpdate: render })
        enter.current = () => window.scrollTo({ top: geometry.top, behavior: "instant" })
        focus = event => { if (event.target instanceof HTMLElement && event.target.matches(":focus-visible") && clock.progress * geometry.range < geometry.intro) enter.current() }
        stage.addEventListener("focusin", focus)
        animation.progress(trigger.progress); render()
      }
      ScrollTrigger.create({ trigger: section, start: () => reduced ? "top top+=40" : geometry.top - geometry.intro * .5, end: "bottom top+=40",
        onToggle: self => { if (header) header.dataset.merchTone = self.isActive ? "light" : "" },
        onRefresh: self => { if (header) header.dataset.merchTone = self.isActive ? "light" : "" },
      })
      return () => { if (focus) stage.removeEventListener("focusin", focus) }
    })
    const schedule = () => { if (disposed || refreshFrame) return; refreshFrame = requestAnimationFrame(() => { refreshFrame = 0; if (!disposed) { measure(); ScrollTrigger.refresh() } }) }
    const observer = new ResizeObserver(schedule); observer.observe(stage); observer.observe(title)
    void document.fonts.ready.then(schedule)
    return () => {
      disposed = true; cancelAnimationFrame(refreshFrame); observer.disconnect(); media.revert(); section.style.removeProperty("height"); enter.current = () => undefined
      if (source) delete source.dataset.merchDeparted
      if (header) { delete header.dataset.merchTone; delete header.dataset.merchBridge }
    }
  }, { scope: sectionRef })

  useEffect(() => {
    if (window.location.hash !== "#merchandise") return
    let cancelled = false, completed = false, fontsReady = false, first = 0, second = 0
    const upstream = ["releases", "artists", "events"].map(id => document.getElementById(id)).filter((node): node is HTMLElement => Boolean(node))
    const cancel = () => { cancelled = true; observer.disconnect(); cancelAnimationFrame(first); cancelAnimationFrame(second) }
    const settle = () => {
      if (cancelled || completed || !fontsReady || upstream.some(node => node.getAttribute("aria-busy") === "true")) return
      cancelAnimationFrame(first); cancelAnimationFrame(second)
      first = requestAnimationFrame(() => { second = requestAnimationFrame(() => {
        const section = sectionRef.current
        if (cancelled || completed || !section || window.location.hash !== "#merchandise") return
        completed = true; observer.disconnect(); ScrollTrigger.refresh()
        window.scrollTo({ top: window.scrollY + section.getBoundingClientRect().top - (parseFloat(getComputedStyle(section).scrollMarginTop) || 0), behavior: "instant" })
      }) })
    }
    const observer = new MutationObserver(settle)
    upstream.forEach(node => observer.observe(node, { attributes: true, attributeFilter: ["aria-busy"] }))
    const inputs = ["wheel", "touchstart", "pointerdown", "keydown"] as const
    inputs.forEach(type => window.addEventListener(type, cancel, { once: true, passive: true }))
    void document.fonts.ready.then(() => { fontsReady = true; settle() })
    return () => { cancel(); inputs.forEach(type => window.removeEventListener(type, cancel)) }
  }, [])

  return <section id="merchandise" className={styles.section} ref={sectionRef} aria-labelledby="cd-merch-title">
    <div className={styles.stage} ref={stageRef} data-merch-stage>
      <h2 id="cd-merch-title" className={styles.title} ref={titleRef}>
        Merch<span className={styles.dot} ref={holeRef} data-merch-handoff-dot aria-hidden="true" />
        {multiple && <span className={styles.count}>{numberLabel(selected + 1)} / {numberLabel(products.length)}</span>}
      </h2>
      <div className={styles.content} ref={contentRef}>
        <div className={styles.photo} style={{ aspectRatio: `${image.width} / ${image.height}` }}
          data-angles={product.images.length > 1 || undefined} onClick={tapPhoto}
          onPointerDown={event => { swiped.current = false; swipeStart(event) }} onPointerUp={swipeEnd} onPointerCancel={() => { swipe.current = null }}>
          <img key={`${product.id}-${view}`} data-from={direction > 0 ? "right" : direction < 0 ? "left" : undefined} src={image.src} srcSet={imageSet(image)}
            sizes={PHOTO_SIZES}
            width={image.width} height={image.height} alt={`${product.shortName} — ${image.label}`}
            loading="lazy" decoding="async" draggable={false} />
          {/* One dot per piece: the same steps a swipe or the arrows take */}
          {multiple && (
            <div className={styles.angles} aria-label="Choose a piece">
              {products.map((item, index) => <button key={item.id} aria-label={`${item.shortName} (${index + 1} of ${products.length})`}
                aria-pressed={selected === index} onClick={event => { event.stopPropagation(); choose(index) }} />)}
            </div>
          )}
        </div>
        <div className={styles.details} aria-live="polite" aria-atomic="true">
          <p>{product.brandName}</p>
          <h3>{product.shortName}</h3>
        </div>
        {multiple && <button className={styles.previous} aria-label="Previous product" onClick={() => browse(-1)}><ArrowLeft /></button>}
        <a className={styles.shop} href={product.url} target="_blank" rel="noopener noreferrer">
          {product.url.includes("/collections/") ? "Shop collection" : "View price"}<ArrowUpRight size={18} />
        </a>
        {multiple && <button className={styles.next} aria-label="Next product" onClick={() => browse(1)}><ArrowRight /></button>}
      </div>
    </div>
    {/* Outside the clipped stage: while Merch arrives the dot starts on the Archive light, above the stage's top edge */}
    <span className={styles.connector} ref={connectorRef} aria-hidden="true" data-merch-connector />
  </section>
}
