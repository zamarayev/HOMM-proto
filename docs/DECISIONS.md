# Approved Decision Register

Only confirmed decisions belong here. Proposed work must remain labeled as a proposal until the owner approves it.

## Product and architecture
- **Mixed architecture:** declarative data for ordinary content, configuration and relationships; dedicated code modules for complex unique mechanics.
- **Extensibility:** new factions and content should be addable without rewriting the game core.
- **Hero role:** hero is an army commander, not a regular battlefield unit.
- **World activity:** mostly static neutral guards with limited configured patrols, rare events/migrations and selected respawning lairs.
- **Adventure content:** objects may offer choices, conditions, rewards and consequences, not only passive bonuses.

## Faction contract
- Towns recruit only native creatures of their own faction.
- Heroes and town garrisons may contain creatures of any faction.
- Heroes may leave troops in any friendly garrison; friendly transfers are not faction-restricted.
- Capturing a town does not change the faction identity of creatures already in its garrison.
- Town faction, creature faction and hero faction are separate concepts with separate responsibilities.

## Persistence and platform
- Keep `SAVE_VERSION = 4` and current save format unless a migration is explicitly approved.
- Current product scope is a local offline-first PWA; no backend, cloud sync, authentication or payments.

## Delivery and release
- `main` is the Production branch and Vercel Production source.
- `develop` is the integration branch.
- `sandbox` is reserved for isolated experiments.
- No merge, push-to-production or deployment without explicit owner approval.

## Pending decisions
Record unresolved gameplay or architecture choices here only when they materially affect implementation. Do not infer approval from a draft or a technical suggestion.
