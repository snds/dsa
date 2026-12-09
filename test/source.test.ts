import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { clearScriptCache, scriptAst, tryScriptAst } from "../src/model/source.js";
import { readFile } from "../src/model/elements.js";

describe("the one script reader", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dsa-src-"));
  const write = (f: string, t: string) => { const p = path.join(dir, f); fs.writeFileSync(p, t); return p; };

  it("parses a file once: every reader gets the same tree for the same text", () => {
    clearScriptCache();
    const f = write("a.tsx", "export const A = () => <button>Go</button>;\n");
    const first = scriptAst(f);
    expect(scriptAst(f, fs.readFileSync(f, "utf8"))).toBe(first);
    // The model's consumer reader, given the absolute path, reads the same tree.
    expect(readFile("a.tsx", fs.readFileSync(f, "utf8"), f).elements.map((e) => e.tag)).toEqual(["button"]);
    expect(scriptAst(f)).toBe(first);
  });

  it("parses again when the text changed", () => {
    const f = write("b.tsx", "export const B = () => <a />;\n");
    const before = scriptAst(f);
    fs.writeFileSync(f, "export const B = () => <b />;\n");
    expect(scriptAst(f)).not.toBe(before);
  });

  it("reads .ts as TypeScript without JSX, so a generic arrow is a function, not a tag", () => {
    const f = write("c.ts", "export const id = <T,>(x: T) => x;\nexport const cast = <string>value;\n");
    expect(tryScriptAst(f)).toBeTruthy();
    expect(readFile("c.ts", fs.readFileSync(f, "utf8"), f).elements).toEqual([]);
  });

  it("reads JSX in .js and .jsx, and Angular's decorators in .ts", () => {
    expect(readFile("d.js", "export const D = () => <span />;\n", write("d.js", "export const D = () => <span />;\n")).elements.map((e) => e.tag)).toEqual(["span"]);
    expect(tryScriptAst(write("e.ts", "@Component({ selector: 'x' })\nexport class E {}\n"))).toBeTruthy();
  });
});
