# HOMM-proto Knowledge Base — Transfer Index

**Snapshot date:** 2026-12-22  
**Repository:** https://github.com/zamarayev/HOMM-proto  
**Current development ref at snapshot:** `develop` = `7e52426ef9573f10fd42ad4686961854b8bdd315`  
**Transfer documentation branch:** `sandbox`  
**Purpose:** bootstrap a separate ChatGPT Project without losing approved product decisions, engineering constraints, workflow rules or project history.

## Read order for a successor project

1. `docs/PROJECT_KNOWLEDGE_TRANSFER.md` — consolidated product, architecture, decisions, workflow, status and handoff.
2. `docs/PROJECT_CORE.md` — stable project invariants.
3. `docs/DECISIONS.md` — approved decisions only.
4. `docs/ARCHITECTURE.md` — code boundaries and engineering contracts.
5. `docs/FACTION_ARCHITECTURE_CONTRACT.md` — detailed P0 faction rules.
6. `docs/BRANCHING_STRATEGY.md` — branch and release policy.
7. `docs/ROADMAP.md` — active priority register; verify it against latest progress and GitHub state because roadmap entries can become stale.
8. `docs/CP_PROGRESS.md` — long-form chronological implementation and validation ledger. This is the detailed history, not a concise current-state summary.
9. `docs/SESSION_HANDOFF.md` — prior session handoff; verify its dated branch inventory before relying on it.
10. `docs/BRANCH_AUDIT_2026-12-22.md` and `docs/archive/*` — dated audit/specification records.

## Source-of-truth hierarchy

When records conflict, use this order:

1. Explicit owner decisions in the active conversation, newer than this snapshot.
2. Actual GitHub repository state: branch heads, merged PRs, commits, workflow runs and code.
3. Current approved contract documents: `PROJECT_CORE.md`, `DECISIONS.md`, `FACTION_ARCHITECTURE_CONTRACT.md`.
4. `CP_PROGRESS.md` for package-level evidence and chronology.
5. `ROADMAP.md` and `SESSION_HANDOFF.md`, which are operational summaries and may lag.
6. Old chat summaries, drafts and archived documents.

Never infer that a task is published merely because a document says it was implemented. Verify merge, checks, owner acceptance and deployment evidence separately.

## Repository state verified for this snapshot

- Permanent branches found: `main`, `develop`, `sandbox`.
- A temporary branch `fix/develop-ci-coverage` was also visible in branch search; its PR #26 has already been squash-merged to `develop`. Do not assume the temporary branch has been deleted.
- `main` is Production; `develop` is integration; `sandbox` is experiments and transfer docs.
- `develop` HEAD: `7e52426ef9573f10fd42ad4686961854b8bdd315`.
- Before this transfer, `sandbox` was exactly 17 commits behind `develop`, with no unique commits. It was fast-forwarded (no force push) to the verified `develop` HEAD before adding these documents.
- PR #26 CI correction is merged to `develop`; post-merge Quality Checks run #284 succeeded on the merge commit. `main` and Production were not changed by PR #26.
- No gameplay code, save schema or Production deployment was changed for this transfer.

## Important caveat

This is a knowledge-transfer package, not a replacement for the repository. The new ChatGPT Project must connect/open the GitHub repository and inspect the current code and docs. Do not upload only this index and assume the full codebase or every historical chat has been transferred.