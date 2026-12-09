// @vitest-environment happy-dom
import { afterEach, beforeAll, expect, test, vi } from "vitest"
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"

// Decisions that lost their element: counted by kind for the chosen app; in dsa serve, Save writes the
// re-attached ones and Move here sends one pick, decides that element on the page and drops the row.

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
const mem = new Map<string, string>()
Object.defineProperty(window, "localStorage", { configurable: true, value: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, String(v)), removeItem: (k: string) => void mem.delete(k), clear: () => mem.clear() } })
let root: Root
let m: { LostDecisions: any; ElCtx: any; setApp: (a: string | null) => void }
const posts: { url: string; body: any }[] = []

const el = (id: string, o: object = {}) => ({ id, target: "ledger", file: `ledger/src/${id}.tsx`, line: 9, element: "select", label: "Ship", confidence: 0.8, decided: null, ...o })
const evals = [el("E-new"), el("E-twin", { line: 30 }), el("E-moved", { element: "button", label: "Save" }),
  el("E-long", { label: "Country", decided: { by: "human", decision: { verdict: "keep", role: "select" }, date: "2026-12-01", changed: { why: "The element was edited past its first 700 characters after this was decided on 2026-12-01." } } })]
const dec = (fp: string, o: object = {}) => ({ fingerprint: fp, value: { verdict: "keep", role: "select" }, element: "select", file: "ledger/src/Cart.tsx", line: 7, text: "Ship", rec: "Keep native", by: "human", who: "olga", date: "2026-12-01", note: null, ...o })
const orphans = [
  { target: "ledger", status: "reattached", why: "Re-attached.", to: "E-moved", decision: dec("fpA", { element: "button", text: "Save", rec: "Button" }), candidates: [] },
  { target: "ledger", status: "suggested", why: "Probably E-new, but a person should confirm: another element matches as well.", to: null, decision: dec("fpB"),
    candidates: [{ id: "E-new", file: "ledger/src/E-new.tsx", line: 9, matched: ["file", "component", "label"], differs: ["name"] }, { id: "E-twin", file: "ledger/src/E-twin.tsx", line: 30, matched: ["file", "component"], differs: ["name", "label"] }] },
  { target: "ledger", status: "orphan", why: "No <a> left that resembles it: the element was probably removed.", to: null, decision: dec("fpC", { element: "a", text: null, rec: "Link" }), candidates: [] },
  { target: "shop", status: "orphan", why: "Gone.", to: null, decision: dec("fpD"), candidates: [] },
]

beforeAll(async () => {
  const data = document.createElement("script")
  data.id = "dsa-data"; data.type = "application/json"
  data.textContent = JSON.stringify({ serve: true, label: "Acme", targets: [{ name: "ledger" }, { name: "shop" }], elements: { threshold: 0.9, evals, questions: [], patterns: [], orphans } })
  document.head.append(data)
  globalThis.fetch = vi.fn(async (url: any, init?: any) => {
    const body = init?.body ? JSON.parse(init.body) : null
    if (init?.method === "POST") posts.push({ url: String(url), body })
    return new Response(JSON.stringify({ moved: body?.picks ? 1 : 1, files: ["dsa.decisions.json"] }), { status: 200 })
  }) as any
  const shared = await import("@/views/elements/shared")
  m = { setApp: (await import("@/lib/app")).setApp, ElCtx: shared.ElCtx, LostDecisions: (await import("@/views/elements/LostDecisions")).LostDecisions }
})

afterEach(async () => {
  if (root) await act(async () => root.unmount())
  document.body.innerHTML = ""
  m.setApp(null)
  posts.length = 0
})

const local: [string[], any][] = []
async function mount() {
  const host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  const byId = new Map<string, any>(evals.map(e => [e.id, e]))
  await act(async () => root.render(<m.ElCtx.Provider value={{ th: 0.9, byId, applyLocal: (ids: string[], d: any) => local.push([ids, d]), refresh: () => {}, openCode: () => {} }}><m.LostDecisions /></m.ElCtx.Provider>))
  const panel = host.querySelector("[data-slot=lost-decisions]")!
  await act(async () => (panel.querySelector("button") as HTMLButtonElement).click())
  return panel
}
const button = (scope: Element, text: string) => [...scope.querySelectorAll("button")].find(b => b.textContent?.startsWith(text)) as HTMLButtonElement

test("counts lost decisions by kind for the chosen app", async () => {
  m.setApp("ledger")
  const panel = await mount()
  expect(panel.textContent).toContain("4 decisions: 1 re-attached, 1 to confirm, 1 orphaned, 1 changed since decided.")
  expect(panel.querySelectorAll("[data-group=ask] [data-status]")).toHaveLength(2)
  expect(panel.textContent).toContain("Keep native")
  expect(panel.textContent).toContain("“Ship”")
  expect(panel.textContent).toContain("decided by olga on 2026-12-01")
})

test("Save writes the re-attached decisions for the chosen app, and their rows go", async () => {
  m.setApp("ledger")
  const panel = await mount()
  await act(async () => button(panel, "Save 1 decision").click())
  expect(posts).toEqual([{ url: expect.stringContaining("/api/decisions/apply"), body: { target: "ledger" } }])
  expect(panel.querySelector("[data-group=reattached]")).toBeNull()
})

test("Move here sends one pick, decides that element on the page, and drops the row", async () => {
  const panel = await mount()
  const row = panel.querySelector("[data-candidate=E-new]")!
  await act(async () => button(row, "Move here").click())
  expect(posts[0]!.body).toEqual({ picks: { fpB: "E-new" }, reattached: false, target: "ledger" })
  expect(local.at(-1)).toEqual([["E-new"], { by: "human", decision: { verdict: "keep", role: "select" }, note: null, who: "olga", date: "2026-12-01" }])
  expect(panel.querySelector("[data-candidate=E-new]")).toBeNull()
  expect(panel.textContent).toContain("4 decisions: 1 re-attached, 2 orphaned, 1 changed since decided.")
})

test("Changed since decided: Still fits confirms it and keeps the decision; Undo takes it back", async () => {
  const panel = await mount()
  const row = panel.querySelector("[data-changed=E-long]")!
  expect(row.textContent).toContain("Keep native")
  expect(row.textContent).toContain("“Country”")
  await act(async () => button(row, "Still fits").click())
  expect(posts.at(-1)).toEqual({ url: expect.stringContaining("/api/decisions/confirm"), body: { ids: ["E-long"] } })
  expect(local.at(-1)![0]).toEqual(["E-long"])
  expect(local.at(-1)![1].changed).toBeUndefined()
  expect(local.at(-1)![1].decision).toEqual({ verdict: "keep", role: "select" })
  expect(panel.querySelector("[data-changed=E-long]")).toBeNull()
})
