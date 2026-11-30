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

| Script            | What it does                                              |
| ----------------- | --------------------------------------------------------- |
| `npm start`       | Dev server with API proxy                                 |
| `npm run build`   | Production build into `dist/openpos-frontend/browser`     |
| `npm test`        | Vitest unit tests, non-interactive (`ng test --watch=false`) |
| `npm run lint`    | ESLint (angular-eslint, import boundaries)                |
| `npm run format`  | Prettier write (`format:check` for CI)                    |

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

`.github/workflows/ci.yml`: `npm ci`, lint, test, build.
