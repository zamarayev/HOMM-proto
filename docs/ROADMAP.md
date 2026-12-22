# Current Roadmap

This file contains active priorities, not a full history. Update it when priorities change.

## Current state — 2026-12-22
- The three-branch model is established: `main` (Production), `develop` (integration), and `sandbox` (experiments).
- Quality Checks now run on pushes and pull requests for `develop`; PR #26 is merged and the latest known `develop` run passed.
- The latest published gameplay package is P0.6.6 (PR #22). The latest Production deployment for the current `main` head is `READY`.
- The current branch inventory contains the three permanent branches plus `fix/develop-ci-coverage`, which is retained for review because it has unique commits.
- The bridge / shorewalk visual issue from C5/C5.1 remains unaccepted; no new visual fix is authorized by this roadmap.

## Immediate project work
1. Complete the documentation handoff/status synchronization and review its PR.
2. After documentation is integrated, prepare a read-only P0-B3–B6 implementation/test audit, focusing on the exact mixed-army, garrison, transfer, and capture scenarios.
3. Present a proposed P0-B7 test matrix to the owner. Do not implement it until the owner approves its scope.
4. Treat P0-B8 and adding a third full faction as undecided; do not start them without a separate decision.

## Next gameplay work
No gameplay package is currently approved or marked as started. P0-B7 is a candidate, not an approved task. The bridge / shorewalk issue is known but should not be resumed blindly; first recover the exact visual reproduction and acceptance criteria.

## Completion policy
A task is not `PUBLISHED` merely because code exists on a branch. Record implementation, automated checks, owner visual/gameplay acceptance (when relevant), merge commit and Production deployment separately. Green CI does not prove visual acceptance.
