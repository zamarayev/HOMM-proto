# Session Handoff

## Repository and verified refs — 2026-12-22
- GitHub: `zamarayev/HOMM-proto`.
- Production URL: https://homm-proto.vercel.app/
- `main` (Production): `5acd0719fd8e2c7440a7dc25e08ea1af193cec83`.
- `develop` (integration): `c098d1f96da764d5fe4cc226c20d9aab213e079a`.
- `sandbox`: permanent experiments branch.
- PR #39 (`develop → main`) merged successfully at `5acd0719fd8e2c7440a7dc25e08ea1af193cec83`.
- Owner manually checked Production after release and confirmed it works correctly.
- PR #39 pre-merge CI passed. An immediate post-merge workflow run was not returned in the verification query.
- Documentation audit work is isolated on `docs/ai-strategy-audit-2026-12-22`; it is not merged.

## Current task
Read-only AI strategy audit is recorded in `docs/AI_STRATEGY_AUDIT_2026-12-22.md`.

Key findings:
1. AI has no explicit owned-town defense objective/threat model.
2. Castle recovery after losing the last castle has no strategic override. Owner's seven-turn recovery/elimination requirement is future work and must be specified/approved separately.
3. AI recruitment is called for owned towns where an AI hero is stationed; no independent town-garrison recruitment pass exists.
4. Enemy hero base objective score is 8, below neutral monster score 12, before distance/risk penalties; no explicit strategic threat score exists.
5. Heroes are processed independently without role assignment, escort, reinforcement, or force concentration.
6. If there are no reachable offensive objectives, the hero is skipped; there is no deliberate defense/regroup fallback.

**Recommended next package:** AI-STRAT-01 — owned-town defense. No gameplay implementation has been authorized or started by the audit.

## Recent merged work
- PR #29–38 merged into `develop`: faction/army and HP validation, recruitment fallback, save boundary, AI objective reachability, objective scoring, and combat-risk scoring.
- PR #39 released the integration branch to Production.
- The preliminary battle forecast uses 20 simulations; owner manually checked the game and reported no noticeable slowdown.
- AI combat-risk uses 20 deterministic samples; its scoring thresholds are heuristics, not calibrated guarantees.

## Future owner requirement — keep separate
After an AI loses its castle, it should have seven turns to recover a castle; AI should prioritize recovery even when the route/battle is risky. Neither the seven-turn elimination rule nor recovery override is implemented. Before coding, clarify castle eligibility, counter start/reset, no-path behavior, and the exact defeat condition. Do not fold this into AI-STRAT-01 without explicit approval.

## Branch and delivery policy
- `main` = Production; `develop` = integration; `sandbox` = experiments.
- Feature/fix/docs work uses short-lived branches and PRs into `develop`.
- Do not merge, deploy, force-push, or delete branches without explicit owner approval.
- Do not claim tests or browser checks unless actually performed.
- For visual changes, check 390×844 and 360×800 in a real browser; automated tests do not prove visual acceptance.

## Protected contracts
- Preserve `SAVE_VERSION = 4` and existing save compatibility.
- No backend, cloud sync, authentication, payments, or network game services in current scope.
- Do not incidentally alter map/grid/geometry, terrain, roads/bridges/shoreline, pathfinding, movement costs, collisions, or established combat semantics.
- Keep RU/UK/EN localization support.
