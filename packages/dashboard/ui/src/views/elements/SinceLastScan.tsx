import * as React from "react"
import { cn } from "@unicron/ui"
import { Badge } from "@unicron/ui/badge"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@unicron/ui/collapsible"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@unicron/ui/table"
import { CaretDownIcon, CaretRightIcon } from "@/components/icons"
import { D, fmtDT, short } from "@/lib/dsa"
import { useApp } from "@/lib/app"
import { nameOf, useEl } from "./shared"

/** The causes the engine names (run-diff.ts), as a person would say them. Order is the order to check. */
export const CAUSE: Record<string, string> = { code: "Edited", decision: "Decision", learned: "Learned", evidence: "Evidence", rules: "Rules or settings" }

/** One row of the engine's run diff (run-diff.ts Move), as the report payload carries it. */
type Snap = { confidence: number; rec: string; ready: boolean; decided: boolean }
type Move = { id: string; target: string; file: string; line: number; element: string; change: "new" | "gone" | "moved"; before?: Snap; after?: Snap; causes: { cause: string; text: string }[] }
type Moved = Move & { before: Snap; after: Snap }

const pct = (x?: number) => (x == null ? "–" : `${Math.round(x * 100)}%`)
const crossed = (m: Move) => Boolean(m.before && m.after && m.before.ready !== m.after.ready)

/**
 * What moved in the element review since the scan before this one, and why (engine run-diff.ts):
 * one row per element whose score or recommendation changed, with the causes on file. Band crossings
 * (ready ↔ a person decides) come first, as the engine sorts them. New and gone elements are counted,
 * not listed: they have no "before" to compare. Nothing shows on a first scan.
 */
export function SinceLastScan() {
  const diff = D.elements?.diff
  const app = useApp()
  const { byId, openCode } = useEl()
  const [open, setOpen] = React.useState(false)
  if (!diff) return null
  const mine = (diff.moves as Move[]).filter(m => !app || m.target === app)
  const moved = mine.filter((m): m is Moved => m.change === "moved" && Boolean(m.before && m.after))
  const added = mine.filter(m => m.change === "new").length
  const gone = mine.filter(m => m.change === "gone").length
  const bands = moved.filter(crossed).length
  const at = ((D.runs ?? []) as { run_id: string; taken_at: string }[]).find(r => r.run_id === diff.from)?.taken_at
  const when = at ? `the scan on ${fmtDT(at)}` : "the last scan"
  const extra = [bands && `${bands} crossed the ready bar`, added && `${added} new`, gone && `${gone} gone`].filter(Boolean).join(", ")
  const summary = moved.length
    ? `${moved.length} element${moved.length === 1 ? "" : "s"} moved since ${when}${extra ? `: ${extra}` : ""}.`
    : `Nothing moved since ${when}${extra ? ` (${extra})` : ""}.`

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="rounded-lg border" data-slot="since-last-scan">
      <CollapsibleTrigger disabled={!moved.length} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm disabled:cursor-default">
        {moved.length > 0 && (open ? <CaretDownIcon className="size-4 shrink-0 text-muted-foreground" /> : <CaretRightIcon className="size-4 shrink-0 text-muted-foreground" />)}
        <b className="font-medium">Since the last scan</b>
        <span className="text-muted-foreground">{summary}</span>
      </CollapsibleTrigger>
      {moved.length > 0 && (
        <CollapsibleContent className="border-t px-3 pb-3">
          <Table>
            <TableHeader><TableRow><TableHead>Element</TableHead><TableHead className="text-right">Score</TableHead><TableHead>Recommendation</TableHead><TableHead>Why</TableHead></TableRow></TableHeader>
            <TableBody>{moved.map(m => {
              const e = byId.get(m.id)
              const recChanged = m.before.rec !== m.after.rec
              return (
                <TableRow key={m.id} data-crossed={crossed(m) || undefined} className="align-top">
                  <TableCell className="whitespace-normal">
                    <span className="font-medium">{e ? nameOf(e) : m.element}</span>{" "}
                    <button type="button" className="font-mono text-xs text-muted-foreground underline-offset-4 hover:underline" onClick={() => openCode(m.id)}>{short(m.file)}:{m.line}</button>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right font-mono text-xs tabular-nums">
                    {pct(m.before.confidence)} → <span className={cn(crossed(m) && "font-semibold")}>{pct(m.after.confidence)}</span>
                    {crossed(m) && <div className="font-sans text-muted-foreground">{m.after.ready ? "Now ready" : "Now a person decides"}</div>}
                  </TableCell>
                  <TableCell className="whitespace-normal text-sm">{recChanged ? <>{m.before.rec} → <b className="font-medium">{m.after.rec}</b></> : <span className="text-muted-foreground">{m.after.rec}</span>}</TableCell>
                  <TableCell className="whitespace-normal">
                    <ul className="flex flex-col gap-1">{m.causes.map((c, i) => (
                      <li key={i} className="flex items-baseline gap-2 text-sm"><Badge variant="outline" data-cause={c.cause} className="shrink-0">{CAUSE[c.cause] ?? c.cause}</Badge><span>{c.text}</span></li>
                    ))}</ul>
                  </TableCell>
                </TableRow>
              )
            })}</TableBody>
          </Table>
          {diff.unchanged > 0 && !app && <p className="mt-2 text-xs text-muted-foreground">{diff.unchanged} element{diff.unchanged === 1 ? "" : "s"} didn't move.</p>}
        </CollapsibleContent>
      )}
    </Collapsible>
  )
}
