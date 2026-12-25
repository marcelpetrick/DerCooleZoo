# Maintenance deferrals

Updates that were looked at and deliberately not taken. Check every entry again
in each maintenance cycle and remove it once it is resolved.

## D-1: TypeScript 7

- **Kept:** `typescript` 6.0.3, the newest 6.x release. **Available:** 7.1.2.
- **Reason:** `typescript-eslint` 8.77.0 is the newest release and declares
  `typescript >=4.8.4 <6.1.0`. TypeScript 7 would leave the linter on an
  unsupported compiler.
- **Impact:** none known; `npm audit` reports no advisory for 6.0.3.
- **Next review:** when `typescript-eslint` supports TypeScript 7.
