// SPDX-License-Identifier: AGPL-3.0-or-later
import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { TerminalStore } from '@core/terminal/terminal.store';

export const deviceTokenInterceptor: HttpInterceptorFn = (req, next) => {
  const token = inject(TerminalStore).deviceToken();
  return next(token ? req.clone({ setHeaders: { 'X-Device-Token': token } }) : req);
};
