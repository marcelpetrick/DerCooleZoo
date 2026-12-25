#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Marcel Petrick
# SPDX-License-Identifier: GPL-3.0-or-later
# Tell the pipeline whether its commit is still the newest one on main.
#
#   GITHUB_SHA=<commit> ./scripts/check-newest.sh
#
# Runs on main are never cancelled, so an older run can end after a newer one. It
# must not put its older website or image over the newer one. Writes newest=true
# or newest=false to $GITHUB_OUTPUT and explains a skipped publication. Fails if
# the newest commit cannot be read, so that nothing is published by mistake.
set -euo pipefail
cd "$(dirname "$0")/.."
head=$(git ls-remote --exit-code origin refs/heads/main | cut -f1)
if test "$head" = "${GITHUB_SHA:?}"; then
  newest=true
  echo "$GITHUB_SHA is the newest commit on main."
else
  newest=false
  echo "::notice title=Nothing published::$GITHUB_SHA is no longer the newest commit on main. The run for $head publishes instead."
fi
echo "newest=$newest" >> "${GITHUB_OUTPUT:-/dev/null}"
