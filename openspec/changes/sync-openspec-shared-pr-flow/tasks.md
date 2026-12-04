# Tasks

Process details (worktree, issue lifecycle, review, PR triage loop, archive) are defined in `skills/openspec-apply-change` and `skills/openspec-archive-change` in the `openspec-shared` repo. Follow them; do not restate them here.

Ownership: Implementer: repo owner / assigned agent | Reviewer(s): repo owner | Required approvals: 0 formal (ruleset), owner sign-off on credential rollout

## Preparation

- [x] Enter the change's worktree `.worktrees/sync-openspec-shared-pr-flow` (create from `origin/main` if missing) and confirm the branch is pushed to remote

## Preflight

- [ ] Verify `pr-review-toolkit:review-pr` is available; if not, halt, tell the user the plugin is required with install guidance, and wait for confirmation
- [ ] Confirm rollout prerequisites with the owner (Design Decision 5): new dedicated GitHub App created and installed on cookbook-tanstack and session-combat, org secrets `SYNC_APP_ID` and `SYNC_APP_PRIVATE_KEY` scoped to selected repos, repo "Allow auto-merge" on. These are not code and must exist before the workflow change merges.
- [x] Install `actionlint` locally (release binary) and confirm `actionlint --version` runs

## Execution

One item per task: state how completion is verified and which `tests.md` cases it satisfies. Write the failing test first.

- [ ] Mark issue in-progress (apply skill, "Issue lifecycle")
- [x] 1. Add `workflow_call.secrets` (`app-id`, `app-private-key`), a fail-fast credential check, and the `actions/create-github-app-token` step; use its token for checkout — verify: actionlint clean, and a run without secrets stops at the first step; tests: T1, T2, T3
- [x] 2. Replace the push step with branch rebuild, staged-files guard, commit, fetch + `--force-with-lease` push to `chore/sync-openspec-shared` — verify: local bare-remote harness shows one commit changing only the submodule path, stale-remote push rejected; tests: T4, T5, T6
- [x] 3. Add PR create-or-reuse and `gh pr merge --auto --squash` — verify: harness with a stubbed `gh` shows one create, then update-only on rerun; tests: T7, T8
- [x] 4. Update the job `if` guard and keep concurrency; confirm no-op path creates nothing — verify: harness run with equal pointers makes no branch/PR; tests: T9, T10, T11
- [x] 5. Set workflow-level `permissions: contents: read` — verify: actionlint and review show no write grants; tests: T12
- [x] 6. Update `README.md`: inputs, secrets, App setup, caller template (`contents: read`, `secrets: inherit`, optional `workflow_dispatch`), branch and PR conventions — verify: README caller template passes actionlint; tests: T13
- [ ] 7. Sandbox verification: run the workflow from a branch against a scratch consumer repo with a replica ruleset (PR required, one required check) — verify: one PR created, check ran, PR auto-merged, second run no-op; tests: T14, T15

Reuse existing project code before writing new logic.

## Pre-Commit Code Review

- [ ] Before every commit, run the `openspec-review-code` sub-agent and silently apply all clearly-correct findings, then re-run tests (first review covers the branch; later ones only changes since the last reviewed commit)

## Validation

- [ ] Run `actionlint` over `.github/workflows/*.yml`, `openspec validate sync-openspec-shared-pr-flow --strict`, and the local harness (this repo has no build or test suite; list that explicitly in the PR). All must pass before any push.
- [ ] All tasks above marked complete

## PR and Merge

- [ ] Commit, push, open PR to `main`; body includes `Closes #2`
- [ ] Mark issue in-review
- [ ] Run the apply skill's PR triage loop (review-pr sub-agent plus `gh pr checks --required --watch --fail-fast`; at most two fix iterations, then escalate)
- [ ] Enable auto-merge (`gh pr merge <PR-URL> --auto --squash`, never `--admin`) only after the triage loop is clean, then watch until `MERGED`
- [ ] Apply is complete only when the PR is merged with every required CI check and quality gate passing. Fix failures in code; never waive, lower, skip, or disable a check.

Blocking: CI failure, security finding, or unresolved review comment -> fix -> validate locally -> push -> re-check.

## Post-Merge

- [ ] Run `/opsx:archive` (spec sync, single-commit archive via doc-branch PR with auto-merge, worktree removal, branch prune)

## Workflow follow-up

- Update the cookbook-tanstack caller (`permissions: contents: read`, `secrets: inherit`, optional `workflow_dispatch`) after the workflow change merges, then, once the owner has done the separate manual bump to `3a811c4`, trigger a sync and confirm one PR auto-merges and the following run is a no-op.
- Add the sync caller workflow to session-combat (it has none; ruleset and required checks already checked, squash-only, checks `ci-gate` and Codacy), install the App there, and verify one cycle, then for any future consumer repo.
