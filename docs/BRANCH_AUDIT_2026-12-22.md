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


## Detailed review of the six retained branches — 2026-12-22

All six retained refs were compared against `develop` and their changed files were inspected. The comparison is against current integration state, not only the older `main`.

| Branch | Ahead of develop | Files unique to branch tip | Finding / disposition |
| --- | ---: | --- | --- |
| `docs/p0-b2-faction-architecture` | 2 commits | `docs/FACTION_ARCHITECTURE_CONTRACT.md` (287 lines), `docs/CP_PROGRESS.md` | Contract is marked APPROVED v0.4 and matches the already approved faction rules. The canonical `docs/DECISIONS.md` and `docs/PROJECT_CORE.md` capture the short invariants, but the detailed implementation contract is absent from develop. Preserve the approved contract in canonical docs before deleting this branch. |
| `docs/project-development-spec` | 4 commits | `docs/PROJECT_DEVELOPMENT_SPEC.md` (277 lines), faction contract copy (227 changed lines), `docs/CP_PROGRESS.md` | Master spec is explicitly `1.0-draft`, `Proposal for owner review`; it contains useful product direction, roadmap and workflow detail, but overlaps the newer concise `PROJECT_CORE`, `ARCHITECTURE`, `DECISIONS`, `ROADMAP` and `SESSION_HANDOFF`. Preserve it as a dated proposal/archive reference, not as a second competing source of truth. Its embedded faction-contract copy is marked PROPOSED and is superseded by the APPROVED v0.4 contract from the P0-B2 branch. |
| `audit/p0-3-player-ownership` | 1 commit | `docs/CP_PACKAGE_P0_3_PLAYER_OWNERSHIP_AI_AUDIT.md` (103 lines) | Useful audit only; no source changes. It records that the audited base had all demo entities owned by player 0, UI/economy actions hard-wired to player 0, no actual AI turn implementation, immediate town capture, and save compatibility risks. Findings are explicitly tied to old base `9c478e1...`; revalidate against current code before using as implementation instructions. Archive the audit as historical evidence, retain NEEDS_OWNER_DECISION. |
| `audit/p0-baseline-validation` | 1 commit | `.github/workflows/p0-baseline-validation.yml` (39 lines) | Workflow triggers only on push to its own audit branch, so it does not provide ongoing baseline validation for develop/main. It duplicates the normal test/lint/build checks and uses `npm install` rather than the lockfile-oriented `npm ci`. Do not merge as-is. Its useful validation intent is already represented by current CI/quality workflow; verify actual workflow coverage before deleting. |
| `feature/p0-b3-faction-registry` | 6 commits | `src/data/factions.js`, `src/data/creatures.js`, `src/data/factions.js` additions, `tests/factions.test.js`, `docs/FACTION_ARCHITECTURE_CONTRACT.md`, progress log | Implementation is superseded by current develop. Current `src/data/factions.js` and `tests/factions.test.js` are more complete: current validation additionally rejects foreign dwelling priorities and missing native dwelling priorities; tests cover both. Current creature registry already has explicit Castle/Duskhold faction IDs (8/8), and current faction tests pass their registry contract. Keep no code from the old branch. |
| `test/chatgpt-connector-2026-12-20` | 2 commits | `docs/CHATGPT_CONNECTOR_TEST.md` (9 lines) | Temporary connector write-test note explicitly says it is not intended for merge into main. No lasting product or technical value after branch cleanup/verification. Safe to discard after recording that the test completed. |

### P0-B3 implementation comparison

The old `feature/p0-b3-faction-registry` implementation is not a missing feature. Current develop already contains:
- Castle and Duskhold in `FACTIONS`, with RU/UK/EN names and visual keys;
- explicit faction origin on all eight current creatures;
- native recruitment and mixed-army/mixed-garrison declarative rules;
- AI building priorities;
- `validateFactionRegistry()` reference checks;
- focused faction registry tests.

Current develop improves on the old branch by checking AI priority lists against native/foreign dwelling ownership and requiring all native dwellings to appear in the faction's priorities. The old branch's faction tests are a subset of current tests. Do not cherry-pick or merge the old B3 branch.

### Recommended disposition after preservation

1. Copy the APPROVED P0-B2 faction contract to `docs/FACTION_ARCHITECTURE_CONTRACT.md` on develop, then the source branch can be deleted.
2. Preserve the master development spec under `docs/archive/PROJECT_DEVELOPMENT_SPEC_2026-12-22_DRAFT.md` (or an equivalent clearly marked archive path); do not make it a second active source of truth.
3. Archive the P0.3 ownership audit under `docs/archive/`; keep its status as historical audit / NEEDS_OWNER_DECISION and require a fresh audit before implementation.
4. Do not merge the baseline workflow as-is. After checking current workflow coverage, either discard the branch or archive the workflow as historical.
5. Delete the old P0-B3 branch only after preserving the approved contract; implementation is superseded by develop.
6. Delete the connector-test branch; its purpose is complete and its note is temporary.

No files were copied from these branches and no branches from this six-branch set were deleted during this review. The recommendations above are not deletion execution.


## Preservation completed — 2026-12-22

The three selected documents have now been preserved on `develop`:

- `docs/FACTION_ARCHITECTURE_CONTRACT.md` — copied verbatim from `docs/p0-b2-faction-architecture`; APPROVED v0.4.
- `docs/archive/PROJECT_DEVELOPMENT_SPEC_2026-12-22_DRAFT.md` — full draft preserved with an archive header; it is not an active source of truth.
- `docs/archive/CP_PACKAGE_P0_3_PLAYER_OWNERSHIP_AI_AUDIT_2026-12-22.md` — full historical audit preserved with an explicit warning that its findings describe base `9c478e1...` and require re-audit before implementation.

The three source branches have not been deleted. The baseline-validation workflow was not copied; it should be discarded only after the current CI workflow coverage is checked. The temporary connector-test note was not archived.


## CI coverage verification — 2026-12-22

The current `.github/workflows/` directory on `develop` contains:

- `quality-checks.yml`
- `p0-1-validation.yml`
- `p0-2-validation.yml`
- `p0-3-validation.yml`

### Trigger coverage

- `quality-checks.yml` runs for pull requests targeting `main` or `release/2026-12-21-mainline`; push triggers cover `main`, that release branch, and `feature/**` / `fix/**`. It does **not** trigger on pushes to `develop`, nor on pull requests targeting `develop`.
- The P0.1 / P0.2 / P0.3 workflows run on pushes to their named historical feature branches and on pull requests targeting `main`. They do not provide push validation for `develop`.
- GitHub Actions currently reports zero workflow runs for branch `develop`.
- The latest inspected Quality Checks run (on `feature/p0-b4-town-faction-rules`) completed successfully, but that is not evidence that the current `develop` head was validated.

### CI conclusion

The retained `audit/p0-baseline-validation` workflow is correctly rejected as-is: its trigger is branch-specific and its checks duplicate the existing test/lint/build suite. However, the current CI has a real integration-branch coverage gap: `develop` is not validated automatically on push or pull request. This gap should be fixed in a separate, explicitly scoped CI change by adding `develop` to the appropriate Quality Checks triggers (and deciding whether feature PRs should target `develop` rather than `main`). Do not copy the old baseline workflow.

**Branch disposition:** the contents of `audit/p0-baseline-validation` are not needed; the branch can be deleted after owner approval. Its discovery did reveal the independent `develop` trigger gap, which is recorded above. No workflow files were changed in this audit.


## Final branch inventory and CI correction — 2026-12-22

The six retained branches listed in the historical sections above were subsequently deleted with the owner's explicit approval. A fresh GitHub API inventory confirmed that only the three permanent branches remain: `main`, `develop`, and `sandbox`. The older statements that those six branches remain are historical and superseded by this final inventory.

### Develop CI correction

- Created `fix/develop-ci-coverage` from the verified current `develop` head.
- Updated `.github/workflows/quality-checks.yml` so the standard test/lint/build workflow runs on pushes to `develop` and on pull requests targeting `develop`.
- Preserved coverage for pushes to `main`, `feature/**`, and `fix/**`, and pull requests targeting `main`.
- Removed the obsolete `release/2026-12-21-mainline` trigger from this workflow; the release branch is not part of the three-branch policy.
- No gameplay source, tests, save data, map/movement/combat behavior, Vercel configuration, merge, or Production deployment was changed.
- Validation of the PR head is required before merging. Merge and deployment remain owner-controlled.
