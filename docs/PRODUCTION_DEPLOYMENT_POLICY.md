# Production deployment and release selection policy

## Branch roles

- `main` is Production.
- `develop` is the integration branch and may contain approved, experimental, incomplete, or not-yet-selected work.
- `release/*` branches are assembled from `main` and contain only explicitly allow-listed changes.

## Never deploy by branch accumulation

Do not merge all of `develop` into `main` merely because its CI is green or because its PRs have already been merged into `develop`. A green CI proves that a tested branch passes its checks; it does not mean every feature on that branch belongs in Production.

Do not deploy `develop` directly. Do not assume a merged PR is automatically approved for Production.

## Required release procedure

1. Start from the current `main` commit.
2. Create a dedicated `release/*` branch from `main`.
3. Maintain `docs/PRODUCTION_RELEASE_MANIFEST.md` as the explicit allow-list and exclusion register for the candidate.
4. Copy/cherry-pick only selected, reviewed changes. Avoid pulling in unrelated commits or dependent features that have not been approved.
5. Compare the candidate against `main`; inspect every changed file and dependency.
6. Run full tests, lint, build, and review CI on the candidate.
7. Open a PR from the release branch to `main`; describe included features, excluded features, test results, and risks.
8. Merge to `main` only after explicit owner approval.
9. Deploy Production only after a separate explicit owner approval.

## Exclusion discipline

A feature remains excluded even if it is implemented, tested, documented, or merged into `develop`. If an included change depends on excluded code, either remove that dependency safely or stop and request a separate scope decision. Never silently expand the release scope.

## Current candidate

See [PRODUCTION_RELEASE_MANIFEST.md](./PRODUCTION_RELEASE_MANIFEST.md) for the exact AI package allow-list and exclusions. In particular, the town/castle recovery lifecycle and seven-day defeat timer are excluded from the current AI Production candidate.
