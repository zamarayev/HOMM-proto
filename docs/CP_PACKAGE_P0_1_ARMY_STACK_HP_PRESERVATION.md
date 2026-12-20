# Package P0.1 — Army Stack Merge & HP Preservation

## Status
`NEEDS_REVIEW` — implementation is committed to the feature branch and isolated helper tests passed. Full repository checks have not yet been run. Not merged to `main`.

## Base
- Repository: `zamarayev/HOMM-proto`
- Base branch: `main`
- Verified base HEAD: `9c478e1fb83f420d85ec741e046bcb83dfb34dc2`
- Working branch: `fix/p0-1-army-stack-hp`

## Audit findings
1. `src/render/hero-view.js` merged same-creature stacks by adding `count` and taking the minimum `topHp`. This does not preserve aggregate hit points.
2. `splitSelectedStack()` kept the damaged last creature in the retained stack and created the detached stack at full HP. For valid stack data this preserves aggregate HP; the operation was refactored to use the same validated stack arithmetic.
3. `src/core/town.js` adds newly recruited full-health creatures to an existing stack by increasing `count` while retaining `topHp`. This is correct under the current data model and was not changed.
4. `src/core/combat.js` carries `count/topHp` into battle and returns surviving attacker stacks. Damage calculation uses `applyDamage()` from `src/rules/formulas.js`, which already converts aggregate HP back to `count/topHp`. These files were not changed.
5. `src/data/types.js` defines `CreatureStack` as `{ creatureId, count, topHp }`. No save schema change is required.

## Implementation
- Added `src/core/army.js` with pure functions:
  - `getCreatureStackTotalHp()` validates and calculates aggregate HP.
  - `mergeCreatureStacks()` combines compatible stacks by aggregate HP and returns a new stack without mutating inputs.
  - `splitCreatureStack()` splits full-health units away while retaining the damaged last creature in the remaining stack.
- Updated `src/render/hero-view.js` to use the helpers for merge and split. Invalid merge data leaves both original stacks unchanged.
- Missing `topHp` is interpreted as full health for legacy compatibility. Invalid counts, HP values, creature HP, and incompatible creature IDs are rejected.
- No changes to combat, recruitment, map generation, save format, `SAVE_VERSION`, movement, or rendering.

## Arithmetic example
Two stacks each contain 2 creatures with `topHp = 5` and creature max HP 10:
- Each stack: `(2 - 1) * 10 + 5 = 15 HP`.
- Combined: `30 HP`.
- Result: `count = 3`, `topHp = 10`.
The previous implementation incorrectly produced 4 creatures with 5 HP in the last creature (35 HP).

A further edge case: two single creatures with 1 HP each and max HP 10 combine into one creature with 2 HP. The living count is derived from total HP rather than blindly summed.

## Tests
- Added `tests/army-stacks.test.js` with 11 tests covering healthy/damaged merges, mixed stacks, count reduction when aggregate HP cannot sustain all units, input immutability, split behavior, odd counts, repeated split/merge, invalid values, and legacy missing-`topHp` data.
- Executed the isolated test file with Node's built-in test runner: **11 passed, 0 failed**.
- The full project `npm test`, `npm run lint`, and `npm run build` have **not** been run in this environment. Repository contents were accessed through the GitHub connector; the execution environment could not clone GitHub because network DNS resolution was unavailable.

## Changed files
- `src/core/army.js` — added.
- `src/render/hero-view.js` — updated.
- `tests/army-stacks.test.js` — added.
- `docs/CP_PROGRESS.md` — updated.
- `docs/CP_PACKAGE_P0_1_ARMY_STACK_HP_PRESERVATION.md` — added.

## Limitations / owner review
- Full application test suite, lint, build, browser interaction, and mobile UI were not verified.
- Review the unusual but mathematically necessary case where merging damaged one-unit stacks can reduce creature count.
- No save migration or format change was made.

## Git state
- Commit `333d3a87ea7fcacbcfd5948877fe13f76b404edf` is pushed to `fix/p0-1-army-stack-hp`.
- No changes were made directly to `main`.
- No merge into `main`.
- No deployment or visual acceptance is claimed.

## Next step
Review the feature branch diff, then run the full project checks in GitHub Actions or a local checkout before deciding whether to merge.
