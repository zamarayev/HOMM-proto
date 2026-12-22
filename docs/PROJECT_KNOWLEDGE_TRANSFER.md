# HOMM-proto — Consolidated Project Knowledge Transfer

**Snapshot:** 2026-12-22  
**Repository:** `zamarayev/HOMM-proto`  
**Production:** https://homm-proto.vercel.app/  
**Development HEAD at snapshot:** `7e52426ef9573f10fd42ad4686961854b8bdd315`

This document is the main handoff for a new ChatGPT Project. It consolidates stable product intent, approved decisions, engineering constraints, workflow, important completed work and the next safe actions. It does not replace code inspection or the detailed `docs/CP_PROGRESS.md` ledger.

---

## 1. Product identity and scope

HOMM-proto is an original browser-based, turn-based fantasy strategy. It inherits selected high-level ideas from classic adventure-map strategy games, especially Heroes III, but it is not intended to be a literal clone.

Preserve the proven strategic structure while creating original:
- world, lore, factions, heroes, creatures and names;
- buildings, spells, artifacts, abilities and progression;
- maps, events, quests, choices, narratives and visual assets;
- UI, balance, AI behavior and presentation.

Do not copy proprietary source code, artwork, text, names or a recognizably protected presentation. Track licenses for third-party assets and keep future commercial release possible.

### Current product scope

- Browser PWA, local and offline-first.
- Game state and saves remain local.
- No backend, cloud sync, authentication, accounts, subscriptions, payments or online tarologist/player services in current scope.
- Android/iOS may be considered later, but do not let speculative platform work destabilize the current PWA.
- Do not introduce external paid AI APIs as an assumed dependency.

## 2. Core gameplay vision

### Strategic layer
- Turn-based adventure map.
- Hero is the army commander and strategic unit.
- Towns are economic and recruitment hubs.
- Resources, structures, creature dwellings, weekly growth and recruitment.
- Armies are stacks; stack split/merge and troop transfers matter.
- Tactical combat is a separate system.
- Terrain, roads, bridges, obstacles and neutral guards have strategic meaning.

### Hero
- Hero is not an ordinary battlefield creature and must not be inserted as a normal creature stack.
- Hero develops, has specialization, artifacts and magic, and influences the army.
- Hero may cast spells and affect tactical combat without becoming a regular battlefield unit.

### Adventure content and world activity
- Adventure objects should support choices, conditions, rewards and consequences, not only passive stat bonuses.
- Most neutral guards remain static.
- Some configured patrols can follow explicit routes.
- Rare migrations/world events may occur.
- Selected lairs may periodically restore guards.
- Destroying the source may stop respawning.
- The world is intentionally controlled, not a full simulation. Events must be legible to the player.

### Magic and creatures
- Magic is intended as a full system with schools and adventure-map plus tactical combat usage.
- Factions, creatures, upgrades and individual abilities must be extensible.
- New content should be addable without rewriting the game core.

## 3. Architecture principles

Use a mixed architecture:
- Declarative data for ordinary content, definitions, parameters, configuration, registries and relationships.
- Dedicated code modules for complex or unique mechanics.
- Data references stable `handlerId` values; never embed executable JavaScript functions in data definitions.
- Validate registries and references. Unknown IDs or missing definitions must not silently fall back to unrelated content.
- UI calls shared core rules instead of duplicating gameplay eligibility logic.
- Rendering detail must not mutate logical map coordinates or gameplay rules.

Extend the existing application. Do not rewrite it from scratch.

### Known code areas
- `src/core/` — game rules and state transitions, including town and AI logic.
- `src/data/` — registries and definitions, including factions, creatures and asset mapping.
- `src/render/` — adventure, town, combat and other presentation.
- `tests/` — automated regression tests.
- `public/assets/` — runtime assets.
- `sw.js` — service worker and offline caching.
- `docs/` — contracts, decisions, roadmap, handoffs and validation history.

Always inspect actual current code before editing a subsystem; this map is high-level only.

## 4. Approved faction contract (P0-B1 / P0-B2)

Three concepts are separate:

- **Town faction:** economy, buildings and native recruitment.
- **Creature faction:** creature origin, identity, characteristics and abilities.
- **Hero faction:** hero identity and hero roster.

Approved rules:
1. A town recruits only native creatures of its own faction.
2. A hero may command creatures of any faction.
3. A town garrison may contain creatures of any faction.
4. A hero of any faction may leave troops in any friendly garrison.
5. Transfers between friendly heroes and garrisons are not restricted by faction.
6. Capturing a town does not rewrite the faction origin of creatures already in its garrison.
7. “Free” cross-faction armies means mixed armies and garrisons, not unrestricted recruitment from foreign town dwellings.

Detailed contract: `docs/FACTION_ARCHITECTURE_CONTRACT.md`. Do not reinterpret these rules without a new explicit owner decision.

## 5. Approved decisions and hard constraints

- Keep `SAVE_VERSION = 4` and the current save-data format unless a separately designed migration is explicitly approved.
- Preserve backward compatibility and existing player saves.
- Do not change map grid, dimensions, scale, map generation, terrain, roads, bridges, shoreline, pathfinding, movement costs, collision or accepted combat semantics as incidental work.
- These are protected contracts. A change requires a dedicated task, impact analysis, regression coverage and explicit owner agreement.
- No backend/cloud/auth/payment work in current scope.
- Preserve offline-first behavior.
- No rewrite from scratch.
- No fabricated sources, links, game rules, test results or visual acceptance.
- Never say a test, lint, build, CI, browser/mobile check or visual review passed unless it was actually run and observed.
- Keep work small, isolated and reviewable.

## 6. Visual and UX direction

- Dark overall background.
- Graphite and purple-gray surfaces.
- Gold accent.
- Existing typography and rounded card language.
- Mobile-first layout and interaction.
- Do not reduce readability with dark text on dark surfaces.
- Maintain visual consistency between adventure map, town, combat and menus.
- Visual verification is separate from automated test success. For rendering changes, require browser/mobile review at relevant screen sizes before calling the result accepted.

## 7. Development environment and workflow

### Repository and deployment
- GitHub repository: `zamarayev/HOMM-proto`.
- Production URL: https://homm-proto.vercel.app/.
- `main` is the Production branch and Vercel Production source.
- `develop` is the integration branch.
- `sandbox` is for experiments and prototypes.
- There is no separate `prod` branch.

### Branch rules
- Normal feature/fix/docs work starts from `develop`.
- Use one short-lived branch per task: `feature/<name>`, `fix/<name>`, or `docs/<name>`.
- PRs from these branches target `develop`.
- Integrate accepted work into `main` through a separate release step.
- Do not create parallel branches for the same task.
- Do not force-push shared branches as routine cleanup.
- Do not delete branches until their unique commits and unmerged work have been inspected.
- Never delete `main`, `develop` or `sandbox`.

### Owner approval gates
The assistant is expected to do code and GitHub work directly where connected tools permit. Do not routinely ask the owner to run commands or manually implement changes.

However, explicit owner approval is required before:
- merging a PR;
- pushing directly to `main);
- deploying or promoting Production;
- destructive branch deletion or force updates;
- changing protected gameplay contracts;
- making a material product/architecture decision not already approved.

Do not consume Vercel Preview quota unless the owner authorizes it. Prefer existing CI and local verification.

### Preferred working style
- Communicate in Russian, concise and direct.
- Avoid filler, moralizing and repeated explanations.
- State unknown facts plainly.
- User primarily works from Android/mobile Codespaces; keep steps small and mobile-friendly.
- The assistant should make repository changes directly via GitHub/Codespaces tools when possible. Do not default to AI Studio prompts or manual user implementation.
- For larger tasks, split into small batches and update progress documentation.
- User may review and push manually in some workflows; never assume a push/merge happened without evidence.

## 8. Verification and package status rules

For code changes:
1. Inspect current branch, HEAD, working tree and relevant code.
2. Inspect existing tests and contracts.
3. Make the smallest isolated change.
4. Run focused tests.
5. Run full `npm test`, `npm run lint` and `npm run build` when applicable.
6. Inspect GitHub Actions on the final commit.
7. For user-facing rendering, obtain owner browser/mobile visual acceptance separately.
8. Update `docs/CP_PROGRESS.md` with exact scope, commit, checks, limitations and status.
9. Do not merge or deploy without explicit approval.

Use progress statuses consistently:
- `NOT_STARTED`
- `IN_PROGRESS`
- `COMPLETED_LOCAL`
- `NEEDS_REVIEW`
- `NEEDS_OWNER_DECISION`
- `BLOCKED`
- `PUBLISHED`

`PUBLISHED` is reserved for work that has actually been merged/pushed to the appropriate release branch and deployed to Production when the package requires deployment. Record the evidence: commit, PR/merge, CI and deployment. Visual acceptance must also be recorded when relevant.

## 9. Important completed governance work (2026-12-22)

### PR #25 — project governance and branch workflow
- Squash-merged to `main`.
- Merge commit: `f69117960e6b4239853cabe0aceded5d8e1c78d6`.
- Added/updated:
  - `docs/PROJECT_CORE.md`
  - `docs/BRANCHING_STRATEGY.md`
  - `docs/ARCHITECTURE.md`
  - `docs/DECISIONS.md`
  - `docs/ROADMAP.md`
  - `docs/SESSION_HANDOFF.md`
  - `docs/CP_PROGRESS.md`
- Vercel Production deployment for this commit was READY: `dpl_235AFUAPpbiq9FxuiU67sJerkmCd`.
- `develop` and `sandbox` were created from the verified `main` commit.

### PR #26 — CI coverage for develop
- PR: https://github.com/zamarayev/HOMM-proto/pull/26
- Squash-merged to `develop`.
- Merge commit: `7e52426ef9573f10fd42ad4686961854b8bdd315`.
- Updated `.github/workflows/quality-checks.yml`:
  - PR triggers now include `develop` and `main`.
  - Push triggers now include `develop`, `main`, `feature/**`, `fix/**`.
  - Removed obsolete release branch trigger.
- Post-merge push validation on `develop`: Quality Checks run #284, ID `51033474006`, completed SUCCESS on the merge commit.
- Job included tests, lint and build.
- No gameplay code changed. `main` and Production were not changed by PR #26.

### Branch cleanup snapshot
The latest branch search returned `develop`, `fix/develop-ci-coverage`, `main`, `sandbox`. PR #26 is merged; the temporary fix branch remained visible in that search. Do not delete it without checking current PR/branch state and unique commits.

## 10. Current known state and next safe actions

### Verified state
- Snapshot development HEAD: `7e52426ef9573f10fd42ad4686961854b8bdd315`.
- `sandbox` was fast-forwarded from `f691179...` to this exact `develop` HEAD before this transfer package was committed.
- At that point `sandbox` was 17 commits behind `develop`, 0 commits ahead; there were no unique sandbox commits to preserve.
- CI coverage for `develop` is fixed and post-merge verified.
- `main` remains Production and was not touched by this transfer.

### Work pause
The owner has explicitly paused gameplay development to move the knowledge base into a new ChatGPT Project. Do not resume gameplay implementation until the owner asks.

### Resume protocol after transfer
1. Re-read this document and `docs/KNOWLEDGE_BASE_INDEX.md`.
2. Read `docs/PROJECT_CORE.md`, `docs/DECISIONS.md`, `docs/ARCHITECTURE.md`, `docs/FACTION_ARCHITECTURE_CONTRACT.md`, `docs/BRANCHING_STRATEGY.md`.
3. Read the latest end and relevant sections of `docs/CP_PROGRESS.md`; do not assume the first entries represent current work.
4. Verify current GitHub branch heads, open/merged PRs and latest CI runs.
5. Inspect the current `develop` code and working tree before choosing a task.
6. Review `docs/ROADMAP.md` against actual current state; it may be stale.
7. Ask the owner before restarting implementation or choosing between conflicting priorities.

Do not automatically restart old feature work based only on old chat summaries or a branch name.

## 11. Documents and historical record

- `docs/PROJECT_CORE.md` — stable product constraints.
- `docs/DECISIONS.md` — approved decisions.
- `docs/ARCHITECTURE.md` — code boundaries and engineering rules.
- `docs/FACTION_ARCHITECTURE_CONTRACT.md` — detailed faction contract.
- `docs/BRANCHING_STRATEGY.md` — branch/release policy.
- `docs/ROADMAP.md` — active priorities; verify freshness.
- `docs/CP_PROGRESS.md` — detailed chronological package ledger and validation evidence.
- `docs/SESSION_HANDOFF.md` — dated operational handoff; may lag.
- `docs/BRANCH_AUDIT_2026-12-22.md` — branch audit evidence.
- `docs/archive/PROJECT_DEVELOPMENT_SPEC_2026-12-22_DRAFT.md` — archived draft development specification, not an override of approved decisions.
- `docs/archive/CP_PACKAGE_P0_3_PLAYER_OWNERSHIP_AI_AUDIT_2026-12-22.md` — archived P0.3 audit.

The full project history is too large to duplicate safely into one summary. Preserve the repository documents and code as the canonical detailed archive.
