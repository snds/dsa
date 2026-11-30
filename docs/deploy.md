# Running dsa where the product is deployed

dsa can run next to the product it measures, wherever that is deployed, and show its dashboard at
`<site>/dsa/`. A scan then reflects only what is live in production. A branch or uncommitted work
never shows up as if it shipped.

This page covers the three settings that make that work, and one example per environment:

- [`live`](#live-what-is-in-production): what is in production, and where to see it.
- [`host`](#host-how-the-dashboard-is-hosted): how the dashboard is hosted, and what its buttons do.
- [`history`](#history-where-run-history-persists): where run history persists between runs.
- Examples: [a long-running server](#example-1-a-long-running-server),
  [CI plus any static host](#example-2-ci-plus-any-static-host),
  [GitHub Pages](#example-3-github-pages-private-or-public).

Each setting picks an adapter by name. Adapters sit behind small interfaces in
[`src/deploy/types.ts`](../src/deploy/types.ts), so the core never names a hosting service. dsa
ships a generic adapter and a GitHub one. An add-on can add more (see [Adapters](#adapters)).

## `live`: what is in production

```jsonc
"live": {
  "revision": { "endpoint": "https://example.com/version.json" },
  "onMismatch": "refuse",
  "app": { "url": "https://example.com/app/", "auth": ".dsa/auth/example.com.json" },
  "storybook": { "dir": "packages/ui/storybook-static" }
}
```

### The live revision

A run first learns which commit is live. It asks these sources in order, and the first that answers
wins:

| Source | Set with | Notes |
|---|---|---|
| `value` | `live.revision.value` | A deploy step can write the SHA into the config. |
| `endpoint` | `live.revision.endpoint` | A URL on the live site that reports its version, as JSON (`sha`, `commit`, `revision`, `version` or `git.sha`; or name it with `field`) or as text. A private site's endpoint gets the saved sign-in's cookies. |
| `github-deployment` | `host.adapter: "github"` | The newest deployment to `live.revision.environment` (default `github-pages`) that finished. Gives the time it went live too. |
| `env` | on by default | Common CI variables: `GITHUB_SHA`, `CI_COMMIT_SHA`, `BITBUCKET_COMMIT`, `CIRCLE_SHA1`, `BUILDKITE_COMMIT`, and others ([full list](../src/deploy/revision.ts)). Ignored on pull-request builds, whose commit is not live. Name your own with `env: ["DEPLOYED_SHA"]`, or turn it off with `env: false`. |

Change the order with `live.revision.sources`. A source that fails (the endpoint answers 403, say)
stops the run. It never falls through to a CI variable that might name some other commit.

Only trust `env` in the job that deploys. A scheduled job's `GITHUB_SHA` is the branch tip, which
may not be what is deployed. Use the endpoint or the deployment source there.

### The checkout check

dsa then compares the checkout with the live revision:

- **live**: `HEAD` is the live commit, or a commit with the same files, and no tracked file is modified.
- **other-commit**: `HEAD` is a different commit.
- **modified**: `HEAD` is live, but tracked files have uncommitted changes.
- **unknown**: no source found a live revision, or the folder isn't a git checkout.

Anything but **live** stops `dsa run`, `dsa shots`, `dsa render` and the dashboard's Run button.
Pass `--allow-unreleased`, or set `"onMismatch": "label"`, to run anyway. The report then carries a
red banner and a `NOT LIVE` label on every page. `dsa live` runs the check by itself, which is handy
as a first CI step.

Without a `live` section, dsa runs on the checkout as before. The report then says "not checked
against production".

The check is recorded with each run. The dashboard header shows the scanned revision and when it
went live.

### Where to see it

`live.app` (every app) or `live.apps.<name>` (one app) and `live.storybook` each take one of:

- `url`: the deployed site. Nothing is started. Add `auth` for a private site (see below).
- `dir`: the built folder that gets deployed (`dist`, `storybook-static`). dsa serves it on
  localhost for the run, mounted at `base` (default `/`). Use this in CI: the build is exactly what
  ships, and the job needs no access to the live site.

Apps without a live surface are started from the checkout as before. The checkout check still
applies to them.

The screenshot crawler stays read-only on a live site. It sends no writes, and nothing to other
hosts but images, fonts and styles. On a `url` it may GET the site's own `/api/` routes, so
signed-in pages load their data. Set `readApi: false` to block that too.

### Signing in to a private site

Run this once, on a machine with a screen:

```bash
npx --no dsa login https://example.com/app/ --out .dsa/auth/example.com.json
```

A browser opens. Sign in, then press Enter in the terminal or close the window. Point `auth` at
the file. It holds your session, so keep it out of git (dsa warns when it isn't ignored), and
never let history push it (it never does: see [`history`](#history-where-run-history-persists)).

Sessions expire. A CI job can't sign in by itself, so in CI prefer `dir`. If you must use `url` in
CI, store the file as a secret and write it out before the run.

### Exact matches: tagging an app's dev deploy

The crawler has to find each element on the page. Without help it guesses, from the tag, the classes
and the words, and identical controls in two files can't be told apart. Source tags make the match
exact: each element the app renders carries `data-dsa-src="<file>:<line>:<col>"`, the place the
scanner records for it. The path is relative to the scan root. It is never an absolute path.

**Apps dsa starts itself** (`apps[name].start`, or a Vite app it detects) are tagged with no change to
their files. A Vite app is started through Vite's own API, with its config file as written and the
tagger added first among its plugins. Anything else is started with `DSA_TAG=1`, which tags it if its
build adds the tagger. The run log says which apps were tagged. Set `apps[name].tag: false` to start
one without tags.

**Your own dev or preview deploy** (a `live` URL): add one line to the build, so tags appear only when
`DSA_TAG=1` is set while you build it.

```ts
// vite.config.ts (Vite, React Router v7, Remix on Vite)
import { dsaTag } from '@snds-design/dsa/tag';
export default defineConfig({ plugins: [dsaTag({ when: process.env.DSA_TAG === '1' }), react()] });
```

```js
// babel.config.js (Babel, and Next.js through Babel)
module.exports = { presets: ['next/babel'], plugins: ['@snds-design/dsa/tag/babel'] };
```

The Babel plugin does nothing unless `DSA_TAG=1` is set, or you pass `{ when: true }`. It is an ES
module, which Babel loads when it runs asynchronously, as babel-loader and Next.js do. Next.js
switches from SWC to Babel when it finds a Babel config. There is no SWC plugin yet.

Only host elements are tagged (`button`, `input`, `a`…). Components are left alone, because their
props may never reach the page. For a component that passes unknown props through to the page, use
`dsaTag({ components: ['Card'] })`, or `true` for all of them.

What the crawler does with tags:

- A page with tags is matched only by them. The element at the exact file:line:col is a 100% match,
  with no tie with other lines. The column tells apart two elements on one line.
- A line that renders a list (a `.map()`) makes several nodes. Any one of them stands for it, and the
  card says "one of N rendered by this line".
- A tagged page without the line hasn't got the element. The crawler doesn't fall back to a guess.
- Pages without tags are matched as before. Each run says how much of each app was tagged, for
  example "ledger: 0% of pages tagged; add dsaTag to its dev build for exact matches".

A tagged photo counts as proof of place in the review: the card says "matched by source tag".

**Privacy.** Tags put your source file paths in that build's page, where anyone who can open it can
read them. Tag internal dev and preview builds only, never a public production build. The tagger is
off unless `DSA_TAG=1` or `when: true`, so a production build isn't tagged by accident.

### How the crawler reaches each element, with no routes or flows written down

You don't have to list routes or write flows for screenshots. The crawler works out where each element
lives from the code the scan already read:

- **Routes that render it.** It reads the app's routes from the source: `<Route path element>`, route
  objects (`{ path, element | Component | lazy }`, nested through `children`), React Router's route
  config, and Next's `pages/` and `app/` folders. With the scan's import graph, it knows which routes
  render each element's file. Those routes are opened first, the ones with the most missing elements
  ahead of the rest.
- **Routes that need a value** (`/orders/:id`). It takes values from the pages it has already opened:
  links that fit the pattern, and table rows that open a record when clicked. Up to three per pattern.
- **Elements behind a state.** The scan traces the control that sets it, and on a page with source tags
  the crawler uses that exact control, found by its own line and column, not by its words. It follows
  the shapes real apps use: a control with no words (an icon button, a colour swatch) whose handler sets
  the state; a setter handed to another component as a prop (a toolbar's `onAdd`); a mode set by
  `onValueChange` on a segmented control or tabs (the child whose `value` matches); and a search field
  whose text the condition reads (it types into it).
- **Saved state and the URL.** When the code reads a saved flag (`localStorage.getItem('setupDone')`), the
  crawler forgets it, as on a first visit, and looks again (never keys that look like sign-in). When it
  reads a URL search parameter (`searchParams.get('report')`), it opens the page with a value in it.
- **Form fields that appear on a choice.** It picks each option of a select and ticks boxes and radios,
  options that match what the hidden element needs first. It never submits, and the network guard blocks
  writes anyway.

Each miss in the screenshot index keeps what was looked for and tried, in plain words ("setOpenColour for
“openColour”: clicking an unlabelled control at Studio.jsx:15", then "clicked an unlabelled control (found
by its line) on /: still not shown"), and each run counts the state-gated misses with no control found
and those where a control was used but the element stayed hidden.

Drawing from the app's code works on any Vite dev build with `dsaTag` on, not only on apps dsa starts:
the tagger serves the mount itself. The run says which it is, and every element it couldn't draw, with
the reason.

Each run says, per app, how many elements were reached live, how many were drawn from the app's code or
shown as markup only, how many weren't shown at all, and why the rest weren't reached live: "no route reaches its
file", "its page needs a value (/orders/:id) and no page visited linked to one", "it shows only after a
step the crawler couldn't take (when “editing”)", or "not reached in the time budget". Written-down
`routes` and `flows` still work and still come first.

### What the review shows when there's no photo

Each element on a card is shown the best way available, under one of three labels:

| Label | How it's made | Counts as seeing it? |
|---|---|---|
| Live app screenshot | A photo of the running app. | Yes |
| Live app screenshot | The same, after hiding a layer that sat over the element (a toast, a sticky bar). Up to three layers are hidden, then put back. | Yes |
| Drawn from the app's code | The element's component, loaded through the app's own Vite dev server and drawn on one of its pages with the app's styles, inside the providers the live page has. Props come from its types, a call site's literal values, and the conditions the scan traced (`open && …` gets `open: true`). For apps dsa starts with Vite, and Vite builds with `dsaTag` on. | Yes, when it was found by its exact source tag and isn't blank |
| Markup only | The element's own JSX as plain markup, shown on one of the app's pages so its style sheets apply. No app code runs. | No |

**Why a drawing from the app's code counts.** It runs the real component, from the app's own files, with
the app's real styles, and the element is the one its exact source tag names. That makes it strong
evidence of how the element looks. So it counts for the trust checks and the confidence cap, under its
own label, and the card's tooltip says "Rendered from this file's component with the app's styles; not
seen on a live page." The rubric reports it as its own source ("N live, M drawn from code").

It isn't proof the element is reachable live. So it never feeds placement (which page and region it sits
in), the element still reads as not found live, and it's looked for live again when its file or the app's
setup changes. Markup only is a sketch: shown so a reviewer knows roughly what the element is, never
counted. Set `shots.draw: false` to turn drawings off.

**How a component is mounted alone.** Most components need more than their file: a store or theme from a
provider, props their parent passes. The mount gives it what the running app gives it:

- **Providers.** It reads every context the live page provides near where the element belongs (the same
  file's elements if the page shows any, else the deepest point of the page), then any other context the
  page provides elsewhere, and wraps the component in them, with their live values. That covers what the
  app's entry file sets up and providers deeper in the tree, without dsa knowing any library.
- **Props.** Required props get a value shaped by their type (`''`, `0`, `false`, `[]`, a function that
  does nothing, an object with its own required fields). Untyped props get one from how the body uses them
  (`items.map(` gets a list, `onSave` a function). A call site's literal values (`<Badge count={3} />`)
  win over those, and the conditions the scan traced win over everything.
- **Unexported components.** The tagger keeps each file's components, exported or not, so a row or panel
  defined beside its parent can be mounted too. Production builds never have this: it's only on while
  tagging is.
- **Its file.** The mount imports the file the way the app does. The tagger asks its own Vite server
  where it serves the file (`/@dsa/where`), with that server's root and base applied, so an app in a folder
  below the scan root, or one served under a base path like `/portal/`, mounts the same way.
- **Render helpers.** An element made by a helper that isn't a component (`cellFor`, `renderBody`, a
  function inside a component) is drawn by the component around it, or the one that calls it.
- **State inside it.** When the component draws without the element, the mount clicks what the scan
  traced as opening it, then the drawing's own tabs, toggles, menus and disclosures, one at a time, and
  looks after each. It never clicks one that saves, deletes, submits or leaves.

Every element that isn't reached live ends with a line in the log: drawn from the app's code, markup only
with the reason it wasn't mounted (its file didn't load and what the server answered for it or for the
import that failed; it failed to render, with the error's first line, the component that threw, and what
it needed when its source says, such as "the prop invoice" or "what useSession reads (a provider above
it)"; or it rendered without the element because a condition inside it wasn't met, and what it clicked), or not drawn and why. A drawing that comes out with no size says why
(its styles hide it, it's empty in its markup, its styles give it no size) and is shown outlined at a
small size instead; its card says "Outline only" and it doesn't count as seen. The log ends with a count
per reason. Drawing has a 10-minute budget per app; any left when it runs out say so.

What isn't the app's own usage is left out of the scan: folders named `vendor` in the app's folder (a
synced copy of someone else's code, such as the design system's own tooling) and anything git ignores
there. An app folder git ignores as a whole is still scanned.

### How proposals are drawn

Each card shows its proposal (the system component it recommends) drawn with the proposal's props and the
element's own words and icon. dsa draws it from the design system's own source first, then from its
stories:

1. **From source.** The component is loaded straight from its file, through the system's own Vite, on a
   small page that loads the system's Storybook preview file (`.storybook/preview.*`). That file is where
   the system's CSS, providers and decorators come from, so the drawing looks the way the system's stories
   do. No story is needed.
   - A part that only shows inside something closed (a menu item, a sidebar button) is drawn inside its
     family, opened: `Select` with `open`, `SidebarProvider`, `SelectContent`.
   - A part that needs data gets empty lists to start. A table's own rows come from data the scan can't
     read, so it's drawn empty and says so.
   - An element with no words of its own is drawn with none, as it is.
2. **From stories**, when the source didn't draw it exactly: a story that shows these props as written,
   else one driven by its args.

The element's own content comes from its photo when there is one. Without a photo, it comes from the
source: its words, its accessible name, an icon component inside it (drawn by importing that icon), or an
inline `<svg>` written in its JSX.

**Props are checked on the drawn element.** First by its data attributes (`data-variant`, `data-size`).
When a component shows none, by its classes: the classes its `cva` adds for each value must all be there.
A drawing that shows other values is "closest". One whose props can't be read either way is "unverified".

**What a card proposes and what's drawn always match.** The confidence cap can move an element into or out
of a question, which can change what its card proposes. So after the photos, dsa caps, draws what's newly
wanted, and repeats until nothing new is wanted. Drawings are cached, so a settled run draws nothing.

Drawing from source needs Vite and React installed with the design system (they are wherever its
Storybook runs on Vite). Without them, or with `rendered.harness: false`, proposals come from stories only.
To see why proposals aren't drawn exactly on a published dashboard, run
`node scripts/proposal-gaps.mjs <site>/index.html` from a checkout of dsa: it counts them by cause.

### Apps that keep their sign-in in memory (OIDC, PKCE)

`dsa login` saves cookies, local storage, and the app's session storage. Many single-page apps
signed in with OpenID Connect (for example through Keycloak, with PKCE) keep their tokens only in
memory. Then the saved file holds just the identity provider's session, and every fresh page opens
signed out on the app's sign-in page. If that page has one button that signs you in, tell dsa:

```json
{
  "live": {
    "apps": {
      "ledger": {
        "url": "https://ledger.example.com/",
        "auth": ".dsa/auth/ledger.json",
        "signIn": { "path": "/login", "click": "Sign in with Acme ID" },
        "readPaths": ["/record-service/**", "/schema-registry/**"]
      }
    }
  }
}
```

- **`signIn`**: when a page lands on `path`, the crawler clicks the button or link named `click` (its
  accessible name). With the identity provider's saved session, that signs in without a password. It
  happens once per browser. The crawler then moves inside the app without reloading, so the tokens
  in memory survive. If the identity provider asks for a password instead, the saved sign-in expired:
  `dsa shots` says so. Run `dsa login` again.
- **`idp`** (optional, in `signIn`): the identity provider's origin. Without it, dsa takes it from
  the sign-in redirect.
- **`readPaths`**: data paths the crawler may read (GET), as globs on the app's origin, or as full
  URLs for another host. Without them it reads only the app's pages, plus `/api/` when `readApi` is on.

The crawler stays read-only. It never writes to the app: every POST, PUT, PATCH and DELETE is
stopped. At the identity provider, it reads, and posts only to its token endpoint, which is how the
app exchanges its sign-in code. What was let through and what was stopped is logged by method and
path. Query strings, bodies, codes and tokens are never logged or stored outside the saved sign-in
file, and that file is written at mode 600.

## `host`: how the dashboard is hosted

There are two hosting modes, sharing one dashboard.

**Server mode: `dsa serve`.** The live dashboard. Re-scan, review decisions and Settings write
straight to the repo. To mount it at `<site>/dsa/` behind your reverse proxy:

```bash
npx --no dsa serve --host 0.0.0.0 --port 4319 --base /dsa/ --allow-host example.com
```

- `--base` (or `host.base`) is the sub-path. Requests outside it get a 404.
- `--allow-host` is required when listening beyond localhost. It keeps the Host-header check that
  stops DNS-rebinding attacks.
- dsa has **no sign-in of its own**, and its writes change the repo. Only expose it behind your
  organization's sign-in proxy.

**Static mode: `dsa publish`.** The dashboard as a folder of files, with the data embedded. Every
link is relative, so the folder works under any sub-path. Copy it to `<site>/dsa/` on any static
host. A static page can't write, so its Re-scan button and its decisions go where the host adapter
says:

| | `generic` adapter | `github` adapter |
|---|---|---|
| Re-scan | `host.relay.url` (either adapter): the [scan relay](relay.md) signs the viewer in, starts the scan with its own credential and reports progress. Without a relay: `host.rescan.url`, a page that starts the scan job (`method: "link"`) or a webhook dsa POSTs to (`"post"`; add `status` and `active` URLs and the page follows the run). Neither: no button, and the page says how to add one. | Through the scan relay, which starts the scan workflow (`host.github.workflow`) with `workflow_dispatch`. Or `host.rescan.method: "issue"`: a filled-in issue a workflow turns into a scan, with no service. No relay: no button, and the page says how to add one. |
| Decisions | `host.decisions.mode`: `export` downloads a file; `post` sends it to `host.decisions.url`. | `issue` (default) opens a new issue with the decisions in a `json` block and a label. A workflow applies it and commits. `pr` is the same, but the workflow opens a pull request. |
| Applying | `dsa apply-decisions --file <file>` (or `--url`, or `-` for stdin) | `dsa apply-decisions --issue <n> --close` |

### Re-scan by issue (GitHub, no service)

A published page has no server, so it can't start a workflow by itself. With the github adapter it can
still offer Re-scan without a relay: set `host.rescan` to `{ "method": "issue" }`. Re-scan then opens a
new issue on the repo, already filled in. The viewer submits it with their own GitHub sign-in. A
workflow in the repo picks the issue up, starts the scan, and closes the issue when the new dashboard
is published. Nobody handles a token.

The issue carries the label `host.github.rescanLabel` (default `dsa-rescan`) and the photo setting in a
block the workflow reads:

````markdown
<!-- dsa:rescan -->
```json
{"dsa":"rescan","shots":"fresh"}
```
````

A workflow that turns it into a scan. It starts the scan workflow with `workflow_dispatch`, which the
built-in `GITHUB_TOKEN` is allowed to do:

```yaml
name: dsa re-scan
on:
  issues:
    types: [opened, labeled]
permissions:
  actions: write   # start the scan workflow
  issues: write    # comment on and close the request
jobs:
  rescan:
    if: >-
      contains(github.event.issue.labels.*.name, 'dsa-rescan') &&
      contains(fromJSON('["OWNER","MEMBER","COLLABORATOR"]'), github.event.issue.author_association)
    runs-on: ubuntu-latest
    env:
      GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
      ISSUE: ${{ github.event.issue.number }}
      BODY: ${{ github.event.issue.body }}
    steps:
      - name: Start the scan
        run: |
          # Only the three known values pass; anything else is "normal".
          shots=$(printf '%s' "$BODY" | grep -o '"shots":"[a-z-]*"' | head -1 | cut -d'"' -f4)
          case "$shots" in normal|fresh|retry-missing) ;; *) shots=normal ;; esac
          gh workflow run pages.yml --repo "$GITHUB_REPOSITORY" --ref main -f shots="$shots"
          gh issue comment "$ISSUE" --repo "$GITHUB_REPOSITORY" --body "Scan started (photos: $shots). Follow it under Actions; this issue closes when the dashboard is updated."
```

The scan workflow closes open `dsa-rescan` issues once it has published, for example
`gh issue list --label dsa-rescan --state open --json number -q '.[].number' | xargs -I{} gh issue close {} --comment "Done: the dashboard is updated."`.
Labels in a new-issue link only apply for people who can triage the repo; members can.

### Threads on a published page

A published page can't run the agent, but it shows each thread as it stood when the page was
published: the question, the last answer, the proposals and what people decided, and a draft PR if
one was opened. Only those summaries are published; full transcripts stay where they ran.

With the github adapter, each issue also offers **Discuss on GitHub**. It opens a new issue labelled
`dsa-thread`, with the thread's anchor in a hidden marker (`<!-- dsa:thread issue:F-1A2B3C -->`).
Ticked issues are discussed together in one issue, listed by their keys (`<!-- dsa:thread set:F-1A2B3C,Q-2D4E6F -->`),
and the workflow briefs the agent on all of them.
*Find the discussion* searches for an issue already open on that anchor, by its marker. The workflow
acts on the label or the marker: a new-issue link drops a label the repo doesn't have, so the marker
alone is enough.

To have the agent reply there, print the workflow from the dsa installed in the repo, and copy it in:

```sh
pnpm exec dsa agent workflow > .github/workflows/dsa-thread.yml
```

Use your package manager's own runner (`pnpm exec`, `yarn dsa`, `npm exec --no -- dsa`). Don't use a bare
`npx dsa`: dsa isn't on npm, and an unrelated package called `dsa` is, so npx can fetch and run that one.

It needs:

- dsa in the repo's `devDependencies` (see the README's Install), so `node_modules/.bin/dsa` exists after
  install. The workflow installs with the repo's own package manager (pnpm, yarn or npm, from the lockfile)
  and runs that binary. If it isn't there, the thread is told so.
- The repository secret `ANTHROPIC_API_KEY`.
- For a key that isn't scoped to a workspace, the repository variable `ANTHROPIC_WORKSPACE_ID`
  (`wrkspc_…`, from the Console's workspace settings). Without it the API refuses the key.
- For `/dsa draft-fix`, *Settings → Actions → General → Allow GitHub Actions to create and approve
  pull requests*. New repositories have it off, and GitHub then refuses to open the draft PR.

Optional repository variables: `DSA_THREAD_DAILY_LIMIT` (default 30 replies a day) and
`DSA_CLAUDE_CODE_VERSION` (the workflow pins a Claude Code release; set this to choose another).

When something goes wrong, the thread still gets a reply that says what happened: dsa isn't installed,
the anchor isn't in the latest scan, the key is missing, or the agent failed (with a link to the run
log, where the error is printed). The run is marked failed.

What it does, and what keeps it safe:

- **Only people with write access start it.** Anyone else gets one note per issue saying so.
- **Only their words reach the agent.** On a public repo anyone can comment, so the thread the agent
  reads leaves out every comment (and the issue text) written by someone without write access.
- **The agent can't reach the job's tokens.** The checkout keeps no token, the agent's step has no GitHub
  token, and the agent may not read the process environment, the runner's home or `.git`.
- **Nothing shaped like a key or token is posted.** The answer is checked before it goes out; if it
  holds one, the thread is told to look at the run instead.
- **Least privilege.** A reply runs with read access to the code. Only `/dsa draft-fix` runs in a job
  that can push a branch and open a pull request, and git hooks are switched off there.
- It keeps to a daily limit, and only its own replies count toward it.
- Comment text reaches its scripts only as environment variables, never pasted into a script.
- It scans, writes the thread's brief with `dsa brief <anchor>`, and answers everything since its last reply.
- `/dsa draft-fix` lets the agent edit the checkout, then opens a **draft** pull request linked to the
  thread, with the files it changed or created (never `.github`, never the scan's own output). It never merges.
- Proposals stay text for a person to act on. Accepting one is a separate step.

`dsa brief <anchor> [--out file]` works anywhere: `issue:<key>`, `component:<name>`,
`group:component:<name>`, `group:app:<name>`, `elements:E-1,E-2`, or `scan`.

### Re-scan from the page

Every host gets a runner with the same three calls: `trigger()` starts a scan, `status(id)` says
where a run stands (queued, step n of m, done, failed), and `listActive()` lists runs already going,
scheduled ones included. `dsa serve` runs the scan itself; a published page uses the runner its host
adapter names. The page shows the same feedback whatever the runner:

- **Starting…** as soon as Re-scan is pressed, then a banner while it runs.
- A scan already going when the page opens (a schedule, a teammate) shows in the banner too.
- When scans usually take over a minute, a progress dialog opens: completed steps, time left. Hide it
  and the banner stays.
- When the run has finished and the deployed page carries the new report, **Load the new report**.
- Errors say what went wrong, with a link to the run.

**The next scheduled scan** shows in the header and under Re-scan, in the report's time zone (or the
viewer's). Declare it with `host.schedule`, as cron lines in UTC (`["47 9 * * 1-5"]`). The github
adapter reads `on.schedule` from its workflow file when that is unset.

**Photos on a re-scan.** Re-scan is a split button. Its menu sets what the scan does with earlier photos:
keep them (the default), retake them all, or try again for the ones not found. The setting stays for that
viewer until they change it, and the page shows it under the button when it isn't the default. `dsa serve`
always offers it. The github adapter offers it when the scan workflow declares a `shots` input, and passes
it on as `dsa run --shots-mode`:

```yaml
on:
  workflow_dispatch:
    inputs:
      shots:
        description: Photos
        type: choice
        options: [normal, fresh, retry-missing]
        default: normal
# …
      - env: { SHOTS_MODE: "${{ inputs.shots || 'normal' }}" }
        run: npx --no dsa run --shots --shots-mode "$SHOTS_MODE"
```

Through the relay, the setting goes with the scan. A plain link can't fill in GitHub's Run workflow form, so
the page also shows a `gh workflow run` command with a Copy button. The command carries the setting, and the
page names the choice to make if you use the form instead.

The estimate is the median of recent successful runs (from GitHub) or of recorded scans
(`<data>/scan-times.json`, which `dsa run` and `dsa serve` write). For a webhook, set
`host.rescan.estimateSeconds` if neither knows.

**Re-scan on a published page goes through the scan relay.** A static page has no server, and
starting a workflow needs a credential. The relay holds that credential as its own secret, signs
viewers in with GitHub, and checks they can write to the repo before it starts a scan. Viewers never
handle a token. Setup, the secrets to set, the callback URL and where to host it:
[docs/relay.md](relay.md).

Give the scan workflow a concurrency group, `concurrency: { group: dsa-scan, cancel-in-progress: false }`,
or the group your deploy already uses. The relay refuses a second scan while one runs, but that
check and its per-viewer rate limit are kept by each relay instance. On a serverless host, two
instances could each start a scan at once; the group makes GitHub queue the second instead.

A webhook's `status` URL answers one run as `{ "status": "queued" | "running" | "done" | "failed", "steps": { "done", "total", "current" }, "url", "startedAt", "error" }`
(`{id}` in the URL is filled in); `active` answers `{ "runs": [ … ] }`. The trigger may answer
`{ "id", "url" }`. Requests carry the browser's cookies, for a sign-in in front of the hook.

`dsa apply-decisions` records each decision exactly as `dsa serve` would, in the app's decisions
file in the repo. Commit that file, or open a pull request with it. The next published scan shows
the decisions.

The github adapter takes the repo from `host.github.repo`, then `github.defaultRepo`, then
`GITHUB_REPOSITORY`. For GitHub Enterprise Server, set `host.github.server` (and `api` if it isn't
`<server>/api/v3`). It reads issues with `GITHUB_TOKEN` (or `GH_TOKEN`).

## `history`: where run history persists

Run history (the DuckDB file), screenshots, renderings and the review queue live in the data folder
(default `.dsa/`). On a server the folder simply stays put. A CI job starts empty, so it pulls the
folder before the run and pushes it after.

| `history.adapter` | What it does |
|---|---|
| `local` (default) | Nothing: the folder stays where it is. |
| `git-branch` | Keeps the folder on a branch of the measured repo (`history.branch`, default `dsa-data`), separate from the product's code. It uses the repo's own git and credentials, through a throwaway index, so the working tree and current branch are never touched. `keep: "latest"` holds the branch at one commit, which force-pushes that branch. Databases are kept gzipped (`dsa.duckdb.gz`), since GitHub refuses a file over 100 MB. |
| `command` | Runs your `history.pull` and `history.push` shell commands, with `{dir}` filled in. Use it for an object store or an artifact store. |

`dsa run` and `dsa apply-decisions` pull before and push after (`--no-history` skips both). For a
separate job, such as one that only publishes, run `dsa history pull` first.

These entries are never persisted: `secrets.json`, `auth/`, `site/`, `report/`, `remotes/`,
`agent/`, `serve/`, and `*.wal` and `*.tmp` files. Add more with `history.exclude`.

Review decisions are not part of history. They live in each app's decisions file in the repo,
where people can review them.

## Example 1: a long-running server

dsa runs on a machine that has a checkout of the product, behind the company's sign-in proxy at
`https://example.com/dsa/`. The deploy updates that checkout. The live site reports its version at
`/version.json`, so dsa can tell whether the checkout has caught up.

```jsonc
// dsa.config.json
{
  "system": { "name": "Acme UI", "packages": ["@acme/ui"] },
  "live": {
    "revision": { "endpoint": "https://example.com/version.json" },
    "app": { "url": "https://example.com/", "auth": ".dsa/auth/example.com.json" },
    "storybook": { "url": "https://example.com/storybook/", "auth": ".dsa/auth/example.com.json" }
  },
  "host": { "base": "/dsa/", "url": "https://example.com/dsa/" },
  "history": { "adapter": "local" }
}
```

```bash
npx --no dsa login https://example.com/ --out .dsa/auth/example.com.json
npx --no dsa serve --host 0.0.0.0 --base /dsa/ --allow-host example.com
```

Proxy `/dsa/` to `127.0.0.1:4319`, behind your sign-in. The Run button refuses while the checkout
isn't the live revision (between a deploy and the checkout update, say).

## Example 2: CI plus any static host

A pipeline builds the site and deploys it to a static host (an object store, a CDN, a plain web
server). The same pipeline, after the build, scans the built folder and publishes the dashboard
into it at `/dsa/`. History lives on a git branch.

```jsonc
// dsa.config.json
{
  "system": { "name": "Acme UI", "packages": ["@acme/ui"] },
  "live": {
    "revision": { "env": ["CI_COMMIT_SHA"] },
    "app": { "dir": "dist", "base": "/" },
    "storybook": { "dir": "packages/ui/storybook-static" }
  },
  "host": {
    "adapter": "generic",
    "rescan": { "url": "https://ci.example.com/acme/site/pipelines/new", "method": "link" },
    "decisions": { "mode": "post", "url": "https://hooks.example.com/dsa-decisions" }
  },
  "history": { "adapter": "git-branch", "branch": "dsa-data" }
}
```

The deploy job, in any CI (shown as shell steps):

```bash
npm ci
npm run build                      # → dist/, what gets deployed
npm run build-storybook            # → packages/ui/storybook-static
npx --no dsa setup                      # the headless browser (cache it between runs)
npx --no dsa run --shots                # checks CI_COMMIT_SHA, pulls and pushes history
npx --no dsa publish --out dist/dsa     # the dashboard, inside the site
# …then deploy dist/ as you already do
```

Point the webhook at a small job that runs `npx --no dsa apply-decisions --file -` with the request
body on stdin, then commits the decisions file. Or leave out `decisions` to download the file
instead.

## Example 3: GitHub Pages (private or public)

### Setup checklist

Everything a GitHub repo needs, in one place. Each item links to where it is explained.

1. **Install dsa in the repo** (`devDependencies`, from the release tarballs: README, *Install*). Workflows
   run it as `npx --no dsa` (or `pnpm exec dsa`). Never a bare `npx dsa`: dsa isn't on npm, and an
   unrelated package called `dsa` is, so npx could fetch and run that one.
2. **Create the labels** the workflows listen for. A new-issue link drops a label the repo doesn't have,
   and the re-scan and decisions workflows then never start:
   ```sh
   gh label create dsa-rescan --description "Re-scan the dsa dashboard"
   gh label create dsa-decisions --description "Review decisions from the dsa dashboard"
   gh label create dsa-thread --description "A dsa dashboard thread"
   ```
   (`host.github.rescanLabel` and `host.github.label` change the first two names.)
3. **Copy the workflows:** the Pages workflow and the decisions workflow below, the re-scan workflow
   ([Re-scan by issue](#re-scan-by-issue-github-no-service)), and the thread workflow
   (`npx --no dsa agent workflow > .github/workflows/dsa-thread.yml`,
   [Threads on a published page](#threads-on-a-published-page)).
4. **Repository secrets and variables:** `ANTHROPIC_API_KEY` for threads (and `ANTHROPIC_WORKSPACE_ID` for
   a key not scoped to a workspace); the relay's own secrets if you use it ([relay.md](relay.md)).
5. **Repository settings:** Pages from GitHub Actions; and *Settings → Actions → General → Allow GitHub
   Actions to create and approve pull requests*, for decisions with `mode: "pr"` and for `/dsa draft-fix`.

Without a label or a secret, nothing errors where you can see it: a request just isn't answered. Check
the Actions tab after the first one.

The product deploys to GitHub Pages from a workflow. CI can't load a private Pages site, so the
built folder is the live source. The dashboard goes into the same Pages artifact at `/dsa/`.
Re-scan goes through the [scan relay](relay.md), which starts the deploy workflow and shows its
progress; decisions come back as issues.

```jsonc
// dsa.config.json
{
  "system": { "name": "Acme UI", "packages": ["@acme/ui"] },
  "live": {
    "revision": { "sources": ["env"] },
    "app": { "dir": "dist", "base": "/" },
    "storybook": { "dir": "packages/ui/storybook-static" }
  },
  "host": { "adapter": "github", "github": { "workflow": "pages.yml" }, "relay": { "url": "https://relay.example.com/" }, "decisions": { "mode": "pr" } },
  "history": { "adapter": "git-branch" }
}
```

Add the dsa steps to the Pages workflow, between the build and the upload:

```yaml
# .github/workflows/pages.yml
name: pages
on:
  push: { branches: [main] }
  workflow_dispatch:            # the scan relay starts this when someone presses Re-scan
permissions:
  contents: write               # push the dsa-data branch
  pages: write
  id-token: write
concurrency: { group: pages, cancel-in-progress: false }   # one scan and deploy at a time, however it was started
jobs:
  deploy:
    runs-on: ubuntu-latest      # Linux: macOS and Windows minutes weigh 2–10× on private repos
    environment: github-pages
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }  # git history tells new code from old
      - uses: actions/setup-node@v4
        with: { node-version: 22, cache: npm }
      - run: npm ci
      - run: npm run build && npm run build-storybook
      - uses: actions/cache@v4
        with: { path: ~/.cache/ms-playwright, key: playwright-${{ runner.os }} }
      - run: npx --no dsa setup
      - run: npx --no dsa run --shots           # live revision: GITHUB_SHA, this deploy
      - run: npx --no dsa publish --out dist/dsa
      - uses: actions/upload-pages-artifact@v3
        with: { path: dist }
      - uses: actions/deploy-pages@v4
```

And a workflow that applies decisions filed from the dashboard. It runs only for the label, and
only for people with access to the repo. With `mode: "pr"` it opens a pull request, so a person
reviews the decisions before they land:

```yaml
# .github/workflows/dsa-decisions.yml
name: dsa decisions
on:
  issues: { types: [opened, edited, labeled] }
permissions:
  contents: write
  issues: write
  pull-requests: write
jobs:
  apply:
    if: >-
      contains(github.event.issue.labels.*.name, 'dsa-decisions') &&
      contains(fromJSON('["OWNER","MEMBER","COLLABORATOR"]'), github.event.issue.author_association)
    runs-on: ubuntu-latest
    env:
      GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
      GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
      ISSUE: ${{ github.event.issue.number }}
      WHO: ${{ github.event.issue.user.login }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22, cache: npm }
      - run: npm ci
      - run: npx --no dsa apply-decisions --issue "$ISSUE" --who "$WHO" --close
      - name: Open a pull request with the decisions
        run: |
          git switch -c "dsa/decisions-$ISSUE"
          git add -A -- ':!.dsa'
          git -c user.name=dsa -c user.email=dsa@users.noreply.github.com commit -m "Review decisions from #$ISSUE"
          git push -u origin "dsa/decisions-$ISSUE"
          gh pr create --fill --body "Decisions filed in #$ISSUE from the dashboard."
```

The issue's author and number reach the shell through `env`, never pasted into the script, so an
issue title or name can't inject commands.

For a scheduled re-scan that isn't the deploy job, use `"sources": ["github-deployment"]`, so the
live revision comes from the Pages deployment rather than the branch tip. Give the job
`deployments: read`.

## Adapters

Every seam is an interface in [`src/deploy/types.ts`](../src/deploy/types.ts):

- `RevisionSource`: one way to learn the live revision. Built in: `value`, `endpoint`, `env`. A host
  adapter adds its own through `revisionSources`.
- `HostAdapter`: `actions()` (what the static page's buttons do), `readDecisions(ref)` (where
  `dsa apply-decisions` reads from), `applied()` (close the loop, optional).
- `HistoryFactory` / `HistoryBackend`: `pull(dir)` and `push(dir, message)`.
- `ScanRunner` ([`src/relay/runners.ts`](../src/relay/runners.ts)): `trigger()`, `status(id)`,
  `listActive()`, for the scan relay. Built in: `github` (`workflow_dispatch`) and `webhook`.

An add-on offers more with `defineAddon({ hosts: [...], histories: [...] })`. The config picks one
by name, and a later adapter with the same name wins over a built-in one. An unknown name is an
error, never a silent fallback.

Built in: [`generic`](../src/deploy/host.ts), [`github`](../src/deploy/adapters/github.ts),
[`local`](../src/deploy/history.ts), [`git-branch`](../src/deploy/adapters/git-branch.ts),
[`command`](../src/deploy/adapters/command.ts).

## What isn't covered yet

- **Source tags with SWC.** Next.js on SWC (its default) and other SWC builds aren't tagged. Add a
  Babel config to use the Babel plugin, or match without tags as before.
- **Live previews in the component picker need `dsa serve` on the same machine as the browser.**
  The picker loads Storybook through a second proxy on localhost, which a remote proxy doesn't
  reach. Behind one, the picker's live previews don't load. The review's measured renderings and
  screenshots still show.
- **History is one writer at a time.** Two runs pushing the same `dsa-data` branch at once: the
  second fails and says to run again. Use your CI's concurrency setting.
