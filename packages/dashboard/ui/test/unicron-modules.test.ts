import { expect, test } from "vitest"
import fs from "node:fs"
import path from "node:path"

// The stylesheet uses Unicron's lean entry: Tailwind only scans the Unicron modules listed in
// src/unicron.css. A module the views import but the list leaves out loses its classes without an
// error, so the list must match the imports. When this fails, run (from packages/dashboard/ui):
//   npx unicron-sources src/unicron.css <the modules this test prints>

const src = path.resolve(import.meta.dirname, "../src")

test("src/unicron.css lists exactly the Unicron modules the app imports", () => {
  const files = fs.readdirSync(src, { recursive: true }).map(String).filter(f => /\.tsx?$/.test(f))
  const imported = new Set<string>()
  for (const f of files) {
    for (const m of fs.readFileSync(path.join(src, f), "utf8").matchAll(/from "@unicron\/ui\/([a-z0-9/-]+)"/g)) {
      if (!m[1]!.startsWith("styles")) imported.add(m[1]!)
    }
  }
  const header = fs.readFileSync(path.join(src, "unicron.css"), "utf8").match(/\/\* Modules: ([^*]*) \*\//)?.[1] ?? ""
  const listed = header.split(",").map(s => s.trim()).filter(Boolean)
  expect(listed.sort()).toEqual([...imported].sort())
})
