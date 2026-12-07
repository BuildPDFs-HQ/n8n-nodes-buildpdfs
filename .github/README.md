# Workflows of the public mirror

These two workflows do **not** run in the pdfgen monorepo. GitHub reads workflows only from the root
`.github/workflows` of a repository, so `integrations/n8n/.github/workflows/*` is ignored there. This is on purpose:

- n8n verification needs an npm package published **with provenance** from GitHub Actions.
- npm makes provenance only for a **public** repository. pdfgen is private.
- A workflow in the monorepo root would run for the whole app repo. Putting it there gives nothing and risks a
  publish from the wrong place.

The files start to run when `integrations/n8n` becomes the root of the public mirror
`BuildPDFs-HQ/n8n-nodes-buildpdfs` (a `git subtree split`, see `docs/integrations/launch/n8n.md`). Nothing has to be
copied: the split puts `.github/workflows/` at the mirror's root.

| File | Runs on | Does |
|---|---|---|
| `workflows/n8n-ci.yml` | push to `main`, pull requests | `npm ci`, lint, build, smoke (load `dist/` from the `n8n` manifest), test, `@n8n/scan-community-package .` |
| `workflows/publish.yml` | a pushed tag like `0.1.1` | checks the tag is the `package.json` version and the commit is on `main`; `npm ci`, test, build, smoke, `npm run release` (in CI: lint, build, `npm publish` with provenance) |

## No secrets

There is no npm token and no repository secret. `publish.yml` signs in to npm with **Trusted Publishing** (OIDC,
`id-token: write`). Do not add an `NPM_TOKEN` secret.

1. **First version (0.1.0), by hand from the owner's laptop.** npm adds a trusted publisher only to a package that
   exists. In a clone of the mirror on `main`:
   ```bash
   npm login                     # the npm account with 2FA
   npm ci && npm test && npm run lint && npm run build && npm run smoke
   RELEASE_MODE=true npm publish --access public
   ```
   `RELEASE_MODE=true` is needed because `prepublishOnly` (`n8n-node prerelease`) stops a plain `npm publish`. This
   version has no provenance. Do not submit it to n8n.
2. **Trusted Publisher (once).** npmjs.com → package → Settings → Trusted Publishers → GitHub Actions → owner
   `BuildPDFs-HQ`, repository `@buildpdfs/n8n-nodes-buildpdfs`, workflow `publish.yml`, no environment. Then, in the same
   settings, set publishing access to "Require two-factor authentication and disallow tokens".
3. **Each later version, from CI.** In the mirror on `main`: `npm run release`. It bumps the version, writes the
   changelog, commits, tags and pushes; the tag starts `publish.yml`, which publishes with provenance. Submit the
   first CI version (0.1.1) to n8n.
