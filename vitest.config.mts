import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Tests use their OWN SQLite file (prisma/test.db), never dev.db.
// The path is relative to prisma/schema.prisma, like DATABASE_URL in .env.
const TEST_DATABASE_URL = "file:./test.db";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    env: { DATABASE_URL: TEST_DATABASE_URL },
    globalSetup: ["./tests/setup/global-setup.ts"],
    setupFiles: ["./tests/setup/env-guard.ts", "./tests/setup/mock-next-cache.ts"],
    // One SQLite file is shared, so test files run one after another.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
