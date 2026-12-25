#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Marcel Petrick
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Turn measured results into badge data for https://shields.io/badges/endpoint-badge.
 *
 *   node scripts/write-badge.mjs coverage <coverage-summary.json> <directory>
 *   node scripts/write-badge.mjs mutation <mutation-summary.json> <directory>
 *
 * The pipeline publishes the files with GitHub Pages under /badges/, so the
 * README always shows the numbers of the last successful run on main.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** @param {string} label @param {number} percent @param {number} minimum */
export function badge(label, percent, minimum) {
  if (!Number.isFinite(percent) || percent < 0 || percent > 100)
    throw new Error(`${label} has no valid result: ${percent}`);
  return {
    schemaVersion: 1,
    label,
    // Round down: a badge must not promise more than was measured.
    message: `${(Math.floor(percent * 100 + 1e-6) / 100).toFixed(2)}%`,
    color: percent >= minimum ? "brightgreen" : "red",
  };
}

/** @param {string} kind @param {any} summary */
export function badges(kind, summary) {
  if (kind === "coverage") {
    /** @param {{ covered: number, total: number }} part */
    const percent = ({ covered, total }) => (covered / total) * 100;
    return {
      "lines.json": badge("line coverage", percent(summary.total.lines), 99),
      "branches.json": badge(
        "branch coverage",
        percent(summary.total.branches),
        99,
      ),
    };
  }
  if (kind === "mutation")
    return { "mutation.json": badge("mutation score", summary.score, 80) };
  throw new Error(`Unknown kind of badge: ${kind}`);
}

async function main() {
  const [kind, source, directory] = process.argv.slice(2);
  if (!directory)
    throw new Error(
      "Usage: node scripts/write-badge.mjs <coverage|mutation> <summary> <directory>",
    );
  const files = badges(kind, JSON.parse(await readFile(source, "utf8")));
  await mkdir(directory, { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    await writeFile(path.join(directory, name), JSON.stringify(content));
    console.log(`${name}: ${content.message}`);
  }
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
