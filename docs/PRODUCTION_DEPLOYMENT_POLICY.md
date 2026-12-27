# Production deployment and release selection policy

## Branch roles

- `main` is Production.
- `develop` is the integration branch and may contain approved, experimental, incomplete, or not-yet-selected work.
- `preprod` is the Stage candidate branch.
- Short-lived `release/*` branches are assembled from the current `main` and contain only explicitly selected changes.

## Never deploy by branch accumulation

Do not merge all of `develop` or all of `preprod` into `main` merely because CI is green or because changes have been tested on Stage. A green CI proves that a tested branch passes its checks; it does not mean every feature belongs in Production.

Do not deploy `develop` directly. Do not assume a merged PR is automatically approved for Production.

## Required release procedure

1. Start from the current `main` commit.
2. Create a dedicated short-lived `release/*` branch from `main`.
3. Maintain `docs/PRODUCTION_RELEASE_MANIFEST.md` as the explicit allow-list and exclusion register for the candidate.
4. Copy/cherry-pick only selected, reviewed changes. Avoid pulling in unrelated commits or dependent features that have not been approved.
5. Compare the candidate against `main`; inspect every changed file and dependency.
6. Run full tests, lint, build, and review CI on the candidate.
7. Open a PR from the release branch to `main`; describe included features, excluded features, test results, and risks.
8. Merge to `main` only after explicit owner approval.
9. Production deployment requires separate explicit owner approval. If the repository's Vercel integration deploys automatically on merge, treat merge approval as release authorization and do not perform any separate promotion/alias action without approval.

## Exclusion discipline

A feature remains excluded even if it is implemented, tested, documented, or merged into `develop` or `preprod`. If an included change depends on excluded code, stop and resolve the dependency rather than silently expanding the scope.

## Current release candidate

See [PRODUCTION_RELEASE_MANIFEST.md](./PRODUCTION_RELEASE_MANIFEST.md) for the exact Stage-to-Production allow-list and exclusions.

The AI-only forced last-town breakthrough is already shipped in Production. It must not be confused with the separate global seven-day defeat/recovery lifecycle for both human and AI players, which remains excluded unless separately approved.
