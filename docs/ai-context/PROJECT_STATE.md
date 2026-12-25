# HOMM-proto — Current Project State

> Snapshot prepared on **2026-12-25** from live GitHub and Vercel inspection. This is a dated snapshot, not a live API. Re-verify before acting.
>
> Labels: **VERIFIED** = confirmed from current connected source response; **NOT CHECKED** = not verified in this snapshot; **DRIFT** = conflicting/outdated documentation or refs found.

## 1. Repository and branches

Repository: https://github.com/zamarayev/HOMM-proto

| Ref | Snapshot |
|---|---|
| `main` | **VERIFIED:** Production commit `9ec5b8a7f87ccc7b55eb01c4acbdc3441e97bbeb` |
| `develop` | **VERIFIED relation:** diverged from main; 156 commits ahead, 10 behind at inspection. Exact head SHA **NOT CHECKED**. |
| `preprod` | **VERIFIED relation:** diverged from main; 136 commits ahead, 7 behind at inspection. Exact head SHA **NOT CHECKED**. |

The `develop` and `preprod` refs are not aligned to the current Production baseline. Do not merge either branch wholesale into `main`. Do not assume Stage is the same source as Production.

Open PR search returned **no open PRs** at the time of inspection. Most recently merged PRs included #116 through earlier AI work; see the repository PR history for exact details.

## 2. Production

**VERIFIED:**
- PR #116, “Production: ship tested AI last-town breakthrough”, was merged into `main`.
- Merge commit: `9ec5b8a7f87ccc7b55eb01c4acbdc3441e97bbeb`.
- PR head: `d818531b9f3a221761fab14c2b7e1e88fe29354c`.
- Vercel deployment ID: `dpl_HCyfvqDgpNaco6vzeESLoZTu9XTD`.
- Deployment state: `READY`, target: `production`.
- Deployment source: branch `main`, commit `9ec5b8a7f87ccc7b55eb01c4acbdc3441e97bbeb`.
- Production aliases on deployment: `homm-proto.vercel.app`, `homm-proto-git-main-ivan-4c58.vercel.app`.
- Production URL: https://homm-proto.vercel.app/
- Owner manually tested and reported: «Всё ок».

Production was not changed during preparation of this context package.

## 3. Stage

**VERIFIED:**
- Stable Stage alias: https://homm-proto-ivan-4c58.vercel.app/
- Alias currently resolves to deployment ID `dpl_3hpfea3s6HKgY4aa8YChs7Hx6rQH`.
- Deployment state: `READY`, target: `staging`.
- Deployment source: branch `preprod`, commit `11beb2f88c4ae7db45da41da3770089291e663b1`.
- Deployment URL: `homm-proto-5jt92ze7m-ivan-4c58.vercel.app`.
- This is the Stage build from PR #115 (“Stage: keep forced last-town recovery on the town assault”).

**Important:** Stage alias is still attached to the older PR #115 deployment; it is not the Production deployment from PR #116. The current `preprod` branch has diverged from Production (136 ahead / 7 behind in the compare result). No Stage deployment or alias change was made during this task.

## 4. Latest shipped AI recovery behavior

PR #116 shipped the AI-only forced last-town breakthrough:
- Loss of final AI town starts the recovery clock.
- Loss day counts as day 1; breakthrough activates after six further game days without regaining a town.
- AI chooses the weakest reachable enemy town based on garrison and defending hero strength.
- Forced mode overrides ordinary objectives and ordinary combat safety gate.
- One-hero mode pursues the selected town directly; multi-hero force concentration is supported in the design/implementation.
- Capturing any town resets the timer.
- No townless recruitment/reinforcement logic was added; owner deferred that to tests on more complex maps.

**Not included in this release:** global human-and-AI seven-day defeat/elimination lifecycle, defeat UI/events, and `player.defeated` flow. The old specification describes this broader rule, but do not infer it is implemented in Production.

## 5. CI and validation

Historical release record from the completed PR #116:
- P0.2 End-Day Cycle Validation — run #110 passed.
- P0.1 Army Stack Validation — run #98 passed.
- P0.3 AI Opponent Validation — run #119 passed.
- Quality Checks — run #1172 passed.

These are the final recorded pre-merge checks for PR #116. **Not re-run during context-package preparation.**

Project scripts verified from `package.json`:
- `npm test`
- `npm run lint`
- `npm run build`

No code changes or gameplay tests were performed as part of preparing these context documents.

## 6. Known documentation drift

**DRIFT:** On `main`, `docs/PRODUCTION_DEPLOYMENT_POLICY.md` and `docs/PRODUCTION_RELEASE_MANIFEST.md` still describe the seven-day defeat/recovery feature broadly as excluded from the current candidate. PR #116 subsequently shipped the **AI-only** forced breakthrough. The global player defeat lifecycle remains excluded. Reconcile the wording in a separate documentation-only task; do not change release scope based on the old text.

**DRIFT:** `docs/SESSION_HANDOFF.md` and `docs/CP_PROGRESS.md` contain older snapshots (e.g. 2026-12-22) and stale branch SHAs. Treat them as historical records only.

**NOT FOUND:** `README.md` was not found on `main` at inspection. The project docs currently do not provide one single, up-to-date project overview.

## 7. Next recommended work

1. Upload these three files into the new ChatGPT Project and use `PROJECT_INSTRUCTIONS.md` as its Project Instructions.
2. Keep this state file current only after fresh GitHub/Vercel verification.
3. Separately reconcile the outdated Production policy/manifest wording so it distinguishes AI-only breakthrough (shipped) from global player defeat lifecycle (not shipped).
4. Do not sync `preprod` to `main`, redeploy Stage, or alter Production as part of this documentation handoff. Those are separate owner-approved operations.

## 8. Verification boundaries

Not checked during this snapshot:
- Exact current head SHAs for `develop` and `preprod`.
- Full CI status of current branch heads (only historical PR #116 CI result recorded).
- Current runtime error stream after PR #116 (historical release check reported none, but not re-queried here).
- Actual browser/mobile behavior after the latest Production release (owner reported it was OK).
- Whether a Stage deployment is currently available beyond the alias/deployment inspected above.
