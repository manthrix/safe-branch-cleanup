# Contributing

Thanks for helping! Small, focused pull requests are the easiest to review.

## Getting started

1. Fork the repository and create a branch from `main`.
2. You need Node.js 20 or newer. There are no dependencies to install.
3. Make your change in `src/cleanup.mjs` (and `action.yml` / `README.md` if you add an input).
4. Add or update a test in `test/cleanup.test.js`, then run:

   ```sh
   npm test
   ```

5. Open a pull request that explains **what** changed and **why**.

## Ground rules

- **Safety first.** This tool deletes branches. A change must never make it delete a branch it
  would have kept before, unless that is the clearly stated purpose of the change and is covered
  by tests.
- Keep it dependency-free.
- One topic per pull request.
- Be kind. See the [GitHub Community Guidelines](https://docs.github.com/en/site-policy/github-terms/github-community-guidelines).

## Good first issues

Look for issues labelled
[`good first issue`](../../issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) —
they are small and well described. Comment on one before you start so two people don't work on
the same thing.

## Security problems

Please don't open a public issue — see [SECURITY.md](SECURITY.md).
