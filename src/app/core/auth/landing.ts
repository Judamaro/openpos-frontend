// SPDX-License-Identifier: AGPL-3.0-or-later
import { AuthStore } from './auth.store';

/** First screen after sign-in: dashboard for managers, POS for cashiers. */
export function landingUrl(auth: AuthStore): string {
  if (auth.hasPermission('reports.dashboard.read')) return '/dashboard';
  if (auth.hasPermission('sales.create')) return '/pos';
  return '/dashboard';
}
