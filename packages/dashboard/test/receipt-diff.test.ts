import { test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { decide, latestEvals } from '@snds-design/dsa/engine';
import { ACME_PROFILE, fixtureCopy, loadConfig, NOW, runPipeline } from '../../../test/engine/fixture.js';
import { reportPayload } from '../src/report.js';

// The report payload carries each element's confidence receipt and what moved since the run before.
// The receipt must add up to the badge, and the diff must match the engine's own (run-diff.ts).

test('report payload: every receipt adds up to its score; the diff is null on a first run and names the edit after a second', async () => {
  const root = fixtureCopy();
  fs.cpSync(path.resolve(import.meta.dirname, '../../../test/fixtures/acme-monorepo'), root, { recursive: true });
  const data = path.join(root, '.dsa');
  await runPipeline({ root, dataDir: data, git: false, now: NOW, readiness: false });
  const config = loadConfig(root).config;

  const first = await reportPayload(root, config, data, ACME_PROFILE);
  assert.equal(first.elements.diff, null, 'nothing to compare on a first run');
  assert.ok(first.elements.evals.length > 0, 'the fixture has evaluated elements');
  for (const e of first.elements.evals) {
    assert.ok(e.receipt, `${e.id} has a receipt`);
    assert.ok(['decided', 'measured', 'learned', 'estimated'].includes(e.receipt.certainty));
    assert.ok(e.receipt.certaintyText, 'the certainty word comes with its sentence');
    const last = e.receipt.steps.at(-1);
    assert.ok(last, `${e.id} has at least one step`);
    assert.ok(Math.abs(last.total - e.confidence) < 0.005, `${e.id}: receipt ends at ${last.total}, badge says ${e.confidence}`);
    for (const s of e.receipt.steps) assert.equal(typeof s.text, 'string');
  }

  // Decide the shipping select, then edit it: the second run's diff lists it once, as edited and decided.
  const ship = (await latestEvals(data, 'checkout')).evals.find(e => e.source.includes('name="ship"'))!;
  await decide(root, config, data, ship.id, { keep: true, by: 'human' });
  const cart = path.join(root, 'apps/checkout/src/Cart.tsx');
  fs.writeFileSync(cart, fs.readFileSync(cart, 'utf8').replace('<select name="ship">', '<select name="ship" required>'));
  await runPipeline({ root, dataDir: data, git: false, now: new Date(NOW.getTime() + 864e5), readiness: false });

  const second = await reportPayload(root, config, data, ACME_PROFILE);
  const diff = second.elements.diff;
  assert.ok(diff, 'a second run has a diff');
  assert.ok(second.runs.some((r: any) => r.run_id === diff.from), 'the diff names a run the page can date');
  assert.notEqual(diff.from, diff.to);
  const m = diff.moves.find((x: any) => x.change === 'moved' && x.file.endsWith('Cart.tsx'));
  assert.ok(m, JSON.stringify(diff.moves.map((x: any) => [x.id, x.change])));
  assert.deepEqual(m.causes.map((c: any) => c.cause), ['code', 'decision']);
  assert.ok(second.elements.evals.some((e: any) => e.id === m.id), 'a moved element is on the page, so its row can open its code');
  assert.ok(!diff.moves.some((x: any) => x.change === 'gone' && x.file.endsWith('Cart.tsx')), 'the edited select is not also listed as gone');
  const decided = second.elements.evals.find((e: any) => e.id === m.id);
  assert.equal(decided.receipt.certainty, 'decided');
}, 180_000);
