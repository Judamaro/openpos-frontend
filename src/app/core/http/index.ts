// SPDX-License-Identifier: AGPL-3.0-or-later
import { HttpInterceptorFn } from '@angular/common/http';
import { acceptLanguageInterceptor } from './accept-language.interceptor';
import { authInterceptor } from './auth.interceptor';
import { baseUrlInterceptor } from './base-url.interceptor';
import { deviceTokenInterceptor } from './device-token.interceptor';
import { errorInterceptor } from './error.interceptor';
import { idempotencyInterceptor } from './idempotency.interceptor';
import { ifMatchInterceptor } from './if-match.interceptor';
import { overrideInterceptor } from './override.interceptor';
import { requestIdInterceptor } from './request-id.interceptor';

/** Order matters: the error interceptor is outermost so it sees the final outcome (after the auth retry). */
export const HTTP_INTERCEPTORS_CHAIN: HttpInterceptorFn[] = [
  errorInterceptor,
  baseUrlInterceptor,
  acceptLanguageInterceptor,
  requestIdInterceptor,
  idempotencyInterceptor,
  ifMatchInterceptor,
  overrideInterceptor,
  deviceTokenInterceptor,
  authInterceptor,
];
