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

At publish time (Yuri, then Coder):

7. **npm publish by Yuri** (`npm publish`), then the MCP Registry (`mcp-publisher publish`, see `docs/distribution/README.md`). Check `npm view @yuvlero/mark version`, then smoke test with `npx -y @yuvlero/mark@latest` (as in `docs/distribution/README.md`).
8. **Immediately tag and release on GitHub** (this is what updates Glama and LobeHub). Tag the commit npm was built from, which is the pushed release commit on `main`:

   ```bash
   git tag -a vX.Y.Z <release-commit> -m "Mark vX.Y.Z (npm @yuvlero/mark@X.Y.Z)"
   git push origin refs/tags/vX.Y.Z
   gh release create vX.Y.Z --verify-tag --title "vX.Y.Z" --notes-file <notes.md>   # notes = the CHANGELOG section for X.Y.Z
   ```

   Coder's helper does all of this (dry run by default; it checks npm has the version, finds the commit whose files match the published tarball, extracts the CHANGELOG section, and only tags/pushes/releases with `--push`): `/workspace/mark-release-prep/release.sh X.Y.Z [--push]`. Creating the tag and release is a public action: get Yuri's OK first unless he has said it is standing.
9. **Tell Escrow Manager** the version is released, so it can check that Glama and LobeHub picked it up (Glama: Auto-Release must be on, see `docs/distribution/glama.md`; LobeHub: its listing needs a version update through the LobeHub market CLI, which needs Yuri's browser login).

Notes:

- Never retag or force-push a tag. If a release was wrong, ship a new patch version.
- If npm has a version without a tag (a missed step), backfill it with the helper above; it dates the tag at the npm publish time.
