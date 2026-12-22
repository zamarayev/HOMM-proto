# Remote Branch Audit — 2026-12-22

## Scope and method

Audited remote branches and classified cleanup candidates by commit ancestry, merged PR lineage, and file-level comparisons. The inventory and recommendations below are historical audit evidence; the final cleanup result is recorded at the end.

## Current permanent branches

- `main` — Production.
- `develop` — integration/development.
- `sandbox` — experiments.

## Group A — no unique commits; deletion candidates

These 10 branches compared as `ahead_by = 0` and `behind_by > 0` against `main`; their tips were already ancestors of `main`.

| Branch | Preliminary disposition |
| --- | --- |
| `assets-import` | Safe deletion candidate |
| `cp-a1` | Safe deletion candidate |
| `cp-a2` | Safe deletion candidate |
| `feature/p0-b3-faction-registry-current` | Safe deletion candidate |
| `feature/p0-b4-town-faction-rules` | Safe deletion candidate |
| `feature/p0-b5-ai-faction-priorities` | Safe deletion candidate |
| `feature/p0-b6-town-ui-faction-rules` | Safe deletion candidate |
| `feature/package-3-3c7-1-bridge-junctions` | Safe deletion candidate |
| `fix-assetmap` | Safe deletion candidate |
| `fix-paths` | Safe deletion candidate |

## Group B — unique commit history; preservation review

Unique commit graphs were not treated as proof of unfinished work. PR lineage and file-level comparisons identified 14 additional branches whose work was already represented in current `main` or superseded by it. Six branches were retained for additional archival/content review.

### Additional cleanup candidates

- `chore/vercel-deploy-control` — PR #15 merged; `vercel.json` blob identical to `main`.
- `docs/project-governance-structure` — PR #25 merged; governance docs present on `main`.
- `docs/sync-cp-progress-main-2026-12-22` — PR #23 merged.
- `fix/p0-6-6-defender-ai-turn` — PR #22 merged.
- `fix/p0-6-5-hero-town-lifecycle` — PR #21 merged; checked `src/core/hero-selection.js` blob identical to `main`.
- `fix/p0-1-army-stack-hp` — P0.1 included in merged release PR #20; checked `src/core/army.js` blob identical to `main`.
- `fix/p0-2-end-day-cycle-guard` — P0.2 included in merged release PR #20; current `src/core/adventure.js` has additional exports.
- `feature/p0-3-ai-opponent` — AI work included in merged release PR #20; current `src/core/ai-player.js` has additional functionality.
- `feature/p0-3b-ai-faction-visible-turns` — AI/faction work included in merged release PR #20; branch export surface covered by current `main`.
- `fix/p0-3b3-player-hero-and-town-capture` — PR #18 merged into release; release PR #20 subsequently merged into `main`.
- `feature/package-3-3c7-2-road-width-turns` — PR #9 merged; branch renderer exports are a subset of current `main`.
- `feature/package-3-3c7-3-production-road-renderer` — PR #10 merged; branch renderer exports are a subset of current `main`.
- `feature/package-3-4-water-shoreline-polish` — PR #17 closed without merge, but implementation was transplanted into release and included in merged PR #20; shoreline test blob identical to `main`.
- `release/2026-12-21-mainline` — PR #20 merged; release integration report is present in `main` with identical blob.

### Six branches retained

- `audit/p0-3-player-ownership` — useful audit and owner-decision record not yet archived into canonical docs.
- `audit/p0-baseline-validation` — unique validation workflow; retain pending review.
- `docs/p0-b2-faction-architecture` — faction contract not yet consolidated into canonical docs.
- `docs/project-development-spec` — development specification not yet consolidated into canonical docs.
- `feature/p0-b3-faction-registry` — earlier faction registry implementation/tests; verify against published B3.
- `test/chatgpt-connector-2026-12-20` — small connector-test note; retain pending archive/discard decision.

## Completed cleanup — 2026-12-22

The owner executed the approved remote branch deletions from GitHub Codespaces using the authenticated GitHub CLI. Deletion was performed in three groups: 8 + 8 + 8 branches.

**Final GitHub API inventory confirmed exactly 9 remote branches:**

Permanent:
- `main`
- `develop`
- `sandbox`

Retained for review:
- `audit/p0-3-player-ownership`
- `audit/p0-baseline-validation`
- `docs/p0-b2-faction-architecture`
- `docs/project-development-spec`
- `feature/p0-b3-faction-registry`
- `test/chatgpt-connector-2026-12-20`

**Result:** all 24 approved cleanup candidates were deleted. The three permanent branches and all six retained branches remain. The final inventory was obtained with:

```bash
gh api repos/zamarayev/HOMM-proto/branches --paginate --jq '.[].name'
```

No merge, force-push, or Production deployment was performed as part of this cleanup. The worktree remained on `develop`; remote branch deletion does not itself delete local branch copies.

## Next cleanup work

Review the six retained branches individually. Archive useful audit/specification material into canonical documentation before deciding whether their branches can be deleted. Do not delete them solely because they are old.
