# @snds-design/dsa

Design-system analytics as a library and a CLI. `dsa` reads a TypeScript/JSX
codebase, builds a composition graph of how design-system components are
actually combined, and turns it into three things a design-system team can act
on: an **inventory with adoption and correct-use metrics**, a list of
**pattern candidates** (compositions that keep recurring and may deserve a
name), and a **ratchet** that stops correct-use violations from growing in CI.
It is vendor-neutral: point it at any React design system, shadcn-style owned
source or published package, through one small config file.

With its add-ons it is also a **dashboard** for the design-system team: one Inbox of issues, each with
a certainty word (Measured, Inferred, Needs a person) and an agent thread pinned beside it; a review of
the places the scanner wants a person to look at; and Health, the measures over time. It runs locally
(`dsa serve`) or as a static page your CI publishes, where threads continue as GitHub issues.

## Quick start

In the repo you want to measure, with Node 22+:

```sh
pnpm add -D @snds-design/dsa @snds-design/dsa-history @snds-design/dsa-dashboard @snds-design/dsa-review @snds-design/dsa-agent
pnpm exec dsa init     # writes dsa.config.json; check the system's packages it guessed
pnpm exec dsa run      # scans, and keeps the history in .dsa/
pnpm exec dsa serve    # the dashboard at http://localhost:4319
```

npm and yarn work too (`npm i -D …`, then `npx --no dsa …`). Don't run a bare `npx dsa` without
installing first: dsa is on npm as `@snds-design/dsa`, and an unrelated package called `dsa` is too.

Start in the **Inbox**: the issues that need a person come first. [docs/dashboard.md](docs/dashboard.md)
walks through the dashboard, and [docs/deploy.md](docs/deploy.md) publishes it from CI.

## The rule it implements

> A composition of two or more components in the same arrangement that appears
> **three or more times across two or more hosts** is a pattern candidate.
> **People decide; the tool suggests.** Output is a suggestion record, never an
> auto-created component.

That is the standing rule from the component and pattern framework's
*pattern-candidate detection* section (framework 09 §7a): a design system must
be able to notice its own patterns. Candidates are judged by pattern
uniqueness: different user job and different anatomy → **pattern**; shares a
parent component → **variant** or usage of that parent; one-off → **snowflake**,
left alone. Three is the rule of three; one or two occurrences stay host-local.
A candidate ignored three times is parked, not re-raised.

The measurement side follows the design-system analytics measurement model:
start with **adoption definition 1 (imports and instances)**, keep a
**correct-use** measure next to every count so wrappers and spread props cannot
inflate it, and **ratchet, don't big-bang**: freeze today's violation count and
fail CI if it grows.

## Install

Every package is on npm under `@snds-design`, all at the same version:

```sh
npm install -D @snds-design/dsa      # the core: scan, patterns, ratchet, element review
# add-ons, as you need them (see Add-ons below)
npm install -D @snds-design/dsa-history @snds-design/dsa-dashboard @snds-design/dsa-review @snds-design/dsa-figma @snds-design/dsa-agent
```

(`pnpm add -D` and `yarn add -D` take the same names.) npm shows each version's provenance: it
was published by this repo's release workflow, from the tarball attached to the GitHub Release.

Each release on GitHub carries the same tarballs, so you can also install by URL, with no
registry in between. (Releases up to 0.5.0 were named `@snds/dsa…` and their files
`snds-dsa-…`; from the next release the files are `snds-design-dsa-…`.)

```sh
V=<version>
R=https://github.com/snds/dsa/releases/download/v$V
# the core: scan, patterns, ratchet, element review
pnpm add -D $R/snds-design-dsa-$V.tgz
# add-ons, as you need them (see Add-ons below)
pnpm add -D $R/snds-design-dsa-history-$V.tgz $R/snds-design-dsa-dashboard-$V.tgz \
  $R/snds-design-dsa-review-$V.tgz $R/snds-design-dsa-figma-$V.tgz $R/snds-design-dsa-agent-$V.tgz
```

Add-ons name the core and each other as peer dependencies, so list every one you
use; the agent add-on needs the dashboard and review add-ons too. To upgrade, change
`V` everywhere at once. `github:snds/dsa#<sha>` still installs the core alone
(it builds through `prepare`), but not the add-ons.

Requires Node 22+. Install with pnpm, npm or yarn. The tarballs carry the built `dist`, so
nothing builds on install and npm consumers don't need pnpm. With npm, the same URLs:

```sh
npm install -D $R/snds-design-dsa-$V.tgz   # plus the add-on tarballs, as above
```

npm writes the release URL into `package-lock.json` as is (https, no git), so `npm ci` works
in CI with no SSH key and no corepack. Every release checks this: its smoke test installs the
tarballs once with pnpm and once with npm with no pnpm on `PATH`. (Working on dsa itself needs
pnpm 10: see [Development](#development).)

Releasing: set every package's version (they move together), add the changelog
entry, merge, then push the tag `v<version>`. The release workflow tests, packs
(`pnpm release:pack`), installs the tarballs into a fresh project
(`pnpm release:smoke`) and attaches them to a GitHub Release. CI runs the same
pack and install on every pull request. When it succeeds, the npm publish workflow
uploads those same tarballs to npm, core first (`scripts/npm-publish.mjs`). It is off
until the repository variable `NPM_PUBLISH` is `true`. Run it by hand (Actions → npm
publish) with a tag to publish an older release or finish one that stopped partway;
versions already on npm are skipped.

## Commands

Every command accepts an optional `[dir]` (default `.`), discovers
`dsa.config.json` upward from that directory, writes its JSON report to
`output.dir` (default `.dsa/`) and prints a human summary. Add `--json` to
print the JSON to stdout instead of writing it.

### `dsa model [dir]`

The system model → `.dsa/model.json`: every component the system declares, every
form it can be written in, and every use of it in the repo, whatever the markup.

- **Concepts** come from how the system declares itself: package exports,
  web-component registration (`customElements.define`, `X.define('acme-button')`,
  `@customElement`), Angular `@Component`/`@Directive` selectors (including attribute
  selectors such as `button[acButton]`), Vue component names, template macros
  (`{% macro acmeButton %}`) and the class their template emits, and class blocks in
  stylesheets (also from the package's built CSS, for selectors generated by Sass).
  One concept merges every form: an export, a tag, a class and a macro for the same
  component. The system's own stem (`acme-`, `Acme`, `acme`) is detected, not configured.
- **Uses** are read from JSX/TSX, Lit `html` templates, Vue, Svelte, Angular templates,
  HTML, Markdown, MDX, Astro and Nunjucks. A use is matched by import (including a
  relative import into the system's source), tag, attribute selector, class (sibling
  classes that extend it are its modifiers) or macro call. A host element carrying a
  system marker (`<button acButton>`, `class="btn"`) is a use, not a raw element; a
  dotted member (`Menu.Item`) is a part of its parent.
- Every realization carries its evidence: the file, the extractor and a reliability
  tier (manifest, declaration, export, style, convention). A concept known only as a
  class in a system that declares components another way is a `style` object (a grid
  row, a text class), not a component; a use inside the system's own source is
  marked `internal`.

The system's source is found, not assumed (see `dsa sources`).

### `dsa sources [dir] [--pin <folders...>] [--unpin] [--threshold <n>]`

Where the system's code lives → `.dsa/sources.json`. Every folder in the repo that could hold a library
(each package, each folder dense with components inside an app, and each family of packages one npm
scope publishes) is scored against signatures any system leaves, whatever it is written in:

| Signal | Weight | What counts |
|---|---|---|
| declarations | 0.35 | custom elements, Stencil/Angular decorators, single-file components, exported PascalCase components, template macros, CSS class families |
| uses | 0.25 | files that import it (package name, relative path, or an alias path), write its tags, or write its classes, from outside it or its own docs and stories |
| surface | 0.15 | a package with exports, or an index that re-exports it |
| variants | 0.15 | recipes, literal prop unions, enum prop definitions, modifier class families |
| tokens | 0.05 | custom properties, Sass variables, token files and objects |
| stories | 0.05 | stories or docs pages beside it |

Folders the config names (`system.packages`, `system.localAliases`, an installed package) are
scored first and trusted; the full scan still runs, so a system kept somewhere unusual is found. A
folder dsa finds on its own is read only at 90% confidence or above (`discovery.threshold`). Below
that it is listed for a person to confirm: `dsa sources --pin <folder>` or, in `dsa serve`,
Settings → Sources → tick the folder. Pinned folders (`system.path` or `system.sources`) always win;
`--unpin` or Find again goes back to finding them.

A system read from another checkout (a repo that vendors it) usually spans several packages: its
components and its tokens. List them all in `system.sources`, as folders or as a glob of package
folders: `"sources": ["../vendor/acme-ui/packages/*"]`. A glob keeps folders with a `package.json`.
With `system.git`, the sources are folders inside the clone.

### `dsa patterns [dir] [--all] [--ignore <id>]`

Pattern-candidate suggestion records → `.dsa/patterns.json`. Real output on
the fixture app in this repo (`node dist/cli.js patterns test/fixtures/app`):

```text
dsa patterns — fixture — 16 compositions seen, 3 candidates (rule: 3+ occurrences across 2+ files)

tier                name           occ  hosts  conf  nearest           anatomy
------------------  -------------  ---  -----  ----  ----------------  ------------------------------------------------------------
pattern             FilterBar        3      2  0.73  FilterBar (0.66)  div > Search + Chip + Toolbar(Button)
compound-component  ActionToolbar    3      2  0.69  -                 Toolbar > Button + Button
variant             CardRecipe       3      2  0.73  StatCard (0.73)   Card > CardHeader(CardTitle + CardDescription) + CardContent

FilterBar [50c138853f55] — 4 components from 3 families (Form, Data Display, Action) repeat 3 times across 2 files.
    src/screens/contacts.tsx:13:7
    src/screens/inbox.tsx:13:7
    src/screens/inbox.tsx:39:7
ActionToolbar [a4baad50413d] — Toolbar with 2 Action children repeats 3 times across 2 files: small and single-family, so a compound component.
    src/screens/contacts.tsx:28:7
    src/screens/dashboard.tsx:12:7
    src/screens/dashboard.tsx:37:9
CardRecipe [fae016e73469] — Card with only design-system children in one family (Layout) repeats 3 times across 2 files: a variant or usage of Card, not a new pattern.
    src/screens/contacts.tsx:34:7
    src/screens/dashboard.tsx:17:7
    src/screens/dashboard.tsx:25:7

People decide; the tool suggests. Nothing here was created.

wrote <repo>/test/fixtures/app/.dsa/patterns.json
```

The fixture has a filter-bar composition repeated three times across two
screens (→ pattern), a two-button toolbar repeated three times across two
screens (→ compound component), a Card composition made only of Card parts
repeated three times across two screens (→ variant of Card), and a dialog used
as a form three times **in one file** (→ snowflake, shown only with `--all`:
three occurrences but one host). The `Toolbar(Button)` inside the filter bar
is not reported on its own because it never appears outside it.

`--ignore <id>` records that a reviewer looked at a candidate and passed; after
`patterns.ignoreIgnoredTimes` ignores (default 3) it is parked and listed
under `parked` instead of being raised again. Decisions live in
`<output.dir>/decisions.json`, which you can commit.

### `dsa scan [dir]`

Component inventory + adoption + correct-use metrics → `.dsa/scan.json`.

```text
dsa scan — fixture — 8 files, 92 elements (10 DS source files parsed, not counted)

directory              ds  local  html  external  total  custom
---------------------  --  -----  ----  --------  -----  ------
src/components          6      0     0         0      6    0.0%
src/components/legacy   0      0     1         0      1  100.0%
src/screens            63      3    18         1     85   24.7%
TOTAL                  69      3    19         1     92   23.9%

ds component     uses  files
---------------  ----  -----
Button             15      6
Toolbar             6      3
Card                4      3
CardHeader          4      3
CardTitle           4      3
CardContent         4      3
Input               4      2
Search              3      2
Chip                3      2
CardDescription     3      2
Dialog              3      1
DialogContent       3      1
DialogTitle         3      1
Form                3      1
Label               3      1

correct use
check                      count
-------------------------  -----
className overrides on DS      1
style overrides on DS          1
spread props on DS             2
local look-alikes              2
raw HTML controls              0

look-alike     resembles  score  uses
-------------  ---------  -----  ----
Badge          Badge       1.00     1
PrimaryButton  Button      0.80     1

wrote <repo>/test/fixtures/app/.dsa/scan.json
```

Adoption is **definition 1**: every JSX element is counted as `ds`, `local`,
`html` or `external`; the custom ratio is `(local + html) / total`. The design
system's own source files (resolved from `localAliases` through tsconfig
`paths`, and from `packages` through workspace `package.json` names) are parsed
for names but left out of the counts. Correct use records three things on DS
elements: `className` / `style` overrides, spread props, and local
**look-alikes**: a local component with the same name as a DS component, a
near-identical name, a thin wrapper whose name contains the DS name
(`PrimaryButton` rendering `<Button/>`), a small from-scratch rebuild under
such a name, or a known synonym (`Modal` when the DS has `Dialog`).
Compositions that merely use a DS component (`RenameDialog`, `StatCard`) are
not look-alikes.

It also counts **raw elements**: plain HTML controls written where a
design-system control belongs, `<button>` by default
(`correctUse.rawElements`). These bypass the system entirely, so none of the
checks above can see them. An element handed to a component through a prop,
such as `<Item render={<button />}>`, belongs to the component that renders it,
and isn't counted. Some raw controls are right: a calendar's day cells, a card
that is one big target. The ratchet only stops the number from growing, and
each one is a candidate to look at.

### `dsa ratchet [dir] [--init | --update]`

Compares the five correct-use counts against `ratchet.baseline` and exits 1 if
any grew. `--init` creates the baseline; `--update` rewrites it after growth
was accepted in review. A metric the baseline doesn't have yet (one added by a
newer dsa, like `rawElements`) is shown and not compared, so upgrading dsa
never fails CI by itself; `--update` starts ratcheting it.

```text
dsa ratchet — OK — baseline <repo>/test/fixtures/app/.dsa/baseline.json

metric              baseline  current  delta
------------------  --------  -------  -----
classNameOverrides         1        1      0
styleOverrides             1        1      0
spreadProps                2        2      0
lookAlikes                 2        2      0
rawElements                0        0      0

wrote <repo>/test/fixtures/app/.dsa/ratchet.json
```

### `dsa pr-comment [dir] [--base <ref>] [--post] [--quiet-when-clean]`

Says what a pull request does to design-system use, in one comment on it. It scans the pull
request's head and its base, then lists each new hard-coded style value, custom look-alike and
component used against its guidelines, with its file and line, and what the change fixed. It
writes Markdown to stdout (or `--out`). With `--post` it creates or updates one comment, found again
by a hidden marker. In GitHub Actions it reads the pull request from the environment. Options and
the workflow to add: [docs/pr-comments.md](docs/pr-comments.md).

### `dsa checklist [dir] [--answers <file>] [--markdown [file]]`

Scores the system against a 78-item health checklist in 13 areas: the usual design-system
ones, plus usage in product code and agent readiness (component manifest, tokens as data,
llms.txt, agent rules and skills, an MCP server, guard rails, agent benchmarks). The scan
measures 52 items itself and shows the evidence for each. The team answers the rest in
`dsa.checklist.json`. Partial counts as half, and unanswered items are listed, not scored.
`--markdown` also writes a page to share. Items, bars and limits:
[docs/checklist.md](docs/checklist.md).

```text
dsa checklist — fixture — 10% of applicable items (49 measured by the scan, 0 answered, 29 unanswered)

area                   score  done  partial  missing  unanswered
---------------------  -----  ----  -------  -------  ----------
Tokens                    0%     0        0       10           1
Components               38%     0        3        1           3
Usage in product code    50%     1        1        1           0
Agent readiness           5%     0        1        9           3
…
```

### `dsa run` and the run history

`dsa run` measures a whole repo over time: package versions, component use and
overrides, native look-alikes, token compliance, and an element-by-element
review. It turns the numbers into findings that open, update, hold and resolve
across runs, and writes an issue draft for each open one. It reads the same
`dsa.config.json`; an analytics-suite config works too (it is converted in
memory).

Run history is kept in DuckDB, which is a native module, so it ships as an
add-on. Install it next to dsa:

```sh
pnpm add -D @snds-design/dsa-history
dsa run --profile ./dsa.profile.mjs
```

Without it, `dsa run` and the history commands stop and say what to install.

| Command | What it does |
|---|---|
| `dsa where` | The repo, config, profile, data folder and add-ons a run would use. |
| `dsa init` | Writes a first `dsa.config.json`, guessing the system's packages from the workspaces. |
| `dsa run [--registry] [--remote] [--no-git] [--no-readiness] [--no-drafts] [--now <iso>]` | Scan, metrics, findings, issue drafts. `--remote` scans repos that declare a git URL from fresh clones. |
| `dsa reevaluate` | Re-scores the latest run's element review with the current rules (no new run). |
| `dsa findings [--all]` | Open findings, by score (`--all` adds resolved ones). |
| `dsa issues draft` | Issue markdown for each open finding, in `<data>/issues`. |
| `dsa issues sync [--apply] [--only <id>]` | Plans (or makes) GitHub issue changes. Needs `GITHUB_TOKEN`. |
| `dsa snooze <id> --reason "…" [--days 30]` | Snoozes a finding. A reason is required. |
| `dsa settings`, `dsa settings set <key> <value> [--note]` | The rule settings in force; a change is logged. |
| `dsa elements [--target] [--list] [--needs-human] [--patterns]` | Element review, grouped, with confidence. |
| `dsa signatures [component]` | Component signatures read from the core source. |
| `dsa explain <id>` | The evidence behind one element's recommendation, with its confidence receipt (start, every nudge and cap, the total) and certainty word. |
| `dsa decide <id> --accept \| --keep \| --gap \| --use <C> [--props k=v]` | Records a decision in the app's decisions file (also `--pattern`, `--file`). |
| `dsa decisions [--target] [--apply]` | Decisions whose element changed since they were made: re-attached by identity, to confirm, or orphaned. `--apply` moves re-attached ones onto their new fingerprints. |
| `dsa diff [--target] [--all]` | What moved in the element review since the previous run, and why (edit, decision, learning, evidence, or a rule change). |
| `dsa plan [--target] [--out]` | A migration plan: ready items, questions for a person, gaps. |

Global options: `--root <repo>` (config paths resolve against it), `--data <dir>`
(default `<output.dir>`), `--profile <spec>` (takes the place of the config's),
`--config <file>`, `--json`.

### Add-ons: dashboard, review, Figma, agents

Heavier features are separate packages. Each adds its commands to the same
`dsa` CLI when it is installed (`dsa where` lists the ones it found).

Install them from the release (see [Install](#install)).

| Command | Add-on | What it does |
|---|---|---|
| `dsa serve [--port 4319] [--host] [--base /dsa/] [--allow-host]` | dashboard | The live dashboard: Inbox, Components, Apps, Health and Settings, with an agent thread on each issue and a Run button. On localhost by default; on a server under a sub-path, behind your sign-in proxy. [docs/dashboard.md](docs/dashboard.md) walks through it. |
| `dsa report` | dashboard | Rebuilds the single-file report in `<data>/report/index.html`. `dsa run` writes it too (`--no-report` skips it). |
| `dsa publish [--out <dir>] [--relay <url>]` | dashboard | The dashboard as a static folder (default `<data>/site`), with only the images it shows. Works under any sub-path; Re-scan goes through the scan relay, decisions where the host adapter says. |
| `dsa relay [--port <n>] [--check]` | core | The scan relay alone: viewers sign in with GitHub and it starts scans with its own credential, for a published dashboard's Re-scan ([docs/relay.md](docs/relay.md)). `dsa serve` mounts it too when `DSA_RELAY_*` is set. |
| `dsa shots [--target] [--url] [--routes a,b] [--per-group 3] [--fresh] [--retry-missing]` | review | Screenshots example elements. It starts each app itself, visits its routes, and stops it. |
| `dsa render [--force]` | review | Measures the system's components in its Storybook (height, padding, radius, colors, border, type). |
| `dsa setup` | review | One time: installs the headless browser and app dependencies, and turns screenshots on for every run. |
| `dsa login <url> [--out <file>]` | review | Signs in to a private live site once, in a visible browser, and saves the session for screenshots and renderings. |
| `dsa run --figma \| --no-figma` | figma | Forces or skips the Figma crawl. It runs by itself when `modules.figma` is on and a token and a library are set. |
| `dsa mcp [--session] [--repo] [--anchor <anchor>]` | agent | The scan as MCP tools over stdio, for Claude Code, Cursor or any MCP client. `--anchor` answers `get_subject` for one thread. |
| `dsa brief <anchor> [--out <file>]` | agent | The brief a thread's agent gets, for `issue:<key>`, `component:<name>`, `group:component:<name>`, `group:app:<name>`, `elements:<ids>` or `scan`. |
| `dsa agent workflow` | agent | Prints the GitHub workflow that answers *Discuss on GitHub* threads ([docs/deploy.md](docs/deploy.md#threads-on-a-published-page)). |
| `dsa agent brief [E-id,… \| F-id \| A-id \| R:<repo>]` | agent | Prints the brief an agent gets for a review group, a queue item or a repo. |

With the review add-on, `dsa run --shots` (or `shots.auto`) takes screenshots
after the run; `--no-shots` skips them. The system's name, its agent tools and
its usage data come from its profile, never from dsa.

### Running where the product is deployed

A run can check that it scans only what is live, take screenshots from the deployed site or the
built folder that ships, and keep its history between CI jobs. Three config sections do it:
`live` (the live revision and where to see it), `host` (sub-path and what a static dashboard's
buttons do) and `history` (where the data folder persists). [docs/deploy.md](docs/deploy.md) has
the details and one example per environment: a server, CI with any static host, and GitHub Pages.

| Command | What it does |
|---|---|
| `dsa live` | Checks the checkout against the live revision. A run refuses a checkout that isn't live unless `--allow-unreleased` (or `live.onMismatch: "label"`), and then labels the report. |
| `dsa apply-decisions --file <f> \| --url <u> \| --issue <n> [--close]` | Applies decisions sent from the static dashboard, exactly as `dsa serve` would. |
| `dsa history pull \| push` | Restores or saves the data folder through `history.adapter` (`dsa run` does both by itself). |

## Configuration

`dsa.config.json` at the repository root. Every key is optional; these are the
defaults for a shadcn-style system called `sample-ui`:

```json
{
  "$schema": "https://github.com/snds/dsa/schema/config.json",
  "system": { "name": "sample-ui", "packages": ["@sample/ui"], "localAliases": ["@/components/ui"] },
  "scan": { "include": ["apps/**/src/**/*.tsx", "packages/**/src/**/*.tsx"], "exclude": ["**/node_modules/**", "**/*.test.tsx", "**/*.stories.tsx"] },
  "hosts": { "by": "file" },
  "patterns": { "minOccurrences": 3, "minHosts": 2, "minComponents": 2, "ignoreIgnoredTimes": 3 },
  "correctUse": { "rawElements": ["button"] },
  "ratchet": { "baseline": ".dsa/baseline.json" },
  "output": { "dir": ".dsa" }
}
```

| Key | Meaning |
|---|---|
| `system.name` | Human name used in summaries. |
| `system.packages` | Import sources that count as design-system components. A source matches if it is the entry or a subpath of it (`@sample/ui`, `@sample/ui/button`). |
| `system.localAliases` | In-repo import sources that *are* the design system (owned source, shadcn style). Matched the same way. |
| `scan.include` / `scan.exclude` | fast-glob patterns relative to the config root. |
| `hosts.by` | `file` (default) or `dir`: what counts as one host when measuring a composition's spread. |
| `patterns.minOccurrences` | Occurrences needed before a composition is more than a snowflake. Default 3. |
| `patterns.minHosts` | Distinct hosts needed. Default 2. |
| `patterns.minComponents` | Minimum DS + local components in a composition for it to be considered. Default 2. |
| `patterns.ignoreIgnoredTimes` | Ignores before a candidate is parked. Default 3. |
| `correctUse.rawElements` | Plain HTML tags counted as raw elements (bypasses of the system). Default `["button"]`; add `"a"`, `"input"`, or `"select"` if your system covers them, or `[]` to turn the check off. |
| `ratchet.baseline` | Baseline path, relative to the config root. |
| `output.dir` | Where reports go. Gitignore it except `baseline.json` (and `decisions.json` if you keep review decisions). |
| `profile` | The design system's profile module: a path relative to this file, or a package name. Holds what config can't say (component list, role map, file conventions). See [docs/architecture.md](docs/architecture.md). |

### Sections `dsa run` reads

`dsa run` and the history commands read these keys (scan, patterns and ratchet
don't). The add-ons read `rendered`, `shots`, `figma`, `agents` and `report`.
A value set here wins over the profile's.

| Key | Meaning |
|---|---|
| `system.children` | Child libraries built on the core (a product kit, a prototype), each with `name`, `packages`, and where its code lives. |
| `system.tagPrefixes`, `system.mainRef` | Element tag prefixes the core owns (`ds-` maps `<ds-card>` to `Card`); the ref treated as the latest core for pin currency. |
| `path`, `git`, `aliases`, `exclude`, `pin`, `owner`, `repo` | On `system`, each child, each consumer: where the code is (a folder, or a git URL cloned and only read), extra import aliases, folders to skip, a pinned-SHA file, and who gets its findings. |
| `consumers`, `extraRepos`, `internalConsumers` | Consumers listed explicitly (else found from workspaces), consumers in other checkouts, and the system team's own apps (scored, not counted toward clusters). |
| `correctUse.elementMap`, `nativeLookalikes`, `exceptionsFile`, `deprecated` | The system's element map, native elements that imitate a component (`{ "select": "Select" }`), each app's exceptions file, and deprecated components with their replacements. |
| `tokens.patterns`, `tailwind` | What counts as a token reference; for Tailwind systems, the tier-leakage spec and semantic CSS the repo's own lint uses. |
| `apps` | Per-app switches (versions, components, look-alikes, tokens), plus how to start the app and which pages and written-down flows to visit for screenshots. |
| `review`, `rendered`, `shots`, `modules`, `figma`, `github`, `agents`, `report`, `settings` | Element review, Storybook measurement, screenshots, optional modules, Figma, GitHub issues, the agent workbench, report display, and rule settings. |

### `dsa config migrate <file> [--profile <spec>] [--write <path>] [--force]`

Converts a config written for the earlier analytics suite (`designSystem.core`,
top-level `lookalikes`, `rawElements` as a file path, …) to this format. Every
key moves to its new home or is listed as left out; a key the schema doesn't
know is listed, never dropped silently. Without `--write` the converted JSON
goes to stdout and the summary to stderr.

How a JSX element gets its kind: **ds** if its tag resolves to an import from
`packages` or `localAliases`; **local** if it resolves to any other in-repo
module (relative import, a tsconfig `paths` alias, `@/`, `~/`, `#`, or a
component declared in the same file); **html** if it is a lowercase intrinsic;
**external** otherwise. Dotted tags (`Dialog.Title`) resolve through their root
identifier.

The schema for the config file is published at
[`schema/config.json`](schema/config.json); the raw URL on `main` is
`https://raw.githubusercontent.com/snds/dsa/main/schema/config.json` if your
editor needs a fetchable `$schema`.

## The suggestion record

Each candidate in `patterns.json` is one record ([schema](schema/suggestion-record.json)):

```ts
type Tier = "pattern" | "compound-component" | "variant" | "snowflake";

interface SuggestionRecord {
  id: string;                 // stable hash of the anatomy (12 hex chars)
  name: string;               // candidate name by intent, e.g. "FilterBar", "FormDialog"
  anatomy: AnatomyNode;       // slot tree
  occurrences: { file: string; line: number; column: number }[];
  hosts: string[];            // distinct hosts (files by default)
  tier: Tier;
  confidence: number;         // 0..1
  nearestExisting?: { name: string; score: number; source: "catalog" | "local" };
  reason: string;             // one plain sentence
}

interface AnatomyNode {
  component: string;          // tag as written
  kind: "ds" | "local" | "html";
  shapeProps: Record<string, string>;   // literal string / number / boolean props
  children: AnatomyNode[];
}
```

- **Shape props** are props whose value is a string, number or boolean literal
  (`variant`, `size`, `side`, `align`…). Content-like props (`placeholder`,
  `title`, `href`, `className`, `style`, `key`, `data-*`, `aria-*`…), handlers,
  expressions and text content are ignored, so two filter bars with different
  placeholder text are the same anatomy.
- **External elements** (a router `Link`, a motion wrapper) are not part of
  the design-system composition; they are transparent in the anatomy and their
  children are hoisted.
- **Tier heuristic.** Below `minOccurrences` or `minHosts` → `snowflake`
  (reported only with `--all`). Otherwise: two or more distinct component
  families (Action · Form · Navigation · Feedback · Data Display · Layout ·
  Overlay · Disclosure · Content) → `pattern`; one family and 2–3 nodes →
  `compound-component`; one family, 4+ nodes, a DS root and only DS children →
  `variant` of the root ("Dialog used as a form"); one family under a wrapper
  → `pattern` with the family named in the reason.
- **Naming.** A composition identical to a component the repo already named
  keeps that name. A close match to the framework's pattern catalog (Form /
  data entry, Master–detail, Dashboard, Wizard, Async triad, Confirmation,
  Filtering) takes the catalog name (`FilterBar`, `ConfirmDialog`…). Otherwise
  the name is a role word from the children plus the root (`FormDialog`,
  `ActionToolbar`, `StatPanel`).
- **nearestExisting** is the best of two comparisons: the catalog, by
  family-sequence similarity plus component overlap, and already-named local
  components, by anatomy similarity. Below 0.35 it is omitted.
- **Confidence** blends occurrence strength, host spread, the share of DS
  components and size; snowflakes are capped at 0.3.

A record on the fixture:

```json
{
  "id": "50c138853f55",
  "name": "FilterBar",
  "anatomy": {
    "component": "div",
    "kind": "html",
    "shapeProps": {},
    "children": [
      {
        "component": "Search",
        "kind": "ds",
        "shapeProps": {},
        "children": []
      },
      {
        "component": "Chip",
        "kind": "ds",
        "shapeProps": {
          "variant": "removable"
        },
        "children": []
      },
      {
        "component": "Toolbar",
        "kind": "ds",
        "shapeProps": {},
        "children": [
          {
            "component": "Button",
            "kind": "ds",
            "shapeProps": {
              "size": "sm",
              "variant": "ghost"
            },
            "children": []
          }
        ]
      }
    ]
  },
  "occurrences": [
    {
      "file": "src/screens/contacts.tsx",
      "line": 13,
      "column": 7
    },
    {
      "file": "src/screens/inbox.tsx",
      "line": 13,
      "column": 7
    },
    {
      "file": "src/screens/inbox.tsx",
      "line": 39,
      "column": 7
    }
  ],
  "hosts": [
    "src/screens/contacts.tsx",
    "src/screens/inbox.tsx"
  ],
  "tier": "pattern",
  "confidence": 0.73,
  "reason": "4 components from 3 families (Form, Data Display, Action) repeat 3 times across 2 files.",
  "nearestExisting": {
    "name": "FilterBar",
    "score": 0.66,
    "source": "catalog"
  }
}
```

## Wiring it into a consumer's CI

For a design-system monorepo such as `sample-ui` (dsa installed from the release, as in [Install](#install)):

```jsonc
// package.json
{
  "devDependencies": { "@snds-design/dsa": "^0.7.0" },
  "scripts": {
    "ds:scan": "dsa scan",
    "ds:patterns": "dsa patterns",
    "ds:ratchet": "dsa ratchet"
  }
}
```

```gitignore
.dsa/*
!.dsa/baseline.json
!.dsa/decisions.json
```

Freeze the bar once (`pnpm ds:ratchet --init`, commit `.dsa/baseline.json`),
then run `dsa ratchet` after typecheck, lint and build:

```yaml
- run: pnpm install --frozen-lockfile
- run: pnpm typecheck
- run: pnpm lint
- run: pnpm --filter @sample/tokens build
- run: pnpm --filter @sample/ui build
- run: pnpm ds:ratchet            # exit 1 if any correct-use count grew
- run: pnpm ds:patterns           # advisory: upload .dsa/patterns.json as an artifact
```

When a violation is removed, run `dsa ratchet --update` to lower the bar.
When growth is accepted in review, do the same on purpose. Nothing lowers or
raises the baseline by itself.

## Library use

```ts
import { scan, patterns, ratchet } from "@snds-design/dsa";

const report = scan({ dir: "." });
console.log(report.adoption.total.customRatio);

const found = patterns({ dir: ".", all: false });
for (const c of found.candidates) console.log(c.tier, c.name, c.occurrences.length, c.hosts.length);

const gate = ratchet({ dir: "." });
if (!gate.ok) process.exit(1);
```

`buildGraph`, `detectPatternsInGraph`, `computeAdoption`, the zod schemas
(`schemas.*`) and every report type are exported too, so other tools can reuse
the graph or validate reports.

## Roadmap

- **Figma adapter.** Read instance nesting through a Figma plugin or the Figma
  MCP and emit the same suggestion-record schema, so code and design
  candidates sit in one list.
- **Adoption definition 3 (rendered).** A build-time stamp (`data-ds-element`)
  plus a sampled DOM count in production; structure only, never content,
  behind a feature flag.
- **Snapshot pipeline.** `dsa scan --json` per CI run → DuckDB or Postgres →
  Apache Superset, so adoption and correct use are time series per team, not
  one-off numbers.
- **Skill adapters.** Thin `component-audit` and `drift-detection` readers
  that consume `patterns.json` and `scan.json` instead of re-implementing the
  rule.
- **Vue and Angular in the graph.** `dsa run` reads Vue single-file components
  and Angular templates today; scan, patterns and ratchet read JSX only.

## Scope and provenance

`@snds-design/dsa` is written and owned by Sean Sands. It draws on public,
vendor-neutral practice: the Atomic Design reuse gradient
(components / recipes / snowflakes), the open component taxonomies behind the
62-component family map, and the published measurement work of design-system
teams (import counts, correct-use measures, lint ratchets). It also absorbs
Sean's earlier design-system analytics suite (findings, element review,
dashboards), which he wrote and holds the rights to, contributed here under the
same license.

It contains no design-system data of its own and no data from any employer or
client. It is designed so that **any** design system, including employer or
client systems, can consume it as a dependency: the tool reads the repository
it is pointed at and writes reports into that repository. Anything specific to
one system (its component names, file conventions, agent tools) lives in that
system's own repo as a profile (see [docs/architecture.md](docs/architecture.md));
nothing about that system ever lives in this package.

Licensed under Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

## Development

```sh
pnpm install
pnpm typecheck
pnpm test
pnpm build
pnpm schema            # regenerate schema/*.json from the zod sources (after build)
node dist/cli.js patterns test/fixtures/app
node dist/cli.js run --root test/fixtures/acme-monorepo --profile test/fixtures/profiles/acme-suite.mjs --data /tmp/acme
```

`scripts/parity/` checks that dsa stores exactly what the earlier analytics
suite stored on the same repo: `node scripts/parity/run.mjs --old <suite> --new .
--root <repo> --out <dir> [--profile f] [--config f] [--rename f]`. It runs each
side twice (each run is two runs a day apart), dumps every table as sorted JSON,
and exits 1 on any difference.

The fixture under `test/fixtures/app/` is a tiny fake app with a shadcn-style
design system in `src/components/ui/`; the tests assert the exact tiers,
counts and findings shown above.
