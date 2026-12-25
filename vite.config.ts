// SPDX-FileCopyrightText: 2026 Marcel Petrick
// SPDX-License-Identifier: GPL-3.0-or-later
import { defineConfig } from "vitest/config";
/** Port of `npm run preview` and the browser tests; ZOO_PORT overrides it. */
export const previewPort = Number(process.env.ZOO_PORT || 4173);
export default defineConfig({
  base: "./",
  preview: { host: "0.0.0.0", port: previewPort, strictPort: true },
  build: { chunkSizeWarningLimit: 2000 },
  test: {
    include: ["tests/**/*.test.ts"],
    // Many tests run a whole zoo. They take seconds on a quiet machine, but with
    // coverage on a very busy one more than half a minute.
    testTimeout: 120_000,
    hookTimeout: 120_000,
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      reporter: ["text", "json", "json-summary", "html"],
      thresholds: { statements: 99, branches: 99, functions: 99, lines: 99 },
    },
  },
});
