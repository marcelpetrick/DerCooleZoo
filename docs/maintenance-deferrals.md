# Maintenance deferrals

Updates that were looked at and deliberately not taken, and versions that are forced
although a package declares another range. Check every entry again in each maintenance
cycle and remove it once it is resolved.

## D-1: TypeScript 7

- **Kept:** `typescript` 6.0.3, the newest 6.x release. **Available:** 7.1.2.
- **Reason:** `typescript-eslint` 8.79.0 is the newest release and declares
  `typescript >=4.8.4 <6.1.0`. TypeScript 7 would leave the linter on an
  unsupported compiler.
- **Impact:** none known; `npm audit` reports no advisory for 6.0.3.
- **Next review:** when `typescript-eslint` supports TypeScript 7.

## D-3: minimatch override for Stryker

- **Forced:** `overrides` in `package.json` gives `@stryker-mutator/core` 10.3.0 the
  package `minimatch` 11.0.31, although it declares `~10.2.4`.
- **Reason:** the newest version in that range is 10.2.6. `npm audit` reports two
  moderate advisories for it,
  [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) and
  [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4), which
  affect all versions from 7.0.0 to 11.0.7. Stryker 10.3.0 still selects the same range.
- **Impact:** Stryker does not support this combination officially. It uses
  `minimatch` only to select files, for example with `mutate` and `ignorePatterns`.
  Only the mutation tests are affected, never the game. If files are missing from
  the table of `scripts/mutation-score.mjs`, suspect this override first.
- **Next review:** with every Stryker update. Remove the override as soon as
  `@stryker-mutator/core` declares a range whose newest version has no advisory;
  then run `npm install`, `npm audit` and `npm run mutation`.
