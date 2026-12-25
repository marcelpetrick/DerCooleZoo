#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Marcel Petrick
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Check a release tag and print the notes for it.
 *
 *   node scripts/release-notes.mjs v1.2.3
 *
 * Fails unless the tag equals the version in package.json and
 * docs/release-notes.md has a section "## 1.2.3" with content that names no zip
 * file of another version.
 */
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

/**
 * @param {string} tag
 * @param {string} version from package.json
 * @param {string} notes content of docs/release-notes.md
 */
export function releaseNotes(tag, version, notes) {
  if (tag !== `v${version}`)
    throw new Error(`Tag ${tag} does not match version ${version}.`);
  const section = notes
    .split(/^## /m)
    .slice(1)
    .find((part) => part.split("\n", 1)[0].trim() === version);
  const text = section?.slice(section.indexOf("\n") + 1).trim();
  if (!section?.includes("\n") || !text)
    throw new Error(`docs/release-notes.md has no notes for ${version}.`);
  for (const [name] of text.matchAll(/DerCooleZoo-v[\w.-]*?\.zip/g))
    if (name !== `DerCooleZoo-${tag}.zip`)
      throw new Error(`The notes for ${version} name the file ${name}.`);
  return `${text}\n`;
}

async function main() {
  const [tag] = process.argv.slice(2);
  if (!tag) throw new Error("Usage: node scripts/release-notes.mjs v1.2.3");
  const read = (/** @type {string} */ name) =>
    readFile(new URL(`../${name}`, import.meta.url), "utf8");
  const { version } = JSON.parse(await read("package.json"));
  process.stdout.write(
    releaseNotes(tag, version, await read("docs/release-notes.md")),
  );
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
