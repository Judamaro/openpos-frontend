// SPDX-License-Identifier: AGPL-3.0-or-later
import { HttpInterceptorFn } from '@angular/common/http';
import { IDEMPOTENCY_KEY } from '@core/api/api-context';

export const idempotencyInterceptor: HttpInterceptorFn = (req, next) => {
  const key = req.context.get(IDEMPOTENCY_KEY);
  return next(key ? req.clone({ setHeaders: { 'Idempotency-Key': key } }) : req);
};
