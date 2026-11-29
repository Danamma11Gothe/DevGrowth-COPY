import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Tests use their OWN SQLite file (prisma/test.db), never dev.db.
// The path is relative to prisma/schema.prisma, like DATABASE_URL in .env.
const TEST_DATABASE_URL = "file:./test.db";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // `import "server-only"` is resolved by Next.js itself (no npm package).
      // Tests run on the server, so it maps to Next's empty server-side stub.
      "server-only": fileURLToPath(
        new URL("./node_modules/next/dist/compiled/server-only/empty.js", import.meta.url)
      ),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // GitHub sync is always OFF in tests (tests that need it stub these
    // variables and fetch). Set here so a real token in .env is never used.
    env: { DATABASE_URL: TEST_DATABASE_URL, GITHUB_SYNC_ENABLED: "false", GITHUB_TOKEN: "" },
    globalSetup: ["./tests/setup/global-setup.ts"],
    setupFiles: ["./tests/setup/env-guard.ts", "./tests/setup/mock-next-cache.ts"],
    // One SQLite file is shared, so test files run one after another.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
