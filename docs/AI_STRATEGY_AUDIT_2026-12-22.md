# AI Strategy Audit — 2026-12-22

## Scope and verified base

- Repository: `zamarayev/HOMM-proto`
- Audited branch: `develop`
- Exact audited HEAD: `c098d1f96da764d5fe4cc226c20d9aab213e079a`
- Production branch at audit: `main` = `5acd0719fd8e2c7440a7dc25e08ea1af193cec83`
- Audit type: read-only source and test inspection. No gameplay code was changed.
- Files inspected: `src/core/ai-player.js`, `src/core/ai-strategy.js`, `src/core/ai-combat-risk.js`, `tests/ai-player.test.js`, `tests/ai-combat-risk.test.js`, and the current AI package reports.

This is a strategy-gap audit, not a claim that every item is a runtime defect. Items below describe behavior directly visible in the current implementation and the missing/limited regression coverage found in the inspected tests.

## Current AI behavior confirmed

1. AI builds at most one next-priority building per owned town per turn, using faction-configured priorities and shared construction validation.
2. Recruitment is attempted for an AI hero standing in an owned town. The strongest affordable available dwelling stack is recruited; it is transferred from the town garrison to the hero when possible. If the hero has seven incompatible occupied slots, the purchased stack remains in the garrison.
3. Each AI hero is processed independently, strongest army first. Each eligible hero selects one strategic objective for that turn, then follows a path using the existing adventure blockers and movement costs.
4. Current objective candidates include resources, monsters, unowned mines, non-owned towns, and enemy heroes.
5. Current base scores are: town 30 plus a limited income bonus; mine 20 plus resource-demand/income bonuses; neutral monster 12; enemy hero 8; resource 10 plus demand/quantity bonuses. Distance and combat-risk penalties are subtracted.
6. Combat risk uses 20 deterministic samples. For a town target it models hostile heroes on the town tile followed by the garrison. The 50%/70% thresholds and penalties are heuristic, not calibrated win guarantees.
7. If no candidate has a valid path, or all candidates are absent, the hero simply receives no movement objective for that turn.

## Findings and priorities

### AI-STRAT-01 — No explicit defense of owned towns

**Priority: P1 — strategic gap**

- The objective candidate builder adds non-owned towns and enemy heroes, but does not create defensive objectives for owned towns under threat.
- The scorer has no owned-town defense branch, threat-to-town calculation, garrison reinforcement logic, or hero assignment to defend a threatened settlement.
- The AI therefore evaluates offense/economy objectives without a dedicated mechanism to pull a hero back to protect a vulnerable town.
- Existing tactical handling correctly pauses for a human player when the AI attacks a player-owned town; that is encounter handling, not strategic defense.

**Recommended next package:** define a small threat model for owned towns and a deterministic defense objective score. First add tests for a nearby enemy hero, an approaching enemy army, and an undefended/weak garrison. Do not change pathfinding, combat rules, or town capture semantics.

### AI-STRAT-02 — No special castle-recovery priority after losing the last castle

**Priority: P1 — owner-confirmed future requirement; not authorized for implementation yet**

- Current town scoring treats every non-owned town as an ordinary town objective. It does not distinguish a normal expansion target from a town needed to restore the AI's ability to recruit.
- There is no state tracking how many turns an AI has remained without a castle, and no recovery override that can outweigh ordinary combat-risk penalties.
- Owner requirement recorded separately: after losing its castle, a hero should have seven turns to recover a castle; the AI should prioritize recovery even when the route/battle is risky. The seven-turn elimination rule and recovery behavior are not implemented in this audit.

**Recommended next package:** keep this as a separate gameplay decision/spec. Before implementation, clarify what counts as a recoverable castle, whether any faction town qualifies, when the seven-turn counter starts/resets, and what happens if no route is available. Do not add the seven-turn elimination rule or recovery override as part of the defense package without explicit approval.

### AI-STRAT-03 — No independent garrison recruitment when no AI hero is stationed in town

**Priority: P2 — coverage/behavior gap**

- The current recruitment loop iterates AI heroes and calls `recruitAtTown()` only when a hero is standing on an owned town.
- There is no separate pass over owned towns to recruit directly into their garrisons when no hero is present.
- This differs from the player-facing town rule that recruitment does not require a hero to be present. It can leave an AI town's garrison empty or under-strength until a hero visits.

**Recommended next package:** decide whether AI should maintain town garrisons autonomously, and under what reserve budget. Add tests for an empty owned town without a stationed hero, resource affordability, and preserving the AI's strategic recruitment budget. No change made.

### AI-STRAT-04 — Enemy heroes have a low baseline objective score

**Priority: P2 — strategy tuning candidate**

- Enemy heroes receive a base score of 8, below the neutral-monster baseline of 12, before distance and combat-risk penalties.
- No explicit threat score is calculated from enemy proximity to owned towns, mines, or AI heroes.
- The current risk penalty can further suppress an enemy-hero objective. Consequently, an enemy hero may be ignored in favor of a neutral guard even when that hero is strategically threatening.

**Recommended next package:** derive threat from concrete game-state relationships (e.g. proximity to owned towns/objectives), then test ordering. Avoid arbitrary weight changes without scenario-based expected choices.

### AI-STRAT-05 — Heroes act independently; no role assignment or coordination

**Priority: P2 — strategic depth gap**

- Heroes are sorted by army strength and processed independently.
- There is no explicit main-hero/defender/scout role, army concentration, escort, reinforcement, or shared objective assignment.
- Recalculation occurs for each hero as the state changes, but that is not a coordination strategy.
- Multiple heroes can therefore pursue economic objectives while an important town is exposed, and no mechanism intentionally assembles a force for a difficult target.

**Recommended next package:** first implement defense/recovery priorities and test those. Only then consider role assignment or force concentration; otherwise the systems may compete for the same heroes.

### AI-STRAT-06 — No explicit fallback when an AI hero has no valid objective

**Priority: P2 — idle-state behavior**

- If there are no candidates or no candidate has a valid path, `chooseObjective()` returns `null`; the turn loop skips that hero.
- There is no fallback to defend the nearest owned town, regroup, visit a friendly town to recruit, or wait at a strategically useful position.
- A hero with no reachable offensive target can remain idle even if an owned town needs protection.

**Recommended next package:** define fallback ordering after defense/recovery rules, then cover no-candidate, all-blocked, and no-movement-point cases.

## Test coverage observed

The inspected AI tests cover basic construction, recruitment, a full seven-stack garrison fallback, resource collection, mine capture, neutral battles, enemy-hero attacks, guarded-town battles, and the 20-sample risk estimator. The inspected tests do not establish coverage for:

- choosing defense of an owned town under threat;
- recovering a lost castle as an overriding objective;
- recruiting into an owned town garrison when no hero is present;
- strategic enemy-hero threat ranking;
- role assignment or coordinated force concentration;
- a deliberate fallback when no offensive objective is reachable.

This is a statement about the inspected test files, not a guarantee that no related assertion exists anywhere else in the repository.

## Recommended implementation order

1. **P1 Defense:** add an isolated threat/defense scoring layer and scenario tests.
2. **P1 Castle recovery:** write and approve a separate specification for the seven-turn rule and high-risk recovery override; implement only after that approval.
3. **P2 Garrison replenishment:** decide whether AI towns should recruit without a stationed hero and define budget behavior.
4. **P2 Threat-aware hero targeting:** improve enemy-hero valuation using testable strategic threat.
5. **P2 No-objective fallback:** define fallback behavior, ideally using the defense/recovery objectives first.
6. **P2 Hero coordination:** role assignment and concentration only after the priorities above are stable.

## Explicitly unchanged

- No source code, tests, save schema, or gameplay data changed.
- `SAVE_VERSION = 4` remains untouched.
- No map generation, grid, terrain, roads, bridges, shoreline, pathfinding, movement costs, collisions, or combat semantics changed.
- No seven-turn elimination or castle-recovery behavior implemented.
- No merge to `develop` or `main`; no Production deployment.

## Audit disposition

Read-only audit complete. The first implementation candidate is **AI-STRAT-01: defense of owned towns**, but it needs a separate small scope/acceptance definition before code changes.
