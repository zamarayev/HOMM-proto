# AI Threat-Aware Defensive Excursions v1

## Goal

Allow a town's stationed hero to make a small, reversible economic sortie when an enemy is nearby but the town is not under an imminent credible attack.

## Rules

- Town threat proximity is measured by actual path cost, not straight-line distance.
- The approach-zone radius is 600 movement points (approximately five ordinary map steps); this is an informational signal and does not by itself escalate a town to High or Critical.
- High/Critical threats retain the existing defensive lock: a stationed defender does not leave.
- In the approach zone with a Watch-level threat, the stationed hero may collect a nearby resource pile only when the full outbound-and-return route fits inside the hero's current movement budget.
- The route returns to the same town in the same turn. If no safe round trip fits, the hero stays in town.
- These excursions do not target mines, monsters, enemy heroes, or towns; they do not use optional route rewards.
- No save-schema changes. This first version intentionally favors a conservative same-turn round trip over multi-day excursions.

## Validation

Automated regression coverage verifies the route-cost approach signal and that a Watch-level defender collects a nearby resource and returns to its town. Actual gameplay balancing still requires Stage testing.
