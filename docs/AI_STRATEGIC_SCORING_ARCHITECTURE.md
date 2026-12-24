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
| Combat | Neutral blockers, enemy heroes¶»§q«^