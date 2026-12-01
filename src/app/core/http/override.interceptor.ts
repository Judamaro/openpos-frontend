// SPDX-License-Identifier: AGPL-3.0-or-later
import { HttpInterceptorFn } from '@angular/common/http';
import { OVERRIDE_TOKEN } from '@core/api/api-context';

export const overrideInterceptor: HttpInterceptorFn = (req, next) => {
  const token = req.context.get(OVERRIDE_TOKEN);
  return next(token ? req.clone({ setHeaders: { 'X-Override-Token': token } }) : req);
};
