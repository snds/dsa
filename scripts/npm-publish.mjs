#!/usr/bin/env node
// Publishes a release's tarballs to npm: the core first, then the add-ons.
//
//   node scripts/npm-publish.mjs --from <dir> [--dry-run]
//
// It publishes the exact files attached to the GitHub Release (the ones release:smoke installed),
// never a fresh pack. A version already on npm is skipped, so a rerun after a partial failure
// finishes the job instead of failing on the packages that made it. A prerelease (1.0.0-rc.1)
// goes out under the `next` dist-tag so `npm install @snds-design/dsa` keeps resolving the last stable one.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const i = args.indexOf("--from");
if (i < 0 || !args[i + 1]) {
  console.error("npm-publish: --from <dir with the release tarballs> is required");
  process.exit(1);
}
const from = path.resolve(args[i + 1]);
const dryRun = args.includes("--dry-run");
const npm = (a, o = {}) => execFileSync("npm", a, { encoding: "utf8", ...o });

const manifestOf = (f) => JSON.parse(execFileSync("tar", ["-xOzf", path.join(from, f), "package/package.json"], { encoding: "utf8" }));
const pkgs = fs
  .readdirSync(from)
  .filter((f) => f.endsWith(".tgz"))
  .map((file) => ({ file, ...manifestOf(file) }))
  // Core first: an add-on on npm whose peer (the core) isn't there yet would fail to install.
  .sort((a, b) => (a.name === "@snds-design/dsa" ? -1 : b.name === "@snds-design/dsa" ? 1 : a.name.localeCompare(b.name)));

const problems = [];
if (!pkgs.some((p) => p.name === "@snds-design/dsa")) problems.push(`no @snds-design/dsa tarball in ${from}`);
if (new Set(pkgs.map((p) => p.version)).size > 1) problems.push(`tarballs disagree on the version: ${pkgs.map((p) => `${p.name}@${p.version}`).join(", ")}`);
for (const p of pkgs) {
  if (!p.name.startsWith("@snds-design/dsa")) problems.push(`${p.file} is ${p.name}, not a dsa package`);
  if (p.private) problems.push(`${p.name} is private`);
}
if (problems.length) {
  for (const m of problems) console.error(`npm-publish: ${m}`);
  process.exit(1);
}

const published = (p) => {
  try {
    return npm(["view", `${p.name}@${p.version}`, "version"], { stdio: ["ignore", "pipe", "ignore"] }).trim() === p.version;
  } catch {
    return false; // E404: the package or the version isn't on npm yet
  }
};

for (const p of pkgs) {
  if (published(p)) {
    console.log(`npm-publish: ${p.name}@${p.version} is already on npm, skipped`);
    continue;
  }
  const tag = p.version.includes("-") ? "next" : "latest";
  const flags = ["publish", path.join(from, p.file), "--access", "public", "--tag", tag];
  // Provenance links the npm page back to this repo and workflow run. It needs GitHub's OIDC token,
  // so it is only asked for in Actions.
  if (process.env.GITHUB_ACTIONS === "true") flags.push("--provenance");
  if (dryRun) flags.push("--dry-run");
  npm(flags, { stdio: "inherit" });
  console.log(`npm-publish: ${p.name}@${p.version} ${dryRun ? "would be published" : "published"} (${tag})`);
}
