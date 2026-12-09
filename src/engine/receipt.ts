import type { ElementEval } from './elements.js';

/**
 * The confidence receipt (review recommendation: "show the sum"). An element's confidence is built in
 * steps: the matching rule's starting score, each piece of evidence that nudged it, the caps that held
 * it down (close call, fit gate), what reviewers' past decisions taught the rule, a measurement on
 * labelled examples, and the cap for evidence a person can't see yet. Each of those is already on the
 * evaluation; this lays them out as one running sum that ends exactly at the stored confidence.
 *
 * If the steps on file don't add up to the stored confidence, the difference is shown as its own
 * line ("not itemised") instead of being folded in, so a gap in the record is visible, never hidden.
 *
 * Certainty says what kind of number it is:
 *   decided   — a person, agent or policy answered; the score no longer decides anything
 *   measured  — checked against labelled examples (labels.ts)
 *   learned   — the rule's start was replaced by reviewers' agreement on 5+ earlier decisions
 *   estimated — the rule's starting score plus stated nudges: a reasoned guess, not yet checked
 */

export type Certainty = 'decided' | 'measured' | 'learned' | 'estimated';
export type StepKind = 'start' | 'evidence' | 'cap' | 'learned' | 'measured' | 'evidence-cap' | 'not-itemised';

export interface ReceiptStep { kind: StepKind; text: string; delta: number; total: number }

export interface Receipt {
  steps: ReceiptStep[];
  confidence: number;
  threshold: number;
  ready: boolean;
  certainty: Certainty;
  /** One plain sentence on what the certainty means for this element. */
  certaintyText: string;
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const pct = (x: number) => `${Math.round(x * 100)}%`;

function kindOf(text: string): StepKind {
  if (/^Reviewers (accepted|kept)/.test(text)) return 'learned';
  if (/^(Close call|Fit gate|Unclear)/.test(text) || /one decision covers all/.test(text)) return 'cap';
  return 'evidence';
}

export function certaintyOf(e: Pick<ElementEval, 'decided' | 'calibration' | 'calibrated'>): Certainty {
  if (e.decided) return 'decided';
  if (e.calibration?.status === 'calibrated') return 'measured';
  if (e.calibrated && e.calibrated.n >= 5) return 'learned';
  return 'estimated';
}

export function receiptOf(e: ElementEval, threshold = 0.9): Receipt {
  const steps: ReceiptStep[] = [];
  const start = e.prior ?? e.score ?? e.confidence;
  let total = r2(start);
  steps.push({ kind: 'start', text: `Rule ${e.ruleId} starts at ${pct(start)}${e.calibrated ? ` (its own start was ${pct(e.calibrated.prior)} before reviewers' decisions)` : ''}.`, delta: 0, total });
  for (const r of e.reasons) {
    if (!r.delta) continue;
    total = r2(total + r.delta);
    steps.push({ kind: kindOf(r.text), text: r.text, delta: r2(r.delta), total });
  }
  // Before the evidence cap, the score was evidenceCap.from; that is what the steps above must reach.
  const beforeCap = e.evidenceCap ? e.evidenceCap.from : e.confidence;
  if (e.calibration?.status === 'calibrated' && Math.abs(beforeCap - total) >= 0.005) {
    const c = e.calibration;
    steps.push({ kind: 'measured', text: `Measured on ${c.n ?? '?'} labelled example(s)${c.pooled ? ' (pooled across rules)' : ''}: ${pct(c.precision ?? beforeCap)} of calls like this were right${c.ready ? ', inside the ready band' : ''}.`, delta: r2(beforeCap - total), total: r2(beforeCap) });
    total = r2(beforeCap);
  } else if (Math.abs(beforeCap - total) >= 0.005) {
    steps.push({ kind: 'not-itemised', text: 'Adjusted by a step that left no reason on file. The difference is shown so the sum still holds; report it if you see it.', delta: r2(beforeCap - total), total: r2(beforeCap) });
    total = r2(beforeCap);
  }
  if (e.evidenceCap) {
    steps.push({ kind: 'evidence-cap', text: `Held under the ${pct(threshold)} bar until a person can see it: ${e.evidenceCap.why.join('; ')}. It returns to ${pct(e.evidenceCap.from)} when that evidence arrives.`, delta: r2(e.confidence - total), total: r2(e.confidence) });
  }
  const certainty = certaintyOf(e);
  const certaintyText = {
    decided: `Decided by ${e.decided?.by ?? 'a person'}${e.decided?.reattached ? ' (re-attached after the element changed)' : ''}: the score is shown for the record only.`,
    measured: `Measured: checked against ${e.calibration?.n ?? 'some'} labelled example(s), so ${pct(e.confidence)} is an observed hit rate.`,
    learned: `Learned: the rule's start comes from ${e.calibrated?.n} reviewer decisions (${Math.round(e.calibrated?.agree ?? 0)} agreed). Not yet measured on labels.`,
    estimated: 'Estimated: a starting guess plus stated nudges. Not yet checked against reviewers or labels, so treat it as a ranking, not a probability.',
  }[certainty];
  return { steps, confidence: e.confidence, threshold, ready: e.confidence >= threshold, certainty, certaintyText };
}

/** The receipt as text lines, for `dsa explain`. */
export function receiptLines(rc: Receipt): string[] {
  const sign = (d: number) => (d > 0 ? `+${Math.round(d * 100)}` : d < 0 ? `−${Math.round(-d * 100)}` : '');
  return [
    `  Confidence receipt (${rc.certainty}):`,
    ...rc.steps.map(s => `    ${sign(s.delta).padStart(4)}  ${String(Math.round(s.total * 100)).padStart(3)}%  ${s.text}`),
    `    = ${pct(rc.confidence)} ${rc.ready ? `ready (≥ ${pct(rc.threshold)})` : `needs a person (< ${pct(rc.threshold)})`}`,
    `  ${rc.certaintyText}`,
  ];
}
