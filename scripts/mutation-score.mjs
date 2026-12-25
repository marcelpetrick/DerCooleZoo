#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Marcel Petrick
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Join the Stryker reports of all shards and enforce the mutation gate.
 *
 *   node scripts/mutation-score.mjs <directory with JSON reports> [shards]
 *
 * score = killed / (killed + survived + not covered + timed out)
 *
 * Raw counts are added before dividing. Timeouts count against the score, which
 * is stricter than Stryker's own formula. Mutants that cannot run at all are
 * reported separately and are in neither number. The result is written to
 * mutation-summary.json in the given directory.
 */
import { appendFile, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { OTHER_SHARD } from "./mutation-shard.mjs";

export const MINIMUM = 80;
const COUNTED = ["Killed", "Survived", "NoCoverage", "Timeout"];
const INVALID = ["RuntimeError", "CompileError", "Ignored"];

/**
 * @typedef {{ mutatorName: string, replacement?: string, status: string,
 *   statusReason?: string,
 *   location: { start: { line: number, column: number }, end: object } }} Mutant
 * @typedef {{ files: Record<string, { mutants: Mutant[] }> }} Report
 */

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
    invalid: 0,
  });
  const total = empty();
  /** @type {Record<string, ReturnType<typeof empty>>} */
  const files = {};
  const undetected = [];
  for (const [id, { file, seen, results }] of all) {
    if (seen !== shards)
      throw new Error(`Not every report knows this mutant: ${id}`);
    if (results.length !== 1)
      throw new Error(`Tested ${results.length} times instead of once: ${id}`);
    const [mutant] = results;
    if (![...COUNTED, ...INVALID].includes(mutant.status))
      throw new Error(`Unfinished mutant (${mutant.status}): ${id}`);
    const kind = /** @type {const} */ ({
      Killed: "killed",
      Survived: "survived",
      NoCoverage: "notCovered",
      Timeout: "timedOut",
    })[mutant.status];
    files[file] ??= empty();
    total[kind ?? "invalid"]++;
    files[file][kind ?? "invalid"]++;
    if (kind && kind !== "killed")
      undetected.push({
        file,
        line: mutant.location.start.line,
        mutator: mutant.mutatorName,
        replacement: mutant.replacement ?? "",
        status: mutant.status,
      });
  }
  return { ...rate(total), files: mapValues(files, rate), undetected };
}

/** @param {{ killed: number, survived: number, notCovered: number, timedOut: number, invalid: number }} counts */
function rate(counts) {
  const valid =
    counts.killed + counts.survived + counts.notCovered + counts.timedOut;
  return { ...counts, valid, score: valid ? (counts.killed / valid) * 100 : 0 };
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
    `| ${name} | ${counts.score.toFixed(2)}% | ${counts.killed} | ${counts.survived} | ${counts.notCovered} | ${counts.timedOut} | ${counts.invalid} |`;
  return [
    `## Mutation score: ${summary.score.toFixed(2)}% (minimum ${MINIMUM}%)`,
    "",
    "| File | Score | Killed | Survived | Not covered | Timed out | Cannot run |",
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
