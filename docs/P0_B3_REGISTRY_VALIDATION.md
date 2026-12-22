# P0-B3 — faction registry validation follow-up

**Status:** In review in PR #30; not merged.

## Scope

The registry validator now checks:

- Registry containers and stable key/`id` agreement for factions, creatures and buildings.
- Faction ID syntax, localized faction names, visual metadata, declarative rules and handler ID shape.
- Explicit creature faction references, core combat-stat numeric validity, damage range ordering, size/ranged types, integer weekly growth, and known non-negative resource costs.
- AI building-priority IDs, duplicate priorities, unknown buildings, foreign dwellings and missing native dwelling priorities.
- Building identity/display fields, requirement arrays, duplicate/unknown requirements, dependency cycles, known resource costs, optional `goldIncome` / `initialStock` values, faction references and dwelling-to-creature consistency.

Validation is read-only and returns diagnostic strings. Current Castle/Duskhold definitions are unchanged.

## Deliberately deferred

The contract also describes creature upgrade links, ability/specialization references and handler registration. Those registries and runtime contracts do not currently exist in the repository, so this follow-up does not invent them or introduce placeholder registries. They remain future work when those systems are implemented.

## Compatibility boundaries

No gameplay behavior, faction roster, creature balance, building balance, save structure, `SAVE_VERSION = 4`, map, movement, combat, rendering or deployment behavior is changed. No merge or Production deployment is included in this PR.

## Validation

GitHub Actions for the PR head is pending at the time this document was added. Record final test, lint and build results after the workflow completes.
