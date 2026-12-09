import fs from "node:fs";
import path from "node:path";
import type { DsaConfig } from "../config.js";
import { scriptAst } from "../model/source.js";
import { classifySource, createResolver, type Resolver } from "./resolve.js";
import type { ElementNode, FileGraph, ImportBinding, LocalComponentDecl, Location } from "./types.js";

/**
 * The composition graph of one script file, read from the run's shared tree (model/source.ts): every
 * JSX element nested in the element it renders inside, fragments transparent, elements written as a
 * prop's value (`icon={<Icon/>}`) left out, since prop children are not composition.
 *
 * This replaces the ts-morph reader. Same graph, one parse: the file is parsed once for the model, the
 * run's scanner and this graph.
 */
export function readReactGraph(file: string, root: string, config: DsaConfig, prefixes: string[], text?: string): FileGraph {
  const src = text ?? fs.readFileSync(file, "utf8");
  const ast = scriptAst(file, src);
  const rel = toRel(root, file);
  const imports = collectImports(ast, config, prefixes);
  const declared = findDeclaredComponents(ast);
  const resolver = createResolver(imports, new Set(declared.map((d) => d.decl.name)));

  // One pass: every JSX element with the nearest JSX element around it, or none at the top.
  type Raw = { node: any; children: Raw[] };
  const top: Raw[] = [];
  const visit = (node: any, parent: Raw | null | "in-attribute") => {
    if (!node || typeof node.type !== "string") return;
    let next = parent;
    if (node.type === "JSXElement") {
      if (parent === "in-attribute") next = "in-attribute";
      else {
        const raw: Raw = { node, children: [] };
        (parent ? parent.children : top).push(raw);
        next = raw;
      }
    } else if (node.type === "JSXAttribute") next = "in-attribute";
    for (const k in node) {
      if (k === "loc" || k === "start" || k === "end" || k === "extra" || k.endsWith("Comments")) continue;
      const v = node[k];
      if (Array.isArray(v)) for (const c of v) visit(c, next);
      else if (v && typeof v.type === "string") visit(v, next);
    }
  };
  // Inside an attribute everything stays out, nested elements included: ts-morph's reader dropped an
  // element in a prop together with all of its children.
  visit(ast.program, null);

  const byStart = (a: Raw, b: Raw) => a.node.start - b.node.start;
  const build = (r: Raw): ElementNode & { __node?: any } => {
    const n = toElementNode(r.node, rel, resolver, src);
    n.children = r.children.sort(byStart).map(build);
    return n;
  };
  const roots = top.sort(byStart).map(build);

  // Each declared component's first rendered root, for look-alike and nearest-existing checks.
  for (const d of declared) {
    d.decl.loc.file = rel;
    d.decl.root = roots.find((r) => r.__node.start >= d.start && r.__node.end <= d.end) ?? null;
  }
  const strip = (n: ElementNode & { __node?: any }) => { delete n.__node; for (const c of n.children) strip(c); };
  for (const r of roots) strip(r);
  return { file: rel, framework: "react", role: "consumer", roots, declared: declared.map((d) => d.decl), imports };
}

export function toRel(root: string, file: string): string {
  return path.relative(root, file).split(path.sep).join("/");
}

/** Every import binding (type-only included), default first, then namespace, then named, as written. */
function collectImports(ast: any, config: DsaConfig, prefixes: string[]): ImportBinding[] {
  const out: ImportBinding[] = [];
  for (const st of ast.program.body) {
    if (st.type !== "ImportDeclaration") continue;
    const source: string = st.source.value;
    const kind = classifySource(source, config, prefixes);
    const specs: any[] = st.specifiers ?? [];
    for (const s of specs) if (s.type === "ImportDefaultSpecifier") out.push({ local: s.local.name, source, kind });
    for (const s of specs) if (s.type === "ImportNamespaceSpecifier") out.push({ local: s.local.name, source, kind });
    for (const s of specs) if (s.type === "ImportSpecifier") out.push({ local: s.local.name, source, kind });
  }
  return out;
}

const tagName = (n: any): string =>
  n.type === "JSXIdentifier" ? n.name : n.type === "JSXMemberExpression" ? `${tagName(n.object)}.${n.property.name}` : n.type === "JSXNamespacedName" ? `${n.namespace.name}:${n.name.name}` : "?";

const NON_SHAPE_PROPS = new Set(["className", "class", "style", "key", "ref", "id", "children", "placeholder", "title", "alt", "href", "src", "label", "name", "value", "defaultValue", "htmlFor", "for", "testid"]);

function isShapeProp(name: string): boolean {
  if (NON_SHAPE_PROPS.has(name)) return false;
  return !name.startsWith("data-") && !name.startsWith("aria-");
}

/** A literal prop value, stringified; undefined when it is computed. */
function literalValue(attr: any, src: string): string | undefined {
  const v = attr.value;
  if (!v) return "true"; // `<Button disabled>` is boolean true
  if (v.type === "StringLiteral") return v.value;
  if (v.type !== "JSXExpressionContainer") return undefined;
  const e = v.expression;
  if (!e || e.type === "JSXEmptyExpression") return undefined;
  if (e.type === "StringLiteral") return e.value;
  if (e.type === "TemplateLiteral" && e.expressions.length === 0) return e.quasis[0]?.value.cooked ?? "";
  if (e.type === "NumericLiteral") return String(e.value);
  if (e.type === "BooleanLiteral") return e.value ? "true" : "false";
  if (e.type === "UnaryExpression" && (e.operator === "-" || e.operator === "+" || e.operator === "~" || e.operator === "!") && e.argument?.type === "NumericLiteral") return src.slice(e.start, e.end);
  return undefined;
}

function toElementNode(el: any, file: string, resolver: Resolver, src: string): ElementNode & { __node?: any } {
  const opening = el.openingElement;
  const component = tagName(opening.name);
  const { kind, source } = resolver.resolve(component);
  const shapeProps: Record<string, string> = {};
  let className = false, style = false, spread = false;
  for (const a of opening.attributes ?? []) {
    if (a.type === "JSXSpreadAttribute") { spread = true; continue; }
    const name = a.name.type === "JSXNamespacedName" ? `${a.name.namespace.name}:${a.name.name.name}` : a.name.name;
    if (name === "className" || name === "class") className = true;
    if (name === "style") style = true;
    if (!isShapeProp(name)) continue;
    const value = literalValue(a, src);
    if (value !== undefined) shapeProps[name] = value;
  }
  const loc: Location = { file, line: opening.loc?.start.line ?? 0, column: (opening.loc?.start.column ?? 0) + 1 };
  const sorted = Object.fromEntries(Object.entries(shapeProps).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  return { component, kind, source, shapeProps: sorted, children: [], loc, overrides: { className, style }, spread, __node: el };
}

function hasJsx(node: any): boolean {
  let found = false;
  const visit = (n: any) => {
    if (found || !n || typeof n.type !== "string") return;
    if (n.type === "JSXElement") { found = true; return; }
    for (const k in n) {
      if (k === "loc" || k === "start" || k === "end" || k === "extra" || k.endsWith("Comments")) continue;
      const v = n[k];
      if (Array.isArray(v)) v.forEach(visit);
      else if (v && typeof v.type === "string") visit(v);
    }
  };
  visit(node);
  return found;
}

/** Top-level PascalCase functions, and consts bound to a function or a call, that contain JSX. */
function findDeclaredComponents(ast: any): { decl: LocalComponentDecl; start: number; end: number }[] {
  const out: { decl: LocalComponentDecl; start: number; end: number }[] = [];
  const seen = new Set<string>();
  const add = (name: string | undefined, node: any, at: any, exported: boolean) => {
    if (!name || !/^[A-Z]/.test(name) || seen.has(name) || !hasJsx(node)) return;
    seen.add(name);
    out.push({ decl: { name, loc: { file: "", line: at.loc?.start.line ?? 0, column: (at.loc?.start.column ?? 0) + 1 }, root: null, exported }, start: node.start, end: node.end });
  };
  const body: any[] = ast.program.body;
  // Functions first, then variable statements, as the ts-morph reader listed them.
  for (const st of body) {
    const exported = st.type === "ExportNamedDeclaration" || st.type === "ExportDefaultDeclaration";
    const fn = exported ? st.declaration : st;
    // An exported function starts at `export`, as the declaration's own text does.
    if (fn?.type === "FunctionDeclaration") add(fn.id?.name, fn, exported ? st : fn, exported);
  }
  for (const st of body) {
    const exported = st.type === "ExportNamedDeclaration";
    const v = exported ? st.declaration : st;
    if (v?.type !== "VariableDeclaration") continue;
    for (const d of v.declarations) {
      const init = d.init;
      if (init && (init.type === "ArrowFunctionExpression" || init.type === "FunctionExpression" || init.type === "CallExpression")) add(d.id?.name, d, d, exported);
    }
  }
  return out;
}
