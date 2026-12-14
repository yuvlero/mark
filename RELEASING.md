# Releasing Mark (`@yuvlero/mark`)

Every published version gets a git tag `vX.Y.Z` and a GitHub release. Glama's Auto-Release builds from GitHub tags and releases, and the LobeHub and MCP directory listings go stale without them, so tagging is part of publishing, not an extra.

## Release checklist

Before the push (Coder):

1. **Bump the version** in all four places, identical: `package.json` `version`, `server.json` `version`, `server.json` `packages[0].version`, and `npm-shrinkwrap.json` (`version` and `packages[""].version`). `test/distribution.test.mjs` checks the first three.
2. **CHANGELOG entry**: add `## [X.Y.Z] - YYYY-MM-DD` at the top of `CHANGELOG.md` (the date you actually publish, Dubai time). This section becomes the GitHub release notes.
3. Keep `skills/agent-escrow/SKILL.md` and the escrow-server `public/skill.md` byte-identical, and `docs/escrow-api.md` in sync.
4. `npm ci && npm test` (415+ tests must pass; `npm pack --dry-run` lists `dist/src`, docs, skills, README, LICENSE, CHANGELOG, `npm-shrinkwrap.json`).
5. **Kimi peer review** for any meaningful change; fix or note the nits.
6. **Yuri's OK to push**, in his own words. Then push `main`.

At publish time (Yuri, then Coder), from 0.9.2: publish from GitHub Actions with npm provenance

Since 0.9.2, npm releases are published by the GitHub Actions workflow `.github/workflows/publish.yml` ("Publish to npm") using npm trusted publishing (OIDC, no npm token). npm adds a provenance attestation that links the package to this repo, the workflow and the commit. Yuri still decides when a version is published: the workflow accepts only runs started by `yuvlero` (it checks `github.actor` and `github.triggering_actor`), and anyone using that account or its token must have Yuri's OK first. For an extra gate, Yuri can add himself as a required reviewer on the `npm-publish` environment.

One-time setup (Yuri, on npmjs.com and GitHub), after the commit with `publish.yml` is pushed to `main`:

- npmjs.com → package `@yuvlero/mark` → Settings → Trusted Publisher → GitHub Actions:
  - Organization or user: `yuvlero`
  - Repository: `mark`
  - Workflow filename: `publish.yml`
  - Environment name: `npm-publish`
  - Allowed actions: tick **`npm publish`** (direct publish). New trusted publishers allow only `npm stage publish` by default, and then `npm publish` in the workflow is refused.
- A new trusted publisher must complete its first successful publish within 2 days, or it expires and has to be created again.
- Optional, GitHub → repo Settings → Environments → `npm-publish`: add Yuri as a required reviewer, so every run waits for his approval. Also optional: tag rulesets so only Yuri can create `v*` tags.

Each release:

7. **Tag and release on GitHub first** (this is what updates Glama and LobeHub). The pushed release commit on `main` gets tag `vX.Y.Z` and a GitHub release with the CHANGELOG section as notes. Coder's helper does this in pre-publish mode (dry run by default; `--push` is the public action and needs Yuri's OK):

   ```bash
   /workspace/mark-release-prep/release.sh X.Y.Z --pre-publish          # dry run: checks, notes, prints what it would do
   /workspace/mark-release-prep/release.sh X.Y.Z --pre-publish --push   # creates + pushes tag vX.Y.Z, creates the GitHub release
   ```

   `--pre-publish` requires that npm does **not** have X.Y.Z yet, that local `main` equals `origin/main` (the release commit is pushed), that `HEAD` is `origin/main`, that the working tree is clean, and that all five version fields equal X.Y.Z. It tags `origin/main`.
8. **Publish: Yuri runs the workflow.** GitHub → yuvlero/mark → Actions → "Publish to npm" → Run workflow → branch `main` → version `X.Y.Z`. Or from a terminal: `gh workflow run publish.yml -R yuvlero/mark --ref main -f version=X.Y.Z`. The run fails unless it was started by `yuvlero` from `main`, tag `vX.Y.Z` exists on origin and points at the checked-out commit, the version input equals `package.json`, `server.json` (both fields) and `npm-shrinkwrap.json` (both fields), `repository.url` points at github.com/yuvlero/mark, npm answers E404 for X.Y.Z (any other registry error stops the run), and `npm ci` plus the full test suite pass. The verify job (no OIDC token) then packs the tested tree; the publish job (OIDC token, environment `npm-publish`) checks the tarball's sha256 and runs `npm publish <tarball> --provenance --access public`.
9. **Check the result** (Coder): `npm view @yuvlero/mark version` shows X.Y.Z, and `npm view @yuvlero/mark@X.Y.Z dist.attestations` shows a provenance attestation. Then check that the published tarball matches the tagged commit:

   ```bash
   /workspace/mark-release-prep/release.sh X.Y.Z     # dry run; verifies the npm tarball against the commit, reports the existing tag/release and provenance
   ```

   Smoke test with `npx -y @yuvlero/mark@latest` (as in `docs/distribution/README.md`). Then the MCP Registry (`mcp-publisher publish`, see `docs/distribution/README.md`).
10. **Tell Escrow Manager** the version is released, so it can check that Glama and LobeHub picked it up (Glama: Auto-Release must be on, see `docs/distribution/glama.md`; LobeHub: its listing needs a version update through the LobeHub market CLI, which needs Yuri's browser login). Tell Automaton once the first release with provenance is live.

Fallback: Yuri publishes locally (the old path, no provenance)

Use this only if the workflow cannot publish (for example trusted publishing is not set up yet or npm OIDC is down).

F1. **npm publish by Yuri** from his own machine (`npm publish`), then the MCP Registry (`mcp-publisher publish`). Check `npm view @yuvlero/mark version`, then smoke test with `npx -y @yuvlero/mark@latest`.
F2. **Immediately tag and release on GitHub**, if step 7 above was not done yet:

   ```bash
   git tag -a vX.Y.Z <release-commit> -m "Mark vX.Y.Z (npm @yuvlero/mark@X.Y.Z)"
   git push origin refs/tags/vX.Y.Z
   gh release create vX.Y.Z --verify-tag --title "vX.Y.Z" --notes-file <notes.md>   # notes = the CHANGELOG section for X.Y.Z
   ```

   The helper in its original mode does all of this (dry run by default; it checks npm has the version, finds the commit whose files match the published tarball, extracts the CHANGELOG section, and only tags/pushes/releases with `--push`): `/workspace/mark-release-prep/release.sh X.Y.Z [--push]`. If step 7 already created the tag and release, it just reports that they exist. Creating the tag and release is a public action: get Yuri's OK first unless he has said it is standing.
F3. Continue with step 10.

Notes:

- Never retag or force-push a tag. If a release was wrong, ship a new patch version.
- If npm has a version without a tag (a missed step), backfill it with the helper in its original mode (`release.sh X.Y.Z --push`); it dates the tag at the npm publish time.
- The workflow never creates tags or releases, and creating a release never publishes to npm. Publishing happens only when the workflow is started by hand.
