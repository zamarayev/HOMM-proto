# Branching and Release Strategy

## Permanent branches
Exactly three long-lived branches are intended:

| Branch | Purpose | Deployment |
| --- | --- | --- |
| `main` | Production-ready source of truth | Vercel Production tracks `main` |
| `develop` | Main integration branch for accepted development | No Production deployment |
| `sandbox` | Optional isolated experiments/prototypes | No Production deployment |

There is no separate `prod` branch: `main` is Production.

## Short-lived branches
- Create `feature/<short-name>`, `fix/<short-name>`, or `docs/<short-name>` from `develop` for normal work.
- Merge completed work back into `develop` through a reviewed PR.
- Delete the short-lived branch after its work is integrated and no longer needed.
- Use `sandbox` only for experiments that are not ready to enter normal development. Promote accepted work to `develop` through a focused PR; do not merge experimental leftovers wholesale.

## Release flow
1. Complete and validate work on `develop`.
2. Run tests, lint, build and relevant regression checks.
3. Obtain owner visual/gameplay acceptance when the change affects the running game.
4. Prepare a release PR from `develop` to `main`.
5. Merge only after explicit owner approval.
6. Verify the Vercel Production deployment from `main`.
7. Mark the package `PUBLISHED` only after the required merge/deployment evidence exists.

## Safety rules
- Never force-push shared branches as routine cleanup.
- Never delete `main`, `develop` or `sandbox`.
- Before deleting any other branch, verify its head commit is already integrated or explicitly classify its work as obsolete/abandoned. Preserve unmerged work.
- Do not create multiple branches for the same task.
- Do not merge or deploy without explicit approval.

## Transition note
This strategy is the target model. Existing remote branches must be audited before cleanup. Create `develop` and `sandbox` from a verified `main` only after confirming no required unmerged work would be stranded. The initial branch inventory is recorded in the session handoff; branch deletion is a separate, evidence-based operation.
