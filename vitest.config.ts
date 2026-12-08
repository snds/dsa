import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    // Add-ons import the core and each other by name; tests run them against the source.
    alias: [
      { find: /^@snds-design\/dsa$/, replacement: at("./src/index.ts") },
      { find: /^@snds-design\/dsa\/engine$/, replacement: at("./src/engine/index.ts") },
      { find: /^@snds-design\/dsa\/tag$/, replacement: at("./src/tag/index.ts") },
      { find: /^@snds-design\/dsa\/relay$/, replacement: at("./src/relay/index.ts") },
      { find: /^@snds-design\/dsa\/relay\/node$/, replacement: at("./src/relay/node.ts") },
      // The dashboard app's own imports, for its component tests.
      { find: /^@\//, replacement: at("./packages/dashboard/ui/src/") },
      ...["review", "dashboard", "figma", "agent", "history"].map((n) => ({ find: new RegExp(`^@snds-design/dsa-${n}$`), replacement: at(`./packages/${n}/src/index.ts`) })),
    ],
  },
  esbuild: { jsx: "automatic" },
  test: {
    // A headless browser can take over 10 seconds to close when the whole suite is running.
    hookTimeout: 30_000,
    include: ["test/**/*.test.ts", "packages/*/test/**/*.test.ts", "packages/dashboard/ui/test/**/*.test.{ts,tsx}"],
    testTimeout: 30_000,
    // Unicron installs from its GitHub release tarball, so pnpm's store folder carries the URL's
    // encoded "/" (%2F), which Node's own loader refuses. Vite loads it instead.
    server: { deps: { inline: [/@unicron\//, /@unicron\+/] } },
  },
});
