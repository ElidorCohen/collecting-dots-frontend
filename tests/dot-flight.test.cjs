const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const ts = require("typescript")
const code = ts.transpileModule(fs.readFileSync(require.resolve("../lib/dot-flight.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText
const load = (viewport = {}, schedule, cancel) => {
  const api = {}
  new Function("exports", "window", "requestAnimationFrame", "cancelAnimationFrame", code)(api, viewport, schedule, cancel)
  return api
}
const geometry = {
  width: 393, height: 852, top: 1800.3, above: 852,
  sourceX: 27, sourceY: 109, sourceSize: 7, targetX: 255, targetY: 159, targetSize: 8,
}
const controls = [.28, .52, .71, .45]

test("equal scroll steps follow the same visible arc both ways without pausing at the bend", () => {
  const path = load().flightPath(geometry, controls)
  const points = Array.from({ length: 101 }, (_, i) => path(i / 100))
  assert.deepEqual(points[0], { x: 27, y: 109 })
  assert.deepEqual(points[100], { x: 255, y: 159 })
  for (let i = 100; i > 0; i--) {
    const { x, y } = path(i / 100)
    assert.deepEqual({ x, y }, points[i])
    assert.ok(x >= 4 && x <= 389 && y >= 4 && y <= 848)
    assert.ok(Math.hypot(x - points[i - 1].x, y - points[i - 1].y) > 1)
  }
})

test("tracking is time based, bounded and reverses without overshooting", () => {
  const { followScroll } = load()
  const one = followScroll(.4, .47, 16)
  const two = followScroll(followScroll(.4, .47, 8), .47, 8)
  assert.ok(Math.abs(one - two) < 1e-8)
  assert.ok(one > .4 && one < .47)
  const reversed = followScroll(one, .39, 16)
  assert.ok(reversed < one && reversed > .39)
  assert.ok(followScroll(.2, .6, 8) >= .515)
  assert.equal(followScroll(.1, .95, 8), .95)
})

test("one visible dot survives direction changes, fractional boundaries and cleanup", () => {
  let callback
  const viewport = { scrollY: 948 }
  const { dotFlight } = load(viewport, fn => { callback = fn; return 1 }, () => { callback = null })
  const element = () => ({ style: { opacity: "", visibility: "", removeProperty(key) { delete this[key] } } })
  const connector = element(), source = element(), target = element()
  const flight = dotFlight(geometry, controls, connector, source, target)
  const assertState = (before, flying, after) => {
    assert.deepEqual([source.style.visibility !== "hidden", connector.style.opacity === "1", target.style.opacity === "1"], [before, flying, after])
  }
  const move = y => { viewport.scrollY = y; flight.update() }
  const settle = () => {
    let time = performance.now()
    for (let i = 0; callback && i < 30; i++) {
      const tick = callback
      callback = null
      tick(time += 16)
    }
    assert.ok(!callback)
  }
  assertState(true, false, false)
  move(1200)
  assertState(false, true, false)
  move(1100)
  settle()
  move(948)
  settle()
  assertState(true, false, false)
  flight.setLandingReady(false)
  move(1800)
  assertState(false, true, false)
  flight.setLandingReady(true)
  assertState(false, false, true)
  move(1740)
  assertState(false, true, false)
  flight.dispose()
  assert.ok(!callback)
  assert.equal(source.style.visibility, "")
  assert.equal(target.style.opacity, "")
})
