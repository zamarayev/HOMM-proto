# AI-STRAT-07 â€” Owned-Mine Defense (Slice F)

Status: RETIRED â€” owned-mine defense assignments removed by `fix/ai-stop-defending-owned-mines`. This document is retained as historical design context.  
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
- `scoreStrategicObjective()` already values a¶»§q«^