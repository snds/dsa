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

// One file set: scan reads what run reads, Vue and Angular templates included (scan.include's default).
test('scan and run read the same files', () => {
  const d = diff();
  assert.deepEqual(d.include, ['**/*.{tsx,jsx,ts,js,mjs,vue,svelte,html,astro,njk,twig,hbs,liquid,erb,ejs}']);
  const files = d.apps.reduce((n, a) => n + a.files.model, 0);
  assert.equal(files, 6);
  assert.match(formatReaderDiff(d), /The readers agree/);
});

test('one app by name', () => {
  const d = diffReaders({ root: ACME_ROOT, config: engineConfig(dsaConfig), dsaConfig, target: 'billing' });
  assert.deepEqual(d.apps.map(a => a.target), ['billing']);
});
