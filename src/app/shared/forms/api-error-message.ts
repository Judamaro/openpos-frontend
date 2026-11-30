// SPDX-License-Identifier: AGPL-3.0-or-later
import { TranslocoService } from '@jsverse/transloco';
import { isApiError } from '@core/api/problem';

/** True for a stale `If-Match` (412 / VERSION_MISMATCH): reload and tell the user someone else changed the record. */
export function isVersionConflict(e: unknown): boolean {
  return isApiError(e) && (e.status === 412 || e.code === 'VERSION_MISMATCH');
}

/**
 * Human message for a failed call: `apiErrors.<CODE>` when translated, else the backend detail/title, else a generic one.
 */
export function apiErrorMessage(i18n: TranslocoService, e: unknown): string {
  if (isApiError(e)) {
    if (e.status === 0) return i18n.translate('errors.network.detail');
    if (e.code) {
      const key = `apiErrors.${e.code}`;
      const t = i18n.translate(key);
      if (t !== key) return t;
    }
    return e.problem.detail ?? e.problem.title ?? i18n.translate('errors.generic.title');
  }
  return i18n.translate('errors.generic.title');
}
