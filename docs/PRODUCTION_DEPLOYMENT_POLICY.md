# Branch, release and deployment policy

## Branch roles

- `develop` — Development. All active implementation, fixes and experiments land here first. CI runs on pushes and pull requests. Vercel Git deployments are disabled.
- `preprod` — Stage. Contains the Production baseline plus only the changes explicitly selected for the next candidate. CI runs on pushes and pull requests. Vercel Preview deployment is manual.
- `main` — Production. The only branch enabled for automatic Vercel Production deployment. Merging an approved PR into `main` triggers the Production deployment automatically.

## Promotion flow

1. Implement and integrate work in `develop`.
2. Select only completed changes for Stage. Never merge all of `develop` into `preprod` merely because CI is green.
3. For a selective promotion, create a short-lived promotion branch from the current `preprod` and cherry-pick/copy only the approved commits from `develop`. Open a PR from that branch into `preprod`. This is a temporary working branch, not a persistent `release/*` branch.
4. Review the complete PR diff and dependency closure. Unapproved or unrelated changes block promotion.
5. After merging into `preprod`, run the manual Stage Preview deployment and test the resulting URL.
6. When the candidate is accepted, open a PR from `preprod` into `main`. Review the exact diff and CI results.
7. Merge into `main` only after explicit owner approval. That merge itself triggers the automatic Vercel Production deployment; there is no separate manual Production deployment step.
8. After Production release, synchronize `main` back into `develop` through a reviewed PR. Keep `preprod` aligned with the Production baseline before selecting the next candidate.

## Vercel deployment controls

- `vercel.json` must keep Git deployments disabled for every branch except `main`.
- Do not enable automatic Preview deployments for feature branches, PRs, `develop`, or `preprod`.
- Stage Preview is initiated only by the manual workflow from the `preprod` ref and uses the GitHub Environment named `preprod`.
- Required GitHub Environment configuration:
  - Secret: `VERCEL_TOKEN`.
  - Variables: `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, and `VERCEL_CLI_VERSION` as an exact `x.y.z` version.
- If any required value is missing, the workflow must fail before attempting deployment. Never put tokens in repository files or workflow inputs.
- The Stage workflow uses Preview environment variables and must never use `--prod`, promote a deployment, or modify Production domains.

## Exclusion discipline

A change remains excluded from Stage/Production until explicitly selected. If an included change depends on excluded code, stop and resolve the dependency rather than silently expanding the scope.

The current AI Production candidate's allow-list and exclusions are recorded in `PRODUCTION_RELEASE_MANIFEST.md`; that document describes candidate content, not a required branch naming convention.
