# Dashboard UI

The React app behind the dashboard (`dsa serve`, the report, `dsa publish`). It builds to one script
and one stylesheet in `../templates/ui`, which the report embeds, so the page also opens from disk.
The build output is committed: running dsa never needs this build.

```sh
npx -y pnpm@10.28.0 --filter @snds-design/dsa-dashboard-ui install
npx -y pnpm@10.28.0 --filter @snds-design/dsa-dashboard build:ui
```

The design system's name in the UI comes from its profile (`label`), never from this code.

## Built on Unicron

The interface uses [Unicron](https://github.com/snds/unicron) (`@unicron/ui`, `@unicron/tokens`),
installed from its GitHub release tarballs (see Unicron's `docs/05-consuming.md`). The override that
pins the tokens tarball lives in the root `pnpm-workspace.yaml`. Bumping means editing the two URLs
here and that override.

- **Components** come from `@unicron/ui/<name>`. Only `alert`, `card` and `chart` stay local in
  `src/components/ui`: Unicron has no card or inline alert, and the chart wraps Recharts.
- **Icons** go through `src/components/icons.tsx`, which maps the names the views use onto
  Unicron's Carbon glyphs. Add a mapping there; never import an icon library in a view.
- **Styles:** `src/index.css` is the app-extension layer: DSA's accent theme (`data-theme="dsa"`)
  and aliases from the names the views use to Unicron's roles. Warning follows Unicron's rule: body
  ink inside a warning edge, no tint. After any colour change, run `npx unicron-contrast src/index.css`.
- **Lean stylesheet:** `src/unicron.css` lists the Unicron modules the app imports, so Tailwind
  skips the rest. When you import a new module, run `npx unicron-sources src/unicron.css <modules>`;
  `test/unicron-modules.test.ts` fails until the list matches.
- **Dev dependencies the app doesn't import:** `@base-ui/react` and `next-themes`. The review add-on's
  browser tests (`packages/review/test/harness.browser.test.ts`) borrow this folder's `node_modules`
  as a sample component kit, and their sample components import both. Keep them.

## Writing rules

- **Button labels:** a verb and at most one object, two or three words ("Run in the background",
  "Copy command", "Try again"). Four only to name a scope ("Create issues for all"). Sentence case,
  never Title Case. Anything longer is an explanation: put it in the description, helper text or a
  tooltip, not on the button.
- **Dialogs:** pick one of Unicron's named sizes (`question`, `review`, `form`, `compose`, `viewer`,
  `full`) with `size` on `DialogContent`. Never set widths, heights or `p-*`; a dialog that needs
  other padding sets `[--c-dialog-padding:…]` (`test/dialog-padding.test.tsx` checks it).
