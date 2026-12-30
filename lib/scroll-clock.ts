// How long a coasting scroll takes to fall to 1/e of its speed (measured in Safari 27; nominally .998 per ms)
const COAST = 450
// A difference between the guess and the page's real position is closed over about this long, never in one jump.
// Under the finger it is closed sooner, so the scene stays with it.
const CORRECT = 70, CORRECT_DRAG = 30
// Without news of the page for this long, a coasting guess goes no further: a little over Safari's 100 ms while its
// bar moves, and a few frames once the updates come on every frame again. (A tap that stops a coasting page is not
// passed on to it, so the news drying up is the only sign.)
const TRUST = 125, TRUST_STEADY = 50

/**
 * The page's scroll position on every screen frame, for scenes that are drawn from it.
 *
 * While Safari's bar slides away or back (iOS 26 and later: on the first scroll of a visit, and on every change of
 * direction) the page itself scrolls smoothly, but `scrollY` and the scroll events reach the page only about ten
 * times a second. A scene that follows them holds still and jumps. Between two of those updates this clock goes
 * by what it does know: where the finger is while it drags, and after it lifts, how iOS lets a scroll coast to a
 * stop. When the next update arrives the clock glides onto it.
 *
 * Without a finger involved (a mouse wheel, a jump from a link, the Play button) it is simply the scroll position.
 */
export function createScrollClock(onChange: (position: number) => void) {
  let phase: "idle" | "drag" | "coast" = "idle"
  // The last position the page reported, and when
  let real = window.scrollY, realAt = 0
  // Where the guess starts from, when, and how fast it was moving then (px per ms)
  let base = real, at = 0, speed = 0
  // What is on screen, and the distance still to be closed since the last correction
  let out = real, error = 0, errorAt = 0
  let finger = 0, fingerBase = 0, scrolled = false, steady = 0, frame = 0
  let moves: { time: number; y: number }[] = []

  const trust = () => steady >= 3 ? TRUST_STEADY : TRUST
  const guess = (now: number) => {
    if (phase === "drag") return base + (scrolled ? fingerBase - finger : 0)
    if (phase === "coast") return base + speed * COAST * (1 - Math.exp(-Math.min(trust(), now - at) / COAST))
    return base
  }
  const remaining = (now: number) => error * Math.exp(-(now - errorAt) / (phase === "drag" ? CORRECT_DRAG : CORRECT))
  /** Changes what the guess goes by. The clock runs on from where it is now, so a change never shows as a jump. */
  const rebase = (from: number, now: number, change?: () => void) => {
    const current = guess(now) + remaining(now)
    change?.()
    base = from; at = now; fingerBase = finger
    error = current - guess(now); errorAt = now
  }

  const read = (now: number) => {
    const y = window.scrollY
    if (y === real) return
    const gap = Math.max(1, now - realAt), measured = (y - real) / gap
    rebase(y, now, () => {
      if (phase === "coast") {
        steady = gap < 30 ? steady + 1 : 0
        // One frame's step is a whole number of pixels, too rough on its own; a longer gap says more
        const expected = speed * Math.exp(-(now - at) / COAST), weight = gap > 30 ? .6 : .25
        speed = expected + (measured * Math.exp(-gap / 2 / COAST) - expected) * weight
      }
      real = y; realAt = now; scrolled = true
    })
  }
  const tick = () => {
    frame = 0
    const now = performance.now()
    read(now)
    if (phase === "coast" && (Math.abs(speed) * Math.exp(-(now - at) / COAST) < .01 || now - realAt > trust() * 2 && now - at > trust())) rebase(real, now, () => { phase = "idle" })
    const left = remaining(now)
    const settled = phase === "idle" && Math.abs(left) < .3
    out = settled ? real : Math.max(0, guess(now) + left)
    if (settled) error = 0
    onChange(out)
    if (!settled) wake()
  }
  const wake = () => { if (!frame) frame = window.requestAnimationFrame(tick) }

  const start = (event: TouchEvent) => {
    const now = performance.now()
    if (event.touches.length !== 1) { rebase(real, now, () => { phase = "idle" }); wake(); return }
    // A finger on a coasting page stops it where it is
    const stopped = phase === "coast" ? guess(now) : real
    rebase(stopped, now, () => { phase = "drag"; scrolled = false; speed = 0; finger = event.touches[0].clientY })
    moves = [{ time: event.timeStamp, y: finger }]
    wake()
  }
  const move = (event: TouchEvent) => {
    if (phase !== "drag") return
    finger = event.touches[0].clientY
    moves.push({ time: event.timeStamp, y: finger })
    while (moves.length > 2 && event.timeStamp - moves[0].time > 60) moves.shift()
  }
  const end = (event: TouchEvent) => {
    if (phase !== "drag" || event.touches.length) return
    const now = performance.now(), first = moves[0], last = moves[moves.length - 1]
    // A finger that rested before lifting leaves the page where it is
    const lift = last.time > first.time && event.timeStamp - last.time < 40 ? (first.y - last.y) / (last.time - first.time) : 0
    const coasts = scrolled && Math.abs(lift) > .05
    rebase(coasts ? guess(now) : real, now, () => { phase = coasts ? "coast" : "idle"; speed = lift; steady = 0 })
    wake()
  }
  const options = { passive: true, capture: true } as const
  window.addEventListener("touchstart", start, options)
  window.addEventListener("touchmove", move, options)
  window.addEventListener("touchend", end, options)
  window.addEventListener("touchcancel", end, options)

  return {
    /** The page reports a scroll: followed at once, unless a finger's scroll is being tracked. */
    update() {
      if (frame && Math.abs(window.scrollY - out) < window.innerHeight * 1.5) return
      if (phase !== "drag") phase = "idle"
      real = base = out = window.scrollY; at = realAt = performance.now(); error = 0; fingerBase = finger
      onChange(out)
    },
    position: () => out,
    dispose() {
      window.cancelAnimationFrame(frame)
      window.removeEventListener("touchstart", start, options)
      window.removeEventListener("touchmove", move, options)
      window.removeEventListener("touchend", end, options)
      window.removeEventListener("touchcancel", end, options)
    },
  }
}
