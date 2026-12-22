# Git Conventions

- **Trunk-based** with short-lived branches off `main`: `feat/…`, `fix/…`, `chore/…`, `docs/…`, `refactor/…`, `test/…`, `ci/…`.
- **Conventional Commits** (https://www.conventionalcommits.org/): `type(scope): imperative summary`, for example `feat(api): add user invitation endpoint`, `fix(mobile): refresh token on 401 once`. Scopes: `api`, `mobile`, `db`, `infra`, `docs`, `deps`. Use `!` or a `BREAKING CHANGE:` footer for breaking changes.
- One logical change per commit. Commits compile and pass tests.
- Never commit: `.env`, keys/certificates, `node_modules`, build output, `.claude/settings.local.json`.
- Every PR has: a summary, linked PRD/story, a list of contract/schema changes, the test evidence (real command output), screenshots for UI, and a rollback notes section for migrations.
- Merge by squash (or rebase) after CI is green and review is approved.
- **Claude never** pushes, force-pushes, merges, rewrites published history, or tags a release without explicit user approval in the current context.
- Releases are tagged `vMAJOR.MINOR.PATCH` (SemVer). The mobile app version is managed separately (see the `release-management` skill).
