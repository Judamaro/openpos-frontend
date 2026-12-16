// SPDX-License-Identifier: AGPL-3.0-or-later
import { HttpContextToken } from '@angular/common/http';

/** Sets the `Idempotency-Key` header (UUID). */
export const IDEMPOTENCY_KEY = new HttpContextToken<string | null>(() => null);
/** Sets `If-Match: "<version>"` (optimistic concurrency). */
export const IF_MATCH = new HttpContextToken<number | string | null>(() => null);
/** Sets `X-Override-Token` (supervisor override, single use). */
export const OVERRIDE_TOKEN = new HttpContextToken<string | null>(() => null);
/** When true the error interceptor does not show a toast (the caller handles the error). */
export const SKIP_ERROR_TOAST = new HttpContextToken<boolean>(() => false);
/** When true no `Authorization` header is attached and 401 does not trigger a refresh. */
export const SKIP_AUTH = new HttpContextToken<boolean>(() => false);
/** The user the request was made for: after a 401 it is not replayed under another user's session. */
export const REQUEST_USER = new HttpContextToken<string | null>(() => null);
