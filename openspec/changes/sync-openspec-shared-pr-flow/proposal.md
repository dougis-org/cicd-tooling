## GitHub Issues

- dougis-org/cicd-tooling#2

## Why

- Problem statement: the reusable workflow `.github/workflows/sync-openspec-shared.yml` ends with `git push origin main`. Consumer repos now protect `main` with rulesets that require a pull request and the repo's required status checks, so GitHub rejects the push (GH013) and the job fails on every push to `main`.
- Why now / impact:
  - In `dougis-org/cookbook-tanstack` the `openspec-shared` pointer is stuck at `343352f` while upstream is at `3a811c4`; the last successful sync was 2026-10-02.
  - Every merge to `main` produces a red `Sync openspec-shared submodule` run (example: run 47208102501).
  - Any other consumer with PR-only protection fails the same way.
- Current vs desired behavior:
  - Current: the job commits the bumped pointer on `main` and pushes directly.
  - Desired: the job pushes a fixed branch and opens (or reuses) one PR that touches only the submodule pointer. Required checks run on that PR and it auto-merges with no manual action. A run with nothing to sync is a green no-op.
- Root cause: two active rulesets cover `main` in cookbook-tanstack ("Protect Main Branch (org wide)" id 27937674 and "main" id 11809787). Between them they require a pull request, resolve review threads, and need seven status checks (three Codacy, `build-and-unit`, `integration`, `e2e`, `finalize-coverage`). Neither has a bypass actor, so `github-actions[bot]` with `contents: write` cannot push. The workflow was written for an unprotected `main`.
- Constraints, assumptions, edge cases:
  - Events created by the default `GITHUB_TOKEN` do not start other workflows, so a PR opened with it never gets the required checks and auto-merge waits forever. A different credential is required; this is the central design decision (see `design.md`).
  - Consumers call the workflow at `@main`, so a merged change reaches every consumer immediately. Credentials must be provisioned before merge.
  - Checked on cookbook-tanstack: repo auto-merge is enabled; both rulesets require 0 approving reviews but require review-thread resolution; allowed merge methods intersect at squash and rebase (merge commits are not allowed).
  - Consumers: cookbook-tanstack (current caller) and session-combat (confirmed by the owner as a consumer; it needs the same caller update and App installation). The design must still work for future consumers with different protection.
  - session-combat (checked 2026-12-04): rulesets "Protect Main Branch (org wide)" (27937674) and "Main Merge rules" (11109765) require a PR, 0 approvals, review-thread resolution and Copilot review; merge methods intersect at squash only (so `--squash` is correct there too); required checks are `Codacy Static Code Analysis` and `ci-gate` (`build-test.yml` runs on every PR to `main`, no path filter on the trigger, and `ci-gate` uses `if: always()`, so a submodule-only PR will report it). Repo auto-merge is enabled. It already has the `.github/openspec-shared` submodule but no `sync-openspec-shared.yml` caller, so rollout adds one rather than editing one.
  - Edge cases: an open sync PR already exists when upstream moves again; two pushes to `main` land close together; the PR merges and the next push event must not open another PR; the staged-files safety guard must be kept.

## Scope

### In Scope

- Rework the push step of `sync-openspec-shared.yml` into a branch + PR + auto-merge flow with a fixed, reusable branch and PR.
- Add an optional-input credential path (GitHub App token recommended) via `workflow_call` secrets, and fail fast with a clear message when it is missing.
- Reduce the workflow's own `GITHUB_TOKEN` permissions to what is needed and document what callers must grant.
- Revise the loop guard so it also holds when the merge to `main` is made by the App rather than `github-actions[bot]`.
- Document the workflow, credentials and caller template in the repo README.
- Roll out to consumers (cookbook-tanstack, session-combat): create the new App and secrets, merge, then verify in each.

### Out of Scope (non-goals)

- Implementing the workflow change (this change is proposal artifacts only; implementation happens in apply).
- The one-time manual pointer bump of cookbook-tanstack to `3a811c4` (handled separately in the issue).
- Changing any consumer's rulesets (adding a bypass actor is rejected as the primary fix).
- Changing `openspec-shared` itself or its bootstrap script.
- Other cicd-tooling workflows (`release.yml`, `wait-for-ai-reviews.yml`, `resolve-outdated-comments.yml`).

## What Changes

- `.github/workflows/sync-openspec-shared.yml`: new App-token step, checkout/push with that token, fixed branch `chore/sync-openspec-shared` rebuilt from `main` and pushed with `--force-with-lease`, PR create-or-reuse, `gh pr merge --auto --squash`, updated guard and permissions.
- `README.md`: documents inputs, secrets, permissions, caller template and the App setup.
- `openspec/`: first OpenSpec content in this repo (bootstrapped schema and config, see tasks), plus this change.
- **BREAKING** for consumers: callers must pass the App credentials (`secrets: inherit` or explicit) or the job fails fast. The old direct-push behavior is removed.

### Capabilities

#### New Capabilities

- `submodule-sync-pr-flow`: how the shared submodule sync proposes pointer updates through a pull request that is checked and auto-merged under branch protection.

#### Modified Capabilities

- None (no existing specs in this repo).

## Risks

- Risk: merging to `main` instantly affects all `@main` consumers, and they fail until secrets exist. Mitigation: provision org secrets and verify repo access first; the failure is a clear, early error rather than a half-done sync.
- Risk: a required check never reports on a submodule-only PR (for example path-filtered workflows), so auto-merge stalls. Mitigation: verify on cookbook-tanstack; if it happens, fix the consumer's check configuration rather than the sync workflow.
- Risk: a Copilot or other review thread on the sync PR blocks merge because thread resolution is required. Mitigation: observe in rollout; handle as a consumer-side config question.
- Risk: App private key exposure. Mitigation: org secret scoped to selected repos, short-lived installation tokens, minimal App permissions.
- Risk: force-pushing the fixed branch discards manual edits to it. Mitigation: the branch is automation-owned and documented as such.

## Open Questions

- Resolved by the owner: create a new dedicated GitHub App; a missing credential fails fast (no `GITHUB_TOKEN` fallback); session-combat is a consumer alongside cookbook-tanstack.
- None blocking. session-combat was checked on 2026-12-04 (see Why, constraints); rollout there also needs a new caller workflow, since it has none yet. Needed from: repo owner; blocker for apply: no.

## Change Control

If scope changes after approval, update `proposal.md`, `design.md`, `specs/**/*.md`, and `tasks.md` before implementation starts.
