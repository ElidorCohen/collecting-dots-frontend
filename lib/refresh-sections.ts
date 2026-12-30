import { ScrollTrigger } from "gsap/ScrollTrigger"

const waiting = new Set<() => void>()
let frame = 0

/**
 * Measures the page again on the next frame, once for every section that asked. A layout change usually reaches
 * several sections together (the catalogue arriving, fonts loading), and each re-measuring the whole page on its
 * own made one long frame out of it.
 */
export function refreshSections(measure: () => void) {
  waiting.add(measure)
  if (frame) return
  frame = window.requestAnimationFrame(() => {
    frame = 0
    const measures = [...waiting]
    waiting.clear()
    measures.forEach(run => run())
    ScrollTrigger.refresh()
  })
}
/** For a section that is going away. */
export function cancelRefresh(measure: () => void) { waiting.delete(measure) }
