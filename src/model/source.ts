import fs from "node:fs";
import path from "node:path";
import { parse as babelParse } from "@babel/parser";

/**
 * The one script reader. Every part of dsa that reads a script file (the system model's consumer reader,
 * `dsa run`'s scanner and element facts, reachability, precedent, mappings) parses it here, with one set of
 * options, and a file is parsed once per run: same text in, same tree out, whoever asks.
 *
 * Options: JSX everywhere but plain `.ts`/`.mts`/`.cts` (where `<T>` is a type argument, not a tag);
 * TypeScript syntax everywhere (a superset of the JavaScript apps write); legacy decorators (Angular);
 * error recovery, so one bad statement doesn't cost the file. A file Babel still can't parse throws.
 */
export function parseScript(text: string, file: string): any {
  const jsx = !/\.[mc]?ts$/i.test(file);
  return babelParse(text, {
    sourceType: "unambiguous",
    errorRecovery: true,
    plugins: [...(jsx ? (["jsx"] as const) : []), "typescript", "decorators-legacy"],
    sourceFilename: file,
  });
}

type Entry = { text: string; ast: any } | { text: string; error: Error };
const cache = new Map<string, Entry>();

/**
 * The parsed tree of a script, from the cache when the same text was parsed before. `text` is the file's
 * content when the caller has read it; otherwise the file is read. Throws when the file can't be read or parsed.
 */
export function scriptAst(file: string, text?: string): any {
  const abs = path.resolve(file);
  const src = text ?? fs.readFileSync(abs, "utf8");
  const hit = cache.get(abs);
  if (hit && hit.text === src) {
    if ("error" in hit) throw hit.error;
    return hit.ast;
  }
  try {
    const ast = parseScript(src, abs);
    cache.set(abs, { text: src, ast });
    return ast;
  } catch (e) {
    const error = e instanceof Error ? e : new Error(String(e));
    cache.set(abs, { text: src, error });
    throw error;
  }
}

/** scriptAst, or undefined when the file can't be read or parsed. */
export function tryScriptAst(file: string, text?: string): any {
  try { return scriptAst(file, text); } catch { return undefined; }
}

/** Drop every cached tree: at the start of a run, and in a long-lived server between runs. */
export function clearScriptCache(): void {
  cache.clear();
}
