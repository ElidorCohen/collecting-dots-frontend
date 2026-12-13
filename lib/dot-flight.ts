// All coordinates are relative to the viewport with each stage pinned.
// Adding native scroll to a section-relative curve can cancel its vertical
// motion, or carry the dot off screen before the flight even begins.
type Geometry = {
  width: number
  height: number
  top: number
  above: number
  sourceX: number
  sourceY: number
  sourceSize: number
  targetX: number
  targetY: number
  targetSize: number
}

type Controls = [number, number, number, number]
const clamp = (n: number) => Math.max(0, Math.min(1, n))

// Sample once per layout. Equal increments of scroll should cover comparable
// distances, including around the tight bend between two nearby headings.
export function flightPath(g: Geometry, controls: Controls) {
  const [x1, y1, x2, y2] = controls
  const points: { x: number; y: number; length: number }[] = []
  let length = 0
  for (let i = 0; i <= 64; i++) {
    const t = i / 64, u = 1 - t
    const x = u ** 3 * g.sourceX + 3 * u * t * g.width * (u * x1 + t * x2) + t ** 3 * g.targetX
    const y = u ** 3 * g.sourceY + 3 * u * t * g.height * (u * y1 + t * y2) + t ** 3 * g.targetY
    const last = points[i - 1]
    if (last) length += Math.hypot(x - last.x, y - last.y)
    points.push({ x, y, length })
  }
  return (progress: number) => {
    // Slightly soften departure and landing without a stationary lead-in.
    const t = clamp(progress)
    const distance = length * (t + .45 * t * (1 - t) * (2 * t - 1))
    let low = 0, high = points.length - 1
    while (high - low > 1) {
      const mid = (low + high) >> 1
      if (points[mid].length < distance) low = mid
      else high = mid
    }
    const a = points[low], b = points[high]
    const mix = (distance - a.length) / (b.length - a.length || 1)
    return { x: a.x + (b.x - a.x) * mix, y: a.y + (b.y - a.y) * mix }
  }
}

// Time based, so a 120 Hz screen doesn't run twice as fast. Limit lag on
// flicks and skip interpolation for deep links or jumps across a section.
export function followScroll(current: number, target: number, ms: number) {
  const delta = target - current
  if (Math.abs(delta) > .5 || Math.abs(delta) < .0003) return target
  return target - Math.sign(delta) * Math.min(.085, Math.abs(delta) * Math.exp(-ms / 34))
}

export function dotFlight(
  geometry: Geometry, controls: Controls, connector: HTMLElement, source: HTMLElement | null,
  target: HTMLElement, departed?: string,
) {
  const originalVisibility = source?.style.visibility ?? ""
  const originalOpacity = target.style.opacity
  connector.style.position = "fixed"
  let path: ReturnType<typeof flightPath>
  let current = 0, goal = 0, frame = 0, lastTime = 0
  let state = ""
  let landingReady = true
  // ScrollTrigger rounds its boundaries to pixels. A fractional offset at
  // the very last scroll event must not leave a fixed dot on screen.
  function progress() {
    const remaining = geometry.top - window.scrollY
    if (remaining < 1) return 1
    if (remaining > geometry.above - 1) return 0
    return 1 - remaining / geometry.above
  }

  // Demos has a moving destination. Hold the dot at the landing point
  // until the sleeve catches up, unless we have scrolled past that stage.
  function setLandingReady(ready: boolean) {
    if (ready === landingReady) return
    landingReady = ready
    if (goal === 1) paint()
  }

  function paint() {
    // Hide the moving anchor immediately, even when the first frame is
    // still at the endpoint. Arrival and departure own separate properties.
    const settled = current === goal
    const landed = settled && goal === 1 && (landingReady || pastPin())
    const next = settled && goal === 0 ? "before" : landed ? "after" : "flying"
    if (next !== state) {
      state = next
      if (source) {
        if (departed) source.dataset[departed] = String(state !== "before")
        else source.style.visibility = state === "before" ? originalVisibility : "hidden"
      }
      target.style.opacity = state === "after" ? "1" : "0"
      connector.style.opacity = state === "flying" ? "1" : "0"
    }
    if (state !== "flying") return
    const { x, y } = path(current)
    const scale = (geometry.sourceSize + (geometry.targetSize - geometry.sourceSize) * current) / 10
    connector.style.transform = `translate3d(${x}px,${y}px,0) scale(${scale})`
  }

  // The shortest rest between flights is 10% of a stage. Finish before
  // the next flight starts, including on a fast reverse flick.
  function pastPin() {
    const offset = window.scrollY - geometry.top
    return offset > geometry.height * .08 || offset < -geometry.above * 1.08
  }

  function tick(time: number) {
    current = pastPin() ? goal : followScroll(current, goal, Math.max(0, time - lastTime))
    lastTime = time
    paint()
    frame = current === goal ? 0 : requestAnimationFrame(tick)
  }

  function update() {
    const value = progress()
    if (value === goal && state !== "flying") return
    goal = value
    if (pastPin() || Math.abs(goal - current) > .5) current = goal
    if (!frame && current !== goal) {
      lastTime = performance.now()
      frame = requestAnimationFrame(tick)
    }
    if (state !== "flying" || current === goal) paint()
  }

  function refresh() {
    cancelAnimationFrame(frame)
    frame = 0
    path = flightPath(geometry, controls)
    current = goal = progress()
    paint()
  }

  function dispose() {
    cancelAnimationFrame(frame)
    if (source) {
      if (departed) delete source.dataset[departed]
      else source.style.visibility = originalVisibility
    }
    target.style.opacity = originalOpacity
    connector.style.removeProperty("position")
    connector.style.removeProperty("transform")
    connector.style.removeProperty("opacity")
  }

  refresh()
  return { update, refresh, setLandingReady, dispose }
}
