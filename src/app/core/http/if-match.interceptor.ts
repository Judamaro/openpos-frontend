// SPDX-License-Identifier: AGPL-3.0-or-later
import { HttpInterceptorFn } from '@angular/common/http';
import { IF_MATCH } from '@core/api/api-context';

/** Formats the entity version as a strong ETag: `If-Match: "<version>"`. */
export const ifMatchInterceptor: HttpInterceptorFn = (req, next) => {
  const version = req.context.get(IF_MATCH);
  return next(version !== null ? req.clone({ setHeaders: { 'If-Match': `"${version}"` } }) : req);
};
