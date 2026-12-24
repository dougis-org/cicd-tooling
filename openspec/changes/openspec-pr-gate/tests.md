---
name: tests
description: Tests for the change
---

# Tests

Strict TDD per task: failing test first, minimal code to pass, refactor. Map each case to a task in `tasks.md` and a scenario in the specs. T1 to T43 run locally or in this repo's CI; T44 to T46 are live runs.

## Test Cases

### Repo test workflow and file classification

- [x] T1 (task 1, supports all gate scenarios): a failing test or a lint error fails the job
- [x] T2 (task 2, scenario: Mixed exempt files): test, CI, docs and lockfile paths together pass
- [x] T3 (task 2, scenario: Mixed exempt and application files): only the application file is listed
- [x] T4 (task 2, scenario: Code moved into a docs folder): the old path is listed
- [x] T5 (task 2, scenario: Docs folder inside the app): `app/docs/page.tsx` is application code; `src/e2e/a.ts` is a test
- [x] T6 (task 2, scenario: Main spec edited directly): `openspec/specs/x/spec.md` is not docs, even with an extra docs pattern that matches it
- [x] T7 (task 2, scenario: Caller adds a pattern): the extra pattern applies, and other files are unaffected

### Dependency updates

- [x] T8 (task 3, scenario: Dependency versions only): each of the five dependency fields can change
- [x] T9 (task 3, scenario: Script changed in package.json): a changed `scripts` entry, an added file, a deleted file and invalid JSON all count as application changes
- [x] T10 (task 3, scenario: Dependency update with adapted code): only the source file is listed
- [x] T11 (task 3, scenario: Image tag bump): compose tag, `FROM` tag, digest, and a registry with a port all pass
- [x] T12 (task 3, scenario: Image tag bump): a tag bump plus a changed `command:` or `RUN` line fails
- [x] T13 (task 3, scenario: Image tag held in an ARG): passes for an `ARG` used by `FROM`; fails for an `ARG` that is not
- [x] T14 (task 3, scenario: Image replaced): a different image name fails

### Automated, archive and active-change rules

- [x] T15 (task 4, scenario: Sync PR): passes; one extra changed file makes it fail
- [x] T16 (task 4, scenario: Submodule changed by a person): fails
- [x] T17 (task 4, scenario: Archive PR): passes
- [x] T47 (task 4, scenario: Archive PR that also edits an active change): the active change is validated
- [x] T18 (task 4, scenario: Archive PR that also edits code): fails and lists the code file
- [x] T19 (task 4, scenario: Dependabot PR): passes even when it edits a file outside the patterns
- [x] T20 (task 4, scenario: Someone else pushed to a Dependabot PR): another author, an unverified commit, over 100 commits, and an API error each fall through to the next rule
- [x] T21 (task 4, scenario: Code with a valid change): the edited change is found by name; `archive` is never treated as a change
- [x] T22 (task 4, scenario: Change only deleted): no active change is found

### Entry point

- [x] T23 (task 5, scenario: Code with a valid change): the real CLI passes a valid fixture, and one with `skip_specs: true`
- [x] T24 (task 5, scenario: Invalid change): the CLI's errors appear in the output and the exit code is 1
- [x] T25 (task 5, scenario: Two changes, one invalid): both are validated and the invalid one is named
- [x] T26 (task 5, scenario: Code without a change): the message lists files and how to add a change, including `skip_specs: true`
- [x] T27 (task 5, scenario: Exempt PR still reports): exit code 0, the deciding rule is in the summary, and the CLI is not installed
- [x] T28 (task 5, scenario: CLI cannot be installed): fails with the setup-failure message
- [x] T29 (task 5, scenario: Untrusted input): file and change names with shell syntax, spaces and newlines are not executed
- [x] T30 (task 6, scenario: Untrusted input): the workflow declares read-only permissions, no secrets, and no `${{ }}` expression inside a `run:` block

### Unarchived report

- [x] T31 (task 7, scenario: Old active change): 8 days old is listed; exactly 7 days old is listed
- [x] T32 (task 7, scenario: Recent active change): 6 days old is not listed
- [x] T33 (task 7, scenario: Archived change): not listed
- [x] T34 (task 8, scenario: First unarchived change): one create call
- [x] T35 (task 8, scenario: List unchanged): no write calls
- [x] T36 (task 8, scenario: List changed): one update call, no create call
- [x] T37 (task 8, scenario: All changes archived): one comment and one close call
- [x] T38 (task 8, scenario: Nothing to report): no write calls
- [x] T39 (task 8, scenario: Marker copied by a person): that issue is untouched
- [x] T40 (task 8, scenario: Missing issue permission): a 403 fails the run and names `issues: write`
- [x] T41 (task 9, scenario: Missing issue permission): the workflow declares only the two permissions

### Docs, history and live runs

- [x] T42 (task 10, scenario: Exempt PR still reports): both README caller templates pass `actionlint`, and the gate template has no path or branch filter
- [x] T43 (task 11, scenario: Mixed exempt and application files): every failure in the 180-PR replay is a real application change
- [x] T44 (task 12, scenario: Base branch changed): live runs pass, fail, and re-run after a base-branch change
- [x] T45 (task 12, scenario: All changes archived): a live run creates the issue and a later one closes it
- [ ] T46 (caller PRs, scenario: Exempt PR still reports): `openspec / gate` passes on each caller PR
