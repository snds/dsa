import fs from 'node:fs';
import path from 'node:path';
import type { Config } from '@snds-design/dsa/engine';

import { renderReport } from './report.js';

import type { PageActions, ResolvedProfile } from '@snds-design/dsa';

/**
 * `dsa publish`: the dashboard as a static folder for any static host. One page with the data
 * embedded, plus only the screenshots and system renderings it shows. Every link is relative, so the
 * folder works under any sub-path (https://example.com/dsa/). Re-scan and decisions go where the
 * host adapter says (`actions`); asking an agent needs `dsa serve`. Default folder: <data>/site.
 */
export const siteDir = (dataDir: string) => path.join(dataDir, 'site');

export async function publish(root: string, config: Config, dataDir: string, profile: ResolvedProfile, outDir = siteDir(dataDir), actions: PageActions | null = null, opts: { runDir?: string | undefined } = {}): Promise<{ dir: string; shots: number; rendered: number; bytes: number }> {
  // The output is cleaned first: one that is, or holds, the data folder would delete the screenshots it copies from (code review C C-39).
  const out = path.resolve(outDir), data = path.resolve(dataDir);
  if (out === data || data.startsWith(out + path.sep)) throw new Error(`--out ${outDir} is or holds the data folder (${dataDir}). Publish somewhere else, such as ${path.join(dataDir, 'site')} or dist/dsa.`);
  const html = await renderReport(root, config, dataDir, profile, { site: true, actions, runDir: opts.runDir, log: (m) => console.error(m) });
  // Start clean so images from an older scan don't linger in the commit.
  for (const sub of ['shots', 'rendered']) fs.rmSync(path.join(outDir, sub), { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  let bytes = 0;
  const copied: Record<string, number> = { shots: 0, rendered: 0 };
  for (const sub of ['shots', 'rendered'] as const) {
    const names = new Set([...html.matchAll(new RegExp(`"${sub}/([\\w.-]+\\.png)"`, 'g'))].map(m => m[1]));
    for (const n of names) {
      // One run's folder (--run-dir) holds that run's images; the shared data folder the rest.
      const from = [opts.runDir, dataDir].filter((d): d is string => Boolean(d)).map(d => path.join(d, sub, path.basename(n))).find(f => fs.existsSync(f)) ?? path.join(dataDir, sub, path.basename(n));
      if (!fs.existsSync(from)) continue;
      fs.mkdirSync(path.join(outDir, sub), { recursive: true });
      fs.copyFileSync(from, path.join(outDir, sub, n));
      bytes += fs.statSync(from).size;
      copied[sub]++;
    }
  }
  fs.writeFileSync(path.join(outDir, 'index.html'), html);
  bytes += Buffer.byteLength(html);
  return { dir: outDir, shots: copied.shots, rendered: copied.rendered, bytes };
}
