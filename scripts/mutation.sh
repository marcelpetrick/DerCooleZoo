#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Marcel Petrick
# SPDX-License-Identifier: GPL-3.0-or-later
# Run the mutation tests and enforce the minimum score.
#
#   ./scripts/mutation.sh            everything, then the score
#   MUTATION_SHARD=2/12 ./scripts/mutation.sh   one part, without the score
#
# Mutated code can do anything the original never does. On a developer machine it
# therefore runs in its own process namespace and cannot signal other programs.
# If the system does not allow that, the script stops instead of running unsafely.
# GitHub's runners are disposable, so CI runs Stryker directly.
set -euo pipefail
cd "$(dirname "$0")/.."
isolate=()
if test "${GITHUB_ACTIONS:-}" != true; then
  isolate=(unshare --user --map-current-user --pid --fork --kill-child --mount-proc)
  if ! visible=$("${isolate[@]}" ps -e -o comm=); then
    echo "No separate process namespace available: mutation tests not started." >&2
    exit 1
  fi
  if test "$visible" != ps; then
    echo "Other processes are visible: mutation tests not started." >&2
    exit 1
  fi
fi
rm -rf reports/mutation
"${isolate[@]}" npx stryker run
if test -z "${MUTATION_SHARD:-}"; then
  node scripts/mutation-score.mjs reports/mutation 1
fi
