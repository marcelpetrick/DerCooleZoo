// SPDX-FileCopyrightText: 2026 Marcel Petrick
// SPDX-License-Identifier: GPL-3.0-or-later
import { defineConfig } from "vitest/config";
export default defineConfig({
  base: "./",
  build: { chunkSizeWarningLimit: 2000 },
  test: {
    include: ["tests/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      reporter: ["text", "json", "json-summary", "html"],
      thresholds: { statements: 99, branches: 99, functions: 99, lines: 99 },
    },
  },
});
