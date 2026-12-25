// SPDX-FileCopyrightText: 2026 Marcel Petrick
// SPDX-License-Identifier: GPL-3.0-or-later
import { mergeConfig } from "vitest/config";
import base from "./vite.config";
// Stryker counts every failed test as a detected mutant. With the usual limit a
// merely slow mutant would fail that way too; it must reach Stryker's own time
// limit instead, which is reported separately and counts against the score.
export default mergeConfig(base, { test: { testTimeout: 120_000 } });
