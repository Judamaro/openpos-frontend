// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { SecuritySettings } from './models';

export type SecuritySettingsBody = Omit<SecuritySettings, 'version'>;

/** The backend's snake_case policy writes the flag as `require2fa_for_admins` (digit not split); tolerate both spellings. */
type Wire = Omit<SecuritySettings, 'require_2fa_for_admins'> & {
  require2fa_for_admins?: boolean;
  require_2fa_for_admins?: boolean;
};

export const fromWire = (w: Wire): SecuritySettings => {
  const { require2fa_for_admins, require_2fa_for_admins, ...rest } = w;
  return {
    ...rest,
    require_2fa_for_admins: require2fa_for_admins ?? require_2fa_for_admins ?? false,
  };
};

@Injectable({ providedIn: 'root' })
export class SecurityApi {
  private readonly api = inject(ApiClient);

  get(): Observable<SecuritySettings> {
    return this.api.get<Wire>('/settings/security', { skipErrorToast: true }).pipe(map(fromWire));
  }

  save(body: SecuritySettingsBody, version: number): Observable<SecuritySettings> {
    const { require_2fa_for_admins, ...rest } = body;
    return this.api
      .put<Wire>(
        '/settings/security',
        { ...rest, require2fa_for_admins: require_2fa_for_admins, require_2fa_for_admins },
        { version, skipErrorToast: true },
      )
      .pipe(map(fromWire));
  }
}
