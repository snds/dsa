import path from "node:path";
import fg from "fast-glob";
import { dropGitIgnored } from "../git-ignored.js";
import type { DsaConfig } from "../config.js";
import { adapterFor, type FileReader, type ReaderContext, type SourceAdapter } from "./adapter.js";
import { dsSourceDirs, isUnder, localPrefixes } from "./resolve.js";
import { readReactGraph } from "./react.js";
import type { CompositionGraph, FileGraph } from "./types.js";

export interface BuildGraphOptions {
  /** Absolute directory the include globs are relative to. */
  root: string;
  config: DsaConfig;
  /** Only keep files under this absolute directory (default: all of root). */
  within?: string;
  /** Explicit file list (absolute); skips globbing. */
  files?: string[];
  /** Readers for other markup languages (Vue, Angular). React is built in and reads everything unclaimed. */
  adapters?: SourceAdapter[];
}

export function listSourceFiles(root: string, config: DsaConfig, within?: string): string[] {
  const files = fg.sync(config.scan.include, {
    cwd: root,
    ignore: config.scan.exclude,
    absolute: true,
    onlyFiles: true,
    followSymbolicLinks: false,
  });
  const scope = within ? path.resolve(within) : null;
  return dropGitIgnored(root, files)
    .filter((f) => !scope || f === scope || f.startsWith(scope + path.sep))
    .sort();
}

/** Parse every matching file and return its composition trees. */
export function buildGraph(options: BuildGraphOptions): CompositionGraph {
  const root = path.resolve(options.root);
  const adapters = options.adapters ?? [];
  // scan.include names every file type the model reads; this graph reads only what its adapters claim
  // (React's script files when none other is given). Patterns move onto the model in a later step.
  const claimed = new Set([...reactAdapter.extensions, ...adapters.flatMap((a) => a.extensions)]);
  const files = (options.files ?? listSourceFiles(root, options.config, options.within)).filter((f) => options.files || claimed.has(path.extname(f).toLowerCase()));
  const ctx: ReaderContext = { root, config: options.config, prefixes: localPrefixes(root) };
  const readers = new Map<SourceAdapter, FileReader>();
  const dsDirs = dsSourceDirs(root, options.config);
  const graphs: FileGraph[] = [];
  const skipped: { file: string; message: string }[] = [];
  try {
    for (const file of files) {
      const adapter = adapterFor(file, adapters, reactAdapter);
      let reader = readers.get(adapter);
      if (!reader) {
        reader = adapter.createReader(ctx);
        readers.set(adapter, reader);
      }
      let graph: FileGraph;
      try {
        graph = reader.read(file);
      } catch (e) {
        // One file the reader can't read (a computed import specifier, a syntax it doesn't know) is skipped and listed.
        skipped.push({ file: path.relative(root, file), message: String((e as Error)?.message ?? e).split("\n")[0]! });
        continue;
      }
      if (isUnder(path.resolve(file), dsDirs)) graph.role = "ds-source";
      graphs.push(graph);
    }
  } finally {
    for (const reader of readers.values()) reader.dispose?.();
  }
  return skipped.length ? { root, files: graphs, skipped } : { root, files: graphs };
}

/**
 * The built-in reader: TSX / JSX (and plain TS / JS), from the run's shared Babel tree (model/source.ts),
 * so the graph, the system model and the run's scanner read one parse of each file (react.ts).
 */
export const reactAdapter: SourceAdapter = {
  framework: "react",
  extensions: [".tsx", ".jsx", ".ts", ".js", ".mts", ".mjs", ".cts", ".cjs"],
  createReader(ctx) {
    return { read: (file) => readReactGraph(file, ctx.root, ctx.config, ctx.prefixes) };
  },
};
