# OpenPOS Frontend

Angular 22 web client for [OpenPOS](https://github.com/Judamaro/openpos-backend) (open-source point of sale). Zoneless, standalone components, signals, PrimeNG 22 (Aura preset, light/dark), Transloco (es/en), Vitest.

License: AGPL-3.0-or-later.

## Requirements

- Node.js LTS (>= 22) and npm. With [fnm](https://github.com/Schniz/fnm): `fnm install --lts`.
- A running OpenPOS backend on `http://localhost:8080` for development (see the backend README).

## Install and run

```bash
npm ci
npm start          # ng serve with proxy.conf.json: /api and /health -> http://localhost:8080
```

Open http://localhost:4200.

| Script                 | What it does                                                 |
| ---------------------- | ------------------------------------------------------------ |
| `npm start`            | Dev server with API proxy                                    |
| `npm run build`        | Production build into `dist/openpos-frontend/browser`        |
| `npm test`             | Vitest unit tests, non-interactive (`ng test --watch=false`) |
| `npm run e2e`          | Playwright E2E (needs the backend, see below)                |
| `npm run lint`         | ESLint (angular-eslint, import boundaries)                   |
| `npm run format`       | Prettier write for the whole repository                      |
| `npm run format:check` | Prettier check for the whole repository (CI)                 |

## Architecture (feature-first)

```
src/app/
  core/      singletons, no business UI: api (ApiClient, ProblemDetails/ApiError, CursorPage),
             http (functional interceptors), auth (AuthStore, guards), terminal (TerminalStore),
             settings, i18n, theme, layout (auth / shell / pos layouts)
  shared/    ui (page-header, empty-state, money-input, status-tag), pipes (money, qty, dateTz, authImage),
             util (uuid7, decimal, download, poll)
  features/<x>/
    <x>.routes.ts   lazy routes (loadChildren) with permission guards
    data/           <x>.api.ts (pure HTTP, typed) + models.ts (snake_case DTOs = backend)
    state/          <x>.store.ts (signalStore or signal service)
    pages/          routable (smart) components
    components/     presentational components (input()/output(), OnPush)
```

Rules, enforced by ESLint (`eslint-plugin-boundaries`, see `eslint.config.js`):

- A feature never imports another feature. Shared code moves up to `shared/` (or `core/`).
- `core/` and `shared/` never import from `features/`.
- Use the aliases `@core/*`, `@shared/*`, `@env/*` across layers; relative imports inside a feature.
- Standalone components, `ChangeDetectionStrategy.OnPush`, signals, `input()`/`output()`, `@if`/`@for`, `inject()`.
- Every user-facing string is an i18n key (`public/i18n/{es,en}.json`).

## API conventions

- JSON is snake_case. **Money, quantities and rates are strings** (money 4 decimals, quantity 3, rate 6). Never use `number` for money; use `shared/util/decimal.ts` (big.js) for arithmetic and the `money` / `qty` pipes for display. The currency's minor units (COP = 0) only affect display.
- **`If-Match`**: PUT/PATCH and sale mutations need the entity version: `api.patch(url, body, { version })` sends `If-Match: "<version>"` (428 if missing, 412 if stale).
- **`Idempotency-Key`**: required on sale creation/completion/void, cash sessions and movements, stock adjustments, imports. `api.post(url, body, { idempotencyKey: true })` generates a UUID v7; keep and reuse the same key when retrying the same operation.
- **UUID v7** for every client-generated id (`uuid7()` in `shared/util/uuid7.ts`).
- **Supervisor override**: `{ overrideToken }` sends `X-Override-Token` (single use, 60 s).
- Errors are RFC 9457 problems normalised to `ApiError` (`code`, `fieldErrors`, `requestId`, `extra('existing_id')`). The error interceptor toasts them unless `{ skipErrorToast: true }`; 423 `SETUP_REQUIRED` redirects to `/setup`; 503 shows a maintenance toast.
- Auth: Bearer from `AuthStore`; on 401 a single shared `POST /auth/refresh` is performed and the request retried once; refresh failure clears the session and goes to `/auth/login`. Refresh token lives in `localStorage['openpos.auth']`, device info in `localStorage['openpos.device']`.
- Pagination: `{ data, next_cursor }` (`CursorPage<T>`).

## Docker

```bash
# 1. backend (its own compose project, default name "openpos" => network "openpos_default")
(cd ../openpos-backend && docker compose up -d)
# 2. web: nginx serves the build and proxies /api and /health to http://api:8080
docker compose up --build        # http://localhost:${WEB_PORT:-4200}
```

`docker-compose.yml` joins the backend network as an **external** network. If your backend project has another name, set `OPENPOS_BACKEND_NETWORK` (e.g. `OPENPOS_BACKEND_NETWORK=myproject_default`) and make sure the backend API service is reachable as `api` on that network. The backend repository is never modified.

## CI

`.github/workflows/ci.yml` has two jobs:

- `build`: `npm ci`, `format:check` (`prettier --check .`), `lint`, `test` (Vitest) and the production build.
- `e2e`: checks out the backend repository, starts it with its own `docker-compose.yml` on a clean database
  (`BACKUPS__ENCRYPTIONKEY` set so backups work), installs Chromium and runs `npx playwright test`.

Bundle budgets live in `angular.json` (initial: warning 1.25 MB, error 2 MB; component styles: 4 kB / 8 kB).

## End-to-end tests (Playwright)

The E2E suite (`e2e/`) drives a real browser against the dev server and the real backend. It needs the OpenPOS
backend running on `http://localhost:8080` with a **clean database** (the first test performs the first-run setup
wizard and pairs the browser as Terminal 1; later tests sign in with the PIN created there). Start the backend with
its own Docker compose (`docker compose up -d` in the backend repository, with `BACKUPS__ENCRYPTIONKEY` set to a base64
32-byte key if you want the backup tests to run) using a fresh volume, then:

```bash
npx playwright install chromium   # once
npm run e2e                       # starts `npm start` automatically (or reuses a running one)
npx playwright test --list        # list the tests without running them
```

Set `E2E_BASE_URL` to test an already deployed frontend (the `webServer` is still started unless `CI` is unset and
port 4200 is busy). Reset the backend volume between runs: the setup test only succeeds on a fresh installation.

## Session, terminal and override conventions

- Session: `SessionService` (login, PIN login, logout, switch cashier, restore). The refresh token is restored in an
  app initializer before the router runs the guards. Guards: `setupGuard`, `authGuard`, `mustChangePasswordGuard`,
  `guestGuard`, `pairedGuard`, `permissionGuard('perm')`.
- Terminal: paired browsers lock after `IDLE_LOCK_MINUTES` of inactivity and send a heartbeat every 60 s
  (`core/config/session.config.ts`).
- Supervisor override: wrap mutations in `withOverride(...)` (see `core/override/override.service.ts`); create the
  `Idempotency-Key` outside the callback so the retry reuses it.
- Server validation errors: `applyApiErrors(form, apiError)` from `@shared/forms/form-error-mapper`, rendered with
  `<app-field-error [control]="...">`.

## Accessibility and responsive design

- Target: WCAG 2.1 AA in both themes. `e2e/a11y.spec.ts` runs axe-core (`@axe-core/playwright`) on login, dashboard,
  POS, cash, catalog, sales, customers, reports and admin in the light and the dark theme and fails on critical or
  serious violations (`npx playwright test e2e/a11y.spec.ts`).
- Status colors come from the tokens `--app-danger-text`, `--app-warn-text`, `--app-success-text`, `--app-info-text`
  (`src/styles.scss`) and the preset overrides in `core/theme/openpos-preset.ts` (AA contrast for primary/severity
  buttons and messages). Do not use `--p-*-500` shades for text.
- Icon-only buttons need `[ariaLabel]`, every input needs a `<label for>` or an `aria-label`, tables use
  `styleClass="stack-table"` with `data-label` cells (cards below 768 px), dialogs use `[breakpoints]="DIALOG_BREAKPOINTS"`
  (full screen below 768 px). `FocusReturnService` returns focus to the opener when a modal closes; the shell has a
  skip link to the main region.
- Layouts are checked at 360, 768, 1280 and 1920 px: the sidebar is a drawer below 992 px, tables stack below 768 px and
  scroll horizontally in between.

## Platform screens (admin)

`/admin/audit` (filters, cursor pagination, before/after diff, verify chain, CSV/PDF export with export jobs),
`/admin/backups` (create, download, restore with the typed confirmation, schedule and retention),
`/admin/export-all` (full data export job, optional password), `/admin/api-keys` (the secret is shown once, never stored),
`/admin/printing` and `/admin/printing/templates/:id` (printers, Mustache template editor with a variable reference and a
server-side preview). The MVP story checklist is in [docs/mvp-stories-checklist.md](docs/mvp-stories-checklist.md).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md).
