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
    // Vitest's 5 s are too short on a busy machine. The few tests that calculate for
    // seconds even on a quiet one have a longer limit of their own; the code prepared
    // for mutation tests makes them many times slower still.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      reporter: ["text", "json", "json-summary", "html"],
      thresholds: { statements: 99, branches: 99, functions: 99, lines: 99 },
    },
  },
});
