import { test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ACME_ROOT } from './setup.js';
import { parseConfig } from '../../src/config.js';
import { migrateSuiteConfig } from '../../src/migrate.js';
import { engineConfig } from '../../src/engine/from-dsa.js';
import { diffReaders, formatReaderDiff } from '../../src/engine/reader-diff.js';

// The acme monorepo's config is written for the suite; the diff takes it as dsa reads it.
const dsaConfig = parseConfig(migrateSuiteConfig(JSON.parse(fs.readFileSync(path.join(ACME_ROOT, 'dsa.config.json'), 'utf8'))).config);
const diff = () => diffReaders({ root: ACME_ROOT, config: engineConfig(dsaConfig), dsaConfig });

test('the engine scanner and the model reader see the same elements in every acme app', () => {
  const d = diff();
  assert.deepEqual(d.apps.map(a => a.target).sort(), ['Commerce kit', 'admin', 'billing', 'checkout', 'reporting']);
  for (const a of d.apps) {
    assert.deepEqual(a.totals, { onlyEngineFiles: 0, onlyModelFiles: 0, onlyEngine: 0, onlyModel: 0 }, a.target);
    assert.ok(a.elements.both > 0, a.target);
  }
});

// The baseline for step 3 of the merge (one file set): scan's default include leaves Vue and Angular out.
test('scan reads fewer files than run, and says which uses it misses', () => {
  const s = diff().scanVsRun;
  assert.deepEqual(s.files, { scan: 4, run: 7, onlyRun: 3, onlyScan: 0 });
  assert.deepEqual(s.onlyRunByExt, { '.html': 1, '.ts': 1, '.vue': 1 });
  assert.equal(s.usesOnlyRun, 16);
  assert.deepEqual(s.onlyRunFiles.map(f => f.file), ['apps/admin/src/users.component.html', 'apps/reporting/src/Report.vue', 'apps/admin/src/users.component.ts']);
  assert.match(formatReaderDiff(diff()), /16 system uses scan doesn't count/);
});

test('one app by name', () => {
  const d = diffReaders({ root: ACME_ROOT, config: engineConfig(dsaConfig), dsaConfig, target: 'billing' });
  assert.deepEqual(d.apps.map(a => a.target), ['billing']);
});
