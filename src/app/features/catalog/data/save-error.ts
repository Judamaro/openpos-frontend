// SPDX-License-Identifier: AGPL-3.0-or-later
import { FormGroup } from '@angular/forms';
import { TranslocoService } from '@jsverse/transloco';
import { isApiError } from '@core/api/problem';
import { apiErrorMessage, isVersionConflict } from '@shared/forms/api-error-message';
import { applyApiErrors, applyCodeError } from '@shared/forms/form-error-mapper';

export interface SaveErrorResult {
  /** Banner text to show above the form, or `null` when the error was pinned to a field. */
  banner: string | null;
  /** The record changed on the server: the caller should reload it. */
  stale: boolean;
}

/**
 * Maps a failed save onto the form: validation `errors[]` and the given `code -> field path` pairs go to the
 * fields; anything else becomes a banner message (translated `apiErrors.<CODE>` when available).
 */
export function mapSaveError(
  form: FormGroup,
  e: unknown,
  i18n: TranslocoService,
  codeFields: Record<string, string> = {},
): SaveErrorResult {
  if (isVersionConflict(e)) return { banner: i18n.translate('admin.common.stale'), stale: true };
  if (isApiError(e)) {
    const { mapped, unmapped } = applyApiErrors(form, e);
    const pinned = applyCodeError(form, e, codeFields);
    if (unmapped.length || (!pinned && !mapped.length))
      return { banner: apiErrorMessage(i18n, e), stale: false };
    return { banner: null, stale: false };
  }
  return { banner: apiErrorMessage(i18n, e), stale: false };
}
