// Run with: node --test tests/deezer-quota.test.cjs
const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const ts = require("typescript")
const source = fs.readFileSync(path.resolve(__dirname, "../lib/services/deezer.ts"), "utf8").replace("QUOTA_PAUSE = 5000", "QUOTA_PAUSE = 5")
const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
const loaded = { exports: {} }
new Function("require", "exports", "module", output)(require, loaded.exports, loaded)
const { DeezerService } = loaded.exports

/** Runs the lookup against a pretend Deezer; answer(isrc, nth time it is asked for) gives the response body */
async function lookUp(isrcs, answer) {
  const asked = {}, original = global.fetch
  global.fetch = async url => {
    const isrc = String(url).split("isrc:")[1]
    asked[isrc] = (asked[isrc] ?? 0) + 1
    return { ok: true, json: async () => answer(isrc, asked[isrc]) }
  }
  try { return { results: await new DeezerService().getTrackPreviewsByIsrcs(isrcs), asked } } finally { global.fetch = original }
}
const song = isrc => ({ id: 7, preview: `https://cdn.example/${isrc}.mp3` })
const quota = { error: { code: 4, message: "Quota limit exceeded" } }

test("songs turned away by Deezer's quota are asked for again and keep their preview", async () => {
  const { results, asked } = await lookUp(["A", "B", "C"], (isrc, time) => isrc === "B" && time === 1 ? quota : song(isrc))
  assert.equal(results.get("B").previewUrl, "https://cdn.example/B.mp3")
  assert.deepEqual(asked, { A: 1, B: 2, C: 1 })
})

test("a song Deezer does not have is not asked for again, and a lasting quota error gives up", async () => {
  const { results, asked } = await lookUp(["GONE", "BUSY"], isrc => isrc === "GONE" ? { error: { code: 800, message: "no data" } } : quota)
  assert.equal(results.get("GONE").previewUrl, null)
  assert.equal(results.get("BUSY").previewUrl, null)
  assert.deepEqual(asked, { GONE: 1, BUSY: 3 })
})
