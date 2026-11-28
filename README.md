# Safe Branch Cleanup

[![Tests](https://github.com/manthrix/safe-branch-cleanup/actions/workflows/test.yml/badge.svg)](https://github.com/manthrix/safe-branch-cleanup/actions/workflows/test.yml)
[![GitHub Marketplace](https://img.shields.io/badge/Marketplace-Safe%20Branch%20Cleanup-blue?logo=github)](https://github.com/marketplace/actions/safe-branch-cleanup)
[![Release](https://img.shields.io/github/v/release/manthrix/safe-branch-cleanup)](https://github.com/manthrix/safe-branch-cleanup/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
![Dependencies: none](https://img.shields.io/badge/dependencies-none-brightgreen)

A GitHub Action that deletes old branches — **but only when their work is fully merged**.

GitHub's built-in "Automatically delete head branches" setting deletes a branch as soon as its
pull request is merged. That can be risky: on repositories without branch protection it also
deletes long-lived branches such as `staging` or `develop` after a release pull request, and it
never cleans up branches that were merged before you turned it on.

Safe Branch Cleanup checks each branch first and leaves anything it isn't sure about.

![Example dry run: 8 branches, 3 would be deleted](docs/demo.svg)

_Example dry run on a repository with 8 branches. Kept: `main` (default branch), `staging` (on the keep list), a
branch with an open pull request, one whose pull request was closed without merging, and one
that got new commits after its merge._

## Why use this?

|                                                          | GitHub's auto-delete setting | Safe Branch Cleanup |
| -------------------------------------------------------- | :--------------------------: | :-----------------: |
| Deletes a feature branch after its pull request merges   |              ✅              |         ✅          |
| Keeps `staging` / `develop` after a release pull request |    ❌ (unless protected)     |         ✅          |
| Cleans up branches merged before it was turned on        |              ❌              |         ✅          |
| Handles squash and rebase merges                         |              ✅              |         ✅          |
| Dry run to preview first                                 |              ❌              |         ✅          |

- **Safe by default:** when in doubt, the branch stays.
- **No dependencies:** one small Node.js script, easy to read before you trust it.
- **Tested:** unit tests run on Node.js 20, 22 and 24 for every change.
- **Undo is easy:** any deleted branch can be restored from its pull request page.

## Used by

- [manthrix.com](https://manthrix.com) (Manthrix Industries) — after every merge into `staging`
  and as a weekly sweep.

Using it too? Open an issue or pull request to add your project here.

## What gets deleted

A branch is deleted **only when all of these are true**:

1. It is not the default branch, not the base branch, not protected, and not on your keep list.
2. It has no open pull request.
3. It had at least one **merged** pull request (from this repository — forks are ignored).
4. Its latest commit is already inside the base branch, or is exactly the commit that pull
   request merged (so squash and rebase merges are handled too).

Everything else stays: work in progress, branches that never had a pull request, pull requests
closed without merging, and branches that got new commits after their merge.

A deleted branch can always be restored from its pull request page (**Restore branch**).

## Usage

Create `.github/workflows/branch-cleanup.yml`:

```yaml
name: Branch cleanup

on:
  pull_request:
    types: [closed] # after every merge
  schedule:
    - cron: "47 21 * * 0" # weekly sweep
  workflow_dispatch:
    inputs:
      dry_run:
        description: "Only list what would be deleted"
        type: boolean
        default: true

permissions:
  contents: write
  pull-requests: read

concurrency:
  group: branch-cleanup
  cancel-in-progress: false

jobs:
  cleanup:
    if: github.event_name != 'pull_request' || github.event.pull_request.merged == true
    runs-on: ubuntu-latest
    steps:
      - uses: manthrix/safe-branch-cleanup@v1.0.0
        with:
          keep-branches: staging, develop
          dry-run: ${{ github.event_name == 'workflow_dispatch' && inputs.dry_run }}
```

Tip: run it once from the **Actions** tab with _dry run_ ticked to see what it would delete.

## Inputs

| Input           | Default                   | Meaning                                                              |
| --------------- | ------------------------- | -------------------------------------------------------------------- |
| `token`         | `${{ github.token }}`     | Token with `contents: write` and `pull-requests: read`.              |
| `base-branch`   | the repo's default branch | Merged work must be inside this branch before its branch is deleted. |
| `keep-branches` | (none)                    | Names never deleted (comma, space or newline separated).             |
| `dry-run`       | `false`                   | `true` only lists what would be deleted.                             |

The default branch and the base branch are always kept.

## Running it without the Action

Requires Node.js 20 or newer. No dependencies.

```sh
GITHUB_TOKEN=... GITHUB_REPOSITORY=owner/repo DRY_RUN=true node src/cleanup.mjs
```

Optional: `BASE_BRANCH`, `KEEP_BRANCHES`, and `GITHUB_API_URL` for GitHub Enterprise Server.

## Good to know

- Temporary GitHub server errors (5xx) are retried up to 3 times; one failed delete doesn't stop
  the rest, and the next run tries again.
- Deletes made with the default `GITHUB_TOKEN` don't trigger other workflows.

## Development

```sh
npm test
```

## Maintainer

Maintained by [@Mr-Aman-Anuragi](https://github.com/Mr-Aman-Anuragi) (Aman Anuragi, Manthrix).
Questions and ideas are welcome — please open an issue. Want to help? See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE) © Manthrix Industries Private Limited. Security reports: see [SECURITY.md](SECURITY.md).
