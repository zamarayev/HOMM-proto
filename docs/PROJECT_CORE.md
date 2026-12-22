# HOMM-proto — Project Core

## Product
HOMM-proto is an original browser-based, turn-based fantasy strategy inspired by the broad gameplay structure of classic adventure-map strategy games. It selectively preserves proven mechanics while developing its own world, factions, creatures, systems, content and presentation.

The project is an offline-first local PWA. Current scope has no backend, cloud sync, accounts, subscriptions or payments.

## Development principles
- Extend the existing application; do not rewrite it from scratch.
- Prefer small, isolated, reviewable changes.
- Use data-driven definitions for ordinary content, configuration and relationships.
- Use dedicated code modules for complex or unique mechanics. Data references stable handler IDs; it does not embed executable JavaScript functions.
- Preserve existing saves and backward compatibility.
- Do not claim tests, CI, browser checks or visual acceptance unless actually completed.
- Do not merge, publish or deploy without explicit owner approval.

## Protected contracts
- Keep `SAVE_VERSION = 4` and the current save format unless a migration is separately designed and approved.
- Do not change map grid, dimensions, scale, map generation, terrain, roads, bridges, shoreline, pathfinding, movement costs, collision or accepted combat semantics as incidental work.
- No backend/cloud/auth/payment features in the current scope.
- Preserve offline-first behavior.

## Faction model
- Town faction controls town economy, buildings and native recruitment.
- Creature faction identifies creature origin, characteristics and abilities.
- Hero faction identifies hero identity and roster.
- Towns recruit only their own faction's native creatures.
- Heroes and garrisons may contain mixed-faction armies.
- Any hero may leave troops in any friendly garrison; friendly transfers are not faction-restricted.
- Capturing a town does not rewrite the faction origin of creatures already in its garrison.

## World and gameplay direction
- The hero is an army commander, not an ordinary battlefield creature. The hero develops, casts spells, influences troops and uses specialization/artifacts.
- The world includes adventures, choices, conditions, rewards and consequences.
- Most neutral guards remain static. Limited patrols, rare migrations/events and selected respawning lairs provide controlled world activity.
- Magic is intended as a full system for adventure-map and tactical combat use.
- Factions, creatures, upgrades and abilities must remain extensible.

## Source of truth
Use this file for stable project invariants. Use `docs/DECISIONS.md` for approved decisions, `docs/ARCHITECTURE.md` for module boundaries, `docs/ROADMAP.md` for current priorities, `docs/CP_PROGRESS.md` for package evidence/status, and `docs/SESSION_HANDOFF.md` to resume work across chats.
