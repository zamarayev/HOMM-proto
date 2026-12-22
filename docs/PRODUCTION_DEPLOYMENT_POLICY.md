# Release and deployment policy

## Branch roles

- `develop` — Development/integration. Work lands here first; CI runs on pushes and pull requests. It is not a deployment source.
- `preprod` — Pre-production release candidate. CI runs on pushes and pull requests. A Vercel Preview deployment is created only by an explicit manual workflow run.
- `main` — Production. The only branch enabled for automatic Vercel Production deployment. A merge into `main` is not, by itself, permission for any separate manual deployment action.

## Never promote the whole development branch by default

Do not merge all of `develop` into `preprod` or `main` merely because CI is green. `develop` may contain unfinished, experimental, or not-yet-selected work.

The release pipeline preserves the allow-list model:

1. Start a dedicated `release/*` branch from the current `main`.
2. Maintain `docs/PRODUCTION_RELEASE_MANIFEST.md` as the exact allow-list and exclusion register.
3. Cherry-pick or copy only selected, reviewed changes from `develop` into that release branch. Do not merge the entire `develop` branch.
4. Open a PR from `release/*` into `preprod`. Inspect the complete diff and dependency closure; any unapproved or unrelated changes block promotion.
5. After the PR is merged, run the `Deploy Preprod (manual)` workflow only when browser verification is needed. It creates a Vercel Preview deployment, not Production.
6. Verify the candidate on the Preprod URL and record the result in the release manifest.
7. Open a PR from `preprod` into `main`. Review the exact diff and CI results. Merge only after explicit owner approval.
8. Production deployment is permitted only after a separate explicit owner approval. The Git integration remains configured to deploy only `main`.
9. After release, synchronize `main` back into `develop` and `preprod` through reviewed PRs so the long-lived branches do not drift.

## Vercel deployment controls

- `vercel.json` must keep Git deployments disabled for all branches except `main`.
- Do not enable automatic Preview deployments for feature branches, PRs, `develop`, or `preprod`.
- The manual Preprod workflow must be dispatched from the `preprod` branch and use the GitHub `preprod` environment.
- Required GitHub configuration for that workflow:
  - Secret: `VERCEL_TOKEN`.
  - Variables: `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, and an exact `VERCEL_CLI_VERSION` (for example, `x.y.z`, not `latest`).
- If these values are not configured, the manual workflow must fail before attempting a deployment. Never paste tokens into repository files or workflow inputs.
- The workflow deploys with Preview environment variables and does not use `--prod`, promote a deployment, or change Production domains.

## Exclusion discipline

A feature remains excluded even if it is implemented, tested, documented, or merged into `develop`. If an included change depends on excluded code, either remove that dependency safely or stop and request a separate scope decision. Never silently expand the release scope.

## Current release scope

See [PRODUCTION_RELEASE_MANIFEST.md](./PRODUCTION_RELEASE_MANIFEST.md) for the exact AI package allow-list and exclusions. The town/castle recovery lifecycle and seven-day defeat timer remain excluded from the AI Production candidate unless separately approved and added to a release manifest.
