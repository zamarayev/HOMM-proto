# P0.3D2 — AI strategic objective scoring

## Scope

This package changes only how the AI ranks already-reachable objectives. It does not change pathfinding, movement costs, encounters, combat resolution, resource production, or save data.

## Inputs

- **Resource piles:** actual resource ID and pile amount.
- **Resource demand:** deficit against the next unbuilt structure in each owned town's registered faction AI priority list, using the existing BUILDINGS cost data and the player's current stock.
- **Mines:** actual resource ID and dailyIncome.
- **Towns:** existing townDailyGold() result (500–4000 gold/day).
- **Distance:** existing path total normalized by ROAD_COST.
- **Neutral guards:** no reward is assumed; they remain a fallback objective.
- **Enemy heroes:** retain a small distance penalty; combat risk is deferred to P0.3D3.

## Scoring

Scores are deterministic and compared descending; equal scores use the existing stable lexical ID tie-break.

- Resource pile: base 10, plus up to 20 for demand urgency and up to 10 for useful pile quantity relative to current stock plus building deficit.
- Mine: base 20, plus up to 20 for resource demand urgency and up to 8 from the logarithm of its actual daily income.
- Town: base 30, plus up to 12 from actual daily gold income.
- Neutral guard: base 12 as a low-value fallback objective; no fictitious reward is assumed.
- Enemy hero: base -1 until P0.3D3 supplies a combat-risk model.
- Every objective loses pathCost / ROAD_COST points.

These are AI preference weights only. They do not alter game economy values or movement rules.

## Deferred

Combat risk, multi-hero objective allocation, and town defense remain separate packages.
