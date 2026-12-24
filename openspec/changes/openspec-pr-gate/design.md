## Context

- Relevant architecture / dependencies / interfaces touched:
  - This repo ships reusable workflows and composite actions that consumers call at `@main`. It has no test workflow today.
  - Consumers: cookbook-tanstack and session-combat (public), job-tracker (private). This repo is public, so all three can call it.
  - `openspec validate <name> --strict` exits 0 for a valid change and 1 otherwise. A change with no spec deltas passes only if its `.openspec.yaml` sets `skip_specs: true`.
  - The sync App opens PRs as `cicd-submodule-sync[bot]`. job-tracker has the submodule but does not call the sync workflow.

## Goals / Non-Goals

- Goals beyond the proposal: every classification rule is a pure function that can be unit tested without GitHub; the gate runs no code from the PR.
- Non-goals: see proposal.

## Decisions

### Decision 1: Node scripts inside composite actions

- Chosen: `.github/actions/openspec-gate/` and `.github/actions/openspec-unarchived/`, each with an `action.yml` and a dependency-free Node script. The reusable workflows call them at `dougis-org/cicd-tooling/.github/actions/<name>@main`.
- Alternatives: inline bash in the workflow (hard to test; JSON and image-tag comparison are error-prone in bash); a separate checkout of this repo inside the workflow (an extra step to keep in line with the workflow version).
- Trade-off: a PR in this repo that changes the scripts is tested by unit tests and a sandbox run, not by the reusable workflow itself, which uses `@main`.
- Proposal element addressed: both reusable workflows; risk "a bad change reaches every repo at once".
- Requirements and testability: scripts export their functions for `node --test`. Scenarios: all in `openspec-pr-gate` and `openspec-unarchived-report`.

### Decision 2: Changed files come from the merge commit

- Chosen: check out the PR merge commit with depth 2 and run `git diff --name-status --no-renames -z HEAD^1 HEAD`. This is the PR's exact effect on its base. Renames appear as a delete plus an add, so moving code into `docs/` still counts as touching code.
- Alternatives: the GitHub files API (capped at 3,000 files, and its patches are truncated); a diff against `base.sha` (can be stale).
- Proposal element addressed: "Exemptions are decided from changed files".
- Requirements and testability: temporary git repositories in unit tests. Scenarios: "Code moved into a docs folder", "Mixed exempt and application files".

### Decision 3: Rules run in the proposal's order; the first match decides

- Chosen: sync, archive, Dependabot, exempt files, active change, fail.
- Details the proposal leaves open:
  - Sync: the PR author must be `cicd-submodule-sync[bot]`. The login is an input with that default.
  - Archive: every path is under `openspec/changes/` or `openspec/specs/`, at least one file is added under `openspec/changes/archive/`, and no active change is added to or edited. If one is, the active-change rule applies, so archiving cannot skip its validation.
  - Dependabot: every commit has author `dependabot[bot]` and a verified signature, because an unsigned author name can be forged. The committer must be GitHub or Dependabot, because a person can sign a commit that names another author. The newest listed commit must be the checked-out PR head, so a push during the run cannot slip in unchecked. If the PR has more than 100 commits, or GitHub cannot be read, the rule does not match and the rest apply.
  - Active change: every active change the PR adds to or edits must validate. A PR that only deletes files from a change does not count as carrying it.
- Proposal element addressed: gate rules 1 to 6.
- Requirements and testability: one table-driven test per rule. Scenarios: all in `openspec-pr-gate`.

### Decision 4: File patterns

- Chosen: test directories match at any depth (`src/e2e/` in cookbook-tanstack). `docs/` matches at the repo root only, so an app route such as `app/docs/page.tsx` stays application code. `*.md` matches anywhere outside `openspec/`.
- Tool configuration such as `vitest.config.ts` or `.codacy.yml` matches no default pattern, so it needs a change. A caller can add globs through `extra-test-patterns`, `extra-ci-patterns`, `extra-docs-patterns` and `extra-dependency-patterns`. No input can exempt a path under `openspec/`.
- Proposal element addressed: default patterns and caller inputs.
- Requirements and testability: scenarios "Docs folder inside the app", "Caller adds a pattern".

### Decision 5: Dependency updates are decided by content

- `package.json`: parse the old and new versions, remove the five dependency fields from both, and compare the rest. Any difference, a new or deleted file, or invalid JSON means it is not a dependency update.
- Images: in `Dockerfile`, `Dockerfile.*`, `*.Dockerfile`, `compose*.yml|yaml` and `docker-compose*.yml|yaml`, remove the tag and digest from `FROM` and `image:` lines in both versions and compare the rest. Changing the image name is not a version bump. `ARG` defaults used as a `FROM` tag are treated the same way, because session-combat pins Node with `ARG NODE_VERSION`, unless a stage redeclares the `ARG` without a default and so inherits it.
- Proposal element addressed: dependency-only exemption.
- Requirements and testability: scenarios "Dependency versions only", "Script changed in package.json", "Image tag bump", "Image tag held in an ARG", "Image replaced".

### Decision 6: Runs on every PR and always reports

- Chosen: callers use `on: pull_request` with types `opened`, `synchronize`, `reopened` and `edited`, and no path or branch filters. `edited` is needed because changing a PR's base branch changes its diff but not its commit, so an earlier pass would otherwise stay in place.
- The job has one stable name, `gate`. With the caller job named `openspec`, the check to require is `openspec / gate`.
- Security: `pull_request`, never `pull_request_target`. Permissions are `contents: read` and `pull-requests: read`, with no secrets. No `npm ci` and no PR script runs. The CLI is installed at a pinned version, `@fission-ai/openspec@2.3.0`, in a temporary directory outside the checkout, with telemetry off. PR text reaches the script through environment variables only.
- Proposal element addressed: "The check must always report a result".
- Requirements and testability: scenarios "Exempt PR still reports", "Base branch changed", "Untrusted input".

### Decision 7: The unarchived report uses one issue it can recognize

- Chosen: check out the default branch with full history. A change is stale when the last commit that touched its folder is at least `stale-days` old (default 7). The issue body contains the marker `<!-- openspec-unarchived-report -->`; the script only edits an open issue that has the marker and was opened by `github-actions[bot]`.
- The body lists each change with its last-changed date, not an age, so it only changes when the list does.
- Permissions: `contents: read` and `issues: write`. Callers run it daily and on `workflow_dispatch`.
- Alternatives: failing the scheduled run (easy to miss, and it cannot list items); Jira issues (needs a new credential in every repo).
- Trade-off: a change that is still being worked on but untouched for 7 days is listed too. The report says so.
- Proposal element addressed: scheduled report.
- Requirements and testability: scenarios in `openspec-unarchived-report`.

### Decision 8: Rollout order

- Chosen: merge this repo's PR first, then one caller PR per repo (CI-only, so exempt). The owner makes `openspec / gate` required per repo after it has given correct results on real PRs.
- Proposal element addressed: caller workflows.
- Requirements and testability: a sandbox run covers each outcome before merge.

## Risks / Trade-offs

- Risk: `openspec-shared` moves to a newer CLI with different validation rules. Impact: valid changes fail. Mitigation: the CLI version is an input; bump the default with the shared repo.
- Risk: the shared spec template produces changes that fail strict validation, because `## Traceability` and `## Non-Functional Acceptance Criteria` sit outside the delta sections (TOOLS-4). Impact: replaying 64 recently archived changes from the three consumer repos, 24 failed strict validation, 22 of them with a warning about the `## Traceability` section. Replay overstates this slightly, because the main specs have moved on. Mitigation: fix TOOLS-4 before the gate becomes a required check.
- Risk: npm is unavailable. Impact: PRs that carry a change fail until re-run. Mitigation: exempt PRs do not install the CLI; the error says to re-run.
- Risk: GitHub disables scheduled workflows in public repos after 60 days without activity. Mitigation: documented in the README; `workflow_dispatch` is available.
- Otherwise see proposal.

## Rollback / Mitigation

- Trigger: the gate fails PRs it should pass.
- Steps: the owner removes the required check from the affected repo's ruleset, then the change is reverted here. Callers use `@main`, so the revert takes effect on the next run.
- Data migration: none. An open report issue can be closed by hand.
- Verification: re-run the gate on an affected PR.

## Operational Blocking Policy

- If CI checks (including quality gates and coverage) fail: fix the cause; never skip or weaken a check.
- If security checks fail: fix before merge; ask the owner if a finding looks wrong.
- If required reviews are blocked/stale: ask the owner for review; do not merge.
- Escalation path and timeout: after two failed fix attempts, stop and ask the owner.

## Traceability

This lives here because strict validation rejects a Traceability section in a spec (TOOLS-4).

| Requirement | Decisions | Tasks |
| --- | --- | --- |
| Application changes need a valid OpenSpec change | 3 | 4, 5 |
| File-based exemptions | 2, 4 | 2 |
| Dependency-only updates are decided by content | 5 | 3 |
| Automated and archive pull requests are exempt | 3 | 4 |
| The gate always reports a clear result | 6 | 5, 6 |
| The gate runs no pull request code | 6 | 5, 6 |
| Find changes that were not archived | 7 | 7 |
| Keep one issue up to date | 7 | 8 |
| Failures are visible | 7 | 8, 9 |

## Open Questions

- None that block implementation. job-tracker does not call the sync workflow, so a hand-made `openspec-shared` update there needs a change until it does.
