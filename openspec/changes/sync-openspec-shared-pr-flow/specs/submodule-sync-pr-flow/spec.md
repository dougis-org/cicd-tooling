## Purpose

Defines how the reusable `sync-openspec-shared` workflow advances a consumer repo's `openspec-shared` submodule pointer on a branch-protected `main`: through a single, checked, auto-merging pull request instead of a direct push.

## ADDED Requirements

### Requirement: Pointer updates go through a pull request

The sync workflow SHALL deliver a changed submodule pointer by pushing the fixed branch `chore/sync-openspec-shared` and opening or reusing one pull request against `main` with squash auto-merge enabled, and SHALL NOT push to `main`.

#### Scenario: Pointer update opens one auto-merging PR

- **Given** a consumer with PR-only protection on `main` and an upstream pointer that differs from the committed one
- **When** the sync workflow runs after a push to `main`
- **Then** the run is green, branch `chore/sync-openspec-shared` holds one commit on top of `main` changing only the submodule path, and exactly one open PR from that branch has auto-merge (squash) enabled

#### Scenario: Required checks run and the PR merges unattended

- **Given** the PR from the previous scenario was created with the App token
- **When** the repo's required status checks complete successfully
- **Then** the PR merges with no manual action and `main` contains the new pointer

#### Scenario: Staged-files guard aborts

- **Given** a file other than the submodule path is staged when the commit step runs
- **When** the guard compares the staged list to the submodule path
- **Then** the job fails before committing and no branch or PR is created

### Requirement: Runs are idempotent

The workflow SHALL produce no branch, PR or failure when the submodule is already current, and SHALL reuse the existing branch and open PR when a sync is already pending.

#### Scenario: No upstream change is a no-op

- **Given** the committed pointer equals the upstream pointer
- **When** the sync workflow runs
- **Then** the run is green, reports "No-op", and creates no branch, commit or PR

#### Scenario: Rerun reuses the branch and PR

- **Given** an open sync PR exists for `chore/sync-openspec-shared`
- **When** the workflow runs again, with the same or a newer upstream pointer
- **Then** the branch is force-updated with lease, no second PR is created, and auto-merge remains enabled on the existing PR

#### Scenario: Merge of the sync PR does not recurse

- **Given** the sync PR was squash-merged by the App and the merge commit message contains `[ci-submodule-sync]`
- **When** the push event on `main` triggers the caller
- **Then** the job is skipped by its guard, or if it runs it ends as a no-op; no new PR is opened

#### Scenario: Stale remote branch is not clobbered unexpectedly

- **Given** `chore/sync-openspec-shared` moved on the remote after the workflow fetched it
- **When** the push with `--force-with-lease` runs
- **Then** the push is rejected and the job fails instead of overwriting the unexpected commits

### Requirement: App credentials are required and fail fast

The workflow SHALL obtain a GitHub App installation token from `app-id` and `app-private-key` secrets, use it for checkout, push and `gh` calls, and SHALL fail before any git operation with an actionable error when either secret is missing.

#### Scenario: Missing credentials fail fast

- **Given** a caller that passes no `app-id` or `app-private-key`
- **When** the workflow starts
- **Then** the first step fails with a message naming the missing secret and the README section, and no git commands run

#### Scenario: Token is scoped and never logged

- **Given** valid App credentials
- **When** the token step runs
- **Then** the token is limited to the current repository with contents and pull-requests write only, and it is masked in the log

### Requirement: Callers need only read access on the default token

The workflow SHALL declare `permissions: contents: read` and SHALL work with a caller that grants no more than `contents: read` plus the secrets.

#### Scenario: Callers need only contents: read

- **Given** a caller with `permissions: contents: read` and `secrets: inherit`
- **When** the workflow runs against an upstream change
- **Then** the sync PR is created and merged as in the first requirement


### Requirement: Least-privilege security

The workflow SHALL grant its default token no more than `contents: read` and SHALL NOT echo credentials.

#### Scenario: Least privilege

- See functional scenario: Token is scoped and never logged.
- **Given** the workflow file
- **When** actionlint and a review of `permissions:` run
- **Then** the workflow-level `GITHUB_TOKEN` permission is `contents: read` only and no secret is echoed by any step

### Requirement: Concurrent runs are safe

The workflow SHALL serialize overlapping runs per ref without cancelling an in-progress run.

#### Scenario: Concurrent pushes serialize

- **Given** two pushes to `main` seconds apart
- **When** both runs start
- **Then** the concurrency group runs them one after the other and the second run finds the first's PR instead of creating another
