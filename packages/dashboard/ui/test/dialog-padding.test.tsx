import { expect, test } from "vitest"
import fs from "node:fs"
import path from "node:path"

// Dialogs are Unicron's: it owns their padding (--c-dialog-padding, --c-dialog-padding-top), their
// width (a named size: question, review, form, compose, viewer, full) and their scrolling. A view
// picks a size and, rarely, changes the padding tokens; it never sets p-*, widths or heights.

const src = path.resolve(import.meta.dirname, "../src")
const read = (f: string) => fs.readFileSync(path.join(src, f), "utf8")
const views = () => fs.readdirSync(src, { recursive: true }).map(String).filter(f => f.endsWith(".tsx") && !f.startsWith(`components${path.sep}ui`))
const dialogs = function* () {
  for (const f of views()) for (const m of read(f).matchAll(/<DialogContent\b[^>]*>/g)) yield { f, tag: m[0] }
}

test("no dialog uses the old padding variable", () => {
  const bad = views().filter(f => read(f).includes("--dialog-pad"))
  expect(bad).toEqual([])
})

test("no dialog sets its padding with p-*", () => {
  const bad: string[] = []
  for (const { f, tag } of dialogs()) {
    const cls = (tag.match(/className="([^"]*)"/)?.[1] ?? "").split(/\s+/).filter(c => /^(sm:|md:|lg:)?p[xytrbl]?-\d/.test(c))
    if (cls.length) bad.push(`${f}: ${cls.join(" ")}`)
  }
  expect(bad).toEqual([])
})

test("dialogs take a named size, not a width or height of their own", () => {
  const bad: string[] = []
  for (const { f, tag } of dialogs()) {
    const cls = (tag.match(/className="([^"]*)"/)?.[1] ?? "").split(/\s+/).filter(c => /^(sm:|md:|lg:)?(max-|min-)?[wh]-/.test(c))
    if (cls.length) bad.push(`${f}: ${cls.join(" ")}`)
  }
  expect(bad).toEqual([])
})
