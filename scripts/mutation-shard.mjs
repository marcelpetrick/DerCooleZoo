// SPDX-FileCopyrightText: 2026 Marcel Petrick
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Stryker plugin that splits one mutation run over several machines.
 *
 * MUTATION_SHARD="2/12" tests the second of twelve parts; without it everything
 * is tested. A mutant belongs to exactly one part, chosen by its content, so the
 * parts never depend on the order in which files are read. The others are
 * reported with the reason OTHER_SHARD; scripts/mutation-score.mjs joins the
 * reports and fails when a mutant was tested by no part or by several.
 */
import { createHash } from "node:crypto";
import { CheckStatus } from "@stryker-mutator/api/check";
import { declareFactoryPlugin, PluginKind } from "@stryker-mutator/api/plugin";

export const OTHER_SHARD = "Tested by another shard";

/** @param {string | undefined} text "index/count", counting from one. */
export function parseShard(text) {
  if (!text) return { index: 1, count: 1 };
  const match = /^([1-9]\d*)\/([1-9]\d*)$/.exec(text);
  const index = Number(match?.[1]);
  const count = Number(match?.[2]);
  if (!match || index > count)
    throw new Error(`MUTATION_SHARD must look like 2/12, not "${text}".`);
  return { index, count };
}

/**
 * The part, counting from one, that tests a mutant.
 * @param {{ mutatorName: string, replacement?: string, location: object }} mutant
 * @param {number} count
 */
export function shardOf(mutant, count) {
  const digest = createHash("sha256")
    .update(
      JSON.stringify([
        mutant.mutatorName,
        mutant.replacement ?? "",
        mutant.location,
      ]),
    )
    .digest();
  return (digest.readUInt32BE(0) % count) + 1;
}

/** @param {{ index: number, count: number }} shard */
export function createShardChecker({ index, count }) {
  return {
    async init() {},
    /** @param {{ id: string }[]} mutants */
    async group(mutants) {
      return mutants.length ? [mutants.map(({ id }) => id)] : [];
    },
    /**
     * @param {any[]} mutants
     * @returns {Promise<Record<string, any>>}
     */
    async check(mutants) {
      return Object.fromEntries(
        mutants.map((mutant) => [
          mutant.id,
          shardOf(mutant, count) === index
            ? { status: CheckStatus.Passed }
            : { status: CheckStatus.CompileError, reason: OTHER_SHARD },
        ]),
      );
    },
  };
}

const shardChecker = () =>
  createShardChecker(parseShard(process.env.MUTATION_SHARD));
shardChecker.inject = /** @type {const} */ ([]);

export const strykerPlugins = [
  declareFactoryPlugin(PluginKind.Checker, "shard", shardChecker),
];
