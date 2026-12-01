// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { BusinessSettings, BusinessSettingsPatch } from './models';

/** Accepted logo types / size (CFG-01): PNG, JPG, SVG up to 1 MB. */
export const LOGO_MAX_BYTES = 1024 * 1024;
export const LOGO_TYPES: readonly string[] = ['image/png', 'image/jpeg', 'image/svg+xml'];

/** `null` when the file is acceptable, otherwise the i18n error code (mirrors the backend codes). */
export function validateLogoFile(file: {
  size: number;
  type: string;
}): 'LOGO_TOO_LARGE' | 'LOGO_INVALID_TYPE' | null {
  if (!LOGO_TYPES.includes(file.type)) return 'LOGO_INVALID_TYPE';
  if (file.size > LOGO_MAX_BYTES) return 'LOGO_TOO_LARGE';
  return null;
}

@Injectable({ providedIn: 'root' })
export class BusinessApi {
  private readonly api = inject(ApiClient);

  get(): Observable<BusinessSettings> {
    return this.api.get<BusinessSettings>('/settings/business', { skipErrorToast: true });
  }

  patch(patch: BusinessSettingsPatch, version: number): Observable<BusinessSettings> {
    return this.api.patch<BusinessSettings>('/settings/business', patch, {
      version,
      skipErrorToast: true,
    });
  }

  /** Multipart `file` field. Returns the updated settings (logo asset ids). */
  uploadLogo(file: File): Observable<BusinessSettings> {
    const form = new FormData();
    form.append('file', file);
    return this.api.upload<BusinessSettings>('/settings/business/logo', form, {
      method: 'PUT',
      skipErrorToast: true,
    });
  }
}
