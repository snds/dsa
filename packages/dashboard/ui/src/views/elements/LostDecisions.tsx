import * as React from "react"
import { Badge } from "@unicron/ui/badge"
import { Button } from "@unicron/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@unicron/ui/collapsible"
import { CaretDownIcon, CaretRightIcon } from "@/components/icons"
import { Code } from "@/components/bits"
import { D, api, say, short } from "@/lib/dsa"
import { useApp } from "@/lib/app"
import { nameOf, useEl } from "./shared"

/** A decision whose element changed (engine reattach.ts), as the report payload carries it. */
type Candidate = { id: string; file: string; line: number; matched: string[]; differs: string[]; text?: string | null; key?: string | null }
type Lost = {
  target: string
  status: "reattached" | "suggested" | "orphan"
  why: string
  /** The element it re-attached to (reattached only). */
  to: string | null
  decision: { fingerprint: string; value: unknown; element: string; file: string; line: number; text: string | null; key?: string | null; rec: string; by: string; who: string | null; date: string | null; note: string | null }
  candidates: Candidate[]
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
/** A decided element that changed past the 700 characters its fingerprint reads (engine elements.ts). */
type Rec = { verdict: string; role?: string; use?: string; props?: Record<string, unknown> }
type Decided = { by: string; decision: Rec; note?: string | null; who?: string | null; date?: string | null; changed?: { why: string } }
type Changed = { id: string; target: string; file: string; line: number; label?: string; decided: Decided & { changed: { why: string } } }

/** A decision's recommendation in words, as the engine's describe() writes it (classify.ts). */
const CHANGED_REC = (e: Changed) => { const d = e.decided.decision; return d.verdict === "ignore" ? "Ignored" : d.verdict === "gap" ? `gap (${d.role})` : d.verdict === "keep" ? "Keep native" : `${d.use}${d.props && Object.keys(d.props).length ? " " + Object.entries(d.props).map(([k, v]) => `${k}="${v}"`).join(" ") : ""}` }
const STATUS: Record<Lost["status"], string> = { reattached: "Re-attached", suggested: "To confirm", orphan: "Orphaned" }

/**
 * Decisions that lost their element: a decision is keyed by the element's fingerprint, which changes
 * when the element's own code changes. The run matches each lost decision again by identity
 * (reattach.ts): re-attached ones are already in effect and only need saving; a close or tied match
 * waits for a person to confirm; an orphan has no close match. In dsa serve, "Save" writes the
 * re-attached ones to the decisions file and "Move here" moves one decision onto the element a person
 * picks. A published copy is read-only and names the command instead. Nothing shows when none are lost.
 */
export function LostDecisions() {
  const app = useApp()
  const { byId, applyLocal, refresh, openCode } = useEl()
  const [open, setOpen] = React.useState(false)
  const [done, setDone] = React.useState<Set<string>>(new Set())
  const [busy, setBusy] = React.useState(false)
  const all = ((D.elements?.orphans ?? []) as Lost[]).filter(x => (!app || x.target === app) && !done.has(x.decision.fingerprint))
  // Still on their element, but it changed past the 700 characters the fingerprint reads (engine elements.ts).
  const changed = ([...byId.values()] as Changed[]).filter(e => e.decided?.changed && (!app || e.target === app) && !done.has(e.id))
  if (!all.length && !changed.length) return null
  const re = all.filter(x => x.status === "reattached")
  const ask = all.filter(x => x.status !== "reattached")
  const parts = [re.length && `${re.length} re-attached`, ask.filter(x => x.status === "suggested").length && `${ask.filter(x => x.status === "suggested").length} to confirm`, ask.filter(x => x.status === "orphan").length && `${ask.filter(x => x.status === "orphan").length} orphaned`, changed.length && `${changed.length} changed since decided`].filter(Boolean).join(", ")
  const finish = (fps: string[]) => setDone(d => new Set([...d, ...fps]))

  const saveReattached = async () => {
    setBusy(true)
    try {
      const r = await api("/api/decisions/apply", app ? { target: app } : {})
      finish(re.map(x => x.decision.fingerprint))
      say(`Saved ${plural(r.moved, "re-attached decision")}`)
    } catch (x) { say(x instanceof Error ? x.message : String(x), true) } finally { setBusy(false) }
  }
  const stillFits = async (e: Changed) => {
    setBusy(true)
    try {
      await api("/api/decisions/confirm", { ids: [e.id] })
      applyLocal([e.id], { ...e.decided, changed: undefined })
      finish([e.id])
      say("Kept the decision")
      refresh()
    } catch (x) { say(x instanceof Error ? x.message : String(x), true) } finally { setBusy(false) }
  }
  const undo = async (e: Changed) => {
    setBusy(true)
    try {
      await api("/api/undecide", { ids: [e.id] })
      applyLocal([e.id], null)
      finish([e.id])
      say("Decision undone: the element is back in review")
      refresh()
    } catch (x) { say(x instanceof Error ? x.message : String(x), true) } finally { setBusy(false) }
  }
  const moveTo = async (l: Lost, c: Candidate) => {
    setBusy(true)
    try {
      await api("/api/decisions/apply", { picks: { [l.decision.fingerprint]: c.id }, reattached: false, target: l.target })
      const d = l.decision
      applyLocal([c.id], { by: d.by, decision: d.value, note: d.note, who: d.who, date: d.date })
      finish([d.fingerprint])
      say(`Moved the decision to ${short(c.file)}:${c.line}`)
      refresh()
    } catch (x) { say(x instanceof Error ? x.message : String(x), true) } finally { setBusy(false) }
  }

  const where = (file: string, line: number, id?: string) => id && byId.has(id)
    ? <button type="button" className="font-mono text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" title="Open the code" onClick={() => openCode(id)}>{short(file)}:{line}</button>
    : <span className="font-mono text-xs text-muted-foreground">{short(file)}:{line}</span>
  const what = (l: Lost) => (
    <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
      <b className="font-medium">{l.decision.rec}</b>
      <span className="text-muted-foreground">for</span>
      <span>{l.decision.text ? `“${l.decision.text}”` : `<${l.decision.element}>`}</span>
      {l.decision.key && <code className="font-mono text-xs">{l.decision.key}</code>}
      <span className="text-xs text-muted-foreground">was {short(l.decision.file)}:{l.decision.line}{l.decision.who ? `, decided by ${l.decision.who}` : ""}{l.decision.date ? ` on ${l.decision.date.slice(0, 10)}` : ""}</span>
    </span>
  )

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="rounded-lg border" data-slot="lost-decisions">
      <CollapsibleTrigger className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm">
        {open ? <CaretDownIcon className="size-4 shrink-0 text-muted-foreground" /> : <CaretRightIcon className="size-4 shrink-0 text-muted-foreground" />}
        <b className="font-medium">Decisions that lost their element</b>
        <span className="text-muted-foreground">{plural(all.length + changed.length, "decision")}: {parts}.</span>
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-4 border-t px-3 py-3">
        <p className="text-xs text-muted-foreground">A decision is keyed by its element's fingerprint, which changes when the element's code changes. Each scan matches lost decisions again by tag, file, component, look, label and name.</p>

        {re.length > 0 && (
          <section className="flex flex-col gap-2" data-group="reattached">
            <div className="flex flex-wrap items-center gap-3">
              <h4 className="text-sm font-medium">Re-attached: already in effect, not yet saved</h4>
              {D.serve
                ? <Button size="sm" disabled={busy} onClick={saveReattached}>Save {plural(re.length, "decision")}</Button>
                : <span className="text-xs text-muted-foreground">Save them with <Code>dsa decisions --apply</Code></span>}
            </div>
            <ul className="flex flex-col divide-y">{re.map(l => {
              const e = l.to ? byId.get(l.to) : null
              return (
                <li key={l.decision.fingerprint} className="flex flex-col gap-0.5 py-1.5 text-sm">
                  {what(l)}
                  <span className="text-xs text-muted-foreground">Now on {e ? nameOf(e) : l.to} {e && where(e.file, e.line, e.id)}</span>
                </li>
              )
            })}</ul>
          </section>
        )}

        {ask.length > 0 && (
          <section className="flex flex-col gap-2" data-group="ask">
            <h4 className="text-sm font-medium">Needs a person</h4>
            {!D.serve && <p className="text-xs text-muted-foreground">Read-only snapshot: move a decision in <Code>dsa serve</Code>, or edit its fingerprint in the decisions file.</p>}
            <ul className="flex flex-col divide-y">{ask.map(l => (
              <li key={l.decision.fingerprint} className="flex flex-col gap-1.5 py-2 text-sm" data-status={l.status}>
                <div className="flex flex-wrap items-baseline gap-2"><Badge variant="outline">{STATUS[l.status]}</Badge>{what(l)}</div>
                <p className="text-xs text-muted-foreground">{l.why}</p>
                {l.candidates.length > 0 && (
                  <ul className="flex flex-col gap-1 pl-4">{l.candidates.map(c => {
                    const e = byId.get(c.id)
                    return (
                      <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1" data-candidate={c.id}>
                        <span>{c.text ? `“${c.text}”` : e ? nameOf(e) : c.id}</span>
                        {c.key && <code className="font-mono text-xs">{c.key}</code>}
                        {where(c.file, c.line, c.id)}
                        <span className="text-xs text-muted-foreground">{c.matched.length ? `same ${c.matched.join(", ")}` : "same tag only"}{c.differs.length ? `; ${c.differs.join(", ")} changed` : ""}</span>
                        {D.serve && <Button size="xs" variant="outline" disabled={busy} onClick={() => moveTo(l, c)}>Move here</Button>}
                      </li>
                    )
                  })}</ul>
                )}
              </li>
            ))}</ul>
          </section>
        )}
        {changed.length > 0 && (
          <section className="flex flex-col gap-2" data-group="changed">
            <h4 className="text-sm font-medium">Changed since decided: still applied, worth a look</h4>
            <p className="text-xs text-muted-foreground">The fingerprint reads an element's first 700 characters. These were edited further in, so the decision still matches them.</p>
            <ul className="flex flex-col divide-y">{changed.map(e => (
              <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 text-sm" data-changed={e.id}>
                <b className="font-medium">{CHANGED_REC(e)}</b>
                <span>{nameOf(e)}</span>
                {where(e.file, e.line, e.id)}
                {e.decided.date && <span className="text-xs text-muted-foreground">decided {e.decided.date}</span>}
                {D.serve
                  ? <span className="flex gap-2"><Button size="xs" variant="outline" disabled={busy} onClick={() => stillFits(e)}>Still fits</Button><Button size="xs" variant="ghost" disabled={busy} onClick={() => undo(e)}>Undo decision</Button></span>
                  : <span className="text-xs text-muted-foreground">Check it in <Code>dsa serve</Code></span>}
              </li>
            ))}</ul>
          </section>
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}
