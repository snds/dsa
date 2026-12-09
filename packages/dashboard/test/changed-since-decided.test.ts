import { test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { confirmChanged, decide, decisionsReport, latestEvals, readDecisions } from '@snds-design/dsa/engine';
import { ACME_PROFILE, fixtureCopy, loadConfig, NOW, runPipeline } from '../../../test/engine/fixture.js';
import { reportPayload } from '../src/report.js';

// The fingerprint reads an element's first 700 characters. A decision also keeps the whole element's
// hash, so an edit further in is flagged instead of passing unseen; a person confirms or undoes it.

test('changed since decided: an edit past character 700 keeps the decision but flags it; confirming clears it for good', async () => {
  const root = fixtureCopy();
  fs.cpSync(path.resolve(import.meta.dirname, '../../../test/fixtures/acme-monorepo'), root, { recursive: true });
  const cart = path.join(root, 'apps/checkout/src/Cart.tsx');
  const options = Array.from({ length: 60 }, (_, i) => `<option>Country ${i}</option>`).join('');
  fs.writeFileSync(cart, fs.readFileSync(cart, 'utf8').replace('<select name="country"><option>US</option></select>', `<select name="country">${options}</select>`));
  const data = path.join(root, '.dsa');
  const config = loadConfig(root).config;
  await runPipeline({ root, dataDir: data, git: false, now: NOW, readiness: false });

  const long = (await latestEvals(data, 'checkout')).evals.find(e => e.source.includes('name="country"'))!;
  assert.ok(long.sourceHash, 'an element past 700 characters carries a whole-text hash');
  assert.ok(!(await latestEvals(data, 'checkout')).evals.find(e => e.source.includes('name="ship"'))!.sourceHash, 'a short one needs none');
  await decide(root, config, data, long.id, { keep: true, by: 'human' });
  const dir = path.join(root, 'apps/checkout');
  assert.equal(readDecisions(dir, config.rawElementDecisions).decisions.find(d => d.fingerprint === long.fingerprint)!.sourceHash, long.sourceHash);

  // Edit the last option: past character 700, so the fingerprint stays the same.
  fs.writeFileSync(cart, fs.readFileSync(cart, 'utf8').replace('<option>Country 59</option>', '<option>Elsewhere</option>'));
  await runPipeline({ root, dataDir: data, git: false, now: new Date(NOW.getTime() + 864e5), readiness: false });
  const after = (await latestEvals(data, 'checkout')).evals.find(e => e.source.includes('name="country"'))!;
  assert.equal(after.id, long.id, 'same fingerprint');
  assert.equal(after.decided?.decision.verdict, 'keep', 'the decision still applies');
  assert.match(after.decided!.changed!.why, /past its first 700 characters/);
  assert.deepEqual((await decisionsReport(root, config, data)).apps.find(a => a.target === 'checkout')!.changed.map(c => c.id), [after.id]);
  const payload = await reportPayload(root, config, data, ACME_PROFILE);
  assert.ok(payload.elements.evals.find((e: any) => e.id === after.id).decided.changed, 'the page gets the flag');

  const r = await confirmChanged(root, config, data, [after.id]);
  assert.deepEqual(r.confirmed, [after.id]);
  assert.equal(readDecisions(dir, config.rawElementDecisions).decisions.find(d => d.fingerprint === after.fingerprint)!.sourceHash, after.sourceHash);
  assert.ok(!(await latestEvals(data, 'checkout')).evals.find(e => e.id === after.id)!.decided!.changed, 'cleared in the latest run');
  await runPipeline({ root, dataDir: data, git: false, now: new Date(NOW.getTime() + 2 * 864e5), readiness: false });
  assert.ok(!(await latestEvals(data, 'checkout')).evals.find(e => e.id === after.id)!.decided!.changed, 'and on the next run');
}, 240_000);
