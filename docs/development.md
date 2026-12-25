# Development scripts and deployment

## Local verification

`./localPipeline.sh` runs every gate except the mutation score, which
`npm run mutation` checks ([details](#mutation-tests)). Nothing is published unless
both pass in GitHub Actions. Run the script from any working directory; it changes to
the repository root, stops on the first failure, and runs the checks in order.

Node.js 24 and npm are required. Browser tests require the Playwright Chromium and
Firefox downloads and operating-system libraries:

```sh
npm ci
npx playwright install --with-deps chromium firefox
./localPipeline.sh
```

Coverage reports include every application TypeScript file. The configured minimum
is 99% for each of statements, branches, functions, and lines. Tests should exercise
behavior and invariants; exclusions and weakened thresholds do not replace tests.

Use `npm run format` before verification to apply Prettier. `npm run lint` checks
formatting without changing files. `npm run typecheck` performs static analysis
without generating output. `npm run docs` checks that every link and image in the
Markdown files leads to an existing file and heading; it does not request addresses
on other servers. It also prints whether [release-notes.md](release-notes.md) has
notes for the current version, as a hint that never fails. `npm test` provides a
faster unit/integration feedback loop; the full local pipeline additionally collects
coverage, builds, runs browser tests, and validates the container.

`npm run preview` and the browser tests use port 4173. If another program already
uses it, choose a free one: `ZOO_PORT=4273 npm run e2e`. Outside CI the browser
tests reuse a server that already answers on the port, so make sure it is this game.

Linux CI runs Firefox with a real X display because its native headless backend
cannot create WebGL on the GitHub-hosted runner. The same local pipeline enables
Mesa software rendering and starts Xvfb when `CI` is set and `DISPLAY` is absent.
Playwright's `--with-deps` installation supplies Xvfb. Browser tests use two
workers so software WebGL remains responsive on both local and CI CPUs. To reproduce that path:

```sh
env -u DISPLAY CI=1 ./localPipeline.sh
```

Firefox tests still render the real WebGL scene and exercise the complete player
workflow; the virtual display does not skip or replace them.

## Mutation tests

`npm run mutation` runs [Stryker](https://stryker-mutator.io/) over all of `src/`
and then enforces the score. It needs Linux with `unshare`: mutated code can do
anything the original never does, so on a developer machine it runs in its own
process namespace and cannot signal other programs. If the system does not allow
that, the script stops without testing anything. GitHub's runners are disposable
and run Stryker directly.

The score is `killed / all mutants`: only a failed test detects a mutant. Survivors,
mutants that no test covers, timeouts and mutants without a result count against it.
"Without a result" means a runtime error, a compile error or an ignored mutant, so
neither a crashing test runner nor a `Stryker disable` comment can raise the score.
This is stricter than Stryker's own formula. `mutation-summary.json` lists every
undetected mutant with its status. No source file and no mutation type is excluded.

GitHub Actions divides the work into twelve parts. `MUTATION_SHARD=2/12` selects
one; a part only tests and does not judge. `scripts/mutation-score.mjs` then adds
the raw counts of all parts and fails if a report is missing, if any mutant was
tested by no part or by several, or if the score is below 80%. To do the same by
hand, collect the `reports/mutation/` directories of the parts and run:

```sh
node scripts/mutation-score.mjs <directory with all parts> 12
```

`reports/mutation/index.html` shows every mutant in its source line. The run summary
in GitHub Actions has the counts per file.

## Performance

`scripts/perf.mjs` builds the game, plays it in Chromium and prints how much work a
picture takes and whether memory grows. It is a tool, not a gate: the pipeline does
not run it.

```sh
node scripts/perf.mjs --help
node scripts/perf.mjs --scenario late --runs 1           # a first look
node scripts/perf.mjs --scenario start,play,late         # five runs each
node scripts/perf.mjs --scenario late --headed --gpu     # visible, on the real graphics card
node scripts/perf.mjs --scenario late --url http://localhost:5001/ --url http://localhost:5002/
```

The last line compares two builds that are already served; the runs alternate, so other
work on the machine hits both alike. Without `--gpu` the picture is drawn in software:
trust the counts, the CPU time and the memory then, not the frame time.

`late` is the largest zoo the rules allow: 24 animals, 16 helpers, 40 guests and hardly a
free tile. Medians of five alternating runs, before (0.5.18) and after equal parts were
drawn together and the rules looked up less:

| Per picture unless noted       | Full zoo before | after    | Small zoo before | after        |
| ------------------------------ | --------------- | -------- | ---------------- | ------------ |
| Draw calls                     | 2059            | 120      | 818              | 88           |
| Script CPU time                | 54.4 ms         | 21.4 ms  | 15.3 ms          | 6.5 ms       |
| Memory thrown away             | 11,967 KB       | 4,037 KB | 3,118 KB         | 834 KB       |
| Memory in use (total)          | 84 MB           | 36 MB    | 29 MB            | 19 MB        |
| Memory after 5 minutes (total) | 112 MB          | 36 MB    | not measured     | not measured |

Measured with Chromium 161 and software rendering on a busy Intel i9-12900H, so only the
comparison counts, not the single number. A later change that writes texts of the page
only when they differ removed the one layout the browser had to work out per picture.

Two things keep these numbers low. Every box, ball and pole is an instance of one hidden
template per shape and colour (`part` in `src/renderer.ts`): a part that has to fade or
change its colour alone needs a mesh of its own. And everything below the `world` node is
frozen after each rebuild: something that moves belongs next to it, like the figures.

## Badges

`scripts/write-badge.mjs` turns the measured coverage and mutation results into
data for [shields.io](https://shields.io/badges/endpoint-badge). The pipeline puts
these files into `badges/` of the published website. They only change when a
complete run on `main` succeeds, are rounded down, and need no extra commit.

## Container smoke test

`./scripts/check-docker.sh` requires a working Docker daemon, Git, Node.js, and curl.
With no arguments it builds the current checkout as `dercoolezoo:local`. Pass an
image reference (for example `./scripts/check-docker.sh ghcr.io/marcelpetrick/dercoolezoo:latest`)
to pull and verify an already-published image instead. It starts a temporary container
with a read-only filesystem, a temporary `/tmp`, all Linux capabilities removed,
and no-new-privileges enabled. It binds only to loopback on a random available port.

The script checks the health response, HTML, the actual JavaScript asset referenced
by the HTML, the distributed GPL license, the non-root user, and a missing-asset 404. A trap removes the temporary container and files on success or failure. The
local image and Docker build cache remain for reuse. The script does not publish
anything. Local builds require no registry credentials; pulling a private
published image requires an authenticated Docker registry session.

Container bases are pinned to multi-platform digests. To update a base, inspect
the upstream tag, change its digest in `Dockerfile`, and run the complete pipeline.
The runtime listens on port 8080 and uses nginx's unprivileged image. Its healthcheck
requests `http://127.0.0.1:8080/health` inside the container.

## Version changes

`npm run version:patch` runs `npm version patch --no-git-tag-version`.
`npm run version:minor` does the same for a minor release. Both update
`package.json` and `package-lock.json` together without making a commit or tag.

Choose the bump appropriate to the atomic change, run the full pipeline, then
commit with a Conventional Commit message and push `main`. Never commit failing
checks. Do not claim remote success until the actual Actions run is complete.

## GitHub Actions

[Pipeline](../.github/workflows/pipeline.yml) pins its jobs to Ubuntu 24.04,
the supported runner used to verify Firefox/Mesa software WebGL. This avoids the
rolling `ubuntu-latest` migration changing the graphics environment between
releases. The gates are in the reusable workflow
[Verify](../.github/workflows/verify.yml), which releases use as well:

1. **Local pipeline:** installs locked dependencies and both browser engines,
   runs `./localPipeline.sh`, uploads verification reports even on failure, and
   uploads the tested `dist/` and the coverage badges.
2. **Mutation tests:** twelve parallel parts, not for pull requests.
3. **Mutation score:** joins the parts, enforces 80% and writes the badge.

When all of them succeed on `main`, the pipeline publishes:

1. **Prepare and Deploy GitHub Pages:** the first job uploads the tested `dist/`
   together with the badge data, the second one publishes it using GitHub's Pages
   deployment action and OIDC permission. If only the deployment fails, run the failed
   job again.
2. **Publish GHCR image:** authenticates using
   the short-lived workflow token, and publishes `latest`, the package version,
   and `sha-<full-commit>` tags. The image includes source, license, version, and
   revision OCI labels, provenance, and an SBOM. It then pulls the immutable commit
   tag and runs the same container smoke test against the published image.

Pages and GHCR jobs run only on `main`, never for pull requests. A new push cancels
the older run of a pull request, but runs on `main` are never cancelled: every
push there is verified completely. Because an older run can end after a newer one,
the deployment and the image job run `scripts/check-newest.sh` directly before publishing. If `main` has a
newer commit by then, they publish nothing and the run shows a notice. After several
pushes in a row, only the newest commit gets a website and an image; the versions in
between have no image tag. If the newest commit fails a gate, the last published
version stays online.

Verification has a timeout and does not require any application secrets. The image
job alone receives `packages: write`; the deployment job alone may write to Pages and
receives the OIDC permission.

The repository's Pages build source must be **GitHub Actions**. The deployment URL
is <https://marcelpetrick.github.io/DerCooleZoo/>. Relative Vite asset URLs permit
hosting under this repository prefix without a separate build configuration.

Pushing `main` starts verification and publication automatically. To repeat the
release pipeline after its workflow exists on `main`, run:

```sh
gh workflow run pipeline.yml --ref main
gh run list --workflow pipeline.yml --branch main
```

This pipeline deploys the playable website and versioned container. It does not
create a GitHub release or a Git tag.

## Releases

[Release](../.github/workflows/release.yml) starts when a tag `vX.Y.Z` is pushed. It
publishes a GitHub release only if

1. the tagged commit is on `main`,
2. the tag equals the version in `package.json`,
3. [release-notes.md](release-notes.md) has a section for this version, and
4. all gates of the Verify workflow, including the mutation score, pass again.

The release contains `DerCooleZoo-vX.Y.Z.zip`, which is the tested website with the
license, and its SHA-256 checksum. To publish a version, add its section to the
release notes in the commit that sets the version, push `main`, wait for the
pipeline to succeed, and then tag exactly that commit:

```sh
node scripts/release-notes.mjs vX.Y.Z
git tag -a vX.Y.Z -m "Der coole Zoo vX.Y.Z"
git push origin vX.Y.Z
```

The first command shows the notes and fails if version, tag and notes do not fit
together. If the workflow fails after a tag was pushed, repair the cause in a new
version; do not move the tag.

Publishing a GHCR package and making it public are distinct registry settings.
Check the package's visibility if unauthenticated pulls are required. Otherwise,
use a token with package-read permission when pulling a private image.

## Media

`docs/screenshot.png` is a capture of the actual running UI, produced during
browser verification when `CAPTURE_SCREENSHOT=1` is set. Run
`npm run build && CAPTURE_SCREENSHOT=1 npm run e2e -- --project=chromium`
to refresh it after meaningful visual changes; do not replace
it with an illustrative mockup.

## Published-site smoke test

After deployment, verify the exact released version in a fresh Chromium profile:

```sh
node scripts/check-site.mjs https://marcelpetrick.github.io/DerCooleZoo/
```

The script uses the installed Playwright Chromium browser, starts the real WebGL
zoo, checks the package version, help, language switching, visitor arrival, and
save/reopen, and fails on page errors. An optional second argument overrides the
expected version. It closes its temporary browser even when a check fails.
