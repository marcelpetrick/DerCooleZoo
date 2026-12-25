// SPDX-FileCopyrightText: 2026 Marcel Petrick
// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, test } from "vitest";
import {
  createShardChecker,
  OTHER_SHARD,
  parseShard,
  shardOf,
  strykerPlugins,
} from "../scripts/mutation-shard.mjs";
import { summarize, toMarkdown } from "../scripts/mutation-score.mjs";
import { badge, badges } from "../scripts/write-badge.mjs";
import { releaseNotes } from "../scripts/release-notes.mjs";

const mutant = (line: number, status = "Killed", statusReason?: string) => ({
  id: String(line),
  mutatorName: "StringLiteral",
  replacement: '""',
  location: { start: { line, column: 1 }, end: { line, column: 5 } },
  status,
  statusReason,
});
const report = (...mutants: ReturnType<typeof mutant>[]) => ({
  files: { "src/a.ts": { mutants } },
});

describe("mutation shards", () => {
  test("accept index/count and nothing else", () => {
    expect(parseShard(undefined)).toEqual({ index: 1, count: 1 });
    expect(parseShard("")).toEqual({ index: 1, count: 1 });
    expect(parseShard("12/12")).toEqual({ index: 12, count: 12 });
    for (const wrong of ["0/3", "4/3", "1", "1/", "a/b", "1/2/3", "-1/2"])
      expect(() => parseShard(wrong), wrong).toThrow("MUTATION_SHARD");
  });

  test("give every mutant to exactly one shard and share the work evenly", async () => {
    const count = 4;
    const mutants = Array.from({ length: 2000 }, (_, i) => mutant(i + 1));
    const sizes: number[] = [];
    const owners = new Map<string, number>();
    for (let index = 1; index <= count; index++) {
      const checker = createShardChecker({ index, count });
      expect(await checker.group(mutants)).toEqual([mutants.map((m) => m.id)]);
      const results = Object.entries(await checker.check(mutants));
      expect(results).toHaveLength(mutants.length);
      const own = results.filter(([, result]) => result.status === "passed");
      sizes.push(own.length);
      for (const [id] of own) owners.set(id, (owners.get(id) ?? 0) + 1);
      expect(
        results
          .filter(([, result]) => result.status !== "passed")
          .every(([, result]) => "reason" in result),
      ).toBe(true);
    }
    expect(owners.size).toBe(mutants.length);
    expect([...owners.values()].every((times) => times === 1)).toBe(true);
    expect(Math.min(...sizes)).toBeGreaterThan(400);
    expect(await createShardChecker({ index: 1, count }).group([])).toEqual([]);
    // The order or numbering of mutants must not move them to another shard.
    expect(shardOf({ ...mutants[7], id: "9999" } as never, count)).toBe(
      shardOf(mutants[7], count),
    );
  });

  test("register as a Stryker checker", () => {
    expect(strykerPlugins).toMatchObject([{ kind: "Checker", name: "shard" }]);
  });
});

describe("mutation score", () => {
  const other = (line: number) => mutant(line, "CompileError", OTHER_SHARD);

  test("adds raw counts of all shards and counts timeouts against the score", () => {
    const summary = summarize([
      report(mutant(1), mutant(2, "Survived"), other(3), other(4), other(5)),
      report(
        other(1),
        other(2),
        mutant(3, "Timeout"),
        mutant(4, "NoCoverage"),
        mutant(5, "RuntimeError"),
      ),
    ]);
    expect(summary).toMatchObject({
      killed: 1,
      survived: 1,
      notCovered: 1,
      timedOut: 1,
      invalid: 1,
      valid: 4,
      score: 25,
    });
    expect(summary.files["src/a.ts"].score).toBe(25);
    expect(summary.undetected.map((m) => [m.line, m.status])).toEqual([
      [2, "Survived"],
      [3, "Timeout"],
      [4, "NoCoverage"],
    ]);
    expect(toMarkdown(summary)).toContain(
      "| **All** | 25.00% | 1 | 1 | 1 | 1 | 1 |",
    );
  });

  test("refuses missing shards, forgotten, repeated, unknown and unfinished mutants", () => {
    expect(() => summarize([])).toThrow("found 0");
    expect(() => summarize([report(mutant(1))], 2)).toThrow("found 1");
    expect(() => summarize([report()])).toThrow("no mutants");
    expect(() => summarize([report(other(1)), report(other(1))])).toThrow(
      "Tested 0 times",
    );
    expect(() => summarize([report(mutant(1)), report(mutant(1))])).toThrow(
      "Tested 2 times",
    );
    expect(() =>
      summarize([report(mutant(1), other(2)), report(other(1))]),
    ).toThrow("Not every report");
    expect(() => summarize([report(mutant(1, "Pending"))])).toThrow(
      "Unfinished",
    );
  });
});

describe("badges", () => {
  test("never round up and turn red below the minimum", () => {
    expect(badge("x", 98.999, 99)).toMatchObject({
      message: "98.99%",
      color: "red",
    });
    expect(badge("x", 99, 99)).toEqual({
      schemaVersion: 1,
      label: "x",
      message: "99.00%",
      color: "brightgreen",
    });
    for (const wrong of [NaN, Infinity, -1, 101])
      expect(() => badge("x", wrong, 99)).toThrow("no valid result");
  });

  test("read coverage and mutation summaries", () => {
    const total = {
      lines: { covered: 995, total: 1000 },
      branches: { covered: 98, total: 100 },
    };
    expect(badges("coverage", { total })).toMatchObject({
      "lines.json": { message: "99.50%", color: "brightgreen" },
      "branches.json": { message: "98.00%", color: "red" },
    });
    expect(badges("mutation", { score: 80.129 })).toMatchObject({
      "mutation.json": { message: "80.12%", color: "brightgreen" },
    });
    expect(() => badges("coverage", { total: {} })).toThrow();
    expect(() => badges("size", {})).toThrow("Unknown kind");
  });
});

describe("release notes", () => {
  const notes =
    "# Notes\n\n## 1.2.30\n\nNewer.\n\n## 1.2.3\n\nFirst.\n\n### Fixed\n\n- One\n\n## 1.2.2\n\n## 1.2.1";

  test("contain exactly the section of the tagged version", () => {
    expect(releaseNotes("v1.2.3", "1.2.3", notes)).toBe(
      "First.\n\n### Fixed\n\n- One\n",
    );
  });

  test("refuse a wrong tag and a missing or empty section", () => {
    for (const tag of ["v1.2.4", "1.2.3", "v1.2.3-rc.1", ""])
      expect(() => releaseNotes(tag, "1.2.3", notes)).toThrow("does not match");
    for (const version of ["1.2.2", "1.2.1", "1.2", "9.9.9"])
      expect(() => releaseNotes(`v${version}`, version, notes)).toThrow(
        `no notes for ${version}`,
      );
  });
});
