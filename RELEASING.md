# Releasing

n8n only verifies community nodes published from GitHub Actions with an npm provenance statement (required since May 1, 2026). Releases therefore have two halves: a local `npm run release` that bumps the version, writes the changelog, tags and pushes, and the `Publish` workflow (`.github/workflows/publish.yml`) that the pushed tag starts, which lints, builds and runs `npm publish` with provenance.

## One-time setup

1. Create the public GitHub repository and push `main`. The `repository.url`, `bugs.url` and `author` in `package.json` must match it and the npm account that publishes (n8n checks both).
2. Publish the first version, so the npm package exists. Trusted Publishing can only be set up on an existing package, so for the very first release use option B below, then switch.
3. Choose how the workflow authenticates to npm:
   - **A. Trusted Publishing (recommended, no secret):** on npmjs.com open the package's **Settings > Publish access > Trusted Publishers**, add **GitHub Actions** with the repository owner, the repository name and the workflow file `publish.yml`. Leave the `NPM_TOKEN` secret unset.
   - **B. Token:** create a granular access token on npmjs.com limited to this package with read and write access, and store it as the `NPM_TOKEN` Actions secret of the repository. Delete the secret once Trusted Publishing works.

## Each release

1. Make sure `main` is clean, pushed and green in CI.
2. Run `npm test` and `npm run lint` locally.
3. Run `npm run release`. It runs lint and build, asks for the version bump, updates `CHANGELOG.md` with `auto-changelog` (pinned in `devDependencies`, so `npx` uses the local copy), commits, tags (`0.2.0`, no `v`), pushes, and creates a GitHub release. The GitHub release step needs a `GITHUB_TOKEN` in the environment or opens a browser form instead.
4. The tag starts the **Publish** workflow. Check that it passes and that the npm page shows the provenance badge.

Never publish with `npm publish` from your machine: `prepublishOnly` blocks it, and a package without provenance can't be verified.

## Verification

After a release with provenance:

1. Run `npx @n8n/scan-community-package@<exact version> n8n-nodes-ytranscript-api` (pin a version published more than 48 hours earlier) and fix anything it reports.
2. Submit the package at [creators.n8n.io/nodes](https://creators.n8n.io/nodes). Review takes up to four weeks.

## Updating the tooling

All dev dependencies are pinned to exact versions. To update one, check its publish date and changelog, pick a version published more than 48 hours ago, change the exact version in `package.json`, run `npm install --ignore-scripts`, and run `npm test` and `npm run lint`. `@n8n/node-cli` must stay at 0.23.0 or later for provenance support.

The GitHub Actions in `.github/workflows` are pinned to full commit SHAs, with the tag in a comment. To update one, look up the new tag's commit (`git ls-remote https://github.com/actions/checkout refs/tags/v7.0.1`) and replace both.

Install with `--ignore-scripts`: the n8n CLI pulls in `isolated-vm`, whose native install script isn't needed to build, lint or test this package.
