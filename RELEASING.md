# Releasing

n8n only verifies community nodes published from GitHub Actions with an npm provenance statement (required since May 1, 2026). Releases therefore have two halves: a local `npm run release` that bumps the version, writes the changelog, tags and pushes, and the `Publish` workflow (`.github/workflows/publish.yml`) that the pushed tag starts, which lints, builds and runs `npm publish` with provenance.

## One-time setup

1. Create the public GitHub repository and push `main`. The `repository.url`, `bugs.url` and `author` in `package.json` must match it and the npm account that publishes (n8n checks both).
2. Publish the first version, so the npm package exists. Trusted Publishing can only be set up on an existing package, so for the very first release use option B below, then switch.
3. Choose how the workflow authenticates to npm:
   - **A. Trusted Publishing (recommended, no secret):** on npmjs.com open the package's **Settings > Publish access > Trusted Publishers**, add **GitHub Actions** with the repository owner, the repository name and the workflow file `publish.yml`. Leave the `NPM_TOKEN` secret unset.
   - **B. Token:** create a granular access token on npmjs.com limited to this package with read and write access, and store it as the `NPM_TOKEN` Actions secret of the repository. Delete the secret once Trusted Publishing works.

**Done 2026-12-03.** 0.1.0 was published with a 7-day token (option B), then the trusted publisher was added (GitHub Actions, `nnnoel/n8n-nodes-ytranscript-api`, `publish.yml`, no environment, npm publish allowed), the `NPM_TOKEN` secret and the npm token were deleted, and 0.1.1 was the first tokenless release. Releases now need no secret. Things learned:

- `publishConfig.access` must be `public` in `package.json`: npm refuses to generate provenance for a new package otherwise.
- npm holds a brand-new package for a few minutes of review: the registry shows a `0.0.0-stage` placeholder until the real version is released. Nothing needs approving.
- A new trusted publisher is "pending validation" until one release goes through it, and lapses if none does within two days.
- npm limits a token's name to 40 characters and its description to 120.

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
