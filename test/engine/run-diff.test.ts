import { test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { diffEvals } from '../../src/engine/run-diff.js';
import type { ElementEval } from '../../src/engine/elements.js';
import { NOW, fixtureCopy, runPipeline } from './fixture.js';

const ev = (id: string, extra: Partial<ElementEval> = {}): ElementEval => ({
  id: `E-${id}`, fingerprint: id, target: 'app', file: 'a.tsx', line: 1, col: 1, element: 'button', verdict: 'replace', role: 'button', use: 'Button',
  ruleId: 'button.ghost', prior: 0.92, score: 0.92, confidence: 0.92, reasons: [], alternatives: [], visualDiffs: [], a11y: [], needsHuman: false, snippet: '', source: '',
  match: { tag: 'button', classes: [], text: '' }, ...extra,
} as ElementEval);

test('diff: a missing screenshot that drops an element under the bar is named, and band changes come first', () => {
  const prev = [ev('a'), ev('b', { confidence: 0.7, reasons: [{ text: 'Close call with Toggle.', delta: -0.22 }] })];
  const cur = [
    ev('a', { confidence: 0.89, evidenceCap: { from: 0.92, why: ['no screenshot from this run'] } }),
    ev('b', { confidence: 0.75, reasons: [{ text: 'Close call with Toggle.', delta: -0.17 }] }),
  ];
  const d = diffEvals(prev, cur);
  assert.equal(d.moves[0]!.id, 'E-a', 'ready → needs a person sorts first');
  assert.equal(d.moves[0]!.after!.ready, false);
  assert.ok(d.moves[0]!.causes.some(c => c.cause === 'evidence' && c.text.includes('screenshot')), JSON.stringify(d.moves[0]!.causes));
  assert.equal(d.unchanged, 0);
});

test('diff: calibration and decisions are causes; a move with nothing on file is put down to rules; new and gone are listed', () => {
  const prev = [ev('x'), ev('y'), ev('z'), ev('old')];
  const cur = [
    ev('x', { confidence: 0.95, calibrated: { n: 6, agree: 6, prior: 0.92 }, reasons: [{ text: 'Reviewers accepted this call as given in 6 of 6 earlier decisions.', delta: 0.03 }] }),
    ev('y', { decided: { by: 'human', decision: { verdict: 'keep', role: 'button' } } }),
    ev('z', { use: 'Toggle' }),
    ev('fresh'),
  ];
  const d = diffEvals(prev, cur);
  const by = (id: string) => d.moves.find(m => m.id === id)!;
  assert.deepEqual(by('E-x').causes.map(c => c.cause), ['learned']);
  assert.deepEqual(by('E-y').causes.map(c => c.cause), ['decision']);
  assert.deepEqual(by('E-z').causes.map(c => c.cause), ['rules']);
  assert.equal(by('E-fresh').change, 'new');
  assert.equal(by('E-old').change, 'gone');
});

test('diff end to end: an edited, decided element is one move with its code and decision causes', async () => {
  const { decide, latestEvals } = await import('../../src/engine/review.js');
  const { latestDiff } = await import('../../src/engine/run-diff.js');
  const { loadConfig } = await import('../../src/config.js');
  const { engineConfig } = await import('../../src/engine/from-dsa.js');
  const { ACME_PROFILE } = await import('./setup.js');
  const root = fixtureCopy();
  fs.cpSync(path.resolve(import.meta.dirname, '../fixtures/acme-monorepo'), root, { recursive: true });
  const data = path.join(root, '.dsa');
  await runPipeline({ root, dataDir: data, git: false, now: NOW });
  const ship = (await latestEvals(data, 'checkout')).evals.find(e => e.source.includes('name="ship"'))!;
  await decide(root, engineConfig(loadConfig({ cwd: root }).config, ACME_PROFILE), data, ship.id, { keep: true, by: 'human' });
  const cart = path.join(root, 'apps/checkout/src/Cart.tsx');
  fs.writeFileSync(cart, fs.readFileSync(cart, 'utf8').replace('<select name="ship">', '<select name="ship" required>'));
  await runPipeline({ root, dataDir: data, git: false, now: new Date(NOW.getTime() + 864e5) });
  const d = await latestDiff(data, 'checkout');
  const m = d.moves.find(x => x.before && x.file.endsWith('Cart.tsx') && x.change === 'moved')!;
  assert.ok(m, JSON.stringify(d.moves.map(x => [x.id, x.change])));
  assert.deepEqual(m.causes.map(c => c.cause), ['code', 'decision'], JSON.stringify(m.causes));
  assert.equal(m.after!.rec, 'Keep native');
  assert.ok(!d.moves.some(x => x.change === 'gone'), 'the old fingerprint is the same element, not gone');
}, 120_000);
