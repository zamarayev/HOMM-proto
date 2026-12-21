# Package P0.4 — Independent Town Garrisons

## Status

`NEEDS_REVIEW` — owner-approved rules are implemented on the consolidated release branch. GitHub Actions run `50770665644` on HEAD `c6485c92909620da6418986717c92f1e390a1ba7`: 208/208 tests PASS, lint PASS, build PASS. Browser/mobile acceptance is still pending.

## Approved gameplay rules

1. Every town has its own seven army slots, independent of any hero.
2. Town recruitment adds creatures to the town garrison and does not require a hero to be present.
3. A hero standing in the town can transfer creatures in either direction between the hero army and the garrison.
4. Transfers support partial stack splitting and merging; aggregate HP is preserved using the existing army-stack helpers.
5. Entering an enemy town with at least one living garrison stack starts the existing tactical combat system. The garrison is the defender army.
6. If the enemy garrison is empty, the town changes owner immediately without a battle.
7. If the attacker wins, ownership changes to the attacker and the defeated garrison is cleared.
8. If the defender wins, ownership remains unchanged and surviving garrison stacks are retained.

## Implementation

- `src/data/types.js`: `Town.garrison`, default seven empty slots.
- `src/core/town.js`: recruitment into garrison without a hero; stack transfer/split/merge; migration helper for old saves.
- `src/render/town-view.js`: separate seven-slot garrison and hero army panels, transfer quantity controls.
- `src/core/adventure.js`: distinguishes guarded and unguarded hostile town entry; resolves capture after battle.
- `src/core/combat.js` / `src/render/combat-view.js`: return surviving defender stacks as well as attacker survivors.
- `src/main.js`: town garrison encounter modal, manual/quick tactical battle, retreat and result handling.
- `src/core/ai-player.js`: AI recruitment uses the garrison model and transfers recruited stacks to its hero when stationed in the town.
- `tests/town-garrison.test.js`: garrison initialization, old-save normalization, independent recruitment, HP-safe transfers, guarded/unguarded capture and battle outcomes.
- `tests/cp2.test.js`: existing recruitment expectations updated to the new garrison-first rule.

## Compatibility and boundaries

- `SAVE_VERSION = 4` remains unchanged. Missing garrison arrays are added in memory when loading older saves; existing hero armies and town data are preserved.
- No new siege engine, wall combat, gate mechanics, or castle-specific tactical map has been added. Town defense uses the current tactical combat screen as approved.
- No Production merge or Vercel deployment is part of this package.
- Browser/mobile visual inspection and hands-on gameplay acceptance remain required.

## Validation

- GitHub Actions run `50770665644` — `npm test`: 208/208 PASS, 0 failed.
- `npm run lint`: PASS.
- `npm run build`: PASS.
- This run validates code at HEAD `c6485c92909620da6418986717c92f1e390a1ba7`; later documentation-only commits do not change runtime code.
- Unit tests and CI do not replace visual acceptance.
