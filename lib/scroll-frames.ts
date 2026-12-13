/**
 * A scroll-scrubbed film drawn from still frames onto a canvas: the approach of Apple's product pages.
 * Each scroll step draws an already decoded picture, so nothing waits on a video decoder's seek, and
 * the frames arrive in passes (every 16th, then every 8th, ... then all) so the film follows the
 * finger within the first few hundred kilobytes and only gets finer as the rest loads.
 * Same controls as createScrollVideo, so the hero can use either.
 */
export function createScrollFrames(
  canvas: HTMLCanvasElement,
  { count, url, onReady, onError, smoothing = () => 0, opening = 0, onOpening, cuts = [] }: {
    count: number
    /** Frames at the very start loaded in full right after the first pass: the first scroll lands there, usually
     *  before the later passes are in, and a coarse opening holds one picture and then jumps. */
    opening?: number
    /** Called once the first pass and the opening frames are in (or the load has run out). */
    onOpening?: () => void
    /** The address of frame i (0-based). */
    url: (index: number) => string
    onReady: (ready: boolean) => void; onError: () => void
    /** Seconds the picture takes to close most of the gap to the scroll position (0 = follow exactly). */
    smoothing?: () => number
    /** Progress points (0-1) where the film jumps past frames it leaves out: the smoothing never glides across one. */
    cuts?: readonly number[]
  },
) {
  const images: (HTMLImageElement | null)[] = new Array(count).fill(null)
  const context = canvas.getContext("2d", { alpha: false })
  let fraction = 0, shown = 0, lastTick = 0, frame = 0
  let drawn = -1, drawnWidth = 0, drawnHeight = 0
  let started = false, ready = false, disposed = false, generation = 0
  const pending = new Set<HTMLImageElement>()

  // Coarse passes first: after the first pass every part of the film has a nearby frame
  const order = (() => {
    const seen = new Set<number>(), list: number[] = []
    for (const stride of [16, 8, 4, 2, 1]) {
      for (let i = 0; i < count; i += stride) if (!seen.has(i)) { seen.add(i); list.push(i) }
      if (!seen.has(count - 1)) { seen.add(count - 1); list.push(count - 1) }
      if (stride === 16) for (let i = 0; i < Math.min(opening, count); i++) if (!seen.has(i)) { seen.add(i); list.push(i) }
    }
    return list
  })()
  const firstPass = Math.ceil(count / 16) + 1
  const openingDone = order.findIndex((index, position) => position >= firstPass && index >= opening) // first index past the opening
  let openingCalled = false
  const openingReached = () => { if (!openingCalled) { openingCalled = true; onOpening?.() } }

  const nearest = (target: number) => {
    for (let offset = 0; offset < count; offset++) {
      const before = images[target - offset], after = images[target + offset]
      if (before) return target - offset
      if (after) return target + offset
    }
    return -1
  }

  // Blending steps per frame: finer than any scroll step, coarse enough to skip redraws that would look the same
  const BLEND_STEPS = 24
  const paint = (image: HTMLImageElement, width: number, height: number, alpha: number) => {
    // object-fit: cover, centred, like the video it replaces
    const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight)
    const sw = width / scale, sh = height / scale
    context!.globalAlpha = alpha
    context!.drawImage(image, (image.naturalWidth - sw) / 2, (image.naturalHeight - sh) / 2, sw, sh, 0, 0, width, height)
  }
  /** Draws the film at a fractional frame position: between two loaded frames, the next one fades in over the
   *  first, so a slow scroll moves the picture on every screen frame instead of stepping a few times a second. */
  const draw = (position: number) => {
    if (!context) return
    const below = Math.floor(position), above = Math.min(count - 1, below + 1)
    let base = images[below] ? below : -1, blend = 0
    if (base >= 0 && above !== below && images[above]) blend = Math.round((position - below) * BLEND_STEPS) / BLEND_STEPS
    if (base < 0) base = nearest(Math.round(position))
    if (base < 0) return
    if (blend >= 1) { base = above; blend = 0 }
    const key = base + blend
    // Backing store at the shown size, up to twice the CSS pixels
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    const width = Math.max(1, Math.round(canvas.clientWidth * ratio)), height = Math.max(1, Math.round(canvas.clientHeight * ratio))
    if (key === drawn && width === drawnWidth && height === drawnHeight) return
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    context.imageSmoothingQuality = "high"
    paint(images[base]!, width, height, 1)
    if (blend > 0) paint(images[above]!, width, height, blend)
    context.globalAlpha = 1
    drawn = key; drawnWidth = width; drawnHeight = height
  }

  const tick = (now: number) => {
    frame = 0
    if (disposed || !ready) { lastTick = 0; return }
    const lag = smoothing(), elapsed = lastTick ? Math.min(100, now - lastTick) : 16
    lastTick = now
    // Frame-rate independent ease: the same feel on 60Hz and 120Hz screens
    const across = cuts.some(cut => (shown - cut) * (fraction - cut) < 0)
    shown = lag > 0 && !across ? shown + (fraction - shown) * (1 - Math.exp(-elapsed / (lag * 1000))) : fraction
    // Settles to within a blending step, so the last fade lands without a visible jump
    const settling = Math.abs(fraction - shown) * (count - 1) > 1 / BLEND_STEPS
    if (!settling) shown = fraction
    draw(shown * (count - 1))
    if (settling) frame = window.requestAnimationFrame(tick)
    else lastTick = 0
  }
  const schedule = () => { if (!frame && !disposed) frame = window.requestAnimationFrame(tick) }

  const load = () => {
    const run = ++generation
    let next = 0, loaded = 0, failedFirst = false
    const pump = () => {
      if (disposed || run !== generation || next >= order.length) return
      const index = order[next++]
      if (images[index]) { loaded++; pump(); return }
      const image = new Image()
      image.decoding = "async"
      pending.add(image)
      const done = (ok: boolean) => {
        pending.delete(image)
        if (disposed || run !== generation) return
        if (ok) images[index] = image
        else if (index === 0) failedFirst = true
        loaded++
        if (loaded >= (openingDone < 0 ? order.length : openingDone)) openingReached()
        // The film shows once its first pass is in: from then on every scroll position has a frame close by
        if (!ready && (loaded >= firstPass || next >= order.length)) {
          if (failedFirst && !images.some(Boolean)) { onReady(false); onError(); return }
          ready = true; shown = fraction; onReady(true); drawn = -1; schedule()
        } else if (ready && Math.abs(index - Math.round(shown * (count - 1))) <= 16) {
          // A frame closer to the one on screen just arrived
          drawn = -1; schedule()
        }
        pump()
      }
      // decode() resolves once the picture can be drawn without a stall
      image.src = url(index)
      image.decode().then(() => done(true), () => done(image.complete && image.naturalWidth > 0))
    }
    // A handful of requests at a time, so the first pass is not queued behind the rest
    for (let i = 0; i < 6; i++) pump()
  }
  const prepare = () => {
    if (started || disposed) return
    started = true
    load()
  }
  // Redraw when the canvas changes size (rotation, the address bar showing and hiding)
  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(() => { drawn = -1; schedule() }) : null
  observer?.observe(canvas)

  return {
    setProgress(value: number, shouldLoad: boolean) {
      fraction = Math.max(0, Math.min(1, value))
      if (shouldLoad) prepare()
      if (ready) schedule()
    },
    preload: prepare,
    reload() {
      onReady(false)
      ready = false; started = false
      pending.forEach(image => { image.src = "" }); pending.clear()
      prepare()
    },
    refreshSource() { drawn = -1; schedule() },
    dispose() {
      disposed = true
      window.cancelAnimationFrame(frame)
      observer?.disconnect()
      pending.forEach(image => { image.src = "" }); pending.clear()
    },
  }
}
