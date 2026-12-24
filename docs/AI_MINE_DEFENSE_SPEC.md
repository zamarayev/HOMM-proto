# AI-STRAT-07 — Owned-Mine Defense (Slice F)

Status: RETIRED — owned-mine defense assignments removed by `fix/ai-stop-defending-owned-mines`. This document is retained as historical design context.  
Date: 2026-12-22  
Base: `develop` at `b7488ac6361ab008c5d69fc3368832efd3580066` (PR #47)

## 1. Goal (historical; no longer implemented)

Add a bounded, turn-local defensive response for **owned mines only**. The AI should recognize reachable enemy heroes that can capture an owned mine, value the mine's ongoing income, and redirect an eligible hero only when it can materially reduce the risk without abandoning a more urgent town defense or making an obviously poor strategic trade.

This is not a permanent patrol system. It must not send heroes to every owned mine or keep them there after the threat has passed.

## 2. Verified current behavior

- Mine map objects are stored in `state.map.objects` with `type: 'mine'`, `owner`, `resource`, and optionally `dailyIncome`.
- `visitTile()` captures a mine immediately when a hero enters its tile and its owner differs from the hero owner. A mine has no native garrison or battle of its own.
- `getAdventureBlockers()` treats all map objects as blockers; the selected target tile is still enterable through `findPath()`.
- `chooseObjective()` currently generates mine objectives only for mines whose owner differs from the acting player. Owned mines are never considered as defensive objectives.
- `scoreStrategicObjective()` already values an unowned mine using resource demand and daily income.
- Existing town defense has deterministic arrival estimates and 20-run combat-risk estimates. It is town-specific and must not be reused as if a mine had a garrison.
- Enemy heroes can capture a mine simply by entering its tile. If a friendly hero is stationed there, the existing hostile-hero encounter occurs before mine ownership changes.

## 3. Proposed scope

Implement a pure mine-threat assessment and a bounded defensive assignment pass, using existing pathfinding, blockers, movement values, and combat-risk simulation.

Only objects satisfying all of the following are in scope:
- `type === 'mine'`;
- `owner === playerId`;
- a stable, non-empty object ID and valid map coordinates.

Do not generalize this to resources, artifacts, dwellings, abandoned sites, towns, or other map objects. Do not change mine capture/income rules.

## 4. Threat assessment

Add a pure deterministic function (proposed name `assessMineThreat(state, mine, ownerId)`) that does not mutate state.

For each living enemy hero:
1. Find a route to the mine using the same blockers used by actual AI movement.
2. Skip unreachable enemies; distance alone must not create a threat.
3. Estimate arrival using the enemy's remaining movement points and existing `movementMax` fallback, without changing movement rules.
4. If an owned hero is stationed on the mine, estimate the enemy battle against that hero with the existing 20-simulation combat-risk helper. The mine itself contributes no defender army.
5. If no owned hero is stationed on the mine, record that the mine is undefended; do not invent a mine garrison or treat nearby heroes as if they were already defending it.

Return a deterministic record with mine ID, owner, income/resource, stationed friendly hero ID (if any), reachable threats sorted by arrival/risk/hero ID, and a threat level.

Initial threat bands for an undefended mine:
- **Critical:** enemy can reach it this turn (`arrivalTurns === 0`).
- **High:** enemy can reach it next turn (`arrivalTurns === 1`).
- **Watch:** enemy can reach it within two turns.
- **Safe:** no reachable enemy within two turns.

For a guarded mine, combine arrival with the estimated chance of defeating the stationed hero. A clearly losing enemy attack should not automatically be treated as a certain mine loss. Exact guarded thresholds should mirror the town model's conservative bands where possible and be covered by explicit tests.

Do not model multiple enemy heroes as one simultaneous battle. Keep individual threat records and select the strongest relevant threat deterministically.

## 5. Defensive hero assignment

A mine may be considered for defense only when it has a reachable Watch/High/Critical threat. A hero is eligible only if:
- it has a living army and usable movement;
- pathfinding can reach the mine;
- it can arrive **strictly before** the relevant enemy arrival band, unless it is already stationed on the mine;
- adding it as a defender materially improves the projected result against that enemy using the existing combat-risk helper.

Strictly earlier arrival is intentional: equal arrival bands do not establish who moves first across players' turns. Do not assume a favorable initiative order.

Use the existing encounter order: an enemy hero must defeat the stationed friendly hero before capturing the mine. Do not add a mine battle or alter `visitTile()`.

Assignment policy:
- High/Critical town defense remains higher priority than mine defense.
- Do not pull a hero away from a Critical town it is currently defending.
- A hero already assigned to one threatened town/mine must not be assigned to a second site in the same turn.
- Assign at most one incoming hero per mine initially. A second defender is out of scope until tests demonstrate a real need.
- Rank mine assignments deterministically by threat urgency, defensive improvement, economic value, arrival, then stable mine ID.
- Reassess after movement/battles. Release a reservation when the hero is lost, arrives, or the mine threat falls below the eligible band.
- Do not add persistent hero roles, mine reservations, or save fields.

If no hero can arrive in time, do not send one on a futile chase. The normal unowned-mine objective behavior remains responsible for recapturing a mine after it has been lost.

## 6. Economic value and opportunity cost

Use the existing mine valuation inputs:
- resource type and current resource demand from `getAiResourceDemand()`;
- mine's `dailyIncome`, falling back to the same resource registry value used by mine capture;
- route cost to the mine;
- whether a hero can actually defend it in time.

Do not treat all mines as equally valuable. A mine producing a resource currently needed for the next faction-priority building should rank above an otherwise equivalent surplus-resource mine. Higher recurring income should increase priority, but use bounded values so income cannot override an imminent Critical town defense.

The defensive assignment must compare its expected defensive benefit and mine value against the hero's current offensive/economic objective. It should not be a blanket override for every threatened mine. Keep the first implementation's value formula explicit, deterministic, and testable; avoid opaque multipliers or permanent ownership bonuses.

## 7. Turn integration

Proposed ordering:
1. Preserve existing town construction and recruitment.
2. Preserve town defensive assignments as the top defensive priority.
3. For each remaining eligible hero, evaluate reachable threatened owned mines and choose at most one assignment.
4. Otherwise continue the existing offensive/economic objective selection.
5. Reassess the mine after movement/battles and release its turn-local reservation when appropriate.

Do not change the existing movement loop, battle resolution, pathfinding, mine capture behavior, or the town defense slices except for the minimum shared reservation plumbing needed to prevent double assignment.

## 8. Acceptance tests

At minimum:
1. A safe owned mine does not attract a hero away from a normal objective.
2. An unreachable enemy does not create a mine threat.
3. An undefended mine with an enemy arriving this turn is Critical.
4. An undefended mine with an enemy arriving next turn is High; within two turns is Watch.
5. A stationed friendly hero is included as the mine's defender; no fictitious garrison is added.
6. A hero that cannot arrive strictly before the enemy is not assigned.
7. A hero that arrives earlier and materially improves the projected defense is assigned.
8. A hero that does not materially improve the projected outcome is not assigned.
9. Critical town defense outranks mine defense.
10. A hero assigned to one mine cannot be assigned to another mine in the same turn.
11. Multiple threatened mines are ranked deterministically by urgency, improvement, economic value, arrival, and ID.
12. A mine producing a currently demanded resource outranks an equivalent surplus-resource mine.
13. Higher daily income increases value within the configured cap.
14. After the enemy threat is removed or the mine is no longer owned, the assignment is released.
15. A mine recaptured by an enemy remains a normal unowned-mine objective for the AI.
16. Existing town defense, objective scoring, mine capture, combat-risk, movement, and save compatibility tests remain green.

## 9. Protected contracts / non-goals

- No changes to mine capture, income accrual, mine ownership, or encounter semantics.
- No changes to map generation, terrain, roads, bridges, shoreline, pathfinding, blockers, movement costs, or collisions.
- No changes to combat resolution or simulation count.
- No changes to faction recruitment/construction, town defense priorities, or castle recovery.
- No save schema changes; `SAVE_VERSION = 4`.
- No Production changes and no browser/visual claims.

## 10. Owner review decisions

The following are the key tuning choices for review before gameplay implementation:
1. Accept the strict earlier-arrival rule (equal arrival bands are not considered safe reinforcement).
2. Accept one incoming defender per mine for the first implementation.
3. Accept that only mines with a reachable enemy within two turns are considered, and that economic value is used to rank—not automatically defend—those mines.
4. Confirm the initial undefended mine bands: Critical 0 turns, High 1, Watch 2.

Engineering recommendation: keep these defaults for the first slice. They are conservative, deterministic, and avoid introducing assumptions about player turn order or multi-hero mine battles.
