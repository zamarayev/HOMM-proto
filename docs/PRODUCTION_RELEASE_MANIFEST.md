# Production release candidate — current AI strategy package

Status: **CANDIDATE — NOT APPROVED FOR PRODUCTION**
Branch: `release/ai-production-candidate-2026-12`
Base: `main` at `f9400f8534a0b56351dd3e9a525b833b3ece0d59`
Integration source audited: `develop` at `01fc1cb48de898cb38a76461b2e6b745af3cf9cf`
Target: `main` (Production)

## Purpose

This is an allow-list release assembled directly on the current Production baseline. It is **not** a merge of `develop`.
It packages the AI behavior currently tested on Stage, including the positive castle-exchange, counterattack, and passive-garrison behavior observed by the owner after PR #109.

## Included

- Current AI orchestration in `src/core/ai-player.js`, with the town-recovery-only `player.defeated` turn guard deliberately omitted.
- Global task planning, task manager, task arbitration, hero roles, objective replanning, and serializable task/expedition state.
- Combat evaluation and risk estimation, strategic scoring categories, strategic scoring, route valuation, and resource valuation.
- Town threat assessment, recoverability, surveillance, counter-pressure, and passive garrison reinforcement.
- AI-only lost-town ownership records and viable recapture priority. This is strategic AI behavior, not the global seven-day defeat/recovery lifecycle.
- Kingdom development/building priorities and corresponding AI recruitment behavior.
- Duskhold creature roster cost adjustment: the four native creature types use gold-only costs, preserving rare resources for higher-tier strategic needs.
- Service worker cache version bump from `homm-proto-v46` to `homm-proto-v47`, so installed PWAs do not retain the previous cached application files.
- Corresponding focused AI tests, including regressions for task persistence, recapture, defense, counter-pressure, recruitment, and kingdom development.

## Additive AI save data

The AI package stores optional metadata on the existing game-state JSON: task snapshots, town-excursion returns, town ownership snapshots, AI lost-town recovery records, and town-surveillance observations. The existing serializer already preserves additional state properties. `SAVE_VERSION` remains `4`; no migration or required field was added. Older saves without these optional fields initialize them lazily.

## Explicitly excluded

- `src/core/town-recovery.js` and its global player town-recovery lifecycle.
- Seven-day defeat countdown, `player.townRecovery`, `player.defeated`, defeat events, defeat screen, and restart UI.
- Town-recovery hooks in `src/core/adventure.js`, `src/core/turn-system.js`, and `src/main.js`.
- The seven-day lifecycle test additions in `tests/end-day-cycle.test.js`, plus `tests/town-recovery.test.js` and `tests/town-recovery-integration.test.js`.
- `index.html` UI/layout changes and `.github/workflows/deploy-preprod.yml`.
- Map generation, terrain, roads, bridges, geometry, pathfinding, movement costs, collision rules, battle semantics, unrelated UI, and unrelated documentation changes.
- Any other changes present only on `develop` that are not listed above.

## Release assembly rules

1. Production baseline is always `main`; `develop` is an integration source, never a Production release base.
2. Only files explicitly listed in this allow-list may be copied from the integration source.
3. The candidate must be reviewed as an exact diff against `main`; no full merge of `develop`.
4. Excluded seven-day defeat/recovery behavior must remain absent even if it is already merged into `develop`.
5. A later change on `develop` is not included unless explicitly reviewed and added to this manifest.
6. Creating or merging this PR does not authorize Production deployment. Deployment requires separate explicit owner approval.

## Validation checklist

- [ ] Review exact diff against `main`; verify only allow-listed source, tests, service-worker cache bump, and this manifest are present.
- [ ] Confirm no import or hook to `src/core/town-recovery.js`, no seven-day timer, defeat flow, UI, or `player.defeated` guard.
- [ ] Confirm `SAVE_VERSION` remains `4` and older saves without optional AI metadata remain valid.
- [ ] Confirm no map, pathfinding, movement, battle, or unrelated UI changes.
- [ ] Run the full test suite, lint, and production build on the assembled candidate.
- [ ] Review CI results and any test gaps.
- [ ] Owner reviews and explicitly approves merge to `main`.
- [ ] Owner separately approves Production deployment.
