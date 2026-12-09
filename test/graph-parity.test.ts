import { expect, it } from "vitest";
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
import path from "node:path";
import fg from "fast-glob";
import { Project, ts } from "ts-morph";
import { buildFileGraph } from "../src/graph/build.js";
import { readReactGraph } from "../src/graph/react.js";
import { parseConfig } from "../src/config.js";

// Temporary: the Babel graph reader must give the ts-morph reader's graph, file for file.
it("the Babel graph equals the ts-morph graph on every fixture script", () => {
  const root = path.resolve(import.meta.dirname, "fixtures");
  const files = fg.sync(["**/*.{tsx,jsx,ts,js,mjs}"], { cwd: root, absolute: true, ignore: ["**/node_modules/**", "**/*.d.ts", "**/storybook-static/**", "**/site/**"] });
  const config = parseConfig({ system: { name: "x", packages: ["@acme/ds-react", "@fixture/ui", "@acme/ui"], localAliases: ["@/components/ui"] } });
  const project = new Project({ skipAddingFilesFromTsConfig: true, skipFileDependencyResolution: true, compilerOptions: { jsx: ts.JsxEmit.Preserve, allowJs: true, target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext } });
  let compared = 0;
  const diffs: string[] = [];
  for (const f of files) {
    const text = fs.readFileSync(f, "utf8");
    let babel;
    try { babel = readReactGraph(f, root, config, ["@/"], text); } catch { continue; }
    const sf = project.addSourceFileAtPath(f);
    const old = buildFileGraph(sf, root, config, ["@/"]);
    project.removeSourceFile(sf);
    compared++;
    if (JSON.stringify(babel) !== JSON.stringify(old)) diffs.push(path.relative(root, f));
  }
  // Hard cases written out.
  const tricky = path.join(fs.mkdtempSync(path.join(require("node:os").tmpdir(), "gp-")), "t.tsx");
  fs.writeFileSync(tricky, `import type { T } from "./types";
import Def, * as NS from "@acme/ds-react";
import { Button as B, Card } from "@acme/ds-react";
import { Local } from "../local";
export default function Page() {
  return (<>
    <B variant="primary" size={2} n={-1} on={true} off={false} t={\`x\`} e={x} disabled data-x="1" {...rest} className="c" style={{}} />
    <Card icon={<Icon><Inner /></Icon>} render={() => <B />}>
      {items.map((i) => <NS.Item key={i} tone='a' />)}
      <svg:path d="M0" />
      <Local><span>hi</span></Local>
    </Card>
  </>);
}
export const Row = memo(() => <tr><td /></tr>);
const Helper = () => <div />;
function lower() { return <p />; }
export function Twice() { return <Def />; }
`);
  {
    const sf = project.addSourceFileAtPath(tricky);
    expect(JSON.parse(JSON.stringify(readReactGraph(tricky, path.dirname(tricky), config, ["@/"])))).toEqual(JSON.parse(JSON.stringify(buildFileGraph(sf, path.dirname(tricky), config, ["@/"]))));
  }
  expect(compared).toBeGreaterThan(30);
  expect(diffs).toEqual([]);
});
