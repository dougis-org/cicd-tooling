## GitHub Issues

- None. Tracked in Jira: TOOLS-14.

## Why

- Problem statement: repos that use OpenSpec have no check that a PR carries an OpenSpec change, and nothing reports a merged change that was never archived. Specs can go stale without anyone noticing.
- Why now / impact:
  - A trial run of the path rules below on the last 60 merged PRs in each of cookbook-tanstack, job-tracker and session-combat found 31 of 180 that needed a change and had none (15, 8 and 8). The trial matched dependency files by name only. This is a first-pass estimate: a few are archive PRs that also touched code, or sync PRs from before the sync App existed.
  - Five changes on `main` were added more than 7 days ago and are still unarchived: `migrate-production-domain` (cookbook-tanstack), `phase-4-safety-net` (job-tracker), `campaign-nav-fix-and-encounter-tests` and `fix-campaign-template-seed` (session-combat), and `sync-openspec-shared-pr-flow` (this repo).
- Current vs desired behavior:
  - Current: agent instructions ask for OpenSpec. CI does not check for it. job-tracker's `openspec:validate` step checks spec content, not whether the PR has a change.
  - Desired: a PR that needs a change and has none, or has an invalid one, fails a check that can be made required. Unarchived changes are reported on a schedule.
- Constraints, assumptions, edge cases:
  - Exempt PRs, decided by the owner: test-only, CI-only, docs-only and dependency-only PRs, any mix of those four, archive PRs, automated `openspec-shared` sync PRs, and Dependabot PRs.
  - Any application code requires a change, including code that adapts to a breaking dependency update.
  - The check must always report a result. A required check that is skipped by a path filter leaves the PR waiting.
  - Exemptions are decided from changed files and, for sync PRs, the App author plus a submodule-only diff. PR titles and labels are not trusted, because the PR author controls them.
  - The propose skill opens no PR, so a change directory on `main` means at least one implementation PR has merged. A change can span several PRs, so the scheduled check needs a waiting period.

## Scope

### In Scope

- A reusable PR gate workflow in this repo (`dougis-org/cicd-tooling`).
- A reusable scheduled workflow in this repo that reports unarchived changes.
- Small caller workflows in cookbook-tanstack, job-tracker and session-combat. They hold no gate logic.
- README documentation for both workflows.

### Out of Scope (non-goals)

- Replacing `pr-review-toolkit:review-pr` in the apply skill (TOOLS-10, TOOLS-7 and openspec-shared#23).
- Archiving the five changes listed above.
- Marking the gate as a required check. The owner does this in each repo's ruleset after the gate has run on real PRs.
- Checking that a PR's tests cover every scenario in its change. That is a second reusable workflow, tracked in TOOLS-15.
- Judging whether a change's content matches the code. That stays with reviewers.

## What Changes

- `.github/workflows/openspec-gate.yml` (`workflow_call`): lists the PR's changed files and applies these rules in order.
  1. Sync PR (opened by the sync App, only the submodule path changed): pass.
  2. Archive PR (only `openspec/` paths, with files added under `openspec/changes/archive/`): pass.
  3. Dependabot PR (opened by `dependabot[bot]`, every commit authored by it): pass. If anyone else pushes to the branch, the remaining rules apply.
  4. Every file is a test, CI, docs or dependency file, in any mix: pass. Files under `openspec/` never count as docs.
  5. The PR adds or edits files in an active `openspec/changes/<name>/`: run `openspec validate <name> --strict` and return its result.
  6. Anything else: fail, listing the files that triggered the requirement and how to add a change.
- Default patterns, which each caller can extend through inputs:
  - Test: `test/`, `tests/`, `e2e/`, `__tests__/` and `__mocks__/` directories, and `*.test.*` or `*.spec.*` source files.
  - CI: `.github/workflows/` and `.github/actions/`.
  - Docs: `docs/` and `*.md`.
  - Dependency: `package-lock.json`, and `package.json` when only its dependency fields change (`dependencies`, `devDependencies`, `peerDependencies`, `optionalDependencies`, `overrides`). Editing `scripts` or other fields does not count as a dependency update. A container image version bump also counts, in a Dockerfile `FROM` line or a compose `image:` line, when only the image tag or digest changes. An `ARG` default that a `FROM` line uses as its tag counts as part of that line.
- `.github/workflows/openspec-unarchived.yml` (`workflow_call`): lists active changes on `main` whose files have not changed for 7 days (configurable). It keeps one issue per repo up to date and closes it when the list is empty.
- Three caller workflows, one PR per repo.
- `.github/workflows/test.yml`: runs the unit tests and `actionlint` on this repo's own PRs. The repo has no test workflow today.

### Capabilities

#### New Capabilities

- `openspec-pr-gate`: which PRs need an OpenSpec change, and how that is checked.
- `openspec-unarchived-report`: how merged but unarchived changes are found and reported.

#### Modified Capabilities

- None.

## Risks

- Risk: the gate blocks legitimate work through a wrong path rule. Mitigation: it is not required at first, and its failure message lists the files that triggered it.
- Risk: consumers call the workflow at `@main`, so a bad change reaches every repo at once. Mitigation: test the classification logic in this repo before merge.
- Risk: a PR can edit its own repo's caller workflow and so weaken the gate. Mitigation: treat edits to the caller as needing human review. An organization ruleset that requires the workflow would close this gap, if the GitHub plan supports it.
- Risk: an agent adds an empty change to pass. Mitigation: strict validation rejects malformed changes. Reviewers judge the content.

## Open Questions

- Resolved by the owner on 2026-12-24: Dependabot PRs are exempt; mixes of exempt types pass; the issue is in Jira `TOOLS`; dependency-only updates are exempt, including container image version bumps; both workflows live in this repo.

## Change Control

If scope changes after approval, update `proposal.md`, `design.md`, `specs/**/*.md`, and `tasks.md` before implementation starts.
