import path from 'node:path';
import { readRepo } from '../model/index.js';
import type { DsaConfig } from '../config.js';
import type { Config } from './config.js';
import { defaultExcludes, usageExcludes } from './paths.js';
import { scanCode } from './scanners/code.js';
import { resolveTargets } from './workspaces.js';

/**
 * The reader diff: how far apart dsa's readers are on one repo. Scan, ratchet and run read one file set
 * (scan.include) and parse each script once (model/source.ts); what can still differ is the walk. Per app,
 * the engine's scanner (`dsa run`'s look-alikes and element review) against the system model's reader
 * (instances, scan, ratchet):
 * - files the model reads that the scanner can't walk (Svelte, Astro, server templates, Angular HTML in
 *   an app without Angular): their uses count, but no look-alike is looked for there;
 * - elements only one of them sees, by file, line and tag, in the files both read.
 * It reads and reports; it changes no rows.
 */

export interface ElementKey { file: string; line: number; tag: string }

export interface AppReaderDiff {
  target: string;
  /** Files each reader read in this app. */
  files: { engine: number; model: number; both: number };
  /** Root-relative files only one reader read (capped at `limit`). */
  onlyEngineFiles: string[];
  onlyModelFiles: string[];
  /** Elements each reader saw in the files both read. */
  elements: { engine: number; model: number; both: number };
  /** Elements only one reader saw, in files both read (capped at `limit`). */
  onlyEngine: ElementKey[];
  onlyModel: ElementKey[];
  /** Counts behind the capped lists. */
  totals: { onlyEngineFiles: number; onlyModelFiles: number; onlyEngine: number; onlyModel: number };
}

export interface ReaderDiff {
  /** The files every command reads. */
  include: string[];
  apps: AppReaderDiff[];
}
const posix = (p: string) => p.split(path.sep).join('/');
const key = (e: ElementKey) => `${e.file}\u0000${e.line}\u0000${e.tag}`;

/** Elements as multisets (two <td> on one line are two elements). */
function countKeys(list: ElementKey[]): Map<string, { e: ElementKey; n: number }> {
  const m = new Map<string, { e: ElementKey; n: number }>();
  for (const e of list) {
    const k = key(e);
    const hit = m.get(k);
    if (hit) hit.n++;
    else m.set(k, { e, n: 1 });
  }
  return m;
}

function minus(a: Map<string, { e: ElementKey; n: number }>, b: Map<string, { e: ElementKey; n: number }>): ElementKey[] {
  const out: ElementKey[] = [];
  for (const [k, { e, n }] of a) for (let i = b.get(k)?.n ?? 0; i < n; i++) out.push(e);
  return out;
}

const byPlace = (x: ElementKey, y: ElementKey) => x.file.localeCompare(y.file) || x.line - y.line || x.tag.localeCompare(y.tag);

export interface DiffOptions {
  root: string;
  /** The engine's config (engineConfig of the dsa config). */
  config: Config;
  dsaConfig: DsaConfig;
  /** One app by name. */
  target?: string | undefined;
  /** Cap on each listed file and element list (default 50). */
  limit?: number | undefined;
}

export function diffReaders(o: DiffOptions): ReaderDiff {
  const root = path.resolve(o.root);
  const limit = o.limit ?? 50;
  const rel = (abs: string) => posix(path.relative(root, abs));
  const excludes = [...defaultExcludes(root), ...(o.config.exclude ?? []).map(e => path.resolve(root, e))];
  const targets = resolveTargets(root, o.config).filter(t => t.role !== 'core' && (!o.target || t.name === o.target));
  const run = readRepo({ root, config: o.dsaConfig, extraDirs: targets.map(t => t.dir) });
  const apps: AppReaderDiff[] = [];
  for (const t of targets) {
    const tEx = [...excludes, ...(t.exclude ?? []), ...usageExcludes(t.dir)];
    const engineFiles = new Set<string>();
    const engineEls: ElementKey[] = [];
    const inApp = (f: string) => { const r = path.relative(t.dir, path.resolve(root, f)); return !r.startsWith('..') && !path.isAbsolute(r); };
    // As the pipeline does: the scanner walks the model's files under the app.
    scanCode(root, o.config, t, tEx, {
      file: f => engineFiles.add(rel(f)),
      element: (f, line, tag) => engineEls.push({ file: rel(f), line, tag }),
    }, run.files.map(f => path.resolve(root, f.file)).filter(f => inApp(f)));
    const modelFiles = new Set<string>();
    const modelEls: ElementKey[] = [];
    for (const f of run.files) {
      if (!inApp(f.file)) continue;
      const file = posix(f.file);
      modelFiles.add(file);
      for (const { element } of f.elements) modelEls.push({ file, line: element.line, tag: element.tag });
    }
    const both = new Set([...engineFiles].filter(f => modelFiles.has(f)));
    const onlyEngineFiles = [...engineFiles].filter(f => !modelFiles.has(f)).sort();
    const onlyModelFiles = [...modelFiles].filter(f => !engineFiles.has(f)).sort();
    const eKeys = countKeys(engineEls.filter(e => both.has(e.file)));
    const mKeys = countKeys(modelEls.filter(e => both.has(e.file)));
    const onlyEngine = minus(eKeys, mKeys).sort(byPlace);
    const onlyModel = minus(mKeys, eKeys).sort(byPlace);
    const sum = (m: Map<string, { n: number }>) => [...m.values()].reduce((a, x) => a + x.n, 0);
    const eN = sum(eKeys), mN = sum(mKeys);
    apps.push({
      target: t.name,
      files: { engine: engineFiles.size, model: modelFiles.size, both: both.size },
      onlyEngineFiles: onlyEngineFiles.slice(0, limit),
      onlyModelFiles: onlyModelFiles.slice(0, limit),
      elements: { engine: eN, model: mN, both: eN - onlyEngine.length },
      onlyEngine: onlyEngine.slice(0, limit),
      onlyModel: onlyModel.slice(0, limit),
      totals: { onlyEngineFiles: onlyEngineFiles.length, onlyModelFiles: onlyModelFiles.length, onlyEngine: onlyEngine.length, onlyModel: onlyModel.length },
    });
  }
  return { include: o.dsaConfig.scan.include, apps };
}

/** The diff as lines for people. */
export function formatReaderDiff(d: ReaderDiff): string {
  const out: string[] = [];
  out.push(`Every command reads ${d.include.join(', ')}.`);
  if (!d.apps.length) out.push('No apps found to compare the engine and model readers on (no consumers or workspaces using the system).');
  for (const a of d.apps) {
    out.push('', `${a.target}: engine read ${a.files.engine} files, model ${a.files.model} (${a.files.both} both).`);
    if (a.totals.onlyEngineFiles) out.push(`  only the engine: ${a.totals.onlyEngineFiles} files, e.g. ${a.onlyEngineFiles.slice(0, 5).join(', ')}`);
    if (a.totals.onlyModelFiles) out.push(`  only the model (the scanner can't walk them, so no look-alikes there): ${a.totals.onlyModelFiles} files, e.g. ${a.onlyModelFiles.slice(0, 5).join(', ')}`);
    out.push(`  elements in files both read: engine ${a.elements.engine}, model ${a.elements.model}, same ${a.elements.both}.`);
    if (a.totals.onlyEngine) out.push(`  only the engine sees ${a.totals.onlyEngine}:`, ...a.onlyEngine.slice(0, 10).map(e => `    ${e.file}:${e.line} <${e.tag}>`));
    if (a.totals.onlyModel) out.push(`  only the model sees ${a.totals.onlyModel}:`, ...a.onlyModel.slice(0, 10).map(e => `    ${e.file}:${e.line} <${e.tag}>`));
  }
  const same = d.apps.length > 0 && d.apps.every(a => !a.totals.onlyEngineFiles && !a.totals.onlyModelFiles && !a.totals.onlyEngine && !a.totals.onlyModel);
  if (d.apps.length) out.push('', same ? 'The readers agree.' : 'The readers disagree; see above.');
  return out.join('\n');
}
