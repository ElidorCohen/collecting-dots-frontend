const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const ts = require("typescript")
function load(relative) {
  const filename = path.join(__dirname, "..", relative)
  const code = ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText
  const loaded = { exports: {} }
  new Function("require", "exports", "module", code)(require, loaded.exports, loaded)
  return loaded.exports
}
process.env.DEMO_UPLOAD_SECRET = "test-secret"
const { issueUploadToken, readUploadToken } = load("lib/upload-token.ts")
const { allowedOrigin } = load("lib/cors.ts")
const { getDemoForTeam } = load("lib/services/email-templates.ts")

test("upload tokens prove the Drive folder, file name and demo id, and reject tampering or expiry", () => {
  const token = issueUploadToken("folder123", "A - B.mp3", "A - B - abc123", 1000)
  assert.deepEqual(readUploadToken(token, 2000), { folderId: "folder123", name: "A - B.mp3", demoId: "A - B - abc123", expires: 1000 + 4 * 60 * 60 * 1000 })
  assert.equal(readUploadToken(token, 1000 + 4 * 60 * 60 * 1000 + 1), null)
  const [payload, signature] = token.split(".")
  const forged = Buffer.from(JSON.stringify({ folderId: "other", name: "x.mp3", demoId: "x", expires: 9e15 })).toString("base64url")
  assert.equal(readUploadToken(`${forged}.${signature}`, 2000), null)
  assert.equal(readUploadToken(`${payload}.${signature}x`, 2000), null)
  for (const bad of [undefined, "", "a.b.c", 42]) assert.equal(readUploadToken(bad, 2000), null)
})

test("only the label's own https sites and local development pass the CORS check", () => {
  for (const origin of ["https://collectingdots.com", "https://www.collectingdots.com", "https://dashboard.collectingdots.com", "http://localhost:3000"]) assert.equal(allowedOrigin(origin), origin)
  for (const origin of ["https://collectingdots.com.evil.net", "https://evilcollectingdots.com", "https://evil.net/?collectingdots.com", "http://collectingdots.com", "null", null]) assert.equal(allowedOrigin(origin), null)
})

test("the demo email shows visitor text as text and keeps the subject on one line", () => {
  const { subject, htmlBody, textBody } = getDemoForTeam({ artist_name: "<a href='https://phish'>Click</a>", full_name: "Name", email: "a@example.com", instagram_username: "x",
    tracks: [{ title: "Song\r\nBcc: everyone@example.com", attached: true, link: "https://drive.google.com/file/d/abc/view" }] })
  assert.ok(!htmlBody.includes("<a href='https://phish'"))
  assert.ok(htmlBody.includes("&lt;a href=&#39;https://phish&#39;&gt;Click&lt;/a&gt;"))
  assert.ok(!/[\r\n]/.test(subject))
  assert.ok(textBody.includes("Song Bcc: everyone@example.com"))
})
