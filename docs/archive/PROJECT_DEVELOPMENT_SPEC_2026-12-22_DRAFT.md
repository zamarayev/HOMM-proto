# ARCHIVED DRAFT — 2026-12-22

> Historical proposal preserved for reference. This is not an active source of truth and does not override the current `PROJECT_CORE.md`, `ARCHITECTURE.md`, `DECISIONS.md`, `ROADMAP.md`, `SESSION_HANDOFF.md`, or approved subsystem contracts. Its owner-review decisions must not be treated as approved merely because the document is archived.

# HOMM-proto — Master Development Specification

**Version:** 1.0-draft  
**Status:** Proposal for owner review  
**Date:** 2026-12-22  
**Baseline:** `main` at `791bdf25f3aef617e4ca7f40bf5df878790eea75`  
**Progress log:** [CP_PROGRESS.md](./CP_PROGRESS.md)

## 1. Product direction

HOMM-proto is to become an original, expandable, turn-based fantasy strategy. We will **selectively inherit and preserve the proven core gameplay patterns of Heroes III** where they already work or provide a clear design benefit, while developing our own world, factions, characters, creatures, spells, objects, scenarios, visual identity and additional mechanics.

This is not a rewrite from scratch and not a literal recreation of Heroes III.

### 1.1 Core loop to preserve and extend

1. Explore an adventure map with a hero-led army.
2. Visit, contest and capture locations; interact with adventure objects.
3. Develop towns, construct buildings, recruit creatures and manage resources.
4. Move, split, merge and transfer armies.
5. Fight tactical battles using the existing combat foundation.
6. Develop heroes and armies through progression, skills, abilities, magic and artifacts.
7. Make strategic choices whose rewards and consequences affect later play.

### 1.2 Selective inheritance

**Retain/reuse when stable:** turn-based adventure movement; hero as army commander; towns as economic and recruitment centres; resource economy, buildings and weekly growth; limited army-stack model; separate tactical battles; strategic roles for terrain, roads, obstacles and neutral guards.

**Adapt and extend:** factions and creature line-ups; hero progression; magic; town development; adventure objects and quests; AI; scenarios; controlled world events.

**Create as original content:** world and lore; faction identities; heroes, creatures, buildings, spells, artifacts and abilities; assets, UI, maps, events and narrative.

Do not copy proprietary source code, original game assets, names, texts or distinctive protected presentation. Track third-party asset licences. Reuse the genre's proven design patterns, not protected source/content.

### 1.3 Design principle

Prefer a proven, simple mechanic over an abstraction that exists only for theoretical extensibility. Use data-driven definitions where they remove real duplication; use code modules for complex or genuinely unique mechanics.

The chosen architecture is mixed:
- data describes normal content, parameters, relationships and rules;
- code implements complex state transitions and unique mechanics;
- unique mechanics are referenced by stable handler IDs, never executable functions inside data.

## 2. Verified project baseline

- Repository: `zamarayev/HOMM-proto`; default branch: `main`.
- Documentation baseline before this branch: `791bdf25f3aef617e4ca7f40bf5df878790eea75`.
- P0.6.6 is the latest gameplay release recorded in mainline: `16bad2d6bc2b8b8771501e8c3637e06ea7553c72`.
- P0.6.6 is recorded as merged and deployed to Vercel Production: https://homm-proto.vercel.app/.
- Commit `791bdf25f3aef617e4ca7f40bf5df878790eea75` is a documentation sync; it is not a new gameplay deployment.
- GitHub showed no open pull requests at the time of this audit.
- Existing branches `docs/p0-b2-faction-architecture` and `feature/p0-b3-faction-registry` diverge from current main. Their work is reference material until audited against current main; do not merge blindly.
- The P0-B3 branch contains a preliminary faction registry and tests, but it is not published in main.

The current mainline already has an adventure map, terrain/roads/bridges, pathfinding, towns, buildings, resources, recruitment, weekly growth, heroes, armies, split/merge, independent town garrisons, tactical combat, AI and asset atlases.

Known gaps include incomplete hero progression, incomplete magic, limited creature upgrades/abilities, faction-specific hardcoding, limited quests/branching objects/world events, and further AI/content/UX work. Exact package status belongs in `CP_PROGRESS.md`. Code presence or green CI does not by itself prove visual acceptance.

## 3. Protected technical invariants

Unless a separate change is explicitly approved:

1. No rewrite from scratch.
2. Keep `SAVE_VERSION = 4` and the existing save format unchanged during the current foundation work.
3. Preserve existing stable IDs and runtime field names. A rename needs a compatibility plan.
4. Preserve the logical map grid, dimensions and scale behaviour.
5. Do not change map generation, terrain semantics, roads, bridges, shoreline rendering, pathfinding, movement costs or collision rules as collateral work.
6. Do not change combat calculations or accepted battle semantics outside a specifically scoped combat package.
7. No backend, cloud sync, accounts, authentication, payments or online services in the current local-first game.
8. Unknown IDs/references must not silently fall back to unrelated content.
9. Never claim tests, visual checks, merges, pushes or deployments that did not happen.

A future save-format change requires a separate owner decision, sequential migrations and legacy-save tests.

## 4. Architecture and content contracts

### 4.1 Stable identity

- Every content entity has a stable unique ID.
- Localised display names are never logic keys.
- Relationships use IDs.
- Unknown references produce validation errors or safe diagnostics, not aliases or random fallbacks.
- Existing IDs are not removed or repurposed without migration.
- New optional fields must remain compatible with old data.

### 4.2 Planned registries

| Registry | Responsibility |
| --- | --- |
| `FACTIONS` | Identity, visual keys, AI preferences, faction rules |
| `CREATURES` | Origin, combat/economic data, abilities, upgrades |
| `BUILDINGS` | Faction, cost, requirements, dwelling mapping, effects |
| `HEROES` | Hero identity, faction, base attributes |
| `SPECIALIZATIONS` | Hero specialization definitions |
| `ABILITIES` | Reusable ability definitions |
| `SPELLS` | Spell school, targeting, timing and effects |
| `ARTIFACTS` | Slots, modifiers and effects |
| `ADVENTURE_OBJECTS` | Object interaction, state and event references |

These are logical contracts, not a requirement to create all registries at once. Keep the current module layout where possible.

### 4.3 Data versus code

Use data for names, descriptions, stats, costs, growth, membership, requirements, recruitment mappings, ordinary spell/effect parameters and AI preferences.

Use code/handlers for complex unique faction mechanics, non-trivial combat/world transitions, branching scenario logic and special interactions that cannot be represented safely as declarative data.

### 4.4 Shared effects — future contract

Before broad abilities, spells and status effects are implemented, define a shared effect contract covering type, target, trigger, conditions, magnitude, stacking, duration, priority, expiration, cancellation, immunity/resistance and source attribution. Do not build the full effect engine inside the faction registry package.

## 5. Gameplay system requirements

### 5.1 Heroes

Hero remains the army commander, not a separate battlefield creature.

Preserve current runtime attribute names:
- `attack`;
- `defense`;
- `power`;
- `knowledge`.

Introduce incrementally: experience/level, primary-stat progression, secondary skills, specialization, unique abilities, artifact inventory, spellbook, known spells and mana. Each addition needs defaults, save compatibility and tests. Hero faction is exclusive and comes from the hero definition, not the town visited.

### 5.2 Factions, creatures and armies

- Town faction determines native recruitment and faction-specific buildings.
- Towns recruit only native creatures.
- Hero armies may contain creatures from any faction.
- Town garrisons may contain creatures from any faction.
- Friendly hero/garrison transfers do not filter by creature faction.
- Capturing a town never converts the origin of its surviving garrison creatures.
- Creature origin is immutable during recruitment, transfer, combat and capture.
- Creature upgrades may branch; references must resolve, be reciprocal and acyclic. Cross-faction upgrades are disabled by default.
- Preserve existing stack limits and HP-preserving split/merge behaviour.

### 5.3 Towns and economy

Building requirements are the legality source of truth. AI building priorities are preferences and cannot bypass requirements. Town UI and core gameplay must use the same legality rules. Preserve existing dwelling starting-stock and weekly-growth semantics, including the current citadel multiplier, unless a separate balance package is approved. Unknown faction values are not common buildings.

### 5.4 Magic

Build one connected magic system for adventure map and tactical combat:
- schools/traditions;
- learning, availability, spellbook and mana;
- combat, protection, buffs, debuffs, summoning and utility;
- adventure movement, exploration, information and interaction spells;
- targeting, range, line of sight and valid targets;
- resistance, immunity, dispelling and duration;
- interaction with hero attributes, skills, artifacts and faction modifiers.

Do not hard-code spell effects into UI screens. Define engine contracts before expanding spell content.

### 5.5 Adventure objects and world events

Extend the existing interaction flow; do not replace the map system. Support permanent/repeatable locations, one-time rewards, guarded locations, resource locations, quests, branching story objects, scenario triggers and controlled dynamic locations.

Object states may include `available`, `visited`, `depleted`, `guarded`, `recharging`, `completed` and `disabled`, only where meaningful.

World simulation is limited and readable:
- most neutral stacks remain static;
- selected patrols follow explicit routes;
- migrations and events are rare and scenario-driven;
- some lairs may restore guards on a defined schedule;
- destroying a source may stop restoration;
- the player should understand why an event occurred.

Do not build a full continuous world simulation.

### 5.6 Tactical combat and AI

Continue extending the existing tactical engine. Preserve the accepted distinction between manual player battles and automatic AI-versus-neutral / AI-versus-AI encounters. Add abilities, spells, effects, resistance, morale and luck in small packages with regression coverage. Avoid a combat rewrite unless an audit proves it necessary.

AI must use shared game rules. Faction preferences belong in faction data, but never bypass ownership, requirements, resources, recruitment rules or battle legality. Invalid content is skipped safely and diagnosed.

## 6. Roadmap

### Phase 0 — Stabilisation
Maintain the playable baseline; fix concrete regressions; keep tests/lint/build/CI green; record owner acceptance accurately. Continue map/road/bridge visual work as a separate isolated stream. Do not reopen accepted systems without a concrete defect or approved feature.

### Phase 1 — Architecture foundation
**P0-A:** stable IDs, references, data/code boundaries, handlers, validation, save compatibility and performance contracts.

**P0-B faction sequence:**
- P0-B2: finalise faction architecture contract;
- P0-B3: register Castle and Duskhold and explicit creature factions;
- P0-B4: unify building and recruitment rules;
- P0-B5: move AI building preferences to faction data;
- P0-B6: align town UI with core rules;
- P0-B7: test mixed armies/garrisons, transfers, battles and capture;
- P0-B8: test a third faction without shared-system special cases.

### Phase 2 — Content foundations
Formalise CreatureDef/BuildingDef validation; audit existing references; define creature upgrade rules; expand creatures only after contracts are stable. Keep balance, visuals and gameplay implementation separately reviewable.

### Phase 3 — Hero progression
Define XP/levels, primary-stat progression, secondary skills, specialization, artifact inventory and modifiers. Add spellbook/mana integration after the magic contract.

### Phase 4 — Magic
Define spell/effect contracts; implement learning and mana; add adventure spells; integrate tactical spells; add resistance, immunity, duration and dispelling; expand content after the engine is testable.

### Phase 5 — Adventure objects and controlled dynamics
Add reusable interaction definitions, object state, choices, requirements, rewards, consequences, guarded locations, limited lair recovery, patrols and scenario events.

### Phase 6 — Original faction/content expansion
Add factions, heroes, creatures, buildings, upgrades and abilities through registries. Use unique handlers only when a faction genuinely requires a special mechanic.

### Phase 7 — AI and strategic depth
Expand planning, recruitment, town development, army composition, scenario goals and event handling. Keep behaviour testable and avoid hidden rule advantages.

### Phase 8 — Scenarios, UX and release readiness
Add scenario objectives and victory/defeat conditions; improve onboarding/mobile UX; audit performance, offline operation, accessibility and asset licences. Commercial/online architecture is a separately approved future project.

## 7. Package workflow and status

Every package needs a narrow objective, explicit non-goals, verified base commit/branch, affected-file audit, regression tests, local test/lint/build results, final-head GitHub Actions, owner browser/mobile acceptance where relevant, and an accurate progress-log entry.

Use:
- `NOT_STARTED`;
- `IN_PROGRESS`;
- `COMPLETED_LOCAL`;
- `NEEDS_REVIEW`;
- `NEEDS_OWNER_DECISION`;
- `BLOCKED`;
- `PUBLISHED`.

`PUBLISHED` means merged/pushed to the intended published branch. Record production deployment separately. A branch or open PR is not published.

## 8. GitHub and deployment workflow

- Work from the latest verified `main`, unless a task explicitly targets an existing branch.
- Before editing, inspect main, branch heads, open PRs and relevant files.
- Prefer one isolated branch and one cohesive commit/PR per package.
- Do not create overlapping branches for the same package.
- Audit divergent existing branches before reuse.
- Do not merge, push to main, close PRs or deploy without explicit owner approval.
- Avoid Vercel Preview deployments because of quota constraints.
- Documentation-only work must not trigger an unnecessary production deployment.
- Verify the exact merged commit and deployment state before reporting publication.

## 9. Testing and acceptance

Run relevant targeted tests, full `npm test`, `npm run lint`, `npm run build` and GitHub Actions Quality Checks as appropriate. Do not report a check as passed if it was not executed or was cancelled.

For gameplay/UI changes, record the exact scenario and device/viewport. Passing unit tests do not establish visual acceptance. Mobile review should include narrow layout, touch targets, scrolling, panels/modals, battle interaction and persistence where relevant.

Every package states what it does not change, especially save data, map, movement, combat, roads/bridges and deployment.

## 10. Documentation map

| Document | Responsibility |
| --- | --- |
| `PROJECT_DEVELOPMENT_SPEC.md` | Product direction, roadmap and workflow |
| `FACTION_ARCHITECTURE_CONTRACT.md` | Faction/creature/building/recruitment contract |
| `ARCHITECTURE_CONTENT_CONTRACT.md` | Cross-registry IDs, references, data/code and validation |
| `EFFECT_SYSTEM_CONTRACT.md` | Effects, timing, stacking, immunity and cancellation |
| `SAVE_MIGRATION_POLICY.md` | Save compatibility and future migrations |
| `CP_PROGRESS.md` | Actual package status, commits, checks and acceptance |

A planned document is not implemented until it exists on current main. Proposed contracts must be distinguished from owner-approved contracts and implementation.

## 11. Owner decisions still required

This document is a proposal. Owner approval is still required for its final wording, P0-A contracts, adoption of P0-B2 as implementation baseline, exact hero progression, magic schools and balance, object/event state rules, future save migration and any commercial/online scope.

The faction gameplay target already established in project discussion remains: native town recruitment, cross-faction armies/garrisons, cross-faction friendly transfers, and no creature-origin conversion on town capture.

## 12. Immediate next steps

1. Review this master specification with the faction contract.
2. Audit `feature/p0-b3-faction-registry` against current main; identify reusable code, stale assumptions and missing tests.
3. Finalise P0-A documentation contracts without gameplay changes.
4. Finalise P0-B2; then decide whether to continue the existing P0-B3 branch or create a clean branch from current main.
5. Implement one small package at a time, with CI and owner acceptance before publication.

**This document authorises no gameplay, save-format, map, combat or deployment change.**
