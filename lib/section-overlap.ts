// A section whose entrance plays over the previous one (Artists → Events, Events → Archive).
//
// Both stages are CSS sticky, so the browser itself keeps them still while the finger moves: nothing is
// carried by JavaScript. The previous section is lengthened by `hold` (its stage stays pinned that much
// longer, read by its height as var(--next-hold)), and this section is pulled up over it by one stage height
// plus that hold, so its own stage pins at the very moment the previous one would have let go. The entrance
// then runs over a still picture for `hold` pixels of scroll; only once it covers the screen does the
// previous stage scroll away, out of sight underneath.
export function overlapPrevious(section: HTMLElement, previous: HTMLElement | null | undefined, above: number, hold: number) {
  previous?.style.setProperty("--next-hold", `${hold}px`)
  section.style.marginTop = `${-(above + hold)}px`
  // Menu links land once the entrance has finished
  section.style.scrollMarginTop = `${-hold}px`
}

export function releasePrevious(section: HTMLElement, previous: HTMLElement | null | undefined) {
  previous?.style.removeProperty("--next-hold")
  section.style.removeProperty("margin-top")
  section.style.removeProperty("scroll-margin-top")
}
