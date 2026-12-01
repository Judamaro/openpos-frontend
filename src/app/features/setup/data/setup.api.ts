// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { Currency, SetupRequest, SetupResult } from './models';

@Injectable({ providedIn: 'root' })
export class SetupApi {
  private readonly api = inject(ApiClient);

  currencies(): Observable<Currency[]> {
    return this.api
      .get<{ data: Currency[] }>('/setup/currencies', { skipAuth: true, skipErrorToast: true })
      .pipe(map((r) => r.data));
  }

  submit(body: SetupRequest): Observable<SetupResult> {
    return this.api.post<SetupResult>('/setup', body, { skipAuth: true, skipErrorToast: true });
  }
}
