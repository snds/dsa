import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { strippedKeys, isSuiteConfig, migrateSuiteConfig } from "./migrate.js";

export const CONFIG_FILENAME = "dsa.config.json";

const nonNegativeInt = (fallback: number) => z.number().int().min(0).default(fallback);

// Sections below without defaults are read by features that land later (repo
// discovery, findings, element review, add-ons). They stay absent from the parsed
// config when a file leaves them out, so older configs parse exactly as before.

/** Where a library's or consumer's code lives, and who owns it. Shared by `system`, `system.children`, `consumers`, `extraRepos`. */
const sourceFields = {
  path: z.string().optional().describe("Folder of its code, relative to the config root (another checkout may be outside it, e.g. ../prototype)."),
  sources: z
    .array(z.string())
    .optional()
    .describe('Folders of its code, when there are several: inside the repo or in another checkout ("../vendor/ds/packages/ui"), or a glob of package folders ("../vendor/ds/packages/*", which also picks up its tokens package). With `git`, folders inside the clone. Set by `dsa sources --pin` or Settings → Sources. Without `path` or `sources`, dsa finds them.'),
  git: z
    .object({ url: z.string(), ref: z.string().optional() })
    .optional()
    .describe("Clone from here when `path` is missing (or when runs are told to use remotes). Only ever read."),
  aliases: z.record(z.string(), z.string()).optional().describe('Import aliases beyond tsconfig paths, e.g. { "@/": "src/" }, relative to this folder.'),
  exclude: z.array(z.string()).optional().describe("Paths to skip inside this folder (vendored copies, generated code)."),
  pin: z
    .object({ file: z.string() })
    .optional()
    .describe("A file holding the core commit SHA this code is pinned to; currency is then days and commits behind core's main."),
  owner: z.string().optional().describe("Team that owns it; findings about it are routed here."),
  repo: z.string().optional().describe('GitHub repo "owner/name" that receives its issues.'),
};

const LibrarySchema = z.object({
  name: z.string().describe("Library name."),
  packages: z.array(z.string()).default([]).describe("Packages it publishes."),
  localAliases: z.array(z.string()).optional().describe("In-repo import sources that are this library."),
  tagPrefixes: z.array(z.string()).optional().describe('Element tag prefixes it owns ("ck-" maps <ck-card> to Card): Angular selectors, global Vue components, web components.'),
  ...sourceFields,
});

const ConsumerSchema = z.object({
  name: z.string().describe("Consumer name (an app)."),
  ...sourceFields,
});

const FlowStepSchema = z.union([
  z.object({ click: z.string(), nth: z.number().int().optional(), within: z.string().optional() }),
  z.object({ dblclick: z.string(), nth: z.number().int().optional(), within: z.string().optional() }),
  z.object({ hover: z.string(), nth: z.number().int().optional(), within: z.string().optional() }),
  z.object({ check: z.string(), nth: z.number().int().optional(), within: z.string().optional() }),
  z.object({ fill: z.object({ label: z.string(), text: z.string() }), nth: z.number().int().optional(), within: z.string().optional() }),
  z.object({ press: z.string() }),
  z.object({ upload: z.string(), nth: z.number().int().optional(), within: z.string().optional() }),
  z.object({ wait: z.number() }),
]);

const AppSchema = z.object({
  versions: z.boolean().optional().describe("Measure package versions and pin currency (default on)."),
  components: z.boolean().optional().describe("Measure component use and overrides (default on)."),
  lookalikes: z.boolean().optional().describe("Measure native look-alikes (default on). Usually off for Storybook."),
  tokens: z.boolean().optional().describe("Measure token compliance (default on)."),
  tokenSkip: z.array(z.string()).optional().describe("Files left out of token compliance, globs relative to the app."),
  start: z.string().optional().describe('How to start the app for screenshots, e.g. "npm run dev -- --port {port}".'),
  url: z.string().optional().describe("URL once started; {port} is filled in."),
  routes: z.array(z.string()).optional().describe("Pages to visit; replaces the routes found in the source."),
  extraRoutes: z.array(z.string()).optional().describe("Pages visited first, added to the ones found in the source."),
  flows: z
    .array(
      z.object({
        name: z.string(),
        route: z.string(),
        steps: z.array(FlowStepSchema),
        reveals: z.array(z.string()).optional(),
        notes: z.string().optional(),
      }),
    )
    .optional()
    .describe("Written-down UI sequences that reveal elements only a filled field or an upload shows."),
  routeSource: z
    .object({ module: z.string(), export: z.string() })
    .optional()
    .describe("A module of the app (path from its folder) whose export lists every route: an array, or a function (it may be async) that returns one, e.g. the app's route formatter over its registries. Loaded through the running app's build; its routes are visited first."),
  profiles: z
    .array(
      z.object({
        name: z.string(),
        route: z.string(),
        storage: z.record(z.string(), z.string().nullable()).optional(),
        session: z.record(z.string(), z.string().nullable()).optional(),
      }),
    )
    .optional()
    .describe("Named starting states: a route opened with local (and session) storage seeded first, no clicking (a wizard step, a feature flag). null removes a key."),
  screenshots: z.boolean().optional().describe("false: never start this app for screenshots."),
  tag: z.boolean().optional().describe("false: start this app without source tags (data-dsa-src). By default dsa adds them when it starts the app, so screenshots match each element by its source line."),
});

/** Where to see one live surface (an app or the system's Storybook): a deployed URL, or the built folder that gets deployed. */
const SurfaceSchema = z
  .object({
    url: z.string().optional().describe("The deployed URL, e.g. https://example.com/app/. Used as is: nothing is started."),
    dir: z
      .string()
      .optional()
      .describe("The built output folder that is deployed (dist, storybook-static), relative to the config root. dsa serves it on localhost for the run."),
    base: z.string().optional().describe('With `dir`: the path the folder is mounted at on the live site, e.g. "/app/" (default "/").'),
    auth: z
      .string()
      .optional()
      .describe("A saved sign-in (browser storage state) for `url`, made once with `dsa login <url>`. Relative to the config root. Never commit it."),
    readApi: z
      .boolean()
      .optional()
      .describe("Let the screenshot crawler read (GET) the site's own /api/ routes, so signed-in pages load their data. Writes stay blocked. Default on for `url`, off for `dir`."),
    readPaths: z
      .array(z.string())
      .optional()
      .describe('Data paths the crawler may read (GET), as globs: "/record-service/**" on the app\'s own origin, or a full URL ("https://gateway.example.com/data/**") for another host. Every write (POST, PUT, PATCH, DELETE) to the app stays blocked.'),
    signIn: z
      .object({
        path: z.string().describe('The app\'s sign-in page, e.g. "/login". A page that lands there is signed in by clicking `click`.'),
        click: z.string().describe('The accessible name of the button (or link) that starts sign-in, e.g. "Sign in with Acme ID". With the identity provider\'s session from `auth`, it signs in without a password.'),
        idp: z.string().optional().describe("The identity provider's origin, e.g. https://id.example.com. Taken from the sign-in redirect when not given."),
      })
      .optional()
      .describe("For apps that keep their tokens in memory (OIDC with PKCE): `auth` keeps only the identity provider's cookies, so every fresh page starts signed out. The crawler signs in once per browser by clicking `click` on `path`, then moves around inside the app. Needs `auth` from `dsa login`."),
  })
  .refine((s) => !(s.url && s.dir), { message: "Give `url` or `dir`, not both." });

const LiveSchema = z
  .object({
    revision: z
      .object({
        value: z.string().optional().describe("The deployed commit SHA, when the deploy step writes it into the config."),
        env: z
          .union([z.array(z.string()), z.literal(false)])
          .optional()
          .describe("Environment variables that hold the deployed commit (default: the common CI ones, such as GITHUB_SHA and CI_COMMIT_SHA). false: don't read them."),
        endpoint: z.string().optional().describe("A URL on the live site that reports its version (JSON or text), e.g. https://example.com/version.json."),
        field: z.string().optional().describe('Where the commit is in the endpoint\'s JSON, as a dotted path (default: sha, commit, revision, version or git.sha).'),
        liveAtField: z.string().optional().describe("Where the time it went live is in the endpoint's JSON (default: deployedAt, builtAt, time or timestamp)."),
        liveAt: z.string().optional().describe("When this revision went live (ISO time), if the deploy step knows it."),
        sources: z
          .array(z.string())
          .optional()
          .describe('The order to try revision sources in. Built in: "value", "endpoint", "env"; host adapters add their own (the GitHub one adds "github-deployment").'),
        environment: z.string().optional().describe('For a host adapter\'s deployment source: the environment name (GitHub: default "github-pages").'),
      })
      .prefault({}),
    onMismatch: z
      .enum(["refuse", "label"])
      .default("refuse")
      .describe("When the checkout isn't the live revision (another commit, or uncommitted changes): refuse to run, or run and label the report loudly."),
    apps: z.record(z.string(), SurfaceSchema).optional().describe("Per app, where its live version is. Apps not listed are started from the checkout as before, and labelled."),
    app: SurfaceSchema.optional().describe("Shorthand for every app without its own entry in `apps`."),
    storybook: SurfaceSchema.optional().describe("Where the system's live Storybook is: a deployed URL or the built storybook-static folder."),
  })
  .describe("What is live in production. With this set, runs check the checkout against the live revision and screenshots come from the live site.");

const HostSchema = z
  .object({
    adapter: z.string().default("generic").describe('Which host adapter turns the static dashboard\'s actions into requests: "generic" or "github" (add-ons may add more).'),
    base: z.string().optional().describe('The sub-path the dashboard is served under, e.g. "/dsa/" (default "/"). Used by dsa serve; dsa publish writes relative links that work under any path.'),
    url: z.string().optional().describe("Where people open the dashboard, e.g. https://example.com/dsa/. Shown in issues and messages."),
    schedule: z
      .array(z.string())
      .optional()
      .describe('When scans run by themselves, as cron lines in UTC ("47 9 * * 1-5"), so the dashboard can show the next one. The github adapter reads them from the workflow file when this is unset.'),
    rescan: z
      .object({
        url: z.string().optional().describe("Where Re-scan goes: a page that starts the scan job (opened in a new tab), or a webhook (POSTed to). Not used with method \"issue\"."),
        method: z.enum(["link", "post", "issue"]).default("link").describe('link: open url; post: send a request to url; issue (github adapter): open a filled-in issue that a workflow turns into a scan, so no service or token is needed.'),
        label: z.string().optional(),
        status: z.string().optional().describe('With method "post": a URL that reports one run ({id} is filled in), so the page can show its progress. Answers { status: "queued"|"running"|"done"|"failed", steps?: { done, total, current }, url?, startedAt?, error? }.'),
        active: z.string().optional().describe('With method "post": a URL that lists the runs going now ({ runs: [...] }, same shape), so the page can show a scan that started elsewhere.'),
        estimateSeconds: z.number().min(0).optional().describe("How long a scan usually takes, when earlier runs can't tell."),
      })
      .optional()
      .describe("The static dashboard's Re-scan button (generic adapter)."),
    relay: z
      .object({
        url: z.string().describe("The scan relay's address (https://relay.example.com/, or <dsa serve>/relay/). The published page signs viewers in there and Re-scan starts the scan through it. See docs/relay.md."),
        label: z.string().optional(),
      })
      .optional()
      .describe("Where the published dashboard's Re-scan goes: a scan relay that holds the runner credential, so viewers only sign in. Also `dsa publish --relay <url>`."),
    decisions: z
      .object({
        mode: z.enum(["export", "post", "issue", "pr"]).optional().describe("export: download a file; post: send it to `url`; issue / pr (the github adapter): file it as an issue that a workflow applies, committing it (issue) or opening a pull request (pr). Default: the adapter's (generic export, github issue)."),
        url: z.string().optional().describe("For post: the webhook that receives the decisions file."),
      })
      .optional()
      .describe("Where decisions made on the static dashboard go."),
    github: z
      .object({
        repo: z.string().optional().describe('The repo "owner/name" whose workflow re-scans and receives decisions (default: github.defaultRepo).'),
        workflow: z.string().default("dsa.yml").describe("The workflow file that runs the scan (needs a workflow_dispatch trigger)."),
        dispatch: z.boolean().optional().describe("No longer used: Re-scan goes through the scan relay (host.relay). Kept so older configs still load."),
        ref: z.string().optional().describe("The branch the workflow runs on (default: the repo's default branch)."),
        label: z.string().default("dsa-decisions").describe("The label on decision issues, which the apply workflow listens for."),
        rescanLabel: z.string().default("dsa-rescan").describe('The label on re-scan issues (host.rescan.method "issue"), which the scan workflow listens for.'),
        server: z.string().default("https://github.com").describe("GitHub's web address (GitHub Enterprise Server: your host)."),
        api: z.string().optional().describe("GitHub's API address (default https://api.github.com, or <server>/api/v3 for a server)."),
      })
      .prefault({}),
  })
  .describe("How the dashboard is hosted: the sub-path, and what its Re-scan and decision buttons do when it is a static site.");

const HistorySchema = z
  .object({
    adapter: z.string().default("local").describe('Where run history and the data folder persist between runs: "local" (stays in the data folder), "git-branch", or "command" (your own pull and push commands, e.g. for an object store).'),
    branch: z.string().default("dsa-data").describe("git-branch: the branch that holds the data folder."),
    remote: z.string().default("origin").describe("git-branch: the remote to fetch from and push to."),
    keep: z.enum(["all", "latest"]).default("all").describe("git-branch: keep every push as a commit, or keep the branch at one commit (smaller; force-pushes the data branch)."),
    pull: z.string().optional().describe("command: the shell command that restores the data folder ({dir} is filled in)."),
    push: z.string().optional().describe("command: the shell command that saves it ({dir} is filled in)."),
    exclude: z.array(z.string()).optional().describe("Data folder entries never persisted, on top of secrets.json, auth/, site/ and report/."),
  })
  .describe("Where run history (the DuckDB file) and the rest of the data folder persist between runs.");

const SystemSchema = z
  .object({
    name: z.string().default("design-system").describe("Human name of the design system being measured."),
    packages: z
      .array(z.string())
      .default([])
      .describe("Import sources that count as design-system components (exact name or package prefix)."),
    localAliases: z
      .array(z.string())
      .default([])
      .describe("In-repo import sources that are the design system (shadcn-style owned source), e.g. @/components/ui."),
    tagPrefixes: LibrarySchema.shape.tagPrefixes,
    mainRef: z.string().optional().describe("Ref treated as the latest core for pin currency (default origin/main, then main)."),
    children: z
      .array(LibrarySchema)
      .optional()
      .describe("Child libraries built on the core (a product kit, a prototype). Scored on their own; they consume the core."),
    ...sourceFields,
  })
  .prefault({});

export const ConfigSchema = z
  .object({
    $schema: z.string().optional().describe("JSON Schema URL for editor support."),
    profile: z
      .string()
      .optional()
      .describe("The design system's profile module: a path relative to this file, or a package name. See docs/architecture.md."),
    system: SystemSchema,
    discovery: z
      .object({ threshold: z.number().min(0).max(1).default(0.9).describe("Confidence a found folder needs before dsa reads it as the system's source (0–1).") })
      .optional()
      .describe("Finding the system's source when `system.path` / `system.sources` are not set."),
    consumers: z
      .array(ConsumerSchema)
      .optional()
      .describe("Consumers, listed explicitly. When absent, workspaces that depend on a system package are found."),
    extraRepos: z.array(ConsumerSchema).optional().describe("Consumers in other checkouts, added to the ones found."),
    internalConsumers: z
      .array(z.string())
      .optional()
      .describe("Consumers the system team owns (docs, Storybook): scored, but not counted toward cross-consumer clusters."),
    scan: z
      .object({
        include: z
          .array(z.string())
          .default(["**/*.{tsx,jsx,ts,js,mjs,vue,svelte,html,astro,njk,twig,hbs,liquid,erb,ejs}"])
          .describe("Glob patterns of files to scan, relative to the config root. Every command reads the same files (scan, ratchet, run)."),
        exclude: z
          .array(z.string())
          .default(["**/node_modules/**", "**/dist/**", "**/*.test.*", "**/*.spec.*", "**/*.stories.*"])
          .describe("Glob patterns to leave out."),
      })
      .prefault({}),
    hosts: z
      .object({
        by: z.enum(["file", "dir"]).default("file").describe("What counts as one host when counting pattern spread: a file or its directory."),
      })
      .prefault({}),
    patterns: z
      .object({
        minOccurrences: z.number().int().min(1).default(3).describe("Occurrences needed before a composition is more than a snowflake (rule of three)."),
        minHosts: z.number().int().min(1).default(2).describe("Distinct hosts needed before a composition is more than a snowflake."),
        minComponents: z.number().int().min(1).default(2).describe("Minimum design-system or local components in a composition for it to be considered."),
        ignoreIgnoredTimes: nonNegativeInt(3).describe("A candidate ignored this many times is parked and no longer raised."),
      })
      .prefault({}),
    correctUse: z
      .object({
        rawElements: z
          .array(z.string())
          .default(["button"])
          .describe(
            "Plain HTML tags that bypass the design system when written in a consumer (counted as rawElements). An element handed to a component through a prop, e.g. render={<button />}, is the system's element and isn't counted.",
          ),
        elementMap: z
          .string()
          .optional()
          .describe("The system's element map (which native elements it replaces, and with what), relative to the config root. Overrides the profile's."),
        nativeLookalikes: z
          .record(z.string(), z.string())
          .optional()
          .describe('Native elements that imitate a component: { "select": "Select" }. "input[checkbox]" keys set input types. Overrides entries from the element map.'),
        exceptionsFile: z.string().optional().describe("Each app's element-map exceptions, relative to the app. Overrides the profile's."),
        deprecated: z.record(z.string(), z.string()).optional().describe("Deprecated components and their replacements: { OldModal: Modal }."),
      })
      .prefault({}),
    tokens: z
      .object({
        patterns: z.array(z.string()).optional().describe("Regex sources that count as a token reference in styles."),
      })
      .optional(),
    tailwind: z
      .object({
        tierLeakageSpec: z.string().optional().describe("Leak grammar shared with the repo's lint rule. Overrides the profile's."),
        semanticCss: z.union([z.string(), z.array(z.string())]).optional().describe("CSS declaring --color-<name> semantic utilities. Overrides the profile's."),
        classNameOverrides: z.enum(["leaky", "any"]).optional().describe('"leaky" (default): className counts as an override only when it carries drift.'),
        arbitraryValues: z.enum(["color", "all", "none"]).optional().describe("Which arbitrary values count as drift (default color)."),
      })
      .optional()
      .describe("Tailwind / shadcn-style systems: read classes the way the repo's own lint does."),
    apps: z.record(z.string(), AppSchema).optional().describe("Per-app switches, keyed by app, workspace or package name (an app's own dsa.config.json adds its entry). Anything not listed is fully measured."),
    review: z
      .object({
        threshold: z.number().min(0).max(1).optional().describe("Below this confidence a human decides (default 0.9)."),
        labPaths: z.array(z.string()).optional().describe("Specimen pages, globs relative to each app. Overrides the profile's."),
        decisionsFile: z.string().optional().describe("Each app's review decisions, relative to the app. Overrides the profile's."),
      })
      .optional()
      .describe("Element review (the review add-on)."),
    rendered: z
      .object({
        autoStart: z.boolean().optional(),
        useStatic: z.boolean().optional().describe("Measure the static Storybook build instead of starting Storybook."),
        storiesPerComponent: z.number().int().min(1).optional(),
        harness: z.boolean().optional().describe("Draw proposals from the design system's own source with its Vite and React, its Storybook preview file for CSS and providers (default true). false: from its stories only."),
        maxMinutes: z.number().min(0).optional(),
        drawSeconds: z.number().min(1).optional().describe("How long one drawing may take before its page counts as stuck and is replaced (default 30; the first on a page gets five times as long). It is recorded as not drawn, and named in the render log."),
      })
      .optional()
      .describe("Rendered signatures measured in the system's Storybook (the review add-on)."),
    shots: z
      .object({
        url: z.string().optional(),
        routes: z.array(z.string()).optional(),
        auto: z.boolean().optional().describe("Take screenshots on every run."),
        reveal: z.boolean().optional().describe("Open menus, tabs and sheets to find hidden elements (default on)."),
        renderTests: z
          .union([z.boolean(), z.object({ maxMinutes: z.number().min(0).optional(), include: z.array(z.string()).optional() })])
          .optional()
          .describe("Before the crawl, run the app's own component tests (Vitest) with source tags and the evidence ledger on, so what they render is recorded for drawing. Off by default; DSA_RENDER_TESTS=1 turns it on."),
        notProduct: z.union([z.array(z.string()), z.literal(false)]).optional().describe("Paths or words that mark a page as not the product, besides lab, specimen, demo, playground, sandbox, showcase and styleguide. Its photos come last and say so. false turns this off."),
        perGroup: z.number().int().min(0).optional(),
        perQuestion: z.number().int().min(0).optional(),
        maxPages: z.number().int().min(1).optional(),
        maxActions: z.number().int().min(0).optional(),
        maxDepth: z.number().int().min(0).optional(),
        maxMinutes: z.number().min(0).optional(),
        maxAgeDays: z.number().min(0).optional(),
        waitMs: z.number().int().min(0).optional(),
        draw: z.boolean().optional().describe("Draw elements that can't be photographed direct from their code (default true). Drawings are labelled and never count as a photo."),
      })
      .optional()
      .describe("App screenshots for element review (the review add-on)."),
    modules: z
      .object({ figma: z.boolean().optional() })
      .optional()
      .describe("Optional modules. Off modules keep their settings; they just don't run."),
    recommend: z
      .object({
        labels: z.string().optional().describe("A labels.jsonl to calibrate confidence on (one labelled element per line), relative to this file. Without it, confidence is marked uncalibrated."),
        rules: z.string().optional().describe("Each app's machine-readable design-system rules file (control scale, preferred primitives), relative to the app. Read as hard constraints."),
        typescript: z.boolean().optional().describe("Resolve spreads, class constants and prop unions with the TypeScript checker and the app's tsconfig (default true; skipped with a note when unavailable)."),
        calibration: z.string().optional().describe("A saved calibration file (dsa run --save-calibration) to apply instead of fitting one, relative to this file."),
        calibrationForce: z.boolean().optional().describe("Apply a calibration fitted for another system (a different signature set): a cross-system test, said so in the run's notes."),
      })
      .optional()
      .describe("How element recommendations are made: labels, the consumer's rules, the type checker."),
    figma: z
      .object({
        teamIds: z.array(z.string()).optional(),
        projectIds: z.array(z.string()).optional(),
        fileKeys: z.array(z.string()).optional(),
        libraries: z.array(z.object({ name: z.string(), fileKey: z.string(), url: z.string().optional() })).optional(),
        links: z.array(z.object({ url: z.string(), label: z.string().optional() })).optional(),
        editedWithinDays: z.number().int().min(0).optional(),
        maxFiles: z.number().int().min(1).optional(),
      })
      .optional()
      .describe("Figma library usage (the figma add-on)."),
    github: z
      .object({
        defaultRepo: z.string().optional().describe("Repo that receives findings whose owner has none."),
        labels: z.array(z.string()).optional(),
      })
      .optional(),
    agents: z
      .object({
        provider: z.enum(["claude-code", "cursor"]).optional(),
        model: z.string().optional(),
        cursorModel: z.string().optional(),
        mode: z.enum(["advise", "try"]).optional(),
        timeoutMinutes: z.number().min(0).optional(),
      })
      .optional()
      .describe("Agent workbench (the agent add-on)."),
    report: z
      .object({
        title: z.string().optional(),
        timeZone: z.string().optional().describe('IANA time zone for dates in the report, e.g. "America/Los_Angeles".'),
      })
      .optional(),
    live: LiveSchema.optional(),
    host: HostSchema.optional(),
    history: HistorySchema.optional(),
    settings: z.record(z.string(), z.unknown()).optional().describe("Rule settings on top of the metric catalog's defaults."),
    ratchet: z
      .object({
        baseline: z.string().default(".dsa/baseline.json").describe("Path of the correct-use baseline, relative to the config root."),
      })
      .prefault({}),
    output: z
      .object({
        dir: z.string().default(".dsa").describe("Directory the CLI writes JSON reports to, relative to the config root."),
      })
      .prefault({}),
  })
  .describe("dsa.config.json — configuration for @snds-design/dsa.");

export type DsaConfig = z.output<typeof ConfigSchema>;
export type DsaConfigInput = z.input<typeof ConfigSchema>;

export interface LoadedConfig {
  config: DsaConfig;
  /** Absolute path of the config file, or null when defaults are in use. */
  configPath: string | null;
  /** Directory every relative path in the config resolves against. */
  root: string;
  /** Set when the file was an analytics-suite config, converted in memory: what moved and what was left out. */
  migrated?: { moved: string[]; dropped: string[]; notes: string[] };
  /** Keys in the file dsa doesn't know (a misspelling, say), which it ignores. Reported, never silent. */
  unknownKeys?: string[];
}

/** Walk upward from `startDir` until a `dsa.config.json` is found. */
export function findConfigFile(startDir: string): string | null {
  let dir = path.resolve(startDir);
  for (;;) {
    const candidate = path.join(dir, CONFIG_FILENAME);
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export function parseConfig(raw: unknown, source = "config"): DsaConfig {
  const result = ConfigSchema.safeParse(raw);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `  ${i.path.join(".") || "(root)"}: ${i.message}`).join("\n");
    throw new Error(`Invalid ${source}:\n${issues}`);
  }
  return result.data;
}

export interface LoadConfigOptions {
  /** Directory to start discovery from (default: process.cwd()). */
  cwd?: string;
  /** Explicit config path; skips discovery. */
  configPath?: string;
  /** In-memory overrides merged on top of the file (shallow per section). */
  overrides?: DsaConfigInput;
}

export function loadConfig(options: LoadConfigOptions = {}): LoadedConfig {
  const cwd = path.resolve(options.cwd ?? process.cwd());
  const configPath = options.configPath ? path.resolve(options.configPath) : findConfigFile(cwd);
  let raw: Record<string, unknown> = {};
  if (configPath) {
    if (!fs.existsSync(configPath)) throw new Error(`Config file not found: ${configPath}`);
    raw = JSON.parse(fs.readFileSync(configPath, "utf8")) as Record<string, unknown>;
  }
  // A config written for the earlier analytics suite is converted in memory; `dsa config migrate` writes it out.
  let migrated: LoadedConfig["migrated"];
  if (isSuiteConfig(raw)) {
    const m = migrateSuiteConfig(raw);
    raw = m.config as Record<string, unknown>;
    migrated = { moved: m.moved, dropped: m.dropped, notes: m.notes };
  }
  if (options.overrides) raw = mergeSections(raw, options.overrides as Record<string, unknown>);
  const config = parseConfig(raw, configPath ?? "default config");
  const out: LoadedConfig = { config, configPath, root: configPath ? path.dirname(configPath) : cwd };
  if (migrated) out.migrated = migrated;
  // The schema drops keys it doesn't know; a typo like scan.exlude would otherwise do nothing, quietly (code review C C-17).
  const unknown = configPath && !migrated ? strippedKeys(raw, config).filter((k) => k !== "$schema" && !k.startsWith("$")) : [];
  if (unknown.length) out.unknownKeys = unknown;
  return out;
}

function mergeSections(base: Record<string, unknown>, over: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(over)) {
    if (value === undefined) continue;
    const prev = out[key];
    out[key] =
      isPlainObject(prev) && isPlainObject(value) ? { ...prev, ...value } : value;
  }
  return out;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
