## Context

- Touched: `.github/workflows/sync-openspec-shared.yml` (reusable, `workflow_call`, input `submodule-path`), caller workflows in consumers (cookbook-tanstack: `on: push: branches: [main]`, `permissions: contents: write`, `uses: ...@main`), consumer rulesets.
- Today the job: checkout `main` with submodules (depth 1) -> `git submodule update --remote` -> compare pointers -> stage only the submodule path -> commit `[ci-submodule-sync]` -> `git push origin main`.
- In a reusable workflow the callee runs in the caller's repo, and `github.event` / `github.actor` are the caller's push event values; `secrets` are not inherited unless the caller passes them.
- `openspec-shared` is public, so reading the submodule needs no extra credential.

## Goals / Non-Goals

- Goals: the sync flow works unchanged from the consumer's point of view on PR-protected `main` (see proposal); least-privilege credentials; reruns are idempotent.
- Non-goals: see proposal. Also not designing a generic multi-submodule bot.

## Decisions

### Decision 1: Branch, PR and auto-merge flow

- Chosen: after the pointer changes, run `git switch -C chore/sync-openspec-shared` from the checked-out `main`, stage only the submodule path, apply the existing staged-files guard, commit `chore: sync <path> to upstream main [ci-submodule-sync]`, then push with an explicit lease:
  `git fetch origin chore/sync-openspec-shared` (tolerate "not found"), `git push --force-with-lease=chore/sync-openspec-shared:<fetched-sha-or-empty> origin chore/sync-openspec-shared`.
  Then `gh pr list --head chore/sync-openspec-shared --base main --state open` (filtered to same-repo heads: `isCrossRepository` false, so a fork branch of the same name is never updated or auto-merged): if none, `gh pr create` with title `chore: sync <path> to upstream main [ci-submodule-sync]` and a short body naming before/after SHAs; if one exists, update its body. Always finish with `gh pr merge <n> --auto --squash` (idempotent).
- Alternatives: a unique branch per upstream SHA (rejected: piles up branches and PRs, duplicates on rerun); `git push` to `main` with a bypass (see Decision 3); updating the PR through the API only (rejected: the commit must be a real git commit).
- Rationale: the branch is always `main` plus exactly one commit, so it can never conflict or go stale, and `--force-with-lease` with an explicit expected SHA refuses to clobber a branch someone else changed unexpectedly.
- Merge method: `--squash`, because both rulesets allow squash and rebase only; merge commits would be rejected. Squash uses the PR title, which carries the marker.
- Proposal element addressed: What Changes (branch + PR), Risks (duplicates).
- Requirements and testability: functional; scenarios "Pointer update opens one auto-merging PR", "Rerun reuses the branch and PR", "Staged-files guard aborts".

### Decision 2: Credential so required checks run (GitHub App token recommended)

- Problem: PRs and pushes made with `GITHUB_TOKEN` do not trigger `pull_request` workflows, so the seven required checks never start and auto-merge never completes.
- Options compared:

| Option | Triggers checks | Security / blast radius | Ops cost | Notes |
| --- | --- | --- | --- | --- |
| GitHub App installation token (`actions/create-github-app-token`) | Yes | Best: short-lived (1 h) token, repo-scoped, permissions limited to Contents + Pull requests write, not tied to a person | One-time App creation, org secrets `SYNC_APP_ID` / `SYNC_APP_PRIVATE_KEY`, per-repo install | Recommended. Works for any consumer in the org. Bot identity can enable auto-merge. |
| Fine-grained PAT | Yes | Long-lived, tied to a user account, breaks if the user leaves or token expires, acts as that user | Lowest setup; rotation toil | Acceptable as a stopgap only. Also counts as the user for "require approval from someone else" rules. |
| Ruleset bypass actor for `github-actions[bot]` / App, keep direct push | n/a | Weakens protection in every consumer: bot can push anything to `main`, skipping checks | Per-repo ruleset edits | Rejected as primary fix; also unneeded once the PR flow works. |
| Close/reopen or `workflow_dispatch` trick with `GITHUB_TOKEN` | Partly | Brittle; checks reported by a different actor and may not satisfy required-check integration IDs | Hacky | Rejected. |

- Chosen: GitHub App. Declare `workflow_call.secrets` `app-id` and `app-private-key` (both `required: false` at the schema level so callers with other uses fail with our message, not a validation error). First step uses `actions/create-github-app-token` (pin a version at least two weeks old, or a commit SHA) scoped to the current repository with `permission-contents: write` and `permission-pull-requests: write`. The checkout, push and `gh` calls all use this token. If either secret is empty the job fails fast with an actionable error and does not touch git.
- Why fail fast instead of falling back to `GITHUB_TOKEN`: a fallback PR looks successful but never merges and silently reintroduces the stall; the red run is the better signal.
- Proposal element addressed: Why (central decision), Risks (key exposure, stalled checks).
- Requirements and testability: scenarios "Missing credentials fail fast", "Token is scoped and never logged".

### Decision 3: Permissions for callers

- Chosen: with the App token, the sync job no longer needs write access from `GITHUB_TOKEN`. The reusable workflow declares `permissions: contents: read` at workflow level. Callers keep working with their existing `contents: write` (a caller may grant more than the callee asks) but SHOULD downgrade to `contents: read` and MUST pass secrets (`secrets: inherit`, or explicit `app-id` / `app-private-key`).
- This deviates from the issue's step 3 (`pull-requests: write` on the caller): that grant only matters if `GITHUB_TOKEN` is used to create the PR, which Decision 2 rules out. The README documents both the required and the optional grants. If a consumer's org policy forces a restricted default token, `contents: read` still suffices.
- Proposal element addressed: What Changes (permissions).
- Requirements and testability: scenario "Callers need only contents: read"; verified by actionlint plus a sandbox run with a read-only caller.

### Decision 4: Loop guard and idempotency

- Chosen: three layers.
  1. Natural idempotency: the pointer comparison. After the sync PR squash-merges, the next push to `main` resolves to BEFORE == AFTER and exits as a green no-op without creating a branch or PR.
  2. Actor skip only: the job `if` is `github.actor != 'github-actions[bot]'`. The merge of the sync PR is NOT skipped by marker: the pointer comparison already makes it a no-op, and not skipping lets a newer upstream pointer sync (review finding on PR #4).
  3. Concurrency: one repository-wide group `sync-openspec-shared-${{ github.repository }}` with `cancel-in-progress: false` so overlapping pushes serialize and the second run sees the first's open PR.
- Open PR exists and upstream moves again: the branch is rebuilt from the current `main` and force-pushed (with lease); the PR updates in place and checks rerun.
- Rationale: the marker skip is an optimization; correctness never depends on it because layer 1 holds on its own.
- Proposal element addressed: Why (edge cases), Risks (duplicates).
- Requirements and testability: scenarios "No upstream change is a no-op", "Merge of the sync PR does not recurse".

### Decision 5: Rollout order and caller template

- Chosen order: (1) create a new dedicated App (e.g. `cicd-submodule-sync`) and install it on cookbook-tanstack and session-combat with only Contents and Pull requests write; (2) add org secrets scoped to selected repos; (3) confirm repo setting "Allow auto-merge" is on; (4) merge this workflow change to cicd-tooling `main`; (5) update the cookbook-tanstack caller (`permissions: contents: read`, `secrets: inherit`, optionally add `workflow_dispatch` for manual runs); (6) after the separate manual pointer bump, trigger a sync and watch one cycle; (7) repeat the caller update and verification for session-combat and any future consumer.
- Because callers use `@main`, step 4 before steps 1-2 would turn cookbook-tanstack red with the credential error; this is called out in tasks as a hard prerequisite.
- Proposal element addressed: Risks (blast radius), Scope (rollout).

## Risks / Trade-offs

- Required checks missing on submodule-only PRs (path filters): detect in rollout; no code mitigation in this repo.
- Review-thread resolution rule plus Copilot review could block an otherwise green PR: observe in rollout; consumer config.
- `--force-with-lease` needs the remote ref fetched first because checkout uses depth 1; the fetch is explicit to avoid a stale-info rejection.
- Adds a third-party action; pin by version at least two weeks old (or SHA).

## Rollback / Mitigation

- Trigger: sync PRs fail to merge or errors in consumers after merge.
- Steps: revert the workflow commit in cicd-tooling `main` (consumers get the old behavior back on next run; it still fails on protected repos, so the real mitigation is the manual bump); close any open `chore/sync-openspec-shared` PR and delete the branch.
- Verification after rollback: next push to `main` runs the previous workflow; no open sync PRs remain. No data migration.

## Operational Blocking Policy

- If CI checks (including quality gates and coverage) fail: fix the code or workflow; never lower or skip a check. For the sync PR itself in a consumer, a failing required check is a consumer issue to triage, not a reason to bypass.
- If security checks fail: stop; fix before merge. Never print the token or key; secrets stay masked.
- If required reviews are blocked/stale: re-request; escalate to the owner after two fix iterations.
- Escalation path and timeout: repo owner via the PR; if blocked more than 24 h, pause the rollout step and revert per rollback.

## Traceability

- Proposal element (PR flow) -> Requirement "Pointer updates go through a pull request"; Design Decision 1.
- Proposal element (loop guard, idempotency) -> Requirement "Runs are idempotent"; Design Decision 4.
- Proposal element (credential decision) -> Requirement "App credentials are required and fail fast"; Design Decision 2.
- Proposal element (permissions) -> Requirement "Callers need only read access on the default token"; Design Decision 3.
- Requirements -> Tasks: 2, 3 -> pull request; 4 -> idempotent; 1 -> credentials; 5 -> permissions; 6, 7 -> rollout (see `tasks.md`).

Specs: `specs/submodule-sync-pr-flow/spec.md`.

## Open Questions

- Fail-fast on missing credentials and a new dedicated App are decided (owner).
- Pin `actions/create-github-app-token` to a release tag or a commit SHA, given the repo already uses `actions/checkout@v6` by tag? (Default: tag, consistent with the repo.)
- Should the PR body list upstream commit subjects between BEFORE and AFTER? (Nice to have; needs `openspec-shared` history, fetched with depth.)
