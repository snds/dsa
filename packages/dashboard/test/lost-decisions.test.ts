import { test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { decide, decisionsReport, latestEvals, readDecisions } from '@snds-design/dsa/engine';
import { ACME_PROFILE, fixtureCopy, loadConfig, NOW, runPipeline } from '../../../test/engine/fixture.js';
import { reportPayload } from '../src/report.js';

// Decisions that lost their element (engine reattach.ts) reach the page, and a person's pick, applied
// the way dsa serve's /api/decisions/apply does, moves the decision and decides the element at once.

test('lost decisions: a renamed select needs a person; the pick moves its decision and decides it in the latest run', async () => {
  const root = fixtureCopy();
  fs.cpSync(path.resolve(import.meta.dirname, '../../../test/fixtures/acme-monorepo'), root, { recursive: true });
  const data = path.join(root, '.dsa');
  await runPipeline({ root, dataDir: data, git: false, now: NOW, readiness: false });
  const config = loadConfig(root).config;
  assert.deepEqual((await reportPayload(root, config, data, ACME_PROFILE)).elements.orphans, [], 'nothing lost on a first run');

  const ship = (await latestEvals(data, 'checkout')).evals.find(e => e.source.includes('name="ship"'))!;
  await decide(root, config, data, ship.id, { keep: true, by: 'human' });
  // Renaming it changes what code calls it, so the run won't move the decision by itself.
  const cart = path.join(root, 'apps/checkout/src/Cart.tsx');
  fs.writeFileSync(cart, fs.readFileSync(cart, 'utf8').replace('<select name="ship">', '<select name="shipping">'));
  await runPipeline({ root, dataDir: data, git: false, now: new Date(NOW.getTime() + 864e5), readiness: false });

  const lost = (await reportPayload(root, config, data, ACME_PROFILE)).elements.orphans as any[];
  assert.equal(lost.length, 1, JSON.stringify(lost));
  const l = lost[0];
  assert.equal(l.target, 'checkout');
  assert.notEqual(l.status, 'reattached', l.why);
  assert.equal(l.decision.rec, 'Keep native');
  assert.ok(l.decision.value, 'the raw decision rides along, so the page can show it decided');
  const renamed = (await latestEvals(data, 'checkout')).evals.find(e => e.source.includes('name="shipping"'))!;
  assert.ok(!renamed.decided, 'not decided until a person confirms');
  const c = l.candidates.find((x: any) => x.id === renamed.id);
  assert.ok(c, `the renamed select is offered: ${JSON.stringify(l.candidates)}`);
  assert.ok(c.differs.includes('name'));

  const r = await decisionsReport(root, config, data, { apply: true, picks: { [l.decision.fingerprint]: renamed.id }, reattached: false, target: 'checkout' });
  assert.equal(r.apps[0]!.moved, 1);
  const df = readDecisions(path.join(root, 'apps/checkout'), config.rawElementDecisions);
  const moved = df.decisions.find(d => d.fingerprint === renamed.fingerprint)!;
  assert.ok(moved, 'the decision now sits on the new fingerprint');
  assert.deepEqual(moved.movedFrom, [l.decision.fingerprint]);
  const after = (await latestEvals(data, 'checkout')).evals.find(e => e.id === renamed.id)!;
  assert.equal(after.decided?.decision.verdict, 'keep', 'decided in the latest run, before any rescan');
  assert.deepEqual((await reportPayload(root, config, data, ACME_PROFILE)).elements.orphans, [], 'and it is no longer lost');
}, 180_000);
