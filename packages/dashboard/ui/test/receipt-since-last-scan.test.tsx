// @vitest-environment happy-dom
import { afterEach, beforeAll, expect, test } from "vitest"
import * as React from "react"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"

// The confidence receipt adds up to the badge and says which side of the bar it lands on; a payload
// made before receipts falls back to the reasons list. "Since the last scan" counts and lists what moved.

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
const mem = new Map<string, string>()
Object.defineProperty(window, "localStorage", { configurable: true, value: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, String(v)), removeItem: (k: string) => void mem.delete(k), clear: () => mem.clear() } })
let root: Root
let m: { Receipt: any; Conf: any; SinceLastScan: any; ElCtx: any; setApp: (a: string | null) => void }

const receipt = { certainty: "learned", certaintyText: "Learned from 6 decisions reviewers made on this rule.", steps: [
  { kind: "start", text: "Rule start: a clickable div", delta: 0.7, total: 0.7 },
  { kind: "evidence", text: "Has a button role", delta: 0.1, total: 0.8 },
  { kind: "cap", text: "Close call with Link", delta: -0.05, total: 0.75 },
] }
const el = (id: string, o: object = {}) => ({ id, target: "ledger", file: `ledger/src/${id}.tsx`, line: 4, element: "div", label: "Open", confidence: 0.75, decided: null, reasons: [{ text: "Has a button role", delta: 0.1 }], ...o })
const evals = [el("a1", { receipt }), el("a2"), el("b1", { target: "shop", label: "Buy" })]
const move = (id: string, target: string, o: object = {}) => ({ id, target, file: `${target}/src/${id}.tsx`, line: 4, element: "div", change: "moved",
  before: { confidence: 0.92, rec: "Button", ready: true, decided: false }, after: { confidence: 0.75, rec: "Link", ready: false, decided: false },
  causes: [{ cause: "evidence", text: "New: Close call with Link (−5)" }, { cause: "rules", text: "A setting changed." }], ...o })

beforeAll(async () => {
  const data = document.createElement("script")
  data.id = "dsa-data"; data.type = "application/json"
  data.textContent = JSON.stringify({
    serve: false, label: "Acme", targets: [{ name: "ledger" }, { name: "shop" }],
    runs: [{ run_id: "r1", taken_at: "2026-12-01T10:00:00Z" }, { run_id: "r2", taken_at: "2026-12-02T10:00:00Z" }],
    elements: { threshold: 0.9, evals, questions: [], patterns: [], diff: { from: "r1", to: "r2", unchanged: 7, moves: [
      move("a1", "ledger"),
      move("b1", "shop", { before: { confidence: 0.5, rec: "Link", ready: false, decided: false }, after: { confidence: 0.6, rec: "Link", ready: false, decided: false }, causes: [{ cause: "learned", text: "Rule learned." }] }),
      { id: "n1", target: "ledger", file: "ledger/src/n1.tsx", line: 1, element: "a", change: "new", causes: [] },
      { id: "g1", target: "ledger", file: "ledger/src/g1.tsx", line: 1, element: "a", change: "gone", causes: [] },
    ] } },
  })
  document.head.append(data)
  const shared = await import("@/views/elements/shared")
  m = { setApp: (await import("@/lib/app")).setApp, Receipt: shared.Receipt, Conf: shared.Conf, ElCtx: shared.ElCtx, SinceLastScan: (await import("@/views/elements/SinceLastScan")).SinceLastScan }
})

afterEach(async () => {
  if (root) await act(async () => root.unmount())
  document.body.innerHTML = ""
  m.setApp(null)
})

const opened: string[] = []
async function mount(node: React.ReactNode) {
  const host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  const byId = new Map<string, any>(evals.map(e => [e.id, e]))
  await act(async () => root.render(<m.ElCtx.Provider value={{ th: 0.9, byId, openCode: (id: string) => opened.push(id) }}>{node}</m.ElCtx.Provider>))
  return host
}

test("receipt: each step with its running total, a total row equal to the score, the verdict and the certainty word", async () => {
  const host = await mount(<m.Receipt e={evals[0]} />)
  const rows = [...host.querySelectorAll("[data-slot=receipt] tbody tr")]
  expect(rows).toHaveLength(4)
  expect(rows[1]!.textContent).toContain("+10")
  expect(rows[1]!.textContent).toContain("80%")
  expect(rows[2]!.textContent).toContain("−5")
  const total = rows.at(-1)!.textContent!
  expect(total).toContain("=")
  expect(total).toContain("75%")
  expect(total).toContain("A person decides: under the 90% bar.")
  expect(host.textContent).toContain("Learned")
  expect(host.textContent).toContain(receipt.certaintyText)
})

test("receipt: a payload without receipts shows the reasons list instead", async () => {
  const host = await mount(<m.Receipt e={evals[1]} />)
  expect(host.querySelector("[data-slot=receipt]")).toBeNull()
  expect(host.textContent).toContain("Has a button role")
})

test("since the last scan: counts moves, band crossings, new and gone for the chosen app, and lists the moves", async () => {
  m.setApp("ledger")
  const host = await mount(<m.SinceLastScan />)
  const panel = host.querySelector("[data-slot=since-last-scan]")!
  expect(panel.textContent).toMatch(/1 element moved since the scan on .*2026.*: 1 crossed the ready bar, 1 new, 1 gone\./)
  await act(async () => (panel.querySelector("button") as HTMLButtonElement).click())
  const rows = [...panel.querySelectorAll("tbody tr")]
  expect(rows).toHaveLength(1)
  expect(rows[0]!.textContent).toContain("“Open”")
  expect(rows[0]!.textContent).toContain("92% → 75%")
  expect(rows[0]!.textContent).toContain("Now a person decides")
  expect(rows[0]!.textContent).toContain("Button → Link")
  expect([...rows[0]!.querySelectorAll("[data-cause]")].map(b => b.textContent)).toEqual(["Evidence", "Rules or settings"])
  await act(async () => (rows[0]!.querySelector("td button") as HTMLButtonElement).click())
  expect(opened).toContain("a1")
})

test("score badge: the certainty word sits beside the number, with its sentence as the tooltip; none without a receipt", async () => {
  const host = await mount(<><m.Conf c={0.75} rc={receipt} /><m.Conf c={0.5} /></>)
  const word = host.querySelector("[data-certainty=learned]")!
  expect(word.textContent).toBe("75%Learned")
  expect(word.querySelector("[title]")!.getAttribute("title")).toBe(receipt.certaintyText)
  expect(host.querySelectorAll("[data-certainty]")).toHaveLength(1)
})
