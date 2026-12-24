# Tasks

Process details (worktree, issue lifecycle, review, PR triage loop, archive) are defined in `skills/openspec-apply-change` and `skills/openspec-archive-change` in the `openspec-shared` repo. Follow them; do not restate them here.

Ownership: Implementer: assigned agent | Reviewer(s): repo owner | Required approvals: owner approves these artifacts before apply, and each PR before merge

## Preparation

- [x] Enter the change's worktree `.worktrees/openspec-pr-gate` and confirm the branch is pushed to remote

## Preflight

- [x] Confirm a separate Devin review session can be started. The owner approved it on 2026-12-24 in place of `pr-review-toolkit:review-pr` until TOOLS-10 and TOOLS-7 are built. If it cannot start, halt and tell the owner.
- [x] Install `actionlint` locally and confirm `actionlint --version` runs

## Execution

One item per task: state how completion is verified and which `tests.md` cases it satisfies. Write the failing test first.

- [x] Mark issue in-progress (apply skill, "Issue lifecycle")
- [ ] 1. Add `.github/workflows/test.yml`, which runs `node --test` and `actionlint` on PRs to this repo — verify: a deliberately failing test fails the job, then remove it; tests: T1
- [x] 2. Add `.github/actions/openspec-gate/`: list changed files from the merge commit and classify test, CI and docs files, including the extra-pattern inputs — verify: `node --test`; tests: T2 to T7
- [x] 3. Add dependency classification by content for `package.json`, `package-lock.json`, Dockerfiles and compose files — verify: `node --test`; tests: T8 to T14
- [x] 4. Add the sync, archive, Dependabot and active-change rules in the design's order — verify: `node --test`; tests: T15 to T22, T47
- [x] 5. Add the action entry point: pinned CLI install only when validation is needed, strict validation, job summary and error messages — verify: `node --test` with a stubbed CLI and one run with the real CLI; tests: T23 to T29
- [x] 6. Add `.github/workflows/openspec-gate.yml` (`workflow_call`) with inputs, read-only permissions and the job name `gate` — verify: `actionlint` is clean and no write permission or secret is declared; tests: T30
- [x] 7. Add `.github/actions/openspec-unarchived/`: find stale changes from git history — verify: `node --test` on a temporary repo with set commit dates; tests: T31 to T33
- [x] 8. Add create, update and close handling for the report issue — verify: `node --test` with a stubbed GitHub client; tests: T34 to T40
- [x] 9. Add `.github/workflows/openspec-unarchived.yml` (`workflow_call`) with `stale-days` and `contents: read`, `issues: write` — verify: `actionlint` is clean; tests: T41
- [x] 10. Document both workflows in `README.md`: rules, inputs, caller templates, the check name to require, the edge cases in the design — verify: both caller templates pass `actionlint`; tests: T42
- [x] 11. Compare results with history: run the classifier over the last 60 merged PRs in each consumer repo and review every failure by hand — verify: each failure is listed in the PR with its reason, and none is an exempt PR; tests: T43
- [x] 12. Sandbox run: call both workflows from temporary `sandbox/*` branches in this repo, with the action references pointed at the sandbox branch — verify: links to one passing and one failing gate run, a base-branch change that re-runs the gate, and an issue created then closed; tests: T44, T45

Reuse existing project code before writing new logic.

## Pre-Commit Code Review

- [x] Before every commit, run the `openspec-review-code` sub-agent and silently apply all clearly-correct findings, then re-run tests (first review covers the branch; later ones only changes since the last reviewed commit)

## Validation

- [x] Run `node --test`, `actionlint` and `openspec validate openspec-pr-gate --strict`. All must pass before any push.
- [ ] All tasks above marked complete

## PR and Merge

- [ ] Commit, push, open PR to `main` with `TOOLS-14` in the title
- [ ] Mark issue in-review
- [ ] Run the apply skill's PR triage loop (at most two fix iterations, then escalate)
- [ ] Enable auto-merge (never `--admin`) only after the triage loop is clean and the owner has approved the merge, then watch until `MERGED`
- [ ] Open one caller PR each in cookbook-tanstack, job-tracker and session-combat, adding both caller workflows — verify: the gate reports a pass on each caller PR (CI-only); tests: T46
- [ ] Apply is complete only when this PR and the three caller PRs are merged with every required CI check passing. Fix failures in code; never waive, lower, skip, or disable a check.

Blocking: CI failure, security finding, or unresolved review comment -> fix -> validate locally -> push -> re-check.

## Post-Merge

- [ ] Run `/opsx:archive` (spec sync, single-commit archive via doc-branch PR, worktree removal, branch prune)

## Workflow follow-up

- TOOLS-4: fix the shared spec template so new changes pass strict validation. Do this before the gate is required.
- Owner: make `openspec / gate` a required check in each repo after it has given correct results on real PRs.
- TOOLS-15: second reusable workflow that checks a PR's tests cover every scenario in its change.
