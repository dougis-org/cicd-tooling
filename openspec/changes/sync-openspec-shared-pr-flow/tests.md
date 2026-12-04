---
name: tests
description: Tests for the sync-openspec-shared PR-flow change
---

# Tests

Strict TDD per task: failing test first, minimal code to pass, refactor. Map each case to a task in `tasks.md` and a scenario in the specs.

Method: this repo has no test suite. Static checks use `actionlint`. Behavior is checked with a throwaway harness (not committed unless the owner wants it): a local bare git repo as `origin`, a fake `openspec-shared` submodule repo, and a stub `gh` on `PATH` that records its arguments. The run-level cases T14 and T15 use a scratch GitHub repo with a replica ruleset. There is no dry-run mode; "dry-run reasoning" is the harness plus a read-through of each branch of the step logic.

## Test Cases

- [x] T1 (task 1, scenario: Missing credentials fail fast): harness with empty `app-id` exits non-zero before any git command and prints the secret name and README pointer
- [x] T2 (task 1, scenario: Token is scoped and never logged): workflow file sets `permission-contents: write`, `permission-pull-requests: write` and the current repo only; no step echoes the token; actionlint passes
- [x] T3 (task 1, scenario: Missing credentials fail fast): `workflow_call.secrets` declares both secrets and actionlint accepts a caller using `secrets: inherit`
- [x] T4 (task 2, scenario: Pointer update opens one auto-merging PR): with a differing pointer, the harness branch has exactly one commit on `main` touching only the submodule path
- [x] T5 (task 2, scenario: Staged-files guard aborts): staging an extra file makes the step fail before commit; no branch pushed
- [x] T6 (task 2, scenario: Stale remote branch is not clobbered unexpectedly): pushing a commit to the remote branch between fetch and push makes `--force-with-lease` fail the step
- [x] T7 (task 3, scenario: Pointer update opens one auto-merging PR): stub `gh` log shows one `pr create` and one `pr merge --auto --squash`, never `--merge` or `--admin`
- [x] T8 (task 3, scenario: Rerun reuses the branch and PR): with the stub reporting an open PR, the second run records no `pr create`, still records `pr merge --auto --squash`, and the branch is force-updated with lease
- [x] T9 (task 4, scenario: No upstream change is a no-op): equal pointers produce no branch, commit or `gh` call and exit 0
- [ ] T10 (task 4, scenario: Merge of the sync PR does not recurse): `if:` is false for a `github-actions[bot]` actor and true for the App/human merge; the resulting run with equal pointers is a no-op and with a newer upstream pointer syncs it
- [x] T11 (task 4, scenario: Concurrent pushes serialize): workflow retains the `concurrency` group with `cancel-in-progress: false`
- [x] T12 (task 5, scenario: Callers need only contents: read): workflow-level `permissions` is exactly `contents: read`; a caller granting only that plus secrets lints clean
- [x] T13 (task 6, scenario: Callers need only contents: read): the README caller snippet extracted to a file passes actionlint
- [ ] T14 (task 7, scenario: Required checks run and the PR merges unattended): in the scratch repo, the sync PR gets the required check run on it and merges with no manual action
- [ ] T15 (task 7, scenario: No upstream change is a no-op): the push event produced by T14's merge ends green with no new PR or branch
