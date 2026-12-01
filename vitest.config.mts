import { fileURLToPath } from "node:url"
import { defineConfig } from "vitest/config"

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    environment: "node",
    // The default "forks" pool crashes every file here with "Cannot read properties of undefined (reading 'config')"
    // (vitest 5.1 + vite 8 on Windows); vmThreads runs them fine.
    pool: "vmThreads",
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["./test/setup.ts"],
    // `server-only` throws outside a React Server build; tests import server modules directly.
    alias: { "server-only": fileURLToPath(new URL("./test/server-only-stub.ts", import.meta.url)) },
  },
})
