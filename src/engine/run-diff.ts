import { describe } from './classify.js';
import { effectiveRec } from './identity.js';
import type { ElementEval } from './elements.js';
import { receiptOf } from './receipt.js';
import { openStore } from './store.js';

/**
 * What moved since the last run (review recommendation): for each element, its score, verdict and
 * band before and after, and why, in the order a person would check:
 *
 *   code      — the element itself was edited (it carries a decision re-attached from its old fingerprint)
 *   decision  — a decision was recorded, changed or removed
 *   learned   — reviewers' decisions on other elements moved the rule (calibration)
 *   evidence  — a nudge or cap appeared or went away (a screenshot arrived, a close call resolved)
 *   rules     — the recommendation changed with no other cause on file: a rule or setting changed
 *
 * New and gone elements are listed too. Elements that didn't move are counted, not listed.
 */

export type Cause = 'code' | 'decision' | 'learned' | 'evidence' | 'rules';

export interface Move {
  id: string;
  target: string;
  file: string;
  line: number;
  element: string;
  change: 'new' | 'gone' | 'moved';
  before?: { confidence: number; rec: string; ready: boolean; decided: boolean } | undefined;
  after?: { confidence: number; rec: string; ready: boolean; decided: boolean } | undefined;
  causes: { cause: Cause; text: string }[];
}

export interface RunDiff { from: string | null; to: string | null; moves: Move[]; unchanged: number }

const pct = (x: number) => `${Math.round(x * 100)}%`;
const snap = (e: ElementEval, threshold: number) => ({ confidence: e.confidence, rec: e.decided ? describe(e.decided.decision) : describe(e), ready: e.decided ? true : e.confidence >= threshold, decided: Boolean(e.decided) });

function stepTexts(e: ElementEval, threshold: number) {
  return new Map(receiptOf(e, threshold).steps.filter(s => s.kind !== 'start' && s.kind !== 'learned').map(s => [s.text, s.delta]));
}

export function diffEvals(prev: ElementEval[], cur: ElementEval[], threshold = 0.9): Omit<RunDiff, 'from' | 'to'> {
  const before = new Map(prev.map(e => [e.id, e]));
  const seen = new Set<string>();
  const moves: Move[] = [];
  let unchanged = 0;
  for (const e of cur) {
    // An edited element has a new id; its re-attached decision names the old fingerprint.
    const fromId = e.decided?.reattached ? `E-${e.decided.reattached.from}` : e.id;
    const p = before.get(e.id) ?? before.get(fromId);
    if (!p) { moves.push({ id: e.id, target: e.target, file: e.file, line: e.line, element: e.element, change: 'new', after: snap(e, threshold), causes: [] }); continue; }
    seen.add(p.id);
    const causes: Move['causes'] = [];
    if (p.id !== e.id) causes.push({ cause: 'code', text: `The element was edited (was ${p.id}); its decision followed it.` });
    const pd = p.decided ? describe(p.decided.decision) : undefined, cd = e.decided ? describe(e.decided.decision) : undefined;
    if (pd !== cd) causes.push({ cause: 'decision', text: cd && pd ? `Decision changed: ${pd} → ${cd}.` : cd ? `Decided by ${e.decided!.by}: ${cd}.` : `Decision removed (was ${pd}).` });
    // Once decided, the score decides nothing: its nudges and caps are no longer worth listing.
    const scored = !e.decided;
    const pn = p.calibrated?.n ?? 0, cn = e.calibrated?.n ?? 0;
    if (scored && (pn !== cn || (p.calibrated?.agree ?? 0) !== (e.calibrated?.agree ?? 0))) causes.push({ cause: 'learned', text: `Rule ${e.ruleId} learned from reviewers: ${pn} → ${cn} decision(s) on file.` });
    if (scored && (p.calibration?.status !== e.calibration?.status || p.calibration?.n !== e.calibration?.n)) causes.push({ cause: 'learned', text: `Label measurement ${e.calibration?.status === 'calibrated' ? `now from ${e.calibration.n} label(s)` : 'no longer applies'}.` });
    if (scored) {
      const ps = stepTexts(p, threshold), cs = stepTexts(e, threshold);
      for (const [t, d] of cs) if (!ps.has(t)) causes.push({ cause: 'evidence', text: `New: ${t} (${d > 0 ? '+' : ''}${Math.round(d * 100)})` });
      for (const [t, d] of ps) if (!cs.has(t)) causes.push({ cause: 'evidence', text: `Gone: ${t} (was ${d > 0 ? '+' : ''}${Math.round(d * 100)})` });
    }
    const recChanged = describe(effectiveRec(p)) !== describe(effectiveRec(e));
    const confChanged = Math.abs(p.confidence - e.confidence) >= 0.005;
    if (!recChanged && !confChanged && !causes.length) { unchanged++; continue; }
    if (!causes.length) causes.push({ cause: 'rules', text: `${recChanged ? `Recommendation ${describe(effectiveRec(p))} → ${describe(effectiveRec(e))}` : `Score ${pct(p.confidence)} → ${pct(e.confidence)}`} with no other cause on file: a rule, a setting or the system's components changed.` });
    moves.push({ id: e.id, target: e.target, file: e.file, line: e.line, element: e.element, change: 'moved', before: snap(p, threshold), after: snap(e, threshold), causes });
  }
  for (const p of prev) if (!seen.has(p.id)) moves.push({ id: p.id, target: p.target, file: p.file, line: p.line, element: p.element, change: 'gone', before: snap(p, threshold), causes: [] });
  // Band changes first (ready ↔ needs a person), then the biggest score moves.
  const band = (m: Move) => (m.before && m.after && m.before.ready !== m.after.ready ? 0 : 1);
  moves.sort((a, b) => band(a) - band(b) || Math.abs((b.after?.confidence ?? 0) - (b.before?.confidence ?? 0)) - Math.abs((a.after?.confidence ?? 0) - (a.before?.confidence ?? 0)) || a.file.localeCompare(b.file) || a.line - b.line);
  return { moves, unchanged };
}

/** The two latest runs' element reviews, compared. */
export async function latestDiff(dataDir: string, target?: string, threshold = 0.9): Promise<RunDiff> {
  const store = await openStore(dataDir, 'review');
  try {
    const runs = (await store.all<any>('select run_id from runs order by taken_at desc limit 2')).map(r => r.run_id as string);
    const [to, from] = [runs[0] ?? null, runs[1] ?? null];
    const load = async (run: string | null) => run
      ? (await store.all<any>(`select data from element_evals where run_id=$1 ${target ? 'and target=$2' : ''}`, target ? [run, target] : [run])).map(r => (typeof r.data === 'string' ? JSON.parse(r.data) : r.data) as ElementEval)
      : [];
    if (!from) return { from, to, moves: [], unchanged: (await load(to)).length };
    return { from, to, ...diffEvals(await load(from), await load(to), threshold) };
  } finally { store.close(); }
}
