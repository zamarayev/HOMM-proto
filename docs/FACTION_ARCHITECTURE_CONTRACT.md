# Faction Architecture Contract — P0-B2

**Version:** 0.4  
**Status:** APPROVED — design contract  
**Baseline:** main at 4493d6cc167c2c8d08ff25e7181241fe47fc707a  
**Scope:** faction data architecture and safe migration path; no gameplay implementation in this document.

## 1. Goals and invariants

The faction system must support Castle, Duskhold and future factions without adding faction-specific branches to shared gameplay systems.

Global invariants:

1. A town recruits only creatures native to that town's faction.
2. A hero's army may contain creatures from any faction.
3. A town garrison may contain creatures from any faction.
4. Transfers between friendly heroes and town garrisons do not filter by creature faction.
5. Capturing a town does not change the origin of creatures already in its garrison.
6. Creature origin is independent of current army, garrison, town owner and town faction.
7. Heroes are faction-exclusive; hero faction is defined by the hero definition, not inferred from the current town.
8. Existing creature, building and hero IDs, town faction values and save data remain compatible. SAVE_VERSION = 4 is unchanged.

The selected architecture is mixed: data describes ordinary content and parameters; code modules implement complex or unique mechanics.

## 2. Source-of-truth rules

| Concern | Canonical source |
| --- | --- |
| Faction identity, visuals and AI preferences | FACTIONS |
| Creature origin, combat stats, cost, growth and upgrade links | CREATURES |
| Building ownership, cost, requirements and dwelling mapping | BUILDINGS |
| Hero identity, faction and base attributes | HEROES (when hero registry work begins) |
| Specializations | SPECIALIZATIONS |
| Reusable abilities | ABILITIES |
| Runtime town faction | Existing town.faction field |
| Runtime army composition | Existing hero army and town garrison stacks |

Do not duplicate a creature roster or building-availability list in FactionDef. A creature's faction is read from its creature definition; a dwelling's creature is read from its building definition. A hero's faction is read from its hero definition.

FactionDef.ai.buildingPriority is an AI preference, not a declaration that a building exists or is legal. Every referenced ID must resolve through BUILDINGS.

## 3. Compatibility with current code

The current code already uses these property names:

- Town: town.faction (defaulted to castle by createTown).
- Creature: CREATURES[id].faction (currently optional).
- Building: BUILDINGS[id].faction (optional), requires and creatureId.
- Creature combat fields: attack, defense, minDmg, maxDmg, hp, speed, size, ranged, growth and cost.
- Hero base attributes: attack, defense, power and knowledge.

The contract retains these established names. Do not rename faction to factionId, rename creature stats, or nest the existing hero attributes merely for stylistic consistency.

Before the registry becomes the source of truth, every existing creature must have an explicit faction. The four existing Castle creatures currently omit faction; P0-B3 must mark them explicitly as castle. Duskhold creatures already carry faction: 'duskhold'. Missing or unknown faction IDs must not silently become Castle or Duskhold.

## 4. FactionDef

Target shape:

```js
{
  id: 'duskhold',

  identity: {
    name: {
      ru: 'Сумрачная крепость',
      uk: 'Присмеркова фортеця',
      en: 'Duskhold'
    }
  },

  visuals: {
    town: 'town.duskhold',
    panorama: 'panorama.duskhold',
    interfaceTheme: 'duskhold',
    flagColor: '#...'
  },

  ai: {
    buildingPriority: [
      'town_hall',
      'city_hall',
      'capitol',
      'fort',
      'citadel',
      'dwelling_duskguard',
      'dwelling_shadebow',
      'dwelling_wraith',
      'dwelling_nightstalker'
    ]
  },

  rules: {
    recruitment: 'native_roster_only',
    mixedArmies: true,
    mixedGarrisons: true
  },

  handlers: []
}
```

Field contract:

- id: stable, unique machine ID; localized names are never logic keys.
- identity.name: localized display names; RU, UK and EN remain supported.
- visuals: asset/theme keys only. Missing assets may use a neutral visual placeholder, but must not alter faction identity or gameplay rules.
- ai.buildingPriority: ordered AI preference list; it does not bypass shared build validation.
- rules.recruitment: native_roster_only for all current factions.
- rules.mixedArmies and rules.mixedGarrisons: true for all current factions, expressing the approved global rules.
- handlers: optional stable handler IDs for genuinely unique mechanics. Data must never contain executable JavaScript functions.

No roster.creatures, buildings.available or heroes.available arrays are maintained in FactionDef; those relationships are derived from the respective registries.

## 5. CreatureDef

Keep the current flat runtime data shape and extend it only with optional fields:

```js
{
  id: 'duskguard',
  name: 'Сумрачный страж',
  faction: 'duskhold',

  attack: 5,
  defense: 7,
  minDmg: 2,
  maxDmg: 4,
  hp: 14,
  speed: 4,
  size: 1,
  ranged: false,

  growth: 12,
  cost: { gold: 90, ore: 1 },

  abilities: [],

  upgrades: {
    from: null,
    to: ['shadow_guard', 'twilight_blade']
  }
}
```

Rules:

- faction is the creature's immutable origin. Moving, recruiting, transferring, fighting or capturing a town never changes it.
- In the completed registry, every creature has an explicit valid faction ID.
- growth remains the weekly growth value used by the existing town economy.
- upgrades.to supports multiple branches. upgrades.from identifies the source creature for an upgraded form.
- Upgrade references must resolve, be reciprocal and contain no cycles. Upgrades stay within the same faction by default; any future cross-faction upgrade requires an explicit, separately approved rule.
- Ability references use stable IDs from ABILITIES; no inline executable functions.

## 6. BuildingDef

Retain current field names and add only fields needed for safe evolution:

```js
{
  id: 'dwelling_duskguard',
  name: 'Казармы сумрачных стражей',
  desc: 'Обучают тяжёлых стражей Сумрачной крепости.',
  faction: 'duskhold',

  requires: ['fort'],
  cost: { gold: 500, ore: 5 },

  creatureId: 'duskguard',
  initialStock: 12
}
```

- faction is optional for genuinely common non-dwelling buildings. If present, it must reference a known faction.
- A dwelling's effective faction is determined by its referenced creature's faction. If both building and creature specify a faction, they must match.
- requires contains building IDs and remains the source of truth for construction dependencies.
- creatureId maps a dwelling to exactly one creature.
- initialStock is optional. When absent, preserve current behavior: constructing a dwelling adds the creature's current growth value to town.dwellings[creatureId]. When present, use the explicit non-negative integer.
- The existing BUILDING_ORDER is currently a UI ordering list, not a legality rule. During migration, preserve its visible order. If faction-specific ordering is needed, add a presentation-only order field or ordered presentation list; do not use UI order to decide whether a building is legal.
- goldIncome and other existing building fields remain supported.

## 7. HeroDef and related registries

The future HEROES registry will use stable hero IDs and an explicit faction. Current runtime hero attributes remain flat and retain their existing names:

```js
{
  id: 'hero_duskhold_example',
  faction: 'duskhold',
  name: { ru: '...', uk: '...', en: '...' },

  attack: 1,
  defense: 1,
  power: 1,
  knowledge: 1,

  specializationId: null,
  startingArmy: []
}
```

SPECIALIZATIONS and ABILITIES are separate registries. This contract does not require implementing hero progression, spellbooks, inventory, mana or the complete ability engine in P0-B3.

## 8. Runtime rules

### Construction

1. Resolve the building ID; reject unknown IDs.
2. Resolve its effective faction (the building's own faction, or its dwelling creature's faction).
3. Reject a faction-specific building/dwelling in a town of another faction.
4. Validate existing requirements, one-build-per-day limit and resource cost.
5. On dwelling construction, add initial stock using the compatibility rule in section 6.

### Recruitment

1. Resolve the creature ID; reject unknown IDs.
2. Require the creature's explicit faction to equal town.faction.
3. Require an existing dwelling/stock, sufficient resources and a valid garrison slot.
4. Recruit into the town garrison, preserving the current seven-slot behavior.

The native-faction restriction applies only to recruitment in a town. It must not be reused by army composition, garrison composition, transfer, battle setup or town capture.

### Weekly growth

Preserve the existing calculation exactly:

floor(creature.growth * (town has citadel ? 1.5 : 1))

Apply it to each existing town.dwellings[creatureId] stock. If a saved dwelling references an unknown creature ID, skip it safely and record a validation diagnostic; do not crash, delete the stock or substitute another creature.

### AI

The AI reads FACTIONS[town.faction].ai.buildingPriority, then runs every candidate through the same shared construction validation as the player. A missing faction definition or invalid priority ID must not cause an implicit faction fallback or a crash. The AI skips invalid candidates and records a diagnostic.

### Town UI

The town screen must use the same faction/building/recruitment rules as the core. It must not independently reimplement a Duskhold-only filter. Display ordering remains presentation-only.

### Mixed armies, garrisons and capture

- No faction filter when moving stacks between friendly heroes or between a hero and a friendly town garrison.
- No faction filter when validating a battle army.
- A captured town retains the origin of all surviving garrison creatures.
- The new town owner/faction does not rewrite creature definitions or stack IDs.

## 9. Validation requirements

Validate at registry load/test time:

- unique and syntactically valid IDs;
- every faction reference resolves;
- every creature has an explicit faction;
- every AI building-priority reference resolves;
- every building requirement resolves and the dependency graph has no cycles;
- every dwelling's creature reference resolves;
- building faction and dwelling creature faction do not conflict;
- costs and stats are finite, non-negative numbers where appropriate;
- growth and initial stock are non-negative integers;
- upgrade references resolve, are reciprocal, comply with faction policy and have no cycles;
- specialization and ability references resolve;
- handler IDs are registered in code.

Unknown IDs are errors/diagnostics, never implicit aliases or random fallbacks.

## 10. Save and migration policy

- Keep SAVE_VERSION = 4 and the existing JSON save shape unchanged throughout P0-B3–P0-B8.
- Do not persist duplicate faction roster/building definitions in saves; saves retain runtime state such as town.faction, built buildings, dwelling stock and army stacks.
- New static registry metadata must be reconstructible from the application bundle.
- Any future save-format change requires a separate decision and sequential migration plan; it is not part of this work.

## 11. Implementation sequence

| Package | Scope | Exit criteria |
| --- | --- | --- |
| P0-B3 | Add FACTIONS registry with Castle and Duskhold; make existing creature faction assignments explicit; add registry validation/tests. | Both current factions resolve; IDs and existing gameplay data remain stable; no save changes. |
| P0-B4 | Replace faction-specific build/recruit checks with shared registry-driven rules. | Native recruitment and building restrictions work for both factions; common buildings remain common. |
| P0-B5 | Replace Duskhold-specific AI build plan with FactionDef.ai.buildingPriority. | AI uses shared validation and safely skips invalid candidates. |
| P0-B6 | Align town UI lists/filters with core rules and preserve presentation order. | UI and core expose the same legal actions. |
| P0-B7 | Add regression tests for mixed armies/garrisons, transfers, battles and town capture. | All approved cross-faction composition rules are verified. |
| P0-B8 | Add a test-only third faction and exercise registry-driven behavior. | No new faction-specific branches are needed in shared systems. |

Each package is isolated and tested. Do not merge, publish or deploy without the user's separate approval. Avoid Vercel Preview deployments.

## 12. Explicit non-goals

P0-B does not implement a full hero progression system, magic system, artifact inventory, creature upgrade UI, broad content expansion, new map systems, backend/cloud/auth/payments, or a save-version migration. It does not rewrite the application architecture or modify protected map, road, bridge, pathfinding, movement-cost, combat or rendering mechanics outside the specific approved faction integration.
