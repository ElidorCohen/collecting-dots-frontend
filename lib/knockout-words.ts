/**
 * The opener's giant words, cut out of darkness so the film plays inside the letters.
 * Drawn on one canvas: the words used to be SVG masks, which Safari repaints pixel by pixel over the whole
 * screen on every step of a zoom. The letters are also placed here one by one and measured by their ink,
 * because Safari's SVG measurements leave out the letter spacing, which pushed every word off to the left.
 */
export type KnockoutWord = {
  lines: string[]
  /** The letter the camera dives into; stem aims at a point across it (0-1) instead of the middle of its ink. */
  zoom?: { letter: string; stem?: number }
  outline?: boolean
}
/** What the timeline animates. aim runs 0-1 through the dive; the word grows from its own middle otherwise. */
export type KnockoutView = { alpha: number; scale: number; aim: number; outline: number }

const SPACING = -.045, LINE_HEIGHT = .88, INK = "#0b0c0b"
type Glyph = { char: string; x: number; y: number }
type Layout = { size: number; glyphs: Glyph[]; aimX: number; aimY: number }

export function createKnockoutWords(canvas: HTMLCanvasElement, words: KnockoutWord[]) {
  const context = canvas.getContext("2d")
  if (!context) return null
  const views: KnockoutView[] = words.map(() => ({ alpha: 0, scale: 1, aim: 0, outline: 1 }))
  let layouts: (Layout | null)[] = words.map(() => null)
  let width = 1, height = 1, ratio = 1, family = "sans-serif", drawn = "", shown = "", opacity = ""
  // Where the words are centred, from the top of the canvas
  const centre = { y: 0 }

  /** One line at font size 100: where each letter stands, and the ink the line covers. */
  const setLine = (line: string) => {
    const letters: { char: string; x: number }[] = []
    let left = Infinity, right = -Infinity, up = 0, down = 0
    for (let index = 0; index < line.length; index++) {
      const ink = context.measureText(line[index])
      // Kerning included: the width up to and including this letter, less the letter itself
      const x = context.measureText(line.slice(0, index + 1)).width - ink.width + index * SPACING * 100
      letters.push({ char: line[index], x })
      if (line[index] === " ") continue
      left = Math.min(left, x - ink.actualBoundingBoxLeft); right = Math.max(right, x + ink.actualBoundingBoxRight)
      up = Math.max(up, ink.actualBoundingBoxAscent); down = Math.max(down, ink.actualBoundingBoxDescent)
    }
    return { letters, left, right, up, down }
  }

  const measure = (nextWidth: number, nextHeight: number, stacked: boolean) => {
    width = Math.max(1, nextWidth); height = Math.max(1, nextHeight)
    ratio = Math.min(window.devicePixelRatio || 1, 2)
    if (canvas.width !== Math.round(width * ratio)) canvas.width = Math.round(width * ratio)
    if (canvas.height !== Math.round(height * ratio)) canvas.height = Math.round(height * ratio)
    family = getComputedStyle(canvas).fontFamily
    context.setTransform(1, 0, 0, 1, 0, 0)
    context.font = `100px ${family}`
    layouts = words.map(({ lines, zoom }) => {
      // Lines stack on phones; the joining space keeps them one sentence on wider screens
      const set = (stacked ? lines.map(line => line.trimEnd()) : [lines.join("")]).map(setLine)
      const widest = Math.max(...set.map(line => line.right - line.left))
      if (!Number.isFinite(widest) || widest <= 0) return null
      // A sentence over two lines may run wider than a single word
      const size = stacked ? Math.min(width * (set.length > 1 ? .9 : .8) / widest * 100, height * .3) : Math.min(width * .86 / widest * 100, height * .42)
      const unit = size / 100, middle = (set.length - 1) / 2
      let aimX = 0, aimY = 0
      const glyphs = set.flatMap((line, row) => {
        const shift = -(line.left + line.right) / 2, baseline = (row - middle) * size * LINE_HEIGHT + (line.up - line.down) / 2 * unit
        return line.letters.map(({ char, x }) => {
          if (zoom && char === zoom.letter) {
            const ink = context.measureText(char)
            aimX = (x + shift + (zoom.stem !== undefined ? ink.width * zoom.stem : (ink.actualBoundingBoxRight - ink.actualBoundingBoxLeft) / 2)) * unit
            aimY = baseline - (ink.actualBoundingBoxAscent - ink.actualBoundingBoxDescent) / 2 * unit
          }
          return { char, x: (x + shift) * unit, y: baseline }
        })
      })
      return { size, glyphs, aimX, aimY }
    })
    drawn = ""
  }

  /** centred: the dive carries its letter to the middle of the screen; otherwise the letter stays where it is. */
  const draw = (centred: boolean) => {
    const index = views.findIndex((view, position) => view.alpha > 0 && layouts[position])
    const visibility = index < 0 ? "hidden" : "visible"
    if (visibility !== shown) canvas.style.visibility = shown = visibility
    if (index < 0) return
    const { alpha, scale, aim, outline } = views[index], layout = layouts[index]!
    if (String(alpha) !== opacity) canvas.style.opacity = opacity = String(alpha)
    const edge = words[index].outline ? outline : 0
    const key = `${index} ${scale} ${aim} ${edge} ${centre.y}`
    if (key === drawn) return
    drawn = key
    const { aimX, aimY, glyphs, size } = layout
    // Growing from its own middle, then diving toward its letter
    const x = aim > 0 ? aimX * (centred ? 1 - aim : 1) - aimX * scale : 0, y = aim > 0 ? aimY * (centred ? 1 - aim : 1) - aimY * scale : 0
    context.setTransform(1, 0, 0, 1, 0, 0)
    context.globalCompositeOperation = "copy"
    context.fillStyle = INK
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.setTransform(ratio * scale, 0, 0, ratio * scale, (width / 2 + x) * ratio, (centre.y + y) * ratio)
    context.font = `${size}px ${family}`
    context.globalCompositeOperation = "destination-out"
    for (const glyph of glyphs) if (glyph.char !== " ") context.fillText(glyph.char, glyph.x, glyph.y)
    context.globalCompositeOperation = "source-over"
    if (edge <= 0) return
    context.globalAlpha = edge
    context.strokeStyle = "rgb(241 238 231 / .5)"
    context.lineWidth = 1.5 / scale
    for (const glyph of glyphs) context.strokeText(glyph.char, glyph.x, glyph.y)
    context.globalAlpha = 1
  }

  return { views, centre, measure, draw }
}
