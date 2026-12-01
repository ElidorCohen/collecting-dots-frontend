import { ScrollTrigger } from "gsap/ScrollTrigger"

let configured = false

/**
 * How the scroll-driven sections follow the finger.
 * On iPhone the page scrolls on its own thread while the sections move their content from JavaScript, a
 * frame or two behind; following the scroll exactly then shows every missed frame as a jump. Touch screens
 * get a short catch-up (0.3s) instead, which turns those jumps into steady motion, the same trade the phone
 * film makes. Mouse and trackpad scrolling stays exact.
 */
export function sectionScrub(): true | number {
  if (typeof window === "undefined") return true
  if (!configured) {
    configured = true
    // The address bar sliding in and out must not re-measure every section mid-scroll
    ScrollTrigger.config({ ignoreMobileResize: true })
  }
  const touch = window.matchMedia("(pointer: coarse)").matches
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
  return touch && !reduced ? 0.3 : true
}
