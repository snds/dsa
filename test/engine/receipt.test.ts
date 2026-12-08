import { test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { receiptOf, receiptLines, certaintyOf } from '../../src/engine/receipt.js';
import type { ElementEval } from '../../src/engine/elements.js';
import { NOW, fixtureCopy, runPipeline } from './fixture.js';

const ev = (extra: Partial<ElementEval>): ElementEval => ({
  id: 'E-1', fingerprint: '1', target: 'app', file: 'a.tsx', line: 1, col: 1, element: 'button', verdict: 'replace', role: 'icon-button', use: 'Button',
  ruleId: 'button.icon', prior: 0.9, score: 0.9, confidence: 0.9, reasons: [], alternatives: [], visualDiffs: [], a11y: [], needsHuman: false, snippet: '', source: '',
  match: { tag: 'button', classes: [], text: '' }, ...extra,
} as ElementEval);

test('receipt: start, each nudge, a cap and the evidence cap add up to the stored confidence', () => {
  const e = ev({
    confidence: 0.89, needsHuman: true,
    reasons: [
      { text: 'Icon-only button.', delta: 0 },
      { text: 'Other code passes extra settings in ({...props}).', delta: -0.05 },
      { text: 'Clearly closer than Button ghost sm.', delta: 0.03 },
      { text: 'Close call with Toggle (84%): a person should pick.', delta: -0.03 },
    ],
    evidenceCap: { from: 0.85, why: ['no screenshot from this run'] },
  });
  // 0.90 − 0.05 + 0.03 − 0.03 = 0.85, then the evidence cap sets 0.89 (it can raise as well as hold).
  const rc = receiptOf(e);
  assert.deepEqual(rc.steps.map(s => s.kind), ['start', 'evidence', 'evidence', 'cap', 'evidence-cap']);
  assert.equal(rc.steps.at(-2)!.total, 0.85);
  assert.equal(rc.steps.at(-1)!.total, 0.89);
  assert.equal(rc.ready, false);
  assert.equal(rc.certainty, 'estimated');
  assert.ok(receiptLines(rc).some(l => l.includes('needs a person')));
});

test('receipt: a gap in the record shows as its own line, never folded in', () => {
  const rc = receiptOf(ev({ confidence: 0.8, reasons: [{ text: 'No click handler.', delta: -0.06 }] }));
  const last = rc.steps.at(-1)!;
  assert.equal(last.kind, 'not-itemised');
  assert.equal(last.delta, -0.04);
  assert.equal(last.total, 0.8);
});

test('receipt: labels replace the score with a measured hit rate; reviewers make it learned; a decision makes it decided', () => {
  const measured = receiptOf(ev({ confidence: 0.97, calibration: { status: 'calibrated', n: 140, precision: 0.97, ready: true } as any }));
  assert.equal(measured.certainty, 'measured');
  assert.equal(measured.steps.at(-1)!.kind, 'measured');
  assert.equal(certaintyOf(ev({ calibrated: { n: 6, agree: 5, prior: 0.9 } })), 'learned');
  assert.equal(certaintyOf(ev({ calibrated: { n: 3, agree: 3, prior: 0.9 } })), 'estimated', 'under 5 judgments the start is still the rule\'s own');
  const decided = receiptOf(ev({ decided: { by: 'human', decision: { verdict: 'keep', role: 'button' }, reattached: { from: 'abc', why: 'x' } } }));
  assert.equal(decided.certainty, 'decided');
  assert.match(decided.certaintyText, /re-attached/);
});

test('receipt: every evaluation on the fixtures reconciles with no unexplained step', async () => {
  const { latestEvals } = await import('../../src/engine/review.js');
  for (const fx of ['review-demo', 'acme-monorepo']) {
    const root = fixtureCopy();
    fs.cpSync(path.resolve(import.meta.dirname, '../fixtures/' + fx), root, { recursive: true });
    const data = path.join(root, '.dsa');
    await runPipeline({ root, dataDir: data, git: false, now: NOW });
    const { evals } = await latestEvals(data);
    assert.ok(evals.length > 5, fx);
    for (const e of evals) {
      const rc = receiptOf(e);
      assert.equal(rc.steps.at(-1)!.total, e.confidence, `${fx} ${e.id}`);
      assert.ok(!rc.steps.some(s => s.kind === 'not-itemised'), `${fx} ${e.id}: ${JSON.stringify(rc.steps)}`);
    }
  }
}, 120_000);
