# cicd-tooling

Shared, reusable CI/CD workflows.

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
