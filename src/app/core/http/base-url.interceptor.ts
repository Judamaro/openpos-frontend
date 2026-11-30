// SPDX-License-Identifier: AGPL-3.0-or-later
import { HttpInterceptorFn } from '@angular/common/http';
import { environment } from '@env/environment';

/** Prefixes root-relative request URLs (`/sales`) with the API base. Relative (`i18n/es.json`) and absolute URLs are left alone. */
export const baseUrlInterceptor: HttpInterceptorFn = (req, next) => {
  const base = environment.apiBaseUrl;
  if (req.url.startsWith('/') && !req.url.startsWith('//') && !req.url.startsWith(base + '/')) {
    return next(req.clone({ url: base + req.url }));
  }
  return next(req);
};
