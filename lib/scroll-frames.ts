import { canDecodeFrames, decodeFrame, loadFrame } from "./frame-decoder"

// Decoded frames kept around the one on screen, in the direction of the scroll and behind it. Each is a full
// picture in memory (about 4MB), so the rest stay as downloaded files until the scroll comes near them.
const AHEAD = 14, BEHIND = 6
// Every 16th frame is also kept small, so a fast flick always has a picture close to where it is
const COARSE = 16
// Decodes under way at once: enough to keep both workers busy, few enough that a change of direction is answered soon
const DECODES = 4
// A film resting at its very start or end for this long keeps only its nearest frames in memory
const REST = 3000, RESTING = 3

type Picture = ImageBitmap | HTMLImageElement
const widthOf = (picture: Picture) => "naturalWidth" in picture ? picture.naturalWidth : picture.width
const heightOf = (picture: Picture) => "naturalHeight" in picture ? picture.naturalHeight : picture.height

/**
 * A scroll-scrubbed film drawn from still frames onto a canvas: the approach of Apple's product pages.
 * Each scroll step draws a picture a worker has already decoded (lib/frame-decoder), so nothing waits on a
 * video decoder's seek or on a picture being unpacked in the middle of a scroll, and
 * the frames arrive in passes (every 16th, then every 8th, ... then all) so the film follows the
 * finger within the first few hundred kilobytes and only gets finer as the rest loads.
 * Same controls as createScrollVideo, so the hero can use either.
 */
export function createScrollFrames(
  canvas: HTMLCanvasElement,
  { count, url, onReady, onError, smoothing = () => 0, opening = 0, onOpening, cuts = [], size, skips = [] }: {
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
    /** The size of the frames themselves, in pixels. */
    size: { width: number; height: number }
    /** Frame ranges [first, last] the film never shows: they are not downloaded, and the frames after one are
     *  made ready while the ones before it play. */
    skips?: readonly (readonly [number, number])[]
  },
) {
  // With the decoder: the frames near the screen, the small copies, and which files have arrived.
  // Without it every frame is an <img> in `near`, kept for good.
  const near = new Map<number, Picture>(), coarse = new Map<number, Picture>()
  const files: boolean[] = new Array(count).fill(false)
  const decoding = new Set<number>()
  let decoder = false, direction = 1, version = 0, restTimer = 0, resting = false
  const context = canvas.getContext("2d", { alpha: false })
  let fraction = 0, shown = 0, lastTick = 0, frame = 0
  let drawn = -1, drawnWidth = 0, drawnHeight = 0
  let started = false, ready = false, disposed = false, generation = 0
  const pending = new Set<HTMLImageElement>()
  const release = (picture?: Picture) => { if (picture && "close" in picture) picture.close() }
  const releaseAll = () => { near.forEach(release); coarse.forEach(release); near.clear(); coarse.clear() }

  let firstPass = 0
  // The frames in the order they play, and where each stands in it
  const played = Array.from({ length: count }, (_, index) => index).filter(index => !skips.some(([first, last]) => index >= first && index <= last))
  const place = new Map(played.map((index, position) => [index, position]))
  const placeOf = (index: number) => {
    const exact = place.get(index)
    if (exact !== undefined) return exact
    const after = played.findIndex(frame => frame > index)
    return after < 0 ? played.length - 1 : after
  }

  // Coarse passes first: after the first pass every part of the film has a nearby frame
  const order = (() => {
    const seen = new Set<number>(), list: number[] = []
    const add = (index: number) => { if (place.has(index) && !seen.has(index)) { seen.add(index); list.push(index) } }
    for (const stride of [COARSE, 8, 4, 2, 1]) {
      for (let i = 0; i < count; i += stride) add(i)
      add(count - 1)
      if (stride === COARSE) { firstPass = list.length; for (let i = 0; i < Math.min(opening, count); i++) add(i) }
    }
    return list
  })()
  const openingDone = order.findIndex((index, position) => position >= firstPass && index >= opening) // first index past the opening
  let openingCalled = false
  const openingReached = () => { if (!openingCalled) { openingCalled = true; onOpening?.() } }

  /** The loaded picture closest to a frame: a sharp one when it is about as close as the small copies. */
  const nearest = (target: number) => {
    let sharp = -1, small = -1
    near.forEach((_, index) => { if (sharp < 0 || Math.abs(index - target) < Math.abs(sharp - target)) sharp = index })
    coarse.forEach((_, index) => { if (small < 0 || Math.abs(index - target) < Math.abs(small - target)) small = index })
    if (sharp >= 0 && (small < 0 || Math.abs(sharp - target) <= Math.abs(small - target) + 2)) return { index: sharp, picture: near.get(sharp)! }
    return small >= 0 ? { index: small + .5, picture: coarse.get(small)! } : null
  }

  // Keeps the frames around the scroll position decoded: the next ones in its direction first
  const feed = () => {
    if (!decoder || disposed) return
    const centre = placeOf(Math.round(shown * (count - 1))), goal = placeOf(Math.round(fraction * (count - 1)))
    const from = Math.min(centre, goal), to = Math.max(centre, goal)
    const low = from - (resting ? RESTING : direction > 0 ? BEHIND : AHEAD), high = to + (resting ? RESTING : direction > 0 ? AHEAD : BEHIND)
    // A little slack, so a small move back and forth never throws away what it needs next
    const slack = resting ? RESTING : AHEAD + 4
    near.forEach((picture, index) => {
      const position = place.get(index)!
      if (position < from - slack || position > to + slack) { release(picture); near.delete(index) }
    })
    while (decoding.size < DECODES) {
      let best = -1, bestCost = Infinity
      for (let position = Math.max(0, low); position <= Math.min(played.length - 1, high); position++) {
        const index = played[position]
        if (!files[index] || near.has(index) || decoding.has(index)) continue
        // Frames already passed matter less than the ones the scroll is heading for
        const offset = (position - goal) * direction, cost = offset >= 0 ? offset : -offset * 2.5
        if (cost < bestCost) { best = index; bestCost = cost }
      }
      if (best < 0) return
      const index = best, run = generation
      decoding.add(index)
      decodeFrame(index, url(index)).then(picture => {
        decoding.delete(index)
        if (disposed || run !== generation) { release(picture); return }
        near.set(index, picture)
        if (ready && Math.abs(index - shown * (count - 1)) <= COARSE) schedule()
        feed()
      }, () => { decoding.delete(index); files[index] = false; if (!disposed && run === generation) feed() })
    }
  }

  // Blending steps per frame: finer than any scroll step, coarse enough to skip redraws that would look the same
  const BLEND_STEPS = 24
  const paint = (picture: Picture, width: number, height: number, alpha: number) => {
    // object-fit: cover, centred, like the video it replaces
    const pictureWidth = widthOf(picture), pictureHeight = heightOf(picture)
    const scale = Math.max(width / pictureWidth, height / pictureHeight)
    const sw = width / scale, sh = height / scale
    context!.globalAlpha = alpha
    context!.drawImage(picture, (pictureWidth - sw) / 2, (pictureHeight - sh) / 2, sw, sh, 0, 0, width, height)
  }
  // The canvas box, read when it changes rather than on every draw
  let boxWidth = 0, boxHeight = 0
  const readBox = () => { boxWidth = canvas.clientWidth; boxHeight = canvas.clientHeight }
  /** Draws the film at a fractional frame position: between two loaded frames, the next one fades in over the
   *  first, so a slow scroll moves the picture on every screen frame instead of stepping a few times a second. */
  const draw = (position: number) => {
    if (!context) return
    const below = Math.floor(position), above = Math.min(count - 1, below + 1)
    let key: number, base = near.get(below), over: Picture | undefined, blend = 0
    if (base) {
      const next = above === below ? undefined : near.get(above)
      if (next) blend = Math.round((position - below) * BLEND_STEPS) / BLEND_STEPS
      if (blend >= 1) { base = next!; blend = 0; key = above } else { over = next; key = below + blend }
    } else {
      const close = nearest(position)
      if (!close) return
      base = close.picture; key = close.index
    }
    if (!boxWidth) readBox()
    // Backing store at the shown size, up to twice the CSS pixels, and never finer than the pictures themselves:
    // the browser scales the finished canvas, so extra pixels would only be extra work
    const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.max(1, Math.min(size.width / Math.max(1, boxWidth), size.height / Math.max(1, boxHeight))))
    const width = Math.max(1, Math.round(boxWidth * ratio)), height = Math.max(1, Math.round(boxHeight * ratio))
    if (key === drawn && width === drawnWidth && height === drawnHeight) return
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    paint(base, width, height, 1)
    if (blend > 0 && over) paint(over, width, height, blend)
    context.globalAlpha = 1
    drawn = key; drawnWidth = width; drawnHeight = height; version++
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
    feed()
    if (settling) frame = window.requestAnimationFrame(tick)
    else { lastTick = 0; rest() }
  }
  const rest = () => {
    window.clearTimeout(restTimer)
    if (!decoder || resting || (shown > 0 && shown < 1)) return
    restTimer = window.setTimeout(() => { resting = true; feed() }, REST)
  }
  const schedule = () => { if (!frame && !disposed) frame = window.requestAnimationFrame(tick) }

  const load = () => {
    const run = ++generation
    let next = 0, loaded = 0, arrived = 0
    const pump = () => {
      if (disposed || run !== generation || next >= order.length) return
      const index = order[next++]
      const done = (ok: boolean) => {
        if (disposed || run !== generation) return
        if (ok) { files[index] = true; arrived++ }
        loaded++
        if (loaded >= (openingDone < 0 ? order.length : openingDone)) openingReached()
        // The film shows once its first pass is in: from then on every scroll position has a frame close by
        if (!ready && (loaded >= firstPass || next >= order.length)) {
          if (!arrived || (decoder && !coarse.size)) {
            if (loaded >= order.length) { onReady(false); onError(); return }
          } else { ready = true; shown = fraction; onReady(true); drawn = -1; schedule() }
        }
        if (decoder) feed()
        // A frame closer to the one on screen just arrived
        else if (ready && Math.abs(index - Math.round(shown * (count - 1))) <= 16) { drawn = -1; schedule() }
        pump()
      }
      if (decoder) {
        // The first pass is decoded small straight away; every other frame waits as a file until it is needed
        if (loaded < firstPass && (index % COARSE === 0 || index === count - 1)) {
          decodeFrame(index, url(index), { width: Math.round(size.width / 2), height: Math.round(size.height / 2) }).then(picture => {
            if (disposed || run !== generation) { release(picture); return }
            release(coarse.get(index)); coarse.set(index, picture); done(true)
          }, () => done(false))
        } else loadFrame(index, url(index)).then(() => done(true), () => done(false))
        return
      }
      const image = new Image()
      image.decoding = "async"
      pending.add(image)
      const finish = (ok: boolean) => { pending.delete(image); if (ok && !disposed && run === generation) near.set(index, image); done(ok) }
      // decode() resolves once the picture can be drawn without a stall
      image.src = url(index)
      image.decode().then(() => finish(true), () => finish(image.complete && image.naturalWidth > 0))
    }
    // A handful of requests at a time, so the first pass is not queued behind the rest
    for (let i = 0; i < 6; i++) pump()
  }
  const prepare = () => {
    if (started || disposed) return
    started = true
    decoder = canDecodeFrames()
    load()
  }
  // Redraw when the canvas changes size (rotation, the address bar showing and hiding)
  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(() => { readBox(); drawn = -1; schedule() }) : null
  observer?.observe(canvas)

  return {
    setProgress(value: number, shouldLoad: boolean) {
      const next = Math.max(0, Math.min(1, value))
      if (next !== fraction) { direction = next > fraction ? 1 : -1; resting = false }
      fraction = next
      if (shouldLoad) prepare()
      if (ready) schedule()
    },
    preload: prepare,
    reload() {
      onReady(false)
      ready = false; started = false
      pending.forEach(image => { image.src = "" }); pending.clear()
      generation++; files.fill(false); decoding.clear(); releaseAll()
      prepare()
    },
    refreshSource() { readBox(); drawn = -1; schedule() },
    /** Changes whenever the canvas shows something new. */
    version: () => version,
    dispose() {
      disposed = true
      window.clearTimeout(restTimer)
      window.cancelAnimationFrame(frame)
      observer?.disconnect()
      pending.forEach(image => { image.src = "" }); pending.clear()
      releaseAll()
    },
  }
}
