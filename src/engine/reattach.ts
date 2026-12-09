import type { Decision, DecisionsFile, ElementEval } from './elements.js';

/**
 * Decisions that lost their element (review recommendation: "orphan check").
 *
 * A decision is keyed by the element fingerprint, which changes whenever the element's own text
 * changes. Before this module an edited element simply dropped its decision, with no word to anyone.
 * Now each decision also keeps the element's identity (tag, file, the component it is written in,
 * its visual style signature, its label and its name or id attribute), and a decision whose fingerprint matches nothing is
 * matched again by that identity:
 *
 *   reattached — tag, file, enclosing component and look all match one undecided element (label or
 *                name instead when the element has no style signature), and its name or id is unchanged. The decision applies, flagged,
 *                and `dsa decisions --apply` moves it onto the new fingerprint.
 *   suggested  — a close match (three or more of file, component, look, label and name) or a tie: a person confirms it.
 *   orphan     — nothing close: the element is gone, or changed past recognition.
 *
 * Re-attaching never writes the decisions file by itself; the run reads it, the person applies it.
 */

export interface Identity {
  element: string;
  file: string;
  within?: string | undefined;
  styleSig?: string | undefined;
  /** What a person reads on it: its text, else aria-label, title or placeholder. */
  text?: string | undefined;
  /** A name or id attribute: what code calls it. */
  key?: string | undefined;
  /** Its place among look-alikes (same tag and look) in its component: settles a tie between twins. */
  nth?: number | undefined;
}

export type AttachStatus = 'reattached' | 'suggested' | 'orphan';

export interface AttachCandidate { id: string; fingerprint: string; file: string; line: number; score: number; matched: string[]; differs: string[]; /** Same place among look-alikes. */ place?: boolean | undefined }

export interface Attachment {
  target: string;
  decision: Decision;
  status: AttachStatus;
  /** The element it re-attached to (reattached only). */
  to?: AttachCandidate | undefined;
  /** Closest current elements, best first (at most three). */
  candidates: AttachCandidate[];
  why: string;
}

export function identityOf(e: Pick<ElementEval, 'element' | 'file' | 'within' | 'styleSig' | 'match' | 'nth'>): Identity {
  const m = e.match;
  const text = m?.text?.trim() || m?.ariaLabel || m?.title || m?.placeholder;
  const key = m?.name ?? m?.htmlId;
  return {
    element: e.element, file: e.file,
    ...(e.within ? { within: e.within } : {}),
    ...(e.styleSig ? { styleSig: e.styleSig } : {}),
    ...(text ? { text } : {}),
    ...(key ? { key } : {}),
    ...(e.nth !== undefined ? { nth: e.nth } : {}),
  };
}

/** How a decision's identity compares with a current element. The tag must match; file, component, look, label and name each count one. */
export function compareIdentity(id: Identity, e: ElementEval, line?: number): AttachCandidate | undefined {
  if (id.element !== e.element) return undefined;
  const now = identityOf(e);
  const matched: string[] = [], differs: string[] = [];
  const check = (name: string, a: string | undefined, b: string | undefined) => {
    if (a === undefined && b === undefined) return;
    (a !== undefined && a === b ? matched : differs).push(name);
  };
  check('file', id.file, now.file);
  check('component', id.within, now.within);
  check('look', id.styleSig, now.styleSig);
  check('label', id.text, now.text);
  check('name', id.key, now.key);
  // Legacy decisions know only file, tag and line: rank by distance so the nearest is offered first.
  const near = line !== undefined && id.file === e.file ? 1 / (1 + Math.abs(e.line - line)) : 0;
  // Place among look-alikes only breaks ties: it never counts as a match on its own.
  const place = id.nth !== undefined && now.nth !== undefined && matched.includes('file') ? id.nth === now.nth : undefined;
  return { id: e.id, fingerprint: e.fingerprint, file: e.file, line: e.line, score: matched.length + near / 10 + (place ? 0.05 : 0), matched, differs, ...(place !== undefined ? { place } : {}) };
}

/**
 * Strong enough to apply without a person: same tag, file and component, nothing that names it
 * (its name or id) changed, and its look matches; with no look to compare, its label or name must.
 */
function strong(id: Identity, c: AttachCandidate): boolean {
  if (!c.matched.includes('file') || c.differs.includes('component') || c.differs.includes('name')) return false;
  if (id.styleSig !== undefined) return c.matched.includes('look');
  return !c.differs.includes('look') && (c.matched.includes('label') || c.matched.includes('name'));
}

const words = (c: AttachCandidate) => `${c.matched.length ? `same ${c.matched.join(', ')}` : 'same tag only'}${c.differs.length ? `; ${c.differs.join(', ')} changed` : ''}`;

/**
 * Match every decision of one app whose fingerprint is not among `evals` to the current elements.
 * `free` says which elements may take a decision (none recorded for them by fingerprint).
 */
export function attachOrphans(target: string, decisions: Decision[], evals: ElementEval[], free: (e: ElementEval) => boolean = () => true): Attachment[] {
  const fps = new Set(evals.map(e => e.fingerprint));
  const lost = decisions.filter(d => !fps.has(d.fingerprint));
  const pool = evals.filter(free);
  const first = lost.map(d => {
    const id: Identity = d.identity ?? { element: d.element, file: d.file };
    const cands = pool.map(e => compareIdentity(id, e, d.identity ? undefined : d.line)).filter((c): c is AttachCandidate => !!c).sort((a, b) => b.score - a.score);
    return { d, id, cands };
  });
  // An element two lost decisions both want strongly is a tie: neither applies by itself.
  const claims = new Map<string, number>();
  for (const f of first) { const top = f.cands[0]; if (top && strong(f.id, top)) claims.set(top.id, (claims.get(top.id) ?? 0) + 1); }
  return first.map(({ d, id, cands }): Attachment => {
    const top = cands[0], runner = cands[1];
    const candidates = cands.filter(c => c.matched.length > 0 || !d.identity).slice(0, 3);
    // Twins that both match strongly are told apart by their place among look-alikes, when only one keeps it.
    const twinTie = runner && strong(id, runner) && !(top?.place && !runner.place);
    if (top && strong(id, top) && !twinTie && claims.get(top.id) === 1) {
      return { target, decision: d, status: 'reattached', to: top, candidates, why: `Re-attached to ${top.id} at line ${top.line}: ${words(top)}.` };
    }
    if (top && (top.matched.length >= 3 || strong(id, top))) {
      return { target, decision: d, status: 'suggested', candidates, why: `Probably ${top.id} at line ${top.line} (${words(top)}), but a person should confirm${runner && Math.floor(runner.score) === Math.floor(top.score) ? ': another element matches as well' : ''}.` };
    }
    if (!d.identity) {
      return { target, decision: d, status: 'orphan', candidates, why: `Recorded before decisions kept an identity, so it can only be matched by hand${top ? `; the nearest <${d.element}> in ${d.file} is ${top.id} at line ${top.line}` : ''}.` };
    }
    return { target, decision: d, status: 'orphan', candidates, why: top ? `No close match. Nearest: ${top.id} at line ${top.line} (${words(top)}).` : `No <${d.element}> left that resembles it: the element was probably removed.` };
  });
}

/**
 * Move decisions onto their new fingerprints, and give every decision an identity. Returns how many moved.
 *
 * By default every re-attached decision moves. `picks` is a person's answer for decisions the run
 * couldn't settle (suggested or orphaned): decision fingerprint → the id of one of its candidates.
 * With `reattached: false` only the picks move (the dashboard confirms one row at a time). A pick that
 * isn't among that decision's candidates, or whose element already took another decision, is refused.
 */
export function applyAttachments(df: DecisionsFile, attachments: Attachment[], evals: ElementEval[], opt: { picks?: Record<string, string>; reattached?: boolean } = {}): number {
  const byFp = new Map(evals.map(e => [e.fingerprint, e]));
  const moved = new Map<string, AttachCandidate>();
  if (opt.reattached !== false) for (const a of attachments) if (a.status === 'reattached' && a.to) moved.set(a.decision.fingerprint, a.to);
  const taken = new Set(df.decisions.map(d => d.fingerprint));
  for (const [fp, id] of Object.entries(opt.picks ?? {})) {
    const a = attachments.find(x => x.decision.fingerprint === fp);
    if (!a) throw new Error(`No lost decision with fingerprint ${fp}.`);
    const c = (a.to && a.to.id === id ? a.to : undefined) ?? a.candidates.find(x => x.id === id);
    if (!c) throw new Error(`${id} is not a candidate for the decision on ${a.decision.file}:${a.decision.line}.`);
    if (taken.has(c.fingerprint) || [...moved.values()].some(x => x.fingerprint === c.fingerprint)) throw new Error(`${id} already has a decision.`);
    moved.set(fp, c);
  }
  let n = 0;
  df.decisions = df.decisions.map(d => {
    const to = moved.get(d.fingerprint);
    if (to) {
      const e = byFp.get(to.fingerprint)!;
      n++;
      return { ...d, fingerprint: e.fingerprint, file: e.file, line: e.line, identity: identityOf(e), movedFrom: [...(d.movedFrom ?? []), d.fingerprint], ...(e.sourceHash ? { sourceHash: e.sourceHash } : { sourceHash: undefined }) };
    }
    const e = byFp.get(d.fingerprint);
    return e && (!d.identity || (d.identity.nth === undefined && e.nth !== undefined)) ? { ...d, identity: identityOf(e) } : d;
  });
  return n;
}
