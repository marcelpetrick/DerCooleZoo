// SPDX-FileCopyrightText: 2026 Marcel Petrick
// SPDX-License-Identifier: GPL-3.0-or-later
import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";

let root = "";
let clone = "";
const git = (...args: string[]) =>
  execFileSync(
    "git",
    ["-c", "user.name=Zoo", "-c", "user.email=zoo@example.org", ...args],
    { cwd: clone, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
  ).trim();
const commit = (name: string) => {
  git("commit", "--quiet", "--allow-empty", "--no-gpg-sign", "-m", name);
  return git("rev-parse", "HEAD");
};

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "zoo-newest-"));
  clone = path.join(root, "clone");
  mkdirSync(path.join(clone, "scripts"), { recursive: true });
  copyFileSync(
    "scripts/check-newest.sh",
    path.join(clone, "scripts/check-newest.sh"),
  );
  git("init", "--quiet", "--initial-branch=main");
  git("init", "--quiet", "--bare", path.join(root, "server"));
  git("remote", "add", "origin", path.join(root, "server"));
});
afterEach(() => rmSync(root, { recursive: true }));

function check(sha: string) {
  const output = path.join(root, `output-${sha}`);
  const run = spawnSync("bash", ["scripts/check-newest.sh"], {
    cwd: clone,
    encoding: "utf8",
    env: { ...process.env, GITHUB_SHA: sha, GITHUB_OUTPUT: output },
  });
  return {
    status: run.status,
    text: run.stdout,
    output: () => readFileSync(output, "utf8"),
  };
}

test("only the newest commit on main may be published", () => {
  const older = commit("older");
  const newer = commit("newer");
  git("push", "--quiet", "origin", "main");
  // A newer commit on another branch does not matter.
  git("checkout", "--quiet", "-b", "other");
  commit("other");
  git("push", "--quiet", "origin", "other");

  const newest = check(newer);
  expect(newest.status).toBe(0);
  expect(newest.output()).toBe("newest=true\n");
  expect(newest.text).not.toContain("::notice");

  const late = check(older);
  expect(late.status).toBe(0);
  expect(late.output()).toBe("newest=false\n");
  expect(late.text).toContain("::notice title=Nothing published::");
  expect(late.text).toContain(newer);
});

test("an unreadable main branch fails instead of allowing a publication", () => {
  const only = commit("only");
  const run = check(only);
  expect(run.status).not.toBe(0);
  expect(() => run.output()).toThrow("ENOENT");
});
