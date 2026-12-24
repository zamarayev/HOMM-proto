# AI Strategic Scoring and Kingdom Planning Architecture

## Status

Design baseline for the next development phase on `ai/task-manager-foundation`.
This document does not itself change runtime behavior. Implementation must be incremental
and preserve the current task lifecycle, combat-risk policy, resource valuation, and
strategic commitment behavior.

## Core principle

The AI is one kingdom-wide strategic system with parallel execution domains:

- **Hero operations** execute map objectives: exploration, resource collection, mine/town
  capture, combat, regrouping, reinforcement, and defense assignments.
- **Kingdom development** executes town actions independently of hero movement: building,
  upgrading, recruitment, garrison reinforcement, and army distribution.
- **Global strategic planning** defines the kingdom's current goals and relative urgency.
- **Shared resource and priority management** coordinates both execution domains against
  one resource stock, projected income, and a common strategic budget.

The kingdom-development domain is operationally independent from hero travel, but it is
not strategically independent. Its decisions must support current kingdom goals.

## Strategic scoring categories

Keep category values separate before combining them:

| Category | Includes |
| --- | --- |
| Economy | Resource pickups, mines, recurring resource income |
| Expansion | Town/castle capture and recapture, territorial control |
| Combat | Neutral blockers, enemy heroes, enemy army reduction |
| Exploration | Map discovery and access to future opportunities |
| Development | Buildings, upgrades, prerequisites, unlock chains, future production |
| Recruitment | Creature purchases and army growth |
| Defense | Town threats, garrisons, fortifications, reinforcement |

A candidate receives one primary category for role weighting. Secondary strategic effects
(such as a town also producing creatures) are evaluated as supporting benefits, not as
repeated full rewards.

## Hero roles and category multipliers

Roles are responsibilities, not exclusive commands:

- `main_attacker`: favors Expansion and Combat.
- `explorer`: favors Economy and Exploration.
- `defender`: favors Defense and Recruitment.
- `support`: favors reinforcement and coordinated operations.
- `reinforcement`: favors Recruitment and Defense.

Initial role multiplier target: **1.2** for a role-aligned category, otherwise **1.0**.
When a hero has multiple roles, use the maximum applicable multiplier for a category;
do not multiply role multipliers together. This prevents accidental runaway scaling.

For a sole hero, compatible responsibilities may coexist (attacker, explorer, defender).
For multiple heroes, role assignment is derived from force concentration, actual defense
eligibility, and available operational responsibilities. Roles never prohibit off-role
actions; they only break ties and shift priorities when opportunities are otherwise
comparable.

Role multipliers apply to the category's positive value, not to travel cost, expected
losses, failure penalties, or commitment-switching costs.

## Need and urgency multipliers

Need is distinct from role preference.

- Baseline need multiplier: **1.0**.
- Fully actionable shortage for a concrete strategic expenditure may raise it toward
  **2.0**.
- The multiplier falls as projected stock closes the deficit.
- Projected stock includes current stock, owned-mine production up to arrival/decision time,
  and already committed or planned expenditures.
- Only the useful quantity of a pickup receives the scarcity premium; surplus quantity
  remains at its ordinary value.

For a resource pickup, the intended combination is:

`base resource value × role multiplier × need multiplier`

Thus a base value of 100 with role 1.2 and fully relevant need 2.0 has a pre-risk value
of 240. Existing partial-useful-quantity behavior must remain: a large pickup that only
partly closes a shortage must not receive the full premium on all units.

Avoid applying the same need multiplier twice. If a category scorer already returns a
scarcity-adjusted value, the final utility layer must know that and only apply the role
multiplier.

## Kingdom development and strategic support

Building and recruitment are parallel kingdom actions, not hero tasks. They can proceed
while every hero is away on an expedition.

They are nevertheless guided by the Global Strategic Planner. A strategic goal can create
supporting development intentions, for example:

- **Defend a threatened town:** prioritize relevant defensive construction, recruit units,
  reinforce the garrison, and assign a hero only when the threat is credible.
- **Recapture a lost town:** prioritize useful creature dwellings and prerequisite unlocks,
  recruit an expedition force, preserve a safe home defense, and prepare the recapture.
- **Expand aggressively:** maintain enough military production and recruitment to support
  offensive operations without starving essential economy.
- **Develop economically:** prioritize income and resource infrastructure while maintaining
  a minimum credible defense.

A supporting action is not mandatory merely because a goal exists. It must be legal,
affordable, useful, and competitive with other kingdom needs.

## Shared budget and opportunity cost

All towns and heroes spend from the same player resource pool. The resource manager must
coordinate:

- next useful construction and upgrade costs;
- recruitment costs and available dwelling stock;
- defensive reserves justified by current threat;
- already committed spending;
- projected resource production and pickup opportunities.

Do not reserve resources for every hypothetical plan. Re-evaluate reservations as goals,
threats, building availability, and recruitment opportunities change. Preserve existing
legality/affordability checks in town actions as the final authority.

## Final utility

The conceptual comparison is:

`positive category value × role multiplier × need multiplier × success probability`
`− expected army/hero losses − travel/time cost − opportunity cost − switching cost`

Not every action uses every factor. Kingdom actions generally have no hero travel cost;
hero actions do. Expected rewards, recurring income, construction value, recruitment value,
and future combat benefits must not be double-counted.

Strategic commitment remains a bounded switching cost, not a prohibition on changing plans.
Immediate, confirmed force-majeure threats can override it; speculative threats cannot.

## Tactical interruption arbitration

The tactical evaluator may interrupt execution, but it must not silently replace the
strategic planner or erase a still-valid task.

- A confirmed High/Critical town-defense opportunity is compared against the active
  task's progress-sensitive switching cost. Watch-level threats do not interrupt.
- Initial switching cost is 15 utility points plus 20 points scaled by progress toward
  the committed objective. Defense benefit is weighted by urgency (High ×1.5,
  Critical ×3). Pause only when adjusted defensive benefit exceeds that cost.
- A route that becomes unreachable or a committed combat target that falls below the
  allowed risk threshold pauses the task instead of cancelling it. The hero may pursue
  another reachable objective; the paused task and its reservation remain available
  for resumption.
- When a paused task resumes, its target identity takes precedence over a stale
  objective-commitment record left by the temporary task.
- Completed or genuinely unavailable targets are reconciled as terminal tasks. A
  speculative threat or ordinary change in opportunity value is not force majeure.

### Town loss recoverability before interrupting an expedition

A High/Critical label is a threat signal, not an automatic recall order. Before
interrupting a hero already stationed in a town, the evaluator estimates:

1. The current strategic target route and action time.
2. The complete route from the hero through that target and back to its home town.
3. The earliest credible enemy arrival.
4. Whether the hero can return before the attack.
5. If the enemy arrives first, whether the hero can defeat the enemy force(s) that
   could occupy the town before the hero returns.
6. Whether the permanent town garrison can hold without the hero.

The recovery simulation does not assume the original garrison survives a town capture.
A return-before-attack, a viable interception of the incoming attacker, a viable retake,
or an independently adequate garrison allows the expedition to continue. Intercepting
one attacker is sufficient only when no other imminent attacker remains, or the garrison
can stop all remaining imminent attackers. The required retake probability is value-aware: 55% for a low-value
detour, 45% for a normal objective, and 30% for a very high-value objective; a task that
is at least 75% complete can reduce the threshold by another 5 points (never below 30%).
Otherwise, the town remains the hero's immediate priority and the strategic task is
preserved for later resumption.
The estimate is deterministic and read-only; it does not change ownership, move units,
or cancel a task.

The current retake estimate models all enemy heroes that can reach the town before the
projected return, and discounts the hero's force by expected casualties from the planned
objective combat. An enemy hero selected as the objective is not counted a second time
as a future town occupier. This is a tactical feasibility gate, not a full multi-day
campaign simulation: future enemy recruitment, changes in enemy movement/position, and
changing alliances remain follow-up refinements.

## Implementation sequence

1. [x] Add category definitions and role-to-category weighting as a pure, deterministic layer.
2. [x] Connect role weighting to hero objective scoring without changing risk or travel penalties.
3. [x] Add a kingdom-development evaluator that scores construction and recruitment against
   active expedition, recovery, and town-threat goals.
4. [x] Rank construction opportunities across owned towns, rechecking shared affordability
   immediately before each build; preserve the one-build-per-town-per-day rule.
5. [x] Weight ordinary recruitment toward the active kingdom goal and retain a modest resource
   reserve; keep threat-specific garrison recruitment tied to simulated defensive gain.
6. [x] Replace the build-before-recruit ordering with a shared action allocator that compares
   construction, hero recruitment, and ordinary garrison recruitment across the kingdom.
7. [x] Add progress-sensitive tactical interruption arbitration. Route blockage and newly
   unviable combat pause a valid task; confirmed defense can override commitment when its
   quantified benefit exceeds the switching cost.
8. [ ] Add broader scenario tests for multiple specialized heroes, multi-town budget competition,
   simultaneous threat and recovery goals, and multi-day development sequences.

## Current implementation notes

- `ai-kingdom-development.js` derives a turn-local kingdom context from lost-town recovery,
  per-town threat assessments, active expeditions, and owned force/town counts.
- Construction keeps faction priority as its baseline, but critical/high threats can elevate
  fortifications and creature dwellings; recovery elevates military production across the
  remaining owned towns, not only the lost town tile.
- Kingdom development executes before hero movement and does not require a hero to be home.
- The shared allocator recalculates legal, affordable actions after every purchase and compares
  construction against hero/garrison recruitment using weighted real costs and strategic utility.
  Building utility includes incremental daily income, dwelling production capacity, and urgency
  adjustments for recovery or confirmed threats. Any High/Critical kingdom threat suppresses
  routine income upgrades across all towns until immediate defense needs are addressed; future
  unit strength is not counted a second time.
- Ordinary recruitment retains a 20% resource buffer. Creature composition starts with only two
  combat categories derived from the existing `ranged` capability flag: ranged attackers (including
  bows, thrown weapons and slings) and melee attackers. The target is 1:1 by combat strength, not
  creature count; composition is a bounded preference and cannot override affordability or unit value.
- Under a confirmed Critical town threat, defensive recruitment releases all resource reserves and
  repeatedly recruits affordable troops while legal dwelling stock and army capacity remain. The
  combat simulator remains the primary value signal; when it reports no marginal defensive gain,
  a strength-per-cost fallback still permits defensive reinforcement rather than idling resources.
- `ai-task-arbitration.js` compares confirmed defense benefit against task progress and switching
  cost. Route blockage and changed combat viability pause a still-valid task; target completion
  and genuine unavailability remain terminal reconciliation outcomes.
- The allocator is turn-local. Multi-day resource forecasting, recurring-income lookahead, and
  longer development sequences remain separate follow-up work.

## Non-regression requirements

- Do not make heroes passive or force them to return to town for ordinary recruitment.
- Do not let speculative threats cancel a committed expedition.
- Do not make role specialization an exclusive action filter.
- Do not let construction wait for hero arrival.
- Do not let construction/recruitment ignore the kingdom's strategic priorities.
- Do not double-count resource scarcity, recurring income, building unlocks, recruitment,
  or future combat rewards.
- Preserve multi-hero compatibility, save/load compatibility, deterministic behavior,
  and the existing seven-day last-castle rule exclusion.


## Guaranteed same-day town resource excursions
- A hero stationed in an owned town may always complete a resource pickup when the outbound and return paths to that exact same town fit within the hero's current movement points.
- This guaranteed same-day round trip overrides even High/Critical defense interruption at the home town. It does not authorize an overnight excursion; two-day excursions continue to require the existing garrison/threat checks.
- The temporary pickup route is an execution overlay: the hero returns to the same town during the turn and retains the pre-existing strategic task/target.
