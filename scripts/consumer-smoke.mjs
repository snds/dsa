#!/usr/bin/env node
// Installs the release tarballs into a fresh project, the way a consumer does, and checks that the one
// `dsa` CLI finds every add-on and runs on the fixture app.
//
//   node scripts/consumer-smoke.mjs [--from artifacts] [--with pnpm|npm|both]
//
// The project lists each tarball as a devDependency and nothing else: no overrides, no workspace.
// By default it installs twice: once with pnpm, once with npm. The npm install runs with no pnpm on
// PATH, so a tarball that still needs pnpm to install (a build step, an install script) fails here
// instead of in an npm consumer's CI (issue #1).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// The pnpm running this script (pnpm run sets npm_execpath), else pnpm on PATH.
const pnpm = (a, o) => {
  const exec = process.env.npm_execpath;
  return exec && /pnpm/.test(exec) ? execFileSync(process.execPath, [exec, ...a], o) : execFileSync("pnpm", a, o);
};
const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const from = path.resolve(opt("from") ?? path.join(root, "artifacts"));
const using = opt("with") ?? "both";
if (!["pnpm", "npm", "both"].includes(using)) {
  console.error(`consumer-smoke: --with must be pnpm, npm or both, not ${using}`);
  process.exit(1);
}
const tarballs = fs.readdirSync(from).filter((f) => f.endsWith(".tgz"));
const nameOf = (f) => JSON.parse(execFileSync("tar", ["-xOzf", path.join(from, f), "package/package.json"], { encoding: "utf8" })).name;

const devDependencies = Object.fromEntries(tarballs.map((f) => [nameOf(f), `file:${path.join(from, f)}`]));
// Playwright's browsers aren't needed to load the review add-on.
const baseEnv = { ...process.env, PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: "1" };

// PATH with every directory that holds a pnpm taken out, plus a bin dir that holds only node and
// npm (they often share a directory with a corepack pnpm shim, which would let pnpm back in).
const pathWithoutPnpm = (dir) => {
  const sep = path.delimiter;
  const exe = process.platform === "win32" ? [".cmd", ".exe", ""] : [""];
  const hasPnpm = (d) => exe.some((x) => fs.existsSync(path.join(d, `pnpm${x}`)));
  const bin = path.join(dir, ".bin-npm-only");
  fs.mkdirSync(bin);
  fs.symlinkSync(process.execPath, path.join(bin, path.basename(process.execPath)));
  const npmCli = path.join(path.dirname(process.execPath), "..", "lib", "node_modules", "npm", "bin", "npm-cli.js");
  const npmCliWin = path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");
  const cli = [npmCli, npmCliWin].find((f) => fs.existsSync(f));
  if (!cli) throw new Error("consumer-smoke: npm's CLI was not found next to node");
  return { cli, PATH: [bin, ...(process.env.PATH ?? "").split(sep).filter((d) => d && !hasPnpm(d))].join(sep) };
};

const installers = {
  pnpm: (dir, env) => pnpm(["install", "--config.engine-strict=false"], { cwd: dir, stdio: "inherit", env }),
  npm: (dir, env) => {
    const { cli, PATH } = pathWithoutPnpm(dir);
    const npmEnv = { ...env, PATH, npm_execpath: cli, npm_config_engine_strict: "false" };
    // Scrub whatever pnpm run left behind, so nothing in the install can reach pnpm by name.
    for (const k of Object.keys(npmEnv)) if (/^(npm_config_user_agent|PNPM_|pnpm_)/i.test(k)) delete npmEnv[k];
    execFileSync(process.execPath, [cli, "install", "--no-audit", "--no-fund"], { cwd: dir, stdio: "inherit", env: npmEnv });
  },
};

const run = (tool) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `dsa-consumer-${tool}-`));
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "dsa-consumer-smoke", private: true, type: "module", devDependencies }, null, 2));
  installers[tool](dir, baseEnv);

  const dsa = (...a) => execFileSync(process.execPath, [path.join(dir, "node_modules", "@snds-design", "dsa", "dist", "cli.js"), ...a], { cwd: dir, encoding: "utf8", env: baseEnv });
  const where = dsa("where");
  const line = where.split("\n").find((l) => l.startsWith("Add-ons:")) ?? "";
  const want = Object.keys(devDependencies).filter((n) => n !== "@snds-design/dsa").sort();
  const missing = want.filter((n) => !line.includes(n));
  if (missing.length) {
    console.error(`consumer-smoke (${tool}): dsa where did not find ${missing.join(", ")}\n${where}`);
    process.exit(1);
  }
  const fixture = path.join(root, "test", "fixtures", "app");
  dsa("scan", fixture, "--json");
  console.log(`consumer-smoke (${tool}): ${tarballs.length} tarballs installed in ${dir}; ${line.trim()}; scan ran.`);
  fs.rmSync(dir, { recursive: true, force: true });
};

for (const tool of using === "both" ? ["pnpm", "npm"] : [using]) run(tool);
