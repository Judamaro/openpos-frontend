# Contributing to OpenPOS Frontend

Thank you for helping. OpenPOS is licensed under the **AGPL-3.0-or-later**; by contributing you agree that your work is
distributed under that license. Please read the [Code of Conduct](CODE_OF_CONDUCT.md) first. Security problems are
reported privately as described in the backend's
[SECURITY.md](https://github.com/Judamaro/openpos-backend/blob/main/SECURITY.md). The general contribution guide, the
workflow and the review rules are shared with the backend:
[openpos-backend/CONTRIBUTING.md](https://github.com/Judamaro/openpos-backend/blob/main/CONTRIBUTING.md).

## Setup

```bash
npm ci
npm start            # dev server with the API proxy (backend on http://localhost:8080)
```

Requirements: Node.js LTS and npm; a running OpenPOS backend for manual testing and E2E (see the README).

## Before opening a pull request

All of these must be green (CI runs them):

```bash
npm run format:check   # prettier --check . (use `npm run format` to fix)
npm run lint           # ESLint: angular-eslint, import boundaries, no unused code
npm test               # Vitest unit tests
npm run build          # production build, within the bundle budgets
npx playwright test --list   # E2E specs must at least list; run them against a clean backend when you touch a flow
```

## Conventions

- **Feature-first architecture.** `features/<x>` never imports another feature; shared code goes to `shared/` or
  `core/` (enforced by `eslint-plugin-boundaries`). Each feature has `data/` (HTTP + DTOs), `state/`, `pages/` and
  `components/`.
- Standalone components, `ChangeDetectionStrategy.OnPush`, signals, `input()`/`output()`, typed reactive forms,
  `@if`/`@for`, PrimeNG components. Every file starts with `// SPDX-License-Identifier: AGPL-3.0-or-later`.
- **Wire types.** JSON is snake_case. Money, quantities and rates are decimal **strings**; every other number (retention
  days, paper width, hours...) is a JSON **number**. Add a unit test for the request body of every new endpoint call.
  Use the exact routes, fields, permissions and error codes of the backend; never invent them.
- **Mutations.** `If-Match` with the entity version for PUT/PATCH, `Idempotency-Key` (kept across retries, see
  `SubmitAttempt`) for documents, UUID v7 for client-generated ids, `withOverride(...)` for supervisor authorization.
- **i18n.** No literal user-facing strings: add the key to **both** `public/i18n/es.json` and `en.json`. Backend error
  codes get an `apiErrors.<CODE>` message.
- **Accessibility.** Label every input, give icon-only buttons an `[ariaLabel]`, keep text contrast AA in both themes
  (use the `--app-*-text` tokens), make dialogs responsive with `DIALOG_BREAKPOINTS`. See the README.
- **Tests.** Unit-test pure logic and wire shapes; E2E specs live in `e2e/` and run against the real backend.

## Commits

[Conventional Commits](https://www.conventionalcommits.org/) (`feat(pos): ...`, `fix(cash): ...`, `docs: ...`).
Keep pull requests small and rebased on `main`.

## Versioning and releases

The app follows [Semantic Versioning](https://semver.org/); `package.json` is the single source of the version.
The sidebar shows it at the bottom together with the commit it was built from (`v0.1.0 · abc1234`), generated at
build time by `scripts/build-info.mjs` (commit from `SOURCE_COMMIT` in Coolify, `GITHUB_SHA` in CI, or `git`).

To cut a release from an up-to-date `main`:

```bash
npm version patch   # fixes only: 0.1.0 -> 0.1.1
npm version minor   # new features: 0.1.0 -> 0.2.0
npm version major   # breaking changes: 0.1.0 -> 1.0.0
git push --follow-tags
```

`npm version` updates `package.json` and `package-lock.json`, commits `chore(release): vX.Y.Z` and creates the tag
`vX.Y.Z`. While the version is `0.x`, minor releases may still contain breaking changes.
