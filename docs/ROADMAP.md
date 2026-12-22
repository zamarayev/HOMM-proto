# Current Roadmap

This file contains active priorities, not a full history. Update it when priorities change.

## Current focus — development workflow stabilization
1. Establish the three-branch model: `main` (Production), `develop` (integration), `sandbox` (experiments).
2. Audit existing remote branches and open work before creating/deleting refs.
3. Make this document set the concise source of truth for future sessions.
4. Resume gameplay work only after the branch transition plan is safe and the owner confirms any destructive cleanup.

## Next gameplay work
No new gameplay package is marked as started by this roadmap. Select the next package from the accepted project direction and current code audit; do not assume that an old feature branch is the next task.

## Completion policy
A task is not `PUBLISHED` merely because code exists on a branch. Record implementation, automated checks, owner visual acceptance (when relevant), merge commit and Production deployment separately.
