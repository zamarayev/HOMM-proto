# Remote Branch Audit — 2026-12-22

## Scope and method

Audited all remote branches returned by GitHub branch search (33 total, including `main`, `develop`, and `sandbox`; no further page was returned). Compared each legacy branch against current `main` using GitHub's commit comparison endpoint.

This is a **preservation audit**, not a deletion operation. Commit-graph divergence is not proof that the code is still needed: several historical PRs were squash-merged, so their original commits remain unique even when equivalent work reached `main`. Conversely, a branch that is merely behind `main` has no commits that are absent from `main`.

## Current permanent branches

- `main` — Production.
- `develop` — integration/development.
- `sandbox` — experiments.

All three are present. `develop` and `sandbox` were created from `main` at `f69117960e6b4239853cabe0aceded5d8e1c78d6`.

## Group A — no unique commits; deletion candidates

These 10 branches compare as `ahead_by = 0` and `behind_by > 0` against `main`. Their branch tips are already ancestors of `main`; they contain no commits that are missing from Production.

| Branch | Behind main | Preliminary disposition |
| --- | ---: | --- |
| `assets-import` | 154 | Safe deletion candidate |
| `cp-a1` | 146 | Safe deletion candidate |
| `cp-a2` | 137 | Safe deletion candidate |
| `feature/p0-b3-faction-registry-current` | 24 | Safe deletion candidate |
| `feature/p0-b4-town-faction-rules` | 19 | Safe deletion candidate |
| `feature/p0-b5-ai-faction-priorities` | 8 | Safe deletion candidate |
| `feature/p0-b6-town-ui-faction-rules` | 4 | Safe deletion candidate |
| `feature/package-3-3c7-1-bridge-junctions` | 38 | Safe deletion candidate |
| `fix-assetmap` | 152 | Safe deletion candidate |
| `fix-paths` | 149 | Safe deletion candidate |

No branch in this group has been deleted. Before deletion, confirm none is the user's active Codespaces checkout or referenced by an external workflow.

## Group B — unique commit history; preserve pending content review

These 20 branches have one or more commits not reachable from `main`. Do **not** delete them based on age or branch name.

| Branch | Unique commits | Comparison | Initial assessment |
| --- | ---: | --- | --- |
| `audit/p0-3-player-ownership` | 1 | diverged | Audit document; retain as decision history until archived |
| `audit/p0-baseline-validation` | 1 | diverged | Workflow file; verify whether equivalent workflow exists in main |
| `chore/vercel-deploy-control` | 2 | diverged | `vercel.json` changes; inspect before any disposition |
| `docs/p0-b2-faction-architecture` | 2 | diverged | Historical faction contract/progress docs |
| `docs/project-development-spec` | 4 | diverged | Historical spec/contract/progress docs |
| `docs/project-governance-structure` | 7 | diverged | Source branch for merged PR #25; current docs partly duplicated on main, but branch has a different commit graph |
| `docs/sync-cp-progress-main-2026-12-22` | 1 | diverged | Progress-log-only change; compare content with current docs |
| `feature/p0-3-ai-opponent` | 31 | diverged | Historical AI implementation line; likely superseded in parts, preserve pending source comparison |
| `feature/p0-3b-ai-faction-visible-turns` | 48 | diverged | Historical AI/faction implementation line; preserve |
| `feature/p0-b3-faction-registry` | 6 | diverged | Earlier faction-registry implementation; compare with published B3 |
| `feature/package-3-3c7-2-road-width-turns` | 18 | diverged | Road/bridge renderer work; preserve as visual-history source |
| `feature/package-3-3c7-3-production-road-renderer` | 5 | diverged | Production renderer integration; preserve pending rendered-output history |
| `feature/package-3-4-water-shoreline-polish` | 10 | diverged | PR #17 was closed without a merge timestamp; preserve unmerged shoreline work |
| `fix/p0-1-army-stack-hp` | 5 | diverged | Historical P0.1 branch; likely superseded/merged through integration, verify file equivalence |
| `fix/p0-2-end-day-cycle-guard` | 19 | diverged | Historical P0.2 branch; preserve pending file comparison |
| `fix/p0-3b3-player-hero-and-town-capture` | 52 | diverged | Historical player/AI identity line; preserve |
| `fix/p0-6-5-hero-town-lifecycle` | 63 | diverged | Historical predecessor to P0.6.6; preserve pending equivalence review |
| `fix/p0-6-6-defender-ai-turn` | 6 | diverged | Source branch for merged PR #22; likely removable after verifying current code equivalence |
| `release/2026-12-21-mainline` | 121 | diverged | Major release-integration history with broad source/tests/docs; preserve as historical release evidence |
| `test/chatgpt-connector-2026-12-20` | 2 | diverged | Connector test documentation only; likely removable after confirming no needed notes |

## Important interpretation

- GitHub reports 10 legacy branches with zero commits ahead of `main`; these are the strongest cleanup candidates.
- The other 20 branches are not necessarily 19 unfinished features. Squash merges and later follow-up changes create commit-graph divergence even when the feature is already represented in Production.
- `release/2026-12-21-mainline` contains a documented integration snapshot at HEAD `0f4cc57e34450a09ca75f13ecf1bff3e6d447d7a`, based on an older `main`. Its report records P0.1–P0.4, P0.6 and shoreline work, automated validation, and explicit non-Production status at that time. Keep it until its historical value is safely archived.
- PR history confirms PR #25 is merged; PR #22 is merged; PR #17 was closed without a merge timestamp. Closed PR status alone is not proof that a branch's work was integrated.

## Recommended cleanup sequence

1. Owner approves the exact Group A deletion list.
2. Delete Group A only; no force-push and no changes to permanent branches.
3. For Group B, compare the branch-tip files with current `main` and identify content that is truly absent.
4. Archive any still-useful audit/spec/release documents into `docs/archive/` on `develop`, if needed.
5. Ask for a separate owner decision before deleting any Group B branch.

## Actions taken

- Read-only branch inventory and ahead/behind comparisons.
- No branch deletion, merge, force-push, Vercel setting change, or deployment.


## Group B follow-up — content/PR review

The following branches are now strong cleanup candidates because their changes are represented in current `main`, their relevant PRs were merged, or current `main` contains a strict functional superset. Their unique commit counts are historical graph differences, not missing features.

| Branch | Evidence | Recommendation |
| --- | --- | --- |
| `chore/vercel-deploy-control` | PR #15 merged; `vercel.json` blob is identical to `main` | Delete candidate |
| `docs/project-governance-structure` | PR #25 merged; governance docs are present on `main` | Delete candidate |
| `docs/sync-cp-progress-main-2026-12-22` | PR #23 merged | Delete candidate |
| `fix/p0-6-6-defender-ai-turn` | PR #22 merged | Delete candidate |
| `fix/p0-6-5-hero-town-lifecycle` | PR #21 merged; checked `src/core/hero-selection.js` blob is identical to `main` | Delete candidate |
| `fix/p0-1-army-stack-hp` | P0.1 included in merged release PR #20; checked `src/core/army.js` blob is identical to `main` | Delete candidate |
| `fix/p0-2-end-day-cycle-guard` | P0.2 included in merged release PR #20; current `src/core/adventure.js` has additional exports beyond branch snapshot | Delete candidate |
| `feature/p0-3-ai-opponent` | AI work included in merged release PR #20; current `src/core/ai-player.js` has additional functionality beyond branch snapshot | Delete candidate |
| `feature/p0-3b-ai-faction-visible-turns` | AI/faction work included in merged release PR #20; branch export surface is covered by current `main` | Delete candidate |
| `fix/p0-3b3-player-hero-and-town-capture` | PR #18 merged into release; release PR #20 subsequently merged into `main` | Delete candidate |
| `feature/package-3-3c7-2-road-width-turns` | PR #9 merged; branch renderer exports are a subset of current `main` | Delete candidate after final visual-history check |
| `feature/package-3-3c7-3-production-road-renderer` | PR #10 merged; branch renderer exports are a subset of current `main` | Delete candidate after final visual-history check |
| `feature/package-3-4-water-shoreline-polish` | PR #17 closed without merge, but its implementation was transplanted into release and included in merged PR #20; shoreline test file blob is identical to `main` | Delete candidate |
| `release/2026-12-21-mainline` | PR #20 merged; release integration report is already present in `main` with identical blob | Delete candidate after preserving the release report in the documentation archive if desired |

The following branches should **not** be deleted yet:

| Branch | Reason |
| --- | --- |
| `audit/p0-3-player-ownership` | Contains a useful 103-line audit and owner-decision record not present in current `main`; archive the report before deleting the branch |
| `audit/p0-baseline-validation` | Contains a unique 39-line validation workflow; inspect whether it is still needed or archive it before deleting |
| `docs/p0-b2-faction-architecture` | Contains a 287-line faction contract not currently in `main`; preserve/merge the current contract into canonical docs first |
| `docs/project-development-spec` | Contains a 277-line development specification not currently in `main`; preserve it in canonical docs/archive first |
| `feature/p0-b3-faction-registry` | Contains a unique earlier faction registry implementation and tests; verify against the published B3 registry before deleting |
| `test/chatgpt-connector-2026-12-20` | Contains a small connector-test note not present in `main`; low value, but archive or explicitly discard the note before deletion |

## Cleanup capability limitation

The connected GitHub actions available in this session support branch listing, comparison, creation, and ref updates, but do not expose a branch-delete operation. The generic GitHub fetch action is read-only (GET only). Therefore no remote branch has been deleted in this session, despite owner approval. Do not emulate deletion by force-updating a branch ref. Execute approved deletions through GitHub UI or a GitHub CLI/API session with `contents:write` / repository administration permission, then rerun the branch inventory to verify.

## Expanded cleanup proposal

- Group A: 10 branches — approved by owner for deletion.
- Group B: 14 additional strong deletion candidates above — recommend deleting after archival note preservation where specified.
- Remaining 6 branches: preserve pending content review/archival.
- No branches have been deleted by this audit.
