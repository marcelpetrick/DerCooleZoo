// SPDX-FileCopyrightText: 2026 Marcel Petrick
// SPDX-License-Identifier: GPL-3.0-or-later
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  anchors,
  checkDocs,
  releaseHint,
  targets,
} from "../scripts/check-docs.mjs";

let root = "";
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "zoo-docs-"));
  mkdirSync(path.join(root, "docs"));
});
afterEach(() => rmSync(root, { recursive: true }));
const write = (name: string, ...lines: string[]) =>
  writeFileSync(path.join(root, name), lines.join("\n"));

test("headings get the anchors that GitHub gives them", () => {
  expect(
    anchors(
      [
        "# 1. Tiere & Gehege: „süß“?",
        "## Same",
        "## Same ##",
        "```sh",
        "# a comment",
        "```",
        "### See [the plan](plan.md) `now`",
      ].join("\n"),
    ),
  ).toEqual(["1-tiere--gehege-süß", "same", "same-1", "see-the-plan-now"]);
});

test("finds links, images, definitions and HTML, but nothing inside code", () => {
  expect(
    targets(
      [
        "[![Badge](badge.svg)](LICENSE) and [a](<my file.md>) [b](x.md 'Title')",
        '[title](y.md "Title") <https://example.org/> <img src="z.png">',
        "[ref]: other.md",
        "`[code](missing.md)`",
        "```",
        "[block](missing.md)",
        "```",
      ].join("\n"),
    ).sort(),
  ).toEqual(
    [
      "badge.svg",
      "LICENSE",
      "my file.md",
      "x.md",
      "y.md",
      "z.png",
      "other.md",
      "https://example.org/",
    ].sort(),
  );
});

test("reports missing files, missing headings and links out of the repository", () => {
  write(
    "README.md",
    "# Start",
    "[ok](docs/a.md#über-uns) [ok](#start) [ok](docs) [web](https://x.y/)",
    "[bad](docs/b.md) [bad](docs/a.md#nothing) [bad](#end)",
  );
  write("docs/a.md", "# Über uns", "[ok](../README.md) [bad](../../other.md)");
  expect(checkDocs(root, ["README.md", "docs/a.md"])).toEqual({
    local: 8,
    external: 1,
    problems: [
      "README.md: docs/b.md does not exist",
      "README.md: docs/a.md#nothing has no such heading",
      "README.md: #end has no such heading",
      "docs/a.md: ../../other.md leaves the repository",
    ],
  });
});

test("says whether the current version is ready for a tag, without failing", () => {
  const notes = "# Notes\n\n## 0.5.10\n\nFirst.\n";
  expect(releaseHint("0.5.10", notes)).toBe(
    "Version 0.5.10 has release notes.",
  );
  expect(releaseHint("0.5.11", notes)).toBe(
    "Version 0.5.11 cannot be tagged yet: docs/release-notes.md has no notes for 0.5.11.",
  );
});
