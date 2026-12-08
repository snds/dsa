// @vitest-environment happy-dom
import { afterEach, beforeAll, expect, test, vi } from "vitest"
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import fs from "node:fs"
import path from "node:path"

// Controls in the views: Unicron owns their sizes (Button S is 32px, the same as a field), so the
// views don't override a control's height, padding or font size, and button labels stay short.

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
let ui: { AskAgent: any; AgentProvider: any }
let root: Root

beforeAll(async () => {
  const data = document.createElement("script")
  data.id = "dsa-data"; data.type = "application/json"
  // Served: the Ask button only shows where an agent can run (UX review B, C).
  data.textContent = JSON.stringify({ serve: true })
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ threads: {} }))))
  document.head.append(data)
  ui = {
    ...(await import("@/agent/AskAgent")),
    ...(await import("@/agent/store")),
  } as any
})

afterEach(async () => {
  if (root) await act(async () => root.unmount())
  document.body.innerHTML = ""
})

async function mount(node: React.ReactNode) {
  const host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root.render(node))
  return host
}
test("the split button's halves sit flush: one group", async () => {
  const { AskAgent, AgentProvider } = ui
  const host = await mount(<AgentProvider><AskAgent subject={{ kind: "queue", id: "F-1" }} /></AgentProvider>)
  const group = host.querySelector('[data-slot="button-group"]')!
  const halves = [...group.children]
  expect(halves.map(h => h.tagName)).toEqual(["BUTTON", "BUTTON"])
  expect(halves.every(h => h.hasAttribute("data-slot"))).toBe(true)
  // Unicron's ButtonGroup squares and joins its direct children, so both halves must be direct children.
  expect(halves.every(h => !(h as HTMLButtonElement).disabled)).toBe(true)
})

test("views don't override a control's height, padding or font size", () => {
  const src = path.resolve(import.meta.dirname, "../src")
  const files = fs.readdirSync(src, { recursive: true }).map(String).filter(f => f.endsWith(".tsx") && !f.startsWith(`components${path.sep}ui`))
  // Suggestion chips in the agent panel wrap their text on purpose; they aren't a control row.
  const allowed = new Set(["agent/AgentPanel.tsx:h-auto", "agent/AgentPanel.tsx:py-1"])
  const bad: string[] = []
  for (const f of files) {
    const text = fs.readFileSync(path.join(src, f), "utf8")
    for (const m of text.matchAll(/<(Button|Input|NativeSelect|SelectTrigger|ToggleGroupItem|Toggle)\b[^>]*?className="([^"]*)"/g)) {
      for (const cls of m[2]!.split(/\s+/)) {
        if (/^(h-(?!full|auto)\d|h-auto|py-\d|text-(xs|sm|base|lg|\[))/.test(cls) && !allowed.has(`${f.split(path.sep).join("/")}:${cls}`)) bad.push(`${f}: <${m[1]} className="…${cls}…">`)
      }
    }
  }
  expect(bad).toEqual([])
})

// Button labels: a verb and at most one object, sentence case. Explanations belong in tooltips or
// descriptions (packages/dashboard/ui/README.md, Writing rules). Proper nouns keep their capitals.
const PROPER = new Set(["GitHub", "Settings", "Inbox", "Figma", "Cursor", "Claude", "Code", "Storybook", "PR", "URL", "JSX", "CSS"])
test("button labels are short and in sentence case", () => {
  const src = path.resolve(import.meta.dirname, "../src")
  const files = fs.readdirSync(src, { recursive: true }).map(String).filter(f => f.endsWith(".tsx") && !f.startsWith(`components${path.sep}ui`))
  const bad: string[] = []
  const check = (f: string, label: string) => {
    const words = label.replace(/\([^)]*\)|…/g, "").trim().split(/\s+/).filter(Boolean)
    if (words.length > 4) bad.push(`${f}: "${label}" is ${words.length} words`)
    for (const w of words.slice(1)) if (/^[A-Z][a-z]/.test(w) && !PROPER.has(w)) bad.push(`${f}: "${label}" is Title Case ("${w}")`)
  }
  for (const f of files) {
    const text = fs.readFileSync(path.join(src, f), "utf8")
    // Plain-text button labels, after any icon element.
    for (const m of text.matchAll(/<Button\b(?:[^>]|(?<==)>)*>(?:\s*<\w+Icon[^>]*\/>)?([A-Za-z][^<>{}]*?)(?:<\w+Icon[^>]*\/>)?\s*<\/Button>/g)) check(f, m[1]!.trim())
    // Labels chosen in code: "A" : "B" inside a button, and AskAgent's label prop.
    for (const m of text.matchAll(/<Button\b(?:[^>]|(?<==)>)*>[^<]*\{[^}]*\}<\/Button>/g)) for (const q of m[0].matchAll(/"([A-Z][^"]+)"/g)) check(f, q[1]!)
    for (const m of text.matchAll(/<AskAgent\b(?:[^>]|(?<==)>)*?label=(?:"([^"]+)"|\{([^}\n]*)\})/g)) {
      if (m[1]) check(f, m[1])
      for (const q of (m[2] ?? "").matchAll(/"([^"]+)"/g)) check(f, q[1]!)
    }
  }
  expect(bad).toEqual([])
})
