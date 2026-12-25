#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Marcel Petrick
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Join the Stryker reports of all shards and enforce the mutation gate.
 *
 *   node scripts/mutation-score.mjs <directory with JSON reports> [shards]
 *
 * score = killed / all mutants
 *
 * Raw counts are added before dividing. Only a failed test detects a mutant, and
 * a test that merely ran into Vitest's time limit counts as a timeout.
 * Timeouts and mutants without a test result (runtime error, compile error,
 * ignored) count against the score, which is stricter than Stryker's own formula:
 * neither a crashing test runner nor an ignored mutant can raise it. The result is
 * written to mutation-summary.json in the given directory, with a list of all
 * undetected mutants.
 */
import { appendFile, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { OTHER_SHARD } from "./mutation-shard.mjs";

export const MINIMUM = 80;
/** Every final status of a mutant and the column that counts it. */
const COLUMNS = /** @type {const} */ ({
  Killed: "killed",
  Survived: "survived",
  NoCoverage: "notCovered",
  Timeout: "timedOut",
  RuntimeError: "noResult",
  CompileError: "noResult",
  Ignored: "noResult",
});

/**
 * @typedef {{ mutatorName: string, replacement?: string, status: string,
 *   statusReason?: string,
 *   location: { start: { line: number, column: number }, end: object } }} Mutant
 * @typedef {{ files: Record<string, { mutants: Mutant[] }> }} Report
 */

/** Vitest's message for a test or hook that took too long; Stryker calls it killed. */
const TIME_LIMIT = /^(Test|Hook) timed out in \d+ms/;
/** @param {Mutant} mutant */
const statusOf = ({ status, statusReason }) =>
  status === "Killed" && TIME_LIMIT.test(statusReason ?? "")
    ? "Timeout"
    : status;

/** @param {string} file @param {Mutant} mutant */
const identify = (file, mutant) =>
  JSON.stringify([
    file,
    mutant.location,
    mutant.mutatorName,
    mutant.replacement ?? "",
  ]);

/**
 * @param {Report[]} reports
 * @param {number} shards how many reports are expected
 */
export function summarize(reports, shards = reports.length) {
  if (!reports.length || reports.length !== shards)
    throw new Error(`Expected ${shards} reports, found ${reports.length}.`);
  /** @type {Map<string, { file: string, seen: number, results: Mutant[] }>} */
  const all = new Map();
  for (const report of reports)
    for (const [file, { mutants }] of Object.entries(report.files))
      for (const mutant of mutants) {
        const id = identify(file, mutant);
        const entry = all.get(id) ?? { file, seen: 0, results: [] };
        entry.seen++;
        if (mutant.statusReason !== OTHER_SHARD) entry.results.push(mutant);
        all.set(id, entry);
      }
  if (!all.size) throw new Error("The reports contain no mutants.");
  const empty = () => ({
    killed: 0,
    survived: 0,
    notCovered: 0,
    timedOut: 0,
    noResult: 0,
  });
  const total = empty();
  /** @type {Record<string, ReturnType<typeof empty>>} */
  const files = {};
  const undetected = [];
  for (const [id, { file, seen, results }] of all) {
    if (seen !== shards)
      throw new Error(`Not every report knows this mutant: ${id}`);
    // Stryker ignores mutants before it asks for the shard: every report has them.
    const ignored =
      results.length === shards &&
      results.every(({ status }) => status === "Ignored");
    if (results.length !== 1 && !ignored)
      throw new Error(`Tested ${results.length} times instead of once: ${id}`);
    const [mutant] = results;
    const status = statusOf(mutant);
    const column = COLUMNS[status];
    if (!column) throw new Error(`Unfinished mutant (${status}): ${id}`);
    files[file] ??= empty();
    total[column]++;
    files[file][column]++;
    if (column !== "killed")
      undetected.push({
        file,
        line: mutant.location.start.line,
        mutator: mutant.mutatorName,
        replacement: mutant.replacement ?? "",
        status,
      });
  }
  return { ...rate(total), files: mapValues(files, rate), undetected };
}

/** @param {{ killed: number, survived: number, notCovered: number, timedOut: number, noResult: number }} counts */
function rate(counts) {
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  return { ...counts, total, score: (counts.killed / total) * 100 };
}
/**
 * @template T, R
 * @param {Record<string, T>} record
 * @param {(value: T) => R} change
 */
const mapValues = (record, change) =>
  Object.fromEntries(
    Object.entries(record)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => [key, change(value)]),
  );

/** @param {ReturnType<typeof summarize>} summary */
export function toMarkdown(summary) {
  const row = (name, counts) =>
    `| ${name} | ${counts.score.toFixed(2)}% | ${counts.killed} | ${counts.survived} | ${counts.notCovered} | ${counts.timedOut} | ${counts.noResult} |`;
  return [
    `## Mutation score: ${summary.score.toFixed(2)}% (minimum ${MINIMUM}%)`,
    "",
    "| File | Score | Killed | Survived | Not covered | Timed out | No result |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...Object.entries(summary.files).map(([file, counts]) => row(file, counts)),
    row("**All**", summary),
    "",
  ].join("\n");
}

async function main() {
  const [directory, shards] = process.argv.slice(2);
  if (!directory)
    throw new Error(
      "Usage: node scripts/mutation-score.mjs <reports> [shards]",
    );
  const names = (await readdir(directory, { recursive: true })).filter(
    (name) => path.basename(name) === "mutation.json",
  );
  const reports = await Promise.all(
    names.map(async (name) =>
      JSON.parse(await readFile(path.join(directory, name), "utf8")),
    ),
  );
  const summary = summarize(reports, shards ? Number(shards) : undefined);
  await writeFile(
    path.join(directory, "mutation-summary.json"),
    JSON.stringify(summary, null, 2),
  );
  const text = toMarkdown(summary);
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY)
    await appendFile(process.env.GITHUB_STEP_SUMMARY, text);
  if (summary.score < MINIMUM) {
    console.error(
      `Mutation score ${summary.score.toFixed(2)}% is below the minimum of ${MINIMUM}%.`,
    );
    process.exitCode = 1;
  }
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
