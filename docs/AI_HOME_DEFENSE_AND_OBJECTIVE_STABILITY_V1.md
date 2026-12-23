# AI Home Defense and Objective Stability v1

## Scope

This Stage-only correction addresses strategic behavior observed after the defensive-excursion change. It does not change combat rules, movement costs, save data, or the seven-day town/castle recovery lifecycle.

## Behavior

- When the AI has more than one living hero, it assigns one home defender to each owned town while heroes are available.
- A hero already stationed in a town is preferred as its home defender. Otherwise, the nearest reachable hero is assigned, with army strength as a deterministic tie-breaker.
- Home defenders are excluded from force-concentration planning and do not leave their assigned town for optional resource collection.
- A lone hero remains mobile; the AI is not immobilized when it has only one hero.
- A weak enemy inside the town approach zone is an early warning. It no longer triggers a resource sortie from the stationed defender.
- Objective and force-concentration commitments are scoped to the map object rather than a transient state wrapper, retaining runtime memory when the game creates a new state object for the next day.
- After the AI captures a mine, it will not immediately recommit to retaking that same mine if an opponent captures it again. The short three-day cooldown is runtime-only and does not prevent the AI from defending other mines or retaking the mine after the cooldown.
- Already-owned mines remain excluded from economic objective selection.
- Surplus resource piles and low-income mines receive lower scores; strategic town expansion outranks routine economic pickups unless the economy has a concrete building-resource deficit.

## Validation targets

- One stationed defender remains in its owned town while another hero can explore.
- The last available hero remains mobile.
- Watch-zone proximity does not send a stationed defender on an economic excursion.
- A mine already owned by the AI is not selected as an objective.
- A mine lost shortly after the AI captures it is not immediately pursued again.
- Objective commitment survives replacement of the outer game-state object while the map identity remains stable.

## Explicit exclusions

- No save schema or persisted AI memory changes.
- No Production (main) changes or deployment.
- No changes to the seven-day town/castle recovery lifecycle.
