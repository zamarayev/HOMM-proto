# AI-STRAT-01 — Owned-Town Defense and Autonomous Garrison Reinforcement

Status: SPECIFICATION FOR OWNER REVIEW  
Date: 2026-12-22

## 1. Goal

The AI must evaluate every owned town's defensive situation, reinforce threatened towns by recruiting creatures directly into their garrisons (even when no hero is stationed there), and coordinate those garrisons with available AI heroes.

This is one strategic system with separate implementation slices. The seven-turn castle-loss/recovery rule remains a separate future feature and is not included.

## 2. Existing implementation facts

Verified in the current code:

- `runAiTurnSteps()` currently recruits only while iterating AI heroes standing in owned towns.
- `recruitCreature(town, null, player, creatureId, count)` already supports direct recruitment into a town's seven-slot garrison without a hero.
- `canRecruit()` is authoritative for faction-native roster, dwelling stock, affordability, and compatible/free garrison slots.
- Existing `recruitAtTown()` chooses the strongest available dwelling stack and transfers it to a stationed hero when possible; if transfer is impossible, it stays in the garrison.
- AI combat-risk uses 20 deterministic simulations. Existing battle/pathfinding/movement semantics must remain unchanged.

The missing capability is an independent AI town-recruitment pass and a strategic decision about when/how to use it.

## 3. Strategic turn sequence

1. Preserve the existing town construction behavior.
2. Assess threat to every owned town.
3. Decide which threatened garrisons need reinforcement.
4. Recruit directly into those town garrisons, without requiring a hero.
5. Reassess defense after recruitment.
6. Assign eligible AI heroes to defend/ reinforce towns when they can materially improve the outcome.
7. Let unassigned heroes pursue ordinary objectives.

Consolidate town-level recruitment decisions so the existing hero-stationed recruitment and new autonomous recruitment cannot buy the same dwelling stock twice.

## 4. Threat assessment

Threat must be based on reachable enemy forces, not an arbitrary fixed radius.

For each enemy hero with a living army:

- Check reachability using existing pathfinding and blockers.
- Estimate urgency from the route and the enemy hero's current movement points. Do not invent new movement costs or movement rules.
- Estimate the battle outcome against the town's actual defenders.
- Account for the town garrison and a friendly hero already stationed on the town tile, respecting current encounter order.
- Evaluate multiple enemies without inventing simultaneous combat behavior unsupported by the current game model.

Produce a deterministic town threat record containing:
- threat level/urgency;
- reachable enemy hero IDs;
- estimated arrival turn/band;
- expected defensive outcome/losses;
- garrison strength and stationed friendly hero, if any.

Suggested levels:
- **Critical:** attack can occur before the next meaningful reinforcement opportunity, or the current defense is projected to lose decisively.
- **High:** a reachable enemy is approaching and the current defense is materially weaker.
- **Watch:** an enemy is approaching but defense is adequate or there is time.
- **Safe:** no credible reachable threat.

Do not classify a town as threatened based on distance alone. Calibrate thresholds with named test scenarios.

## 5. Autonomous garrison recruitment

For High/Critical towns, the AI may recruit directly into `town.garrison` without a stationed hero.

- Use shared town recruitment APIs; do not duplicate faction rules or bypass validation.
- Respect native-faction recruitment, dwellings, resources, and the seven-slot limit.
- Never discard or replace existing stacks to make room.
- Recruits should be selected by marginal defensive benefit relative to cost, not raw creature strength alone.
- Consider battle contribution, survivability, cost, available stock, and whether the stack can merge into an existing same-creature slot.
- After a successful purchase, recompute the defense estimate. Stop when the threat is sufficiently addressed, no useful affordable purchase remains, or the per-town bound is reached.
- A full garrison with no compatible stack must lead to consideration of hero reinforcement, not destructive slot manipulation.

### Resource budget

Do not spend the entire treasury automatically.

- Preserve resources for the next existing faction-priority building where practical.
- Keep a normal strategic reserve.
- High threat may use only resources above the normal reserve.
- Critical threat may override a bounded part of the reserve, but only when the purchase materially improves defense.
- Watch/Safe towns do not receive emergency spending.

Exact reserve ratios must be explicit constants backed by tests, not scattered magic numbers. If no useful purchase is affordable, leave resources and garrison unchanged.

Initial bounded behavior recommendation: at most one successful recruitment action per town per AI turn, then reassess. This avoids unbounded spending and makes the first implementation predictable; expand only if tests justify it.

## 6. Hero defense assignment

For each eligible AI hero, evaluate:

- path reachability under existing blockers;
- arrival relative to the threat;
- expected combat result with the town garrison;
- opportunity cost of abandoning its current objective;
- whether another hero is already assigned or is a better defender.

Assignments must be deterministic. Do not send several heroes to one town when one is sufficient, unless combined strength is materially required. A hero already stationed in a Critical town should not leave for a routine economic objective while the threat remains.

Do not send a hero on a clearly futile route when garrison recruitment or another defender is more effective. Conversely, do not withhold a hero if it can materially prevent town loss.

No persistent hero-role fields or save changes are needed for the first version; use turn-local assignments.

## 7. Re-evaluation and fallback

- Reassess after recruitment and after defensive assignment/arrival.
- Do not repeat purchases that do not improve the projected defense.
- Avoid hero oscillation between defense and offense during one AI turn.
- Defensive objectives outrank ordinary economic/offensive objectives only when threat warrants it.
- A threatened owned town is a valid fallback when a hero has no reachable offensive objective.

## 8. Acceptance tests

At minimum, add deterministic tests for:

1. Threatened empty town recruits directly into garrison with no hero present.
2. Safe empty town does not trigger emergency recruitment.
3. Weak garrison plus approaching enemy causes a defense priority over a low-value economic target.
4. Critical threat can use a bounded emergency reserve; High threat preserves the normal reserve.
5. Existing same-creature stack receives recruits through shared town rules.
6. Seven occupied slots never cause an existing stack to be discarded; hero reinforcement is considered.
7. Adequate garrison does not recruit unnecessarily.
8. Hero that can arrive in time is assigned; one that cannot arrive in time is not counted as an effective defender.
9. Multiple threatened towns allocate heroes/resources deterministically.
10. Multiple enemy heroes are evaluated without inventing simultaneous battles.
11. No reachable enemy route means no emergency purchase based on distance alone.
12. Faction rules, dwelling stock, affordability, seven slots, and HP-safe stack behavior remain intact.
13. Existing hero recruitment, full-seven-stack fallback, AI objective scoring, combat-risk, and HP conservation tests remain green.

## 9. Non-goals / protected contracts

Do not implement the seven-turn castle-loss/recovery rule. Do not change capture semantics, battle outcomes, combat formulas, encounter ordering, pathfinding, blockers, terrain, roads, bridges, shoreline, movement costs, collisions, construction priorities, faction recruitment rules, player recruitment, or `SAVE_VERSION = 4`. No save schema changes.

## 10. Delivery slices

- **A — Threat assessment:** pure deterministic evaluation and scenario tests; expose assessment without changing behavior.
- **B — Autonomous garrison recruitment:** town-level recruitment, bounded resource budget, no double-buy with hero recruitment.
- **C — Hero defense assignment:** defensive objectives and turn-local coordination.
- **D — Re-evaluation/fallback:** stop conditions, no-objective fallback, multi-town/multi-hero regression tests.

Each slice is isolated and CI-verified. No Production release without a separate release decision.

## 11. Owner review points

The owner approved the direction: evaluate every owned town, recruit autonomously into threatened town garrisons without a stationed hero, and coordinate garrisons with heroes.

Three tuning points remain for review during implementation:
1. Exact normal reserve and Critical emergency-override ratios.
2. Whether the initial one-successful-recruitment-action-per-town-per-turn bound should later be expanded.
3. What measurable improvement makes a recruit materially useful.

Engineering default: one successful recruit action per town per turn; High threat preserves normal reserve; Critical threat may use a bounded override; reassess immediately after the purchase.
