// SPDX-License-Identifier: AGPL-3.0-or-later
import { HttpInterceptorFn } from '@angular/common/http';
import { uuid7 } from '@shared/util/uuid7';

export const requestIdInterceptor: HttpInterceptorFn = (req, next) =>
  next(
    req.headers.has('X-Request-Id') ? req : req.clone({ setHeaders: { 'X-Request-Id': uuid7() } }),
  );
