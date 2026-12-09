import { test } from 'vitest';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig as loadDsaConfig } from '../../src/config.js';
import { latestEvals } from '../../src/engine/review.js';
import { NOW, fixtureCopy, runPipeline } from './fixture.js';

/**
 * The one-reader gate. Merging the readers must not move what the element review stores for an element:
 * its fingerprint (decisions are keyed by it), its place, and the facts read from its code. This runs the
 * fixtures the way `dsa run` does (system model on) and compares every evaluation with the snapshot in
 * test/fixtures/reader-gate. A step that means to move them (one file set) updates the snapshot on purpose:
 * UPDATE_READER_GATE=1 pnpm vitest run test/engine/reader-gate.test.ts
 */
const SNAP = path.resolve(import.meta.dirname, '../fixtures/reader-gate');
// The copy's temporary folder is in some fields (screenshots' paths); it isn't the element's.
const hash = (v: unknown, root: string) => crypto.createHash('sha1').update(JSON.stringify(v).split(root).join('<root>')).digest('hex').slice(0, 12);

async function evalsOf(overlay?: string) {
  const root = fixtureCopy();
  if (overlay) fs.cpSync(path.resolve(import.meta.dirname, '../fixtures', overlay), root, { recursive: true });
  const data = path.join(root, '.dsa');
  await runPipeline({ root, dataDir: data, git: false, now: NOW, dsaConfig: loadDsaConfig({ cwd: root }).config });
  const { evals } = await latestEvals(data);
  // Kept in output order within a file: `nth` and re-attach depend on it.
  return evals.map((e: any) => ({ target: e.target, file: e.file, line: e.line, col: e.col, element: e.element, fingerprint: e.fingerprint, sourceHash: e.sourceHash, nth: e.nth, rec: e.recommendation?.component ?? e.rec, confidence: e.confidence, all: hash(e, root) }));
}

for (const [name, overlay] of [['acme-monorepo', undefined], ['review-demo', 'review-demo']] as const) {
  test(`reader gate: ${name} evaluations are unchanged`, async () => {
    const got = JSON.parse(JSON.stringify(await evalsOf(overlay)));
    const file = path.join(SNAP, `${name}.json`);
    if (process.env.UPDATE_READER_GATE) fs.writeFileSync(file, JSON.stringify(got, null, 1) + '\n');
    const want = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.ok(want.length > 5);
    assert.deepEqual(got, want);
  }, 120_000);
}
