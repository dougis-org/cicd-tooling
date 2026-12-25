# openspec-pr-gate Specification

## Purpose

Defines which pull requests must carry an OpenSpec change, which are exempt, and how a reusable check in this repo reports the result to the repos that call it.

## Requirements

### Requirement: Application changes need a valid OpenSpec change

The gate SHALL fail a pull request that is not exempt unless it adds or edits files in at least one active `openspec/changes/<name>/` folder and every such change passes `openspec validate <name> --strict`.

#### Scenario: Code with a valid change

- **Given** a PR that edits `src/app.ts` and `openspec/changes/add-x/tasks.md`, and `add-x` is valid
- **When** the gate runs
- **Then** it passes and names `add-x`

#### Scenario: Code without a change

- **Given** a PR that edits only `src/app.ts`
- **When** the gate runs
- **Then** it fails and lists `src/app.ts`

#### Scenario: Invalid change

- **Given** a PR that edits `src/app.ts` and an active change that fails strict validation
- **When** the gate runs
- **Then** it fails and shows the validation errors

#### Scenario: Two changes, one invalid

- **Given** a PR that edits two active changes and one fails strict validation
- **When** the gate runs
- **Then** it fails and names the invalid change

#### Scenario: Change only deleted

- **Given** a PR that edits `src/app.ts` and only deletes files from an active change
- **When** the gate runs
- **Then** it fails, because the PR carries no active change

### Requirement: File-based exemptions

The gate SHALL pass a pull request without a change when every changed file is a test, CI, docs or dependency file, in any mix. Files under `openspec/` SHALL NOT count as any of these. A rename SHALL count as deleting the old path and adding the new one.

#### Scenario: Mixed exempt files

- **Given** a PR that edits `tests/a.test.ts`, `.github/workflows/ci.yml`, `README.md` and `package-lock.json`
- **When** the gate runs
- **Then** it passes and reports the file types it found

#### Scenario: Mixed exempt and application files

- **Given** a PR that edits `README.md` and `src/app.ts` and has no change
- **When** the gate runs
- **Then** it fails and lists only `src/app.ts`

#### Scenario: Code moved into a docs folder

- **Given** a PR that renames `src/app.ts` to `docs/app.ts`
- **When** the gate runs
- **Then** it fails and lists `src/app.ts`

#### Scenario: Docs folder inside the app

- **Given** a PR that edits `app/docs/page.tsx` and has no change
- **When** the gate runs
- **Then** it fails, because only the root `docs/` folder counts as docs

#### Scenario: Main spec edited directly

- **Given** a PR that edits only `openspec/specs/x/spec.md`
- **When** the gate runs
- **Then** it fails

#### Scenario: Caller adds a pattern

- **Given** a caller that passes `vitest.config.ts` as an extra test pattern
- **When** a PR edits only that file
- **Then** the gate passes

### Requirement: Dependency-only updates are decided by content

The gate SHALL treat `package-lock.json` as a dependency file, `package.json` as one only when nothing outside its dependency fields changes, and a Dockerfile or compose file as one only when nothing but image tags or digests changes.

#### Scenario: Dependency versions only

- **Given** a PR that changes only versions under `dependencies` in `package.json`, and `package-lock.json`
- **When** the gate runs
- **Then** it passes

#### Scenario: Script changed in package.json

- **Given** a PR that changes `dependencies` and `scripts` in `package.json`
- **When** the gate runs
- **Then** it fails and lists `package.json`

#### Scenario: Dependency update with adapted code

- **Given** a PR that updates `package.json` dependencies and edits `src/app.ts`, with no change
- **When** the gate runs
- **Then** it fails and lists `src/app.ts`

#### Scenario: Image tag bump

- **Given** a PR that changes `image: mongo:7` to `image: mongo:8` in `docker-compose.yml`
- **When** the gate runs
- **Then** it passes

#### Scenario: Image tag held in an ARG

- **Given** a Dockerfile with `ARG NODE_VERSION=24.1.0` and `FROM node:${NODE_VERSION}-slim`
- **When** a PR changes only that `ARG` default
- **Then** the gate passes

#### Scenario: Image replaced

- **Given** a PR that changes `image: mongo:8` to `image: postgres:18`
- **When** the gate runs
- **Then** it fails and lists the compose file

### Requirement: Automated and archive pull requests are exempt

The gate SHALL pass sync PRs opened by the sync App that change only the submodule path, archive PRs that change only `openspec/changes/` and `openspec/specs/` and add files under `openspec/changes/archive/`, and Dependabot PRs whose commits are all verified commits by `dependabot[bot]`.

#### Scenario: Sync PR

- **Given** a PR opened by `cicd-submodule-sync[bot]` that changes only `.github/openspec-shared`
- **When** the gate runs
- **Then** it passes

#### Scenario: Submodule changed by a person

- **Given** a PR opened by a person that changes only `.github/openspec-shared`
- **When** the gate runs
- **Then** it fails

#### Scenario: Archive PR

- **Given** a PR that moves a change to `openspec/changes/archive/` and updates `openspec/specs/`
- **When** the gate runs
- **Then** it passes

#### Scenario: Archive PR that also edits an active change

- **Given** an archive PR that also adds or edits files in another active change
- **When** the gate runs
- **Then** it validates that active change

#### Scenario: Archive PR that also edits code

- **Given** an archive PR that also edits `src/app.ts`
- **When** the gate runs
- **Then** it fails and lists `src/app.ts`

#### Scenario: Dependabot PR

- **Given** a PR opened by `dependabot[bot]` whose commits are all verified and authored by it
- **When** the gate runs
- **Then** it passes

#### Scenario: Someone else pushed to a Dependabot PR

- **Given** a Dependabot PR with a commit by another author, or an unverified commit, that edits `src/app.ts`
- **When** the gate runs
- **Then** the remaining rules apply and it fails

### Requirement: The gate always reports a clear result

The gate SHALL report a pass or a fail on every pull request event it is called for. It SHALL state the rule that decided the result. On failure it SHALL list the files that need a change and say how to add one, including `skip_specs: true` for work that changes no specified behavior.

#### Scenario: Exempt PR still reports

- **Given** a docs-only PR
- **When** the gate runs
- **Then** the check completes as passed and is not skipped

#### Scenario: Base branch changed

- **Given** a PR that passed against one base branch
- **When** its base is changed so that the diff now contains application code and no change
- **Then** the gate runs again and fails

#### Scenario: CLI cannot be installed

- **Given** a PR that carries a change, and the npm registry is unavailable
- **When** the gate runs
- **Then** it fails with a message that says this is a setup failure and to re-run

### Requirement: The gate runs no pull request code

The gate SHALL run with read-only permissions and no secrets, SHALL NOT execute scripts or install dependencies from the pull request, and SHALL ignore PR titles, bodies and labels when deciding.

#### Scenario: Untrusted input

- **Given** a PR whose branch name, title and file names contain shell syntax
- **When** the gate runs
- **Then** none of it is executed, and the result depends only on the changed files, authors and commits
