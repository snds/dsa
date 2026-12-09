import * as React from "react"
import { Button } from "@unicron/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@unicron/ui/collapsible"
import { ToggleGroup, ToggleGroupItem } from "@unicron/ui/toggle-group"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@unicron/ui/table"
import { Note, SectionTitle, Stat } from "@/components/bits"
import { D, fmtDT, short, SYS } from "@/lib/dsa"
import { readStaged, unstage, useStaged } from "@/lib/staged"
import { stagedDecided } from "@/lib/answer"
import { decideNow, ElCtx, ElementRow, sameDecision, type PickerTarget } from "./shared"
import { StagedBar } from "./StagedBar"
import { Picker } from "./Picker"
import { Lightbox } from "./Lightbox"
import { CodeViewer } from "./CodeViewer"
import { Destination } from "./Destination"
import { ByComponent } from "./ByComponent"
import { SinceLastScan } from "./SinceLastScan"
import { LostDecisions } from "./LostDecisions"
import { NO_HOME, destinations, matches as byStatus, styleName, unitsFor, type Unit } from "./units"
import { useApp, routePath } from "@/lib/app"

const VIEW = "dsa.elements.view"

/** Below this, the crawler's best on-page match may be a different element (shared classes, no shared label). */
export const SHOT_MIN = 0.8

// Once per page: a screenshot that may show another element is not evidence. Keep it aside, with its score, for the "why".
// A photo that shows nothing (blank) or something else (covered) isn't evidence either: keep it aside, and say which.
for (const e of D.elements?.evals ?? []) {
  if (e.shot && (e.shot.blank || e.shot.covered)) { e.badShot = e.shot; e.shot = null }
  else if (e.shot && !e.shot.tagged && e.shot.match < SHOT_MIN) { e.weakShot = e.shot; e.shot = null }
}

/**
 * Element review, grouped by where each decision lands: a system component (Button, Item…),
 * "No home yet", or "Keep native". Status is a filter over those groups (needs you, ready,
 * decided), so every card is listed once. A card names a design pattern and the decision it needs.
 */
/**
 * Element Review's shared state (the elements by id, the picker, lightbox and code viewer) for any
 * screen that answers places: Element Review itself, and the issue page for a question.
 */
export function useElementsScope() {
  const E = D.elements, th = E.threshold
  const [, bump] = React.useState(0)
  const refresh = () => bump(x => x + 1)
  const byId = React.useMemo(() => new Map<string, any>(E.evals.map((e: any) => [e.id, e])), [E])
  const [picker, setPicker] = React.useState<PickerTarget | null>(null)
  const [lb, setLb] = React.useState<{ ids: string[]; i: number; decision?: any } | null>(null)
  const [code, setCode] = React.useState<string | null>(null)
  const applyLocal = (ids: string[], decided: any) => { for (const id of ids) { const e = byId.get(id); if (!e) continue; if (decided) e.decided = decided; else delete e.decided; e.needsHuman = !e.decided && e.confidence < th } }
  const ctx = { th, byId, applyLocal, refresh, openPicker: setPicker, openLightbox: (ids: string[], i: number, decision?: any) => setLb({ ids, i, decision }), openCode: setCode }
  const dialogs = (
    <>
      {picker && <Picker target={picker} onClose={() => setPicker(null)} />}
      {lb && <Lightbox ids={lb.ids} start={lb.i} decision={lb.decision} onClose={() => setLb(null)} />}
      {code && <CodeViewer id={code} onClose={() => setCode(null)} />}
    </>
  )
  return { E, th, byId, applyLocal, ctx, dialogs }
}

/** Answer some places outside Element Review (the issue page): the same batches, answers, notes and undo. */
export function AnswerPlaces({ ids }: { ids: string[] }) {
  const { E, ctx, dialogs } = useElementsScope()
  const want = new Set(ids)
  const evals = E.evals.filter((e: any) => want.has(e.id))
  if (!evals.length) return null
  return (
    <ElCtx.Provider value={ctx}>
      <ByComponent evals={evals} rail={false} />
      {!D.serve && <StagedBar />}
      {dialogs}
    </ElCtx.Provider>
  )
}

export function Elements() {
  const { E, th, byId, applyLocal, ctx, dialogs } = useElementsScope()
  // The app chosen in the header. All apps: every question at once, since one question can cover the
  // same pattern in several apps and one answer settles it everywhere; splitting it per app would ask twice.
  const target = useApp()
  // One review screen, by component, in dsa serve and on a published copy alike. The older "by question"
  // cards stay reachable with #elements/question while the redesign replaces them.
  const [view, setView] = React.useState<"component" | "question">(() => (routePath().endsWith("/question") ? "question" : "component"))
  const chooseView = (v: "component" | "question") => setView(v)
  // A published copy: answers staged in this browser show on their places until a scan holds them.
  React.useState(() => { if (!D.serve) for (const x of readStaged()) if (!x.pattern) applyLocal(x.ids.filter(id => !byId.get(id)?.decided), stagedDecided(x.decision, x.note)) })

  const mine = E.evals.filter((e: any) => !target || e.target === target)
  const unused = mine.filter((e: any) => e.exception === "unused")
  const deferred = mine.filter((e: any) => e.exception && e.exception !== "unused" && e.exception !== "lab").length
  const lab = mine.filter((e: any) => e.exception === "lab").length
  // A question can cover several apps: it belongs to every app it holds an element of.
  const held = mine.filter((e: any) => e.evidenceCap && !e.exception).length
  const qs = E.questions.filter((q: any) => !target || q.ids.some((id: string) => byId.get(id)?.target === target))

  const staged = useStaged()
  const stagedKeys = new Set(staged.map(x => x.key))
  // A staged decision that the repo now holds (applied with dsa decide --file, then republished) is done.
  React.useEffect(() => {
    if (D.serve) return
    for (const x of staged) {
      const ids = x.pattern ? E.evals.filter((e: any) => e.styleKey === x.pattern || e.styleSig === x.pattern).map((e: any) => e.id) : x.ids
      if (ids.length && ids.every((id: string) => sameDecision(byId.get(id)?.decided?.decision, x.decision))) unstage(x.key)
    }
  }, [staged, E, byId])

  const units = unitsFor(mine, qs, byId, stagedKeys)
  // A decision is one a person can make now: a card with an element whose photo and proposal are both
  // real (the same rule Label Review offers by). Open cards with none wait for evidence, apart, so
  // "Needs you" and "Need a decision" are one number.
  const matches = (u: Unit, show: string) =>
    show === "open" ? u.status === "open" && u.items.some(decideNow)
    : show === "evidence" ? u.status === "open" && !u.items.some(decideNow)
    : byStatus(u, show)
  const count = (show: string) => units.filter(u => matches(u, show)).length
  const decidableIn = units.filter(u => matches(u, "open"))
  const decideNowCount = mine.filter(decideNow).length
  const waiting = units.filter(u => u.status === "open").flatMap(u => u.items).filter((e: any) => !e.decided && !decideNow(e)).length
  const elementsIn = (show: string) => units.filter(u => matches(u, show)).reduce((a, u) => a + u.items.length, 0)
  const [show, setShow] = React.useState(() => (count("open") ? "open" : count("evidence") ? "evidence" : "all"))
  // A card stays where it was when the filter was set, so answering one under "Needs you" doesn't
  // make it vanish mid-review. Changing the filter re-sorts.
  const [kept, setKept] = React.useState<Set<string>>(() => new Set(units.filter(u => matches(u, show)).map(u => u.key)))
  const pick = (v: string[]) => { if (!v[0]) return; setShow(v[0]); setKept(new Set(units.filter(u => matches(u, v[0])).map(u => u.key))) }
  const shown = units.filter(u => kept.has(u.key) || matches(u, show))
  const dests = destinations(units).map(d => ({ d, units: d.units.filter(u => shown.includes(u)) })).filter(x => x.units.length)
  const [closed, setClosed] = React.useState<Set<string>>(new Set())
  const setOpen = (home: string, open: boolean) => setClosed(c => { const n = new Set(c); if (open) n.delete(home); else n.add(home); return n })
  const gaps = units.filter(u => u.home === NO_HOME && u.status !== "decided")
  const filters = [["open", "Needs you"], ["evidence", "Needs evidence"], ...(!D.serve && count("staged") ? [["staged", "Staged"]] : []), ["ready", "Ready"], ["decided", "Decided"], ["all", "All"]] as [string, string][]

  const viewSwitch = (
    <ToggleGroup aria-label="Group by" value={[view]} onValueChange={(v: string[]) => v[0] && chooseView(v[0] as "component" | "question")} variant="outline" size="sm">
      <ToggleGroupItem value="component">By component</ToggleGroupItem>
      <ToggleGroupItem value="question">By question</ToggleGroupItem>
    </ToggleGroup>
  )
  if (view === "component") return (
    <ElCtx.Provider value={ctx}>
      <div className="flex flex-col gap-4">
        <SinceLastScan />
        <LostDecisions />
        <p className="text-xs text-muted-foreground">Every place in the app, by the component it goes to, then its settings, then shared styles.</p>
        <ByComponent evals={mine} />
        <Housekeeping unused={unused} mine={mine} />
        {!D.serve && <StagedBar />}
      </div>
      {dialogs}
    </ElCtx.Provider>
  )

  return (
    <ElCtx.Provider value={ctx}>
      <div className="flex flex-col">
        <div className="mb-4">{viewSwitch}</div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <Stat label="Need a decision" value={decidableIn.length} detail={`${decideNowCount} element${decideNowCount === 1 ? "" : "s"} you can decide now`} active={show === "open"} onClick={() => pick(["open"])} />
          <Stat label="Needs evidence" value={waiting} detail="elements no one can decide yet: each card says what's missing" active={show === "evidence"} onClick={() => pick(["evidence"])} />
          <Stat label="Ready to migrate" value={elementsIn("ready")} detail={`At or above ${Math.round(th * 100)}%, seen and drawn, in ${count("ready")} groups`} active={show === "ready"} onClick={() => pick(["ready"])} />
          <Stat label="Decided" value={elementsIn("decided")} detail={staged.length && !D.serve ? `${staged.length} staged in this browser` : `${count("decided")} decisions`} active={show === "decided"} onClick={() => pick(["decided"])} />
          <Stat label={`No ${SYS} home yet`} value={gaps.reduce((a, u) => a + u.items.length, 0)} detail={`${gaps.length} pattern${gaps.length === 1 ? "" : "s"} to propose or map`} />
        </div>
        <div className="mt-3 flex flex-col gap-3"><SinceLastScan /><LostDecisions /></div>

        {held > 0 && <Note className="mt-3 text-xs">{held} element{held === 1 ? " the scanner was sure of is" : "s the scanner was sure of are"} held under {Math.round(th * 100)}% until a person can see {held === 1 ? "it" : "them"}: a photo in the app, and the proposal drawn exactly. Each card says what's missing.</Note>}
        {/* The filter stays in reach while the groups scroll. */}
        <div className="sticky top-0 z-10 -mx-1 mt-6 mb-4 flex flex-wrap items-center gap-2 bg-background/95 px-1 py-2 backdrop-blur">
          <ToggleGroup aria-label="Show" value={[show]} onValueChange={pick} variant="outline" size="sm">
            {filters.map(([v, l]) => <ToggleGroupItem key={v} value={v}>{l} <span className="tabular-nums text-muted-foreground">{count(v)}</span></ToggleGroupItem>)}
          </ToggleGroup>
          <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setClosed(closed.size ? new Set() : new Set(dests.map(x => x.d.home)))}>{closed.size ? "Expand all" : "Collapse all"}</Button>
        </div>
        {!D.serve && count("open") > 0 && <Note className="-mt-2 mb-4 text-xs">Read-only snapshot: Approve, Change and Ignore stage a decision in this browser. Download them from the bar at the bottom and apply them with <code className="font-mono">dsa decide --file</code>.</Note>}

        <div className="flex flex-col gap-6">
          {dests.map(({ d, units }) => <Destination key={d.home} d={d} units={units} open={!closed.has(d.home)} onOpenChange={v => setOpen(d.home, v)} />)}
          {!dests.length && <Note>{show === "open" ? "Nothing waiting on a decision." : "Nothing matches this filter."}</Note>}
        </div>

        <Housekeeping unused={unused} mine={mine} />
        <Note className="mt-8 text-xs">How these are made: each element is read from the code and matched to {SYS}. Confidence is the scanner’s score, adjusted by what reviewers decided before; below {Math.round(th * 100)}% a person decides. {E.shotsTaken ? `Screenshots from ${fmtDT(E.shotsTaken)}; matches under ${Math.round(SHOT_MIN * 100)}% aren’t shown.` : "No screenshots yet (dsa setup turns them on)."} {E.rendered ? `${SYS} rendered from ${E.rendered.source}.` : ""}{deferred ? ` ${deferred} elements sit in temporary or allowed exceptions and aren’t listed.` : ""}{lab ? ` ${lab} elements are on lab pages (specimens, not product UI) and aren’t listed.` : ""}</Note>
        {!D.serve && <StagedBar />}
      </div>
      {dialogs}
    </ElCtx.Provider>
  )
}

/** Unused code and shared styles: useful, but not decisions. Folded at the end. */
function Housekeeping({ unused, mine }: { unused: any[]; mine: any[] }) {
  const E = D.elements
  const styles = E.patterns.filter((p: any) => mine.some((e: any) => e.styleKey === p.key || e.styleSig === p.key))
  if (!unused.length && !styles.length) return null
  return (
    <>
      <SectionTitle>Housekeeping</SectionTitle>
      <Card><CardContent className="flex flex-col divide-y">
        {unused.length > 0 && (
          <Fold title="Unused code" meta={`${unused.length} element${unused.length > 1 ? "s" : ""} in files nothing renders`}>
            <Note className="mb-2 text-xs">Nothing the app renders imports these files, so they aren’t reviewed. Delete them, or wire them back in.</Note>
            {(() => { const m = new Map<string, any[]>(); for (const e of unused) m.set(e.file, [...(m.get(e.file) ?? []), e]); return [...m].sort((a, b) => b[1].length - a[1].length).map(([f, items]) => <Fold key={f} title={<span className="font-mono">{short(f)}</span>} meta={`${items.length}`}>{items.map(e => <ElementRow key={e.id} e={e} />)}</Fold>) })()}
          </Fold>
        )}
        {styles.length > 0 && (
          <Fold title="Shared styles" meta={`${styles.length} looks reused across elements`}>
            <Note className="mb-2 text-xs">The same classes on several elements: a house component in all but name. One answer can cover all of them.</Note>
            <Table>
              <TableHeader><TableRow><TableHead>What it is</TableHead><TableHead className="text-right">Uses</TableHead><TableHead className="text-right">Files</TableHead><TableHead>Becomes</TableHead></TableRow></TableHeader>
              <TableBody>{styles.map((p: any) => (
                <TableRow key={p.key}>
                  <TableCell className="whitespace-normal"><span className="font-medium">{p.title || "Elements with the same look"}</span>{styleName(p.named ? p.key : null) && <span className="ml-2 font-mono text-xs text-muted-foreground">{p.key}</span>}{!p.named && <span className="ml-2 text-xs text-muted-foreground">same classes</span>}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.n}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.files}</TableCell>
                  <TableCell className="whitespace-normal text-sm">{p.recs.map((r: any) => `${r.rec}${p.recs.length > 1 ? ` ×${r.n}` : ""}`).join(", ")}</TableCell>
                </TableRow>
              ))}</TableBody>
            </Table>
          </Fold>
        )}
      </CardContent></Card>
    </>
  )
}

function Fold({ title, meta, children }: { title: React.ReactNode; meta: string; children: React.ReactNode }) {
  return (
    <Collapsible className="py-2">
      <CollapsibleTrigger className="flex min-w-0 items-baseline gap-2 text-left text-sm underline-offset-4 hover:underline"><b className="font-medium">{title}</b><span className="text-xs text-muted-foreground">{meta}</span></CollapsibleTrigger>
      <CollapsibleContent className="mt-2">{children}</CollapsibleContent>
    </Collapsible>
  )
}
