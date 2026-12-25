#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Marcel Petrick
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Check that every link and image in the project's Markdown files leads to an
 * existing file and, where it names one, to an existing heading.
 *
 *   node scripts/check-docs.mjs
 *
 * Works offline: addresses on other servers are counted but not requested.
 * Also says whether the release notes are ready for a tag of this version. That
 * is only a hint, because most versions are never released.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { releaseNotes } from "./release-notes.mjs";

/** Remove code blocks, in which # starts no heading. @param {string} text */
const withoutBlocks = (text) =>
  text.replace(/^( *)(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ *\2[`~]* *$/gm, "");

/** The anchors GitHub gives to the headings. @param {string} text */
export function anchors(text) {
  const seen = new Map();
  const headings = withoutBlocks(text).matchAll(/^#{1,6} +(.+?) *#*$/gm);
  return [...headings].map(([, title]) => {
    const base = title
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M}_\- ]/gu, "")
      .replaceAll(" ", "-");
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count ? `${base}-${count}` : base;
  });
}

/** Targets of all links and images. @param {string} text */
export function targets(text) {
  // Links inside code are only examples.
  const plain = withoutBlocks(text).replace(
    /(`+)(?!`)[^\n]*?[^`\n]\1(?!`)/g,
    "",
  );
  return [
    ...plain.matchAll(
      /\]\(\s*(?:<([^>\n]*)>|([^\s)]+))(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\s*\)/g,
    ),
    ...plain.matchAll(/^\[[^\]\n]+\]:\s*(?:<([^>\n]*)>|(\S+))/gm),
    ...plain.matchAll(/<(?:a|img)\b[^>]*?\b(?:href|src)="([^"]*)"/g),
    ...plain.matchAll(/<(https?:\/\/[^>\s]+)>/g),
  ].map((m) => m[1] ?? m[2]);
}

/**
 * @param {string} root
 * @param {string[]} files Markdown files relative to root
 */
export function checkDocs(root, files) {
  const problems = [];
  let local = 0;
  let external = 0;
  for (const file of files) {
    const text = readFileSync(path.join(root, file), "utf8");
    for (const target of targets(text)) {
      if (/^[a-z][a-z\d+.-]*:/i.test(target)) {
        external++;
        continue;
      }
      local++;
      const [name, anchor] = target.split("#").map(decodeURIComponent);
      const goal = name
        ? path.join(root, path.dirname(file), name)
        : path.join(root, file);
      if (path.relative(root, goal).startsWith(".."))
        problems.push(`${file}: ${target} leaves the repository`);
      else if (!existsSync(goal))
        problems.push(`${file}: ${target} does not exist`);
      else if (
        anchor &&
        goal.endsWith(".md") &&
        !anchors(readFileSync(goal, "utf8")).includes(anchor)
      )
        problems.push(`${file}: ${target} has no such heading`);
    }
  }
  return { problems, local, external };
}

/** @param {string} version from package.json @param {string} notes */
export function releaseHint(version, notes) {
  try {
    releaseNotes(`v${version}`, version, notes);
    return `Version ${version} has release notes.`;
  } catch (error) {
    return `Version ${version} cannot be tagged yet: ${/** @type {Error} */ (error).message}`;
  }
}

function main() {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const files = execFileSync("git", ["ls-files", "-z", "--", "*.md"], {
    cwd: root,
    encoding: "utf8",
  })
    .split("\0")
    .filter(Boolean);
  const { problems, local, external } = checkDocs(root, files);
  for (const problem of problems) console.error(problem);
  if (problems.length) process.exitCode = 1;
  else
    console.log(
      `${files.length} Markdown files: ${local} local links are valid, ${external} external links not checked.`,
    );
  const read = (/** @type {string} */ name) =>
    readFileSync(path.join(root, name), "utf8");
  console.log(
    releaseHint(
      JSON.parse(read("package.json")).version,
      read("docs/release-notes.md"),
    ),
  );
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
