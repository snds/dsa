import { test } from 'vitest';
import { ACME_PROFILE, ACME_ROOT } from './setup.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { attachOrphans, applyAttachments, identityOf } from '../../src/engine/reattach.js';
import type { Decision, ElementEval } from '../../src/engine/elements.js';
import { runPipeline as runEngine, type RunOptions } from '../../src/engine/pipeline.js';
import { openStore } from '../../src/engine/store.js';
import { loadConfig as loadDsaConfig } from '../../src/config.js';
import { engineConfig } from '../../src/engine/from-dsa.js';

const ev = (id: string, extra: Partial<ElementEval> = {}): ElementEval => ({
  id: `E-${id}`, fingerprint: id, target: 'app', file: 'src/A.tsx', line: 10, col: 1, element: 'button', within: 'Toolbar',
  styleSig: 'aaaa1111', match: { tag: 'button', classes: [], text: 'Save' },
  verdict: 'replace', role: 'button', use: 'Button', ruleId: 'button.ghost', confidence: 0.92, reasons: [], alternatives: [], needsHuman: false, snippet: '', source: '',
  ...extra,
} as ElementEval);
const dec = (from: ElementEval, extra: Partial<Decision> = {}): Decision => ({
  fingerprint: from.fingerprint, file: from.file, line: from.line, element: from.element,
  decision: { verdict: 'replace', role: 'button', use: 'Button', props: { variant: 'ghost' } }, by: 'human', date: '2026-12-08',
  identity: identityOf(from), ...extra,
});

test('reattach: a label edit keeps the decision when file, component and look still match', () => {
  const before = ev('old1');
  const now = ev('new1', { match: { tag: 'button', classes: [], text: 'Save changes' } });
  const [a] = attachOrphans('app', [dec(before)], [now, ev('other', { within: 'Footer' })]);
  assert.equal(a!.status, 'reattached');
  assert.equal(a!.to!.id, 'E-new1');
  assert.ok(a!.why.includes('label changed'), a!.why);
});

test('reattach: a change of look is a question for a person, not an automatic move', () => {
  const before = ev('old2');
  const now = ev('new2', { styleSig: 'bbbb2222' });
  const [a] = attachOrphans('app', [dec(before)], [now]);
  assert.equal(a!.status, 'suggested', a!.why);
  assert.equal(a!.candidates[0]!.id, 'E-new2');
});

test('reattach: two identical candidates are a tie, and nothing applies by itself', () => {
  const before = ev('old3');
  const [a] = attachOrphans('app', [dec(before)], [ev('twinA', { line: 12 }), ev('twinB', { line: 30 })]);
  assert.equal(a!.status, 'suggested');
  assert.match(a!.why, /another element matches/);
});

test('reattach: an element that is gone leaves an orphan; one still on its fingerprint is not reported', () => {
  const kept = ev('same');
  const gone = ev('gone', { element: 'a' });
  const out = attachOrphans('app', [dec(kept), dec(gone)], [kept]);
  assert.equal(out.length, 1);
  assert.equal(out[0]!.status, 'orphan');
  assert.match(out[0]!.why, /removed/);
});

test('reattach: a decision from before identities is never moved automatically, and the nearest element is named', () => {
  const legacy: Decision = { fingerprint: 'zzz', file: 'src/A.tsx', line: 11, element: 'button', decision: { verdict: 'keep', role: 'button' }, by: 'human', date: '2026-10-01' };
  const [a] = attachOrphans('app', [legacy], [ev('far', { line: 90 }), ev('near', { line: 12 })]);
  assert.equal(a!.status, 'orphan');
  assert.equal(a!.candidates[0]!.id, 'E-near');
  assert.match(a!.why, /before decisions kept an identity/);
});

test('applyAttachments: moves re-attached decisions, records where they came from, and fills in identities', () => {
  const before = ev('old4');
  const now = ev('new4', { match: { tag: 'button', classes: [], text: 'Save all' } });
  const plain = ev('plain', { within: 'Footer', styleSig: 'cccc3333' });
  const legacy: Decision = { fingerprint: 'plain', file: plain.file, line: plain.line, element: 'button', decision: { verdict: 'keep', role: 'button' }, by: 'human', date: '2026-10-01' };
  const df = { file: 'mem', decisions: [dec(before), legacy], policies: [] };
  const n = applyAttachments(df, attachOrphans('app', df.decisions, [now, plain]), [now, plain]);
  assert.equal(n, 1);
  assert.equal(df.decisions[0]!.fingerprint, 'new4');
  assert.deepEqual(df.decisions[0]!.movedFrom, ['old4']);
  assert.equal(df.decisions[1]!.identity?.within, 'Footer');
});

// End to end on the fixture monorepo: decide, edit the element, run again.
const loadConfig = (root: string) => engineConfig(loadDsaConfig({ cwd: root }).config, ACME_PROFILE);
const runPipeline = (o: Omit<RunOptions, 'config' | 'profile' | 'store'>) =>
  runEngine({ ...o, config: loadConfig(o.root), profile: ACME_PROFILE, store: d => openStore(d) });
const NOW = new Date('2026-10-06T12:00:00Z');

test('reattach end to end: an edited element keeps its decision on the next run; dsa decisions --apply moves it', async () => {
  const { decide, latestEvals, decisionsReport } = await import('../../src/engine/review.js');
  const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dsa-')), 'repo');
  fs.cpSync(ACME_ROOT, root, { recursive: true });
  const data = path.join(root, '.dsa');
  await runPipeline({ root, dataDir: data, git: false, now: NOW });
  const config = loadConfig(root);
  const ship = (await latestEvals(data, 'checkout')).evals.find(e => e.source.includes('name="ship"'))!;
  assert.ok(ship, 'the fixture has a raw ship select');
  await decide(root, config, data, ship.id, { keep: true, by: 'human', who: 'Sean' });

  // Same select, one attribute added: a new fingerprint, the same identity.
  const cart = path.join(root, 'apps/checkout/src/Cart.tsx');
  fs.writeFileSync(cart, fs.readFileSync(cart, 'utf8').replace('<select name="ship">', '<select name="ship" required>'));
  await runPipeline({ root, dataDir: data, git: false, now: new Date(NOW.getTime() + 864e5) });
  const after = (await latestEvals(data, 'checkout')).evals.find(e => e.source.includes('name="ship"'))!;
  assert.notEqual(after.fingerprint, ship.fingerprint, 'the edit changed the fingerprint');
  assert.equal(after.decided?.decision.verdict, 'keep');
  assert.equal(after.decided?.reattached?.from, ship.fingerprint);
  assert.equal(after.needsHuman, false);

  const report = await decisionsReport(root, config, data, { target: 'checkout' });
  assert.equal(report.apps[0]!.attachments[0]!.status, 'reattached');
  const applied = await decisionsReport(root, config, data, { target: 'checkout', apply: true });
  assert.equal(applied.apps[0]!.moved, 1);
  const file = JSON.parse(fs.readFileSync(path.join(root, 'apps/checkout/docs/raw-elements.decisions.json'), 'utf8'));
  assert.equal(file.decisions[0].fingerprint, after.fingerprint);
  assert.deepEqual(file.decisions[0].movedFrom, [ship.fingerprint]);
}, 60_000);

test("reattach: a person's pick moves a decision the run couldn't settle, and only a candidate can be picked", () => {
  const before = ev('old9');
  const now = ev('new9', { styleSig: 'bbbb2222' });
  const auto = ev('autoNew', { file: 'src/B.tsx', within: 'Header', match: { tag: 'button', classes: [], text: 'Close' } });
  const autoOld = ev('autoOld', { file: 'src/B.tsx', within: 'Header', match: { tag: 'button', classes: [], text: 'Close' } });
  const decisions = [dec(before), dec(autoOld)];
  const atts = attachOrphans('app', decisions, [now, auto]);
  assert.deepEqual(atts.map(a => a.status), ['suggested', 'reattached']);

  // Picks only: the re-attached one stays put until saved on its own.
  const df = { file: '', decisions: structuredClone(decisions), policies: [] };
  assert.equal(applyAttachments(df, atts, [now, auto], { picks: { old9: 'E-new9' }, reattached: false }), 1);
  assert.deepEqual(df.decisions.map(d => d.fingerprint).sort(), ['autoOld', 'new9']);
  assert.deepEqual(df.decisions.find(d => d.fingerprint === 'new9')!.movedFrom, ['old9']);

  // Both together, by default.
  const both = { file: '', decisions: structuredClone(decisions), policies: [] };
  assert.equal(applyAttachments(both, atts, [now, auto], { picks: { old9: 'E-new9' } }), 2);

  // Not a candidate, or an element that already holds a decision: refused, nothing written.
  const bad = { file: '', decisions: structuredClone(decisions), policies: [] };
  assert.throws(() => applyAttachments(bad, atts, [now, auto], { picks: { old9: 'E-elsewhere' } }), /not a candidate/);
  assert.throws(() => applyAttachments(bad, atts, [now, auto], { picks: { old9: 'E-autoNew' } }), /already has a decision/, 'the re-attached decision is moving there');
  assert.throws(() => applyAttachments(bad, atts, [now, auto], { picks: { nope: 'E-new9' } }), /No lost decision/);
  assert.deepEqual(bad.decisions, decisions);
});

test('reattach: twins are told apart by their place among look-alikes, when only one keeps it', () => {
  const before = ev('oldTwin', { nth: 1 });
  const first = ev('twin0', { line: 12, nth: 0, match: { tag: 'button', classes: [], text: 'Save!' } });
  const second = ev('twin1', { line: 30, nth: 1, match: { tag: 'button', classes: [], text: 'Save!' } });
  const [a] = attachOrphans('app', [dec(before)], [first, second]);
  assert.equal(a!.status, 'reattached', a!.why);
  assert.equal(a!.to!.id, 'E-twin1');
  assert.equal(a!.candidates.find(c => c.id === 'E-twin1')!.place, true);
  // Without a place on file (an older decision), the same twins stay a question for a person.
  const [b] = attachOrphans('app', [dec(before, { identity: { ...identityOf(before), nth: undefined } })], [first, second]);
  assert.equal(b!.status, 'suggested');
});
