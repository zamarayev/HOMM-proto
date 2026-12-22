# AI Strategy Follow-up Audit — 2026-12-22

## Scope and verified base

- Repository: `zamarayev/HOMM-proto`
- Branch audited: `develop`
- Exact audited HEAD: `63a7c5e43b0ceb82fbc8b76308857d7ad2c05a00` (PR #45 merge)
- Audit type: read-only inspection of current AI strategy, town-defense implementation, and related tests.
- No gameplay source, tests, save data, or game rules changed by this audit.

This follow-up supersedes the status of the earlier audit's AI-STRAT-01, 03, and 06 findings where the new town-defense slices have addressed part of the gap. It does not claim that every strategic behavior is defective; findings describe current implementation boundaries.

## Implemented since the original audit

The following are present on the audited `develop` HEAD:

1. **Town threat assessment (Slice A):** `assessTownThreat()` deterministically evaluates reachable enemy heroes, arrival turns, and sampled combat risk against stationed defense and garrison.
2. **Autonomous garrison recruitment (Slice B):** High/Critical towns can recruit directly into garrison without a stationed hero, with bounded treasury/building reserves and no stack eviction.
3. **Hero defense assignment (Slice C):** a hero can be assigned to a threatened town when it can arrive in time and materially improves projected defense; assignments are deterministic and turn-local.
4. **Reassessment and fallback (Slice D):** after hero movement/battles, threat is reassessed and town reservations may be released. When no offensive objective is selected, a hero may move toward a Watch-level town under the implemented fallback conditions.

These features are scoped to town defense. They do not amount to general strategic coordination across all objectives.

## Current strategy gaps confirmed

### AI-STRAT-04 — Enemy-hero objective value is not threat-aware

**Priority: P1 candidate; requires scenario-based tuning before implementation.**

- `scoreStrategicObjective()` assigns every enemy-hero candidate a fixed base value of 8.
- Neutral monsters receive a base value of 12, before distance and combat-risk penalties.
- The enemy-hero score does not account for whether that hero is threatening an owned town, an owned mine, another AI hero, or a valuable route/objective.
- The combat-risk penalty can further lower the score, even where eliminating the enemy hero would remove an urgent strategic threat.
- Town threat assessment does calculate enemy-hero proximity and battle risk, but that result is not fed into the general enemy-hero objective score.

**Risk:** AI can prefer a neutral monster or economic pickup over a reachable enemy hero whose position is strategically dangerous.

**Recommended direction:** add a transparent, bounded threat bonus derived from concrete state relationships. Keep the combat-risk estimate; distinguish “dangerous target” from “easy target” rather than simply raising every enemy hero's base score. Tests should cover the same enemy hero being low priority when remote, higher priority when threatening an owned town/mine, and still deprioritized when the attack is clearly suicidal and no urgent defense value justifies it.

### AI-STRAT-07 — Owned mines and economic sites have no defensive objective

**Priority: P1/P2 candidate; strategic impact depends on mine income and map pressure.**

- Candidate generation includes mines only when `object.owner !== playerId`; owned mines are not considered as objectives.
- `assessTownThreat()` only evaluates owned towns. It does not estimate enemy arrival or battle risk at owned mines.
- The town fallback therefore cannot protect an exposed mine unless a town happens to be the relevant fallback destination.
- There is no explicit rule to send a nearby hero to intercept an enemy approaching a high-value owned mine, or to recapture a mine after it is lost beyond the normal unowned-mine objective behavior.

**Risk:** AI may leave a valuable income source undefended while its heroes pursue ordinary resources/monsters elsewhere.

**Recommended direction:** first define what constitutes a defendable economic site and its value (daily income, resource scarcity, route cost, nearby town support). Add a pure threat assessment for owned mines and an objective that is considered only when the expected defensive value exceeds the opportunity cost of abandoning current objectives. Avoid treating every owned mine as a permanent hero assignment.

### AI-STRAT-08 — No cross-objective hero coordination or force concentration

**Priority: P2 — strategic depth gap.**

- Heroes are processed in army-strength order and choose objectives independently.
- Slice C/D coordinate assignments to threatened towns only; there is no shared offensive target plan, escort role, main-hero role, or multi-hero force assembly.
- There is no reservation/coordination mechanism for difficult enemy towns or enemy heroes. Depending on state changes and scoring, multiple heroes can independently pursue the same target or split across targets when concentrating would be more effective.
- Current sequential state updates can change later heroes' choices, but this is opportunistic recalculation, not deliberate force concentration.
- The current objective scorer does not estimate whether a target is better handled by a combined force or whether a hero should wait/regroup for support.

**Risk:** strong targets may be attacked by an insufficient force, while available AI heroes remain dispersed on lower-value objectives.

**Recommended direction:** introduce a small turn-local strategic plan before movement: rank candidate targets, estimate required force from the existing combat-risk estimator, assign one primary target, and reserve participating heroes. Preserve independent economic actions where no concentration is needed. Do not introduce persistent hero roles or save-schema fields in the first pass.

### AI-STRAT-06 — General no-objective fallback remains limited

**Priority: P2.**

- `chooseObjective()` returns `null` when no reachable offensive/economic objective exists.
- Slice D adds a fallback toward a Watch-level owned town only. It is not a general regroup, recruit, patrol, or useful-wait policy.
- A hero can still remain idle when there is no reachable offensive objective and no eligible Watch-level town fallback, even if it could move toward another friendly hero/town to regroup or recruit.

**Recommended direction:** define a strict fallback order after town/mine defense and any separately approved castle-recovery rule: (1) reinforce a threatened friendly site if reachable in time, (2) regroup with a friendly force when a target can be reached collectively, (3) visit a friendly town for recruitment when useful, (4) otherwise wait without wasting movement. Do not add arbitrary wandering.

## Coordination and defense model boundaries

- Town defense currently models enemy heroes as threats and preserves the live encounter order: stationed hero, then garrison.
- Threat levels and combat thresholds are heuristics based on 20 deterministic combat samples; they are not calibrated guarantees.
- Hero arrival estimates reuse existing pathfinding costs and movement values.
- Town assignments are turn-local; there is no persistent role/target state.
- Existing movement, pathfinding, combat resolution, and capture semantics should remain unchanged in follow-up work.

## Recommended implementation order

1. **Slice E — Threat-aware enemy-hero valuation:** connect existing town threat information to enemy-hero objective scoring with deterministic scenario tests. Keep this isolated from mine defense and force concentration.
2. **Slice F — Owned-mine defense:** define economic-site value and threat assessment, then add a bounded defense/interception objective. Start with mines only; do not generalize to every map object.
3. **Slice G — Force concentration:** build a turn-local plan for one high-value offensive target and test combined-force risk, assignment uniqueness, and fallback when concentration is not feasible.
4. **Slice H — General fallback refinement:** regroup/recruit/wait behavior after defensive and offensive planning are stable.

## Explicitly separate: seven-turn castle recovery

The owner-confirmed requirement remains outside this audit and all proposed slices:

- After losing its castle, an AI hero/player has seven turns to recover a castle or lose.
- AI should prioritize castle recovery even when the route or battle is risky because a castle is needed to replenish troops.
- Before implementation, clarify what counts as a recoverable castle, when the counter starts/resets, whether any faction town qualifies, how no-path states are handled, and the exact defeat timing.
- Do not implement a recovery override or elimination timer as part of E–H without a separate approved specification.

## Non-goals and invariants

- No save schema changes; `SAVE_VERSION = 4` remains unchanged.
- No changes to map generation, terrain, roads, bridges, shoreline, pathfinding, movement costs, collisions, or combat semantics.
- No changes to town capture or faction/creature-origin rules.
- No browser or mobile visual verification is claimed; this is a logic audit.
- No gameplay implementation or Production release is included in this audit.

## Audit disposition

The next smallest implementation candidate is **Slice E: threat-aware enemy-hero valuation**. It has a narrow dependency on the existing `assessTownThreat()` model and `scoreStrategicObjective()`, and can be tested without changing movement or combat semantics. Owned-mine defense and force concentration should remain separate packages.
