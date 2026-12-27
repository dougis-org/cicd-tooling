# cicd-tooling

Shared, reusable CI/CD workflows.

Every reusable workflow takes an optional `runner` input, a Linux runner label that defaults to
`ubuntu-latest`. This includes `resolve-outdated-comments` and `wait-for-ai-reviews`.

## sync-openspec-shared

Reusable workflow `.github/workflows/sync-openspec-shared.yml`. It moves a
consumer repo's `openspec-shared` submodule pointer to upstream `main` through a
pull request, so it works on a `main` that requires pull requests and status
checks. It never pushes to `main`.

### How it works

1. Updates the submodule to upstream `main`. If the pointer is already current the
   run is a green no-op: no branch, commit or PR.
2. Rebuilds the branch `chore/sync-openspec-shared` from `main` with one commit
   (`chore: sync <path> to upstream main [ci-submodule-sync]`) that changes only the
   submodule path, and pushes it with `--force-with-lease`.
3. Opens a PR to `main` titled the same way, or updates the open one, and enables
   squash auto-merge. The PR merges once the repo's required checks pass.

Merging the sync PR triggers another run. That run is a green no-op when the pointer
is already current, and syncs the newer pointer when upstream moved in the meantime.
The sync PR is only ever looked up among same-repository branches, so a fork's
branch of the same name cannot be updated or auto-merged by this workflow.

### Inputs and secrets

| Name | Kind | Required | Description |
| --- | --- | --- | --- |
| `submodule-path` | input | no | Submodule path from the repo root. Default `.github/openspec-shared`. |
| `runner` | input | no | Linux runner label for the sync job. Default `ubuntu-latest`. |
| `app-id` | secret | yes | ID of the GitHub App that pushes the branch and opens the PR. |
| `app-private-key` | secret | yes | Private key (PEM) of that App. |

The secrets are required in practice: if either is missing the first step fails
before any git command. There is no fallback to `GITHUB_TOKEN`, because pushes and
PRs made with it do not trigger the required checks, so the PR would never merge.

### GitHub App setup

1. Create a dedicated GitHub App (for example `cicd-submodule-sync`) with
   repository permissions **Contents: Read and write** and **Pull requests: Read
   and write**. Nothing else.
2. Install it on each consumer repo.
3. Store the App ID and a generated private key as secrets the consumer can read
   (for example org secrets `SYNC_APP_ID` and `SYNC_APP_PRIVATE_KEY`, scoped to the
   consumer repos).
4. In each consumer repo, turn on **Allow auto-merge**. Squash merging must be
   allowed.

The token is minted per run, limited to the consumer repo, and valid for one hour.

### Caller template

```yaml
name: Sync openspec-shared

on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read

jobs:
  sync:
    uses: dougis-org/cicd-tooling/.github/workflows/sync-openspec-shared.yml@main
    secrets:
      app-id: ${{ secrets.SYNC_APP_ID }}
      app-private-key: ${{ secrets.SYNC_APP_PRIVATE_KEY }}
```

`secrets: inherit` also works when the secrets are named `app-id` and
`app-private-key`; with other names, pass them explicitly as above. The default
token only needs `contents: read`; callers that still grant `contents: write` keep
working but should downgrade. Callers use `@main`, so merge changes to this
workflow only after consumers have the App secrets.

## openspec-gate

Reusable workflow `.github/workflows/openspec-gate.yml`. It fails a pull request that
needs an OpenSpec change and has no valid one. It reads the PR's files but runs none of
its code, and it ignores PR titles and labels.

### Rules

The first rule that matches decides:

1. **Sync PR:** opened by the sync App and changes only the submodule path. Passes.
2. **Archive PR:** changes only `openspec/changes/` and `openspec/specs/`, and adds files
   under `openspec/changes/archive/`. Passes, unless it also adds to or edits an
   active change, which rule 5 then validates.
3. **Dependabot PR:** every commit is a verified Dependabot commit. Passes. If anyone
   else pushes to the branch, or it has over 100 commits, the next rules apply.
4. **Only exempt files,** in any mix. Passes. Exempt files are:
   - **Tests:** files in `test/`, `tests/`, `e2e/`, `__tests__/` or `__mocks__/` at any
     depth, and `*.test.*` or `*.spec.*`.
   - **CI:** `.github/workflows/` and `.github/actions/`.
   - **Docs:** the root `docs/` folder and any `*.md`.
   - **Dependencies:** `package-lock.json`; `package.json` when only `dependencies`,
     `devDependencies`, `peerDependencies`, `optionalDependencies` or `overrides`
     change; Dockerfiles and compose files when only image tags or digests change. An
     `ARG` default that only `FROM` lines use, as a tag, counts as an image tag.
5. **Adds or edits `openspec/changes/<name>/`:** each such change must pass
   `openspec validate <name> --strict`.
6. **Hotfix branch:** the PR's head branch starts with `hotfix/`. Passes without a change.
   A change the PR does carry is still validated under rule 5. Anyone who can name a PR's
   branch can use this, forks included, so check the branch name in review.
7. **Anything else** fails, and the job summary lists the files.

Files under `openspec/` are never exempt files. A rename counts as deleting the old path
and adding the new one. Tool configuration such as `vitest.config.ts` needs a change
unless the caller adds a pattern for it. Work that changes no specified behavior still
needs a change, with `skip_specs: true` in its `.openspec.yaml`.

### Inputs

| Name | Default | Description |
| --- | --- | --- |
| `runner` | `ubuntu-latest` | Linux runner label for the gate job. |
| `openspec-version` | `2.3.0` | Exact CLI version. Keep it in line with `openspec-shared`. |
| `sync-app-login` | `cicd-submodule-sync[bot]` | App that opens sync PRs. |
| `submodule-path` | `.github/openspec-shared` | Submodule path from the repo root. |
| `extra-test-patterns`, `extra-ci-patterns`, `extra-docs-patterns`, `extra-dependency-patterns` | empty | Extra globs, one per line. `*` stays in one folder and `**` crosses folders. |

### Caller template

```yaml
name: OpenSpec

on:
  pull_request:
    types: [opened, synchronize, reopened, edited]

permissions:
  contents: read
  pull-requests: read

jobs:
  openspec:
    uses: dougis-org/cicd-tooling/.github/workflows/openspec-gate.yml@main
```

To override the runner, pass `with: { runner: ubicloud-standard-2 }` on the caller job.

Do not add path or branch filters: a skipped required check leaves the PR waiting. Keep
`edited`, because changing a PR's base branch changes its diff.

To enforce the gate, make `openspec / gate` a required check. A PR can edit its own
caller workflow, so review changes to that file.

## openspec-unarchived

Reusable workflow `.github/workflows/openspec-unarchived.yml`. It lists changes in
`openspec/changes/` on the default branch whose last commit is at least `stale-days` old
(default 7). It keeps the list in one issue, which it closes when the list is empty.
Unfinished changes that nobody has touched for that long are listed too.

### Caller template

```yaml
name: OpenSpec unarchived changes

on:
  schedule:
    - cron: '17 14 * * *'
  workflow_dispatch:

permissions:
  contents: read
  issues: write

jobs:
  report:
    uses: dougis-org/cicd-tooling/.github/workflows/openspec-unarchived.yml@main
```

The report defaults to `ubuntu-latest`. To select another Linux runner, pass
`with: { runner: ubicloud-standard-2 }` on the caller job.

GitHub turns off scheduled workflows in public repos after 60 days without activity. Run
the workflow by hand or re-enable it if that happens.

## agent-attribution-check

Reusable workflow `.github/workflows/agent-attribution-check.yml`. It warns when a pull
request lacks the markers that identify which agent harness wrote it. It never fails the
job: findings are warning annotations and a job summary.

### Checks

- **Branch:** `<cc|oc|ag|devin|codex|copilot>/<lowercase-jira-key>-<slug>`, or
  `<cc|oc|ag|devin|codex|copilot>/no-ticket-<slug>`. Any `hotfix/` branch is also accepted.
- **Commits:** each has an `Agent: <claude-code|opencode|antigravity|devin|codex|copilot>`
  trailer.

Merge commits and commits authored by Dependabot are not checked, and a Dependabot PR's
branch name is not checked. The `chore/sync-openspec-shared` PR opened by the sync App is
skipped.

### Inputs

| Name | Default | Description |
| --- | --- | --- |
| `runner` | `ubuntu-latest` | Linux runner label for the attribution job. |
| `sync-app-login` | `cicd-submodule-sync[bot]` | App that opens sync PRs. |

### Caller template

```yaml
name: Agent attribution

on:
  pull_request:
    types: [opened, synchronize, reopened]

permissions:
  contents: read

jobs:
  attribution:
    uses: dougis-org/cicd-tooling/.github/workflows/agent-attribution-check.yml@main
```
