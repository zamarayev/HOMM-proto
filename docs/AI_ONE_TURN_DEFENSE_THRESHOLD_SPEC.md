# AI-STRAT-09 — One-Turn Defensive Response Threshold

Status: SPECIFICATION FOR OWNER REVIEW
Date: 2026-12-22
Base: `develop` after PR #60

## 1. Goal

Stop ordinary defensive threat handling from repeatedly interrupting AI heroes when an enemy is still two or more full movement turns away. A town threat should redirect strategic behavior only when the enemy can reach the town this turn or next turn.

The observed regression is an AI hero repeatedly advancing toward the player's town, retreating toward its own town or another objective, and then advancing again. This specification narrows the defensive trigger so a distant forecast cannot repeatedly override economic/offensive movement.

## 2. Verified current behavior

Current code in `src/core/ai-town-defense.js`:

- `assessTownThreat()` marks a town Critical when an enemy can arrive this turn (`arrivalTurns === 0`) and projected attacker win rate is at least 50%.
- It marks a town High for an enemy arriving within one turn with win rate at least 30%.
- It also marks a town High when an enemy is two turns away and win rate is at least 70%.
- `chooseTownDefenseFallback()` can select Watch-level threats and currently may redirect a hero when it can arrive no later than the enemy. This allows a two-turn forecast to affect movement even when it is not High/Critical.
- `chooseTownDefenseAssignment()` already restricts actionable threats to enemy arrival within one turn, but the broader threat classification and fallback remain inconsistent.

This means simply changing the High threshold is insufficient; the Watch fallback must also be prevented from pulling heroes for a two-turn threat.

## 3. Required threat bands

Use existing route costs, movement points, blockers, and combat estimates. Do not change pathfinding or movement semantics.

- **Critical:** enemy arrival in 0 turns and estimated attacker win rate >= 50%.
- **High:** enemy arrival in 0–1 turns and estimated attacker win rate >= 30%, except the Critical case above.
- **Watch:** enemy arrival in 2 turns, or a weaker reachable threat not meeting High/Critical thresholds.
- **Safe:** no reachable enemy threat within the existing assessment horizon.

Watch remains useful for diagnostics and future planning, but is informational only in this slice.

## 4. Defensive response policy

1. Town defense assignments may be created only for High or Critical threats.
2. A defensive assignment must be justified by at least one relevant enemy whose `arrivalTurns <= 1`.
3. A hero must be able to arrive no later than the relevant enemy under the existing arrival estimate and must materially improve the projected defense, preserving the current improvement threshold and combat-risk model.
4. `chooseTownDefenseFallback()` must not redirect a hero for Watch-only / two-turn threats. Either remove this fallback from movement selection or restrict it to High/Critical threats with an actionable enemy arrival <= 1. Preserve any legitimate no-objective behavior only if it cannot cause two-turn defensive pullbacks.
5. A hero already stationed in a Critical town retains the existing stay behavior.
6. An actual imminent town loss remains a higher priority than economic/offensive objectives.

No ordinary town-defense reaction should occur solely because an enemy is two turns away, even if its projected battle win rate is high.

## 5. Objective stability boundary

This slice addresses the concrete defensive trigger that can cause the observed oscillation. It does not introduce persistent hero target fields, alter save serialization, or add hidden module-level state.

Target commitment / route opportunism are explicitly deferred to a separate follow-up after this threshold change is tested in gameplay. That follow-up must first establish a safe way to retain intent across turns without changing `SAVE_VERSION = 4` or adding unapproved persistent save fields.

## 6. Non-goals / protected contracts

- No changes to map generation, terrain, roads, bridges, shoreline, pathfinding, blockers, movement costs, collisions, or movement execution.
- No changes to battle resolution, combat formulas, or the 20-run combat-risk simulation.
- No changes to mine defense, force concentration, recruitment, faction priorities, castle recovery, or town capture semantics.
- No new save fields; `SAVE_VERSION = 4` remains unchanged.
- No Production changes.

## 7. Acceptance tests

Add deterministic tests proving:

1. A town with a strong enemy two turns away is Watch, not High.
2. A two-turn threat does not produce a town-defense assignment.
3. A two-turn Watch threat does not trigger the town-defense fallback or pull an otherwise available hero away from an economic objective.
4. A one-turn threat that meets the current combat threshold remains High and can still trigger a material defense assignment.
5. A same-turn decisive threat remains Critical and preserves the current emergency behavior.
6. Unreachable enemies do not create actionable threats.
7. Existing tests for town defense, mine defense, objective selection, force concentration, and AI fallback remain green.
8. No save schema or movement/pathfinding files are changed.

## 8. Delivery

Implement as a narrow code-and-test slice after specification approval. Run the complete test suite, lint, and build. Open a PR against `develop`; do not merge or release to `main` without explicit owner permission.
