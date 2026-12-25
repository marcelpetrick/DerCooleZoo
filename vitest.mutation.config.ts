// SPDX-FileCopyrightText: 2026 Marcel Petrick
// SPDX-License-Identifier: GPL-3.0-or-later
import { mergeConfig } from "vitest/config";
import base from "./vite.config";
// Stryker counts every failed test as a detected mutant. With the usual limits a
// merely slow mutant would fail that way too, or end as a runtime error if the time
// is lost in a hook. It must reach Stryker's own time limit instead, which is
// reported separately and counts against the score.
export default mergeConfig(base, {
  test: {
    testTimeout: 600_000,
    hookTimeout: 600_000,
    // On GitHub, Vitest would also report every detected mutant as an error of the run.
    reporters: ["default"],
  },
});
