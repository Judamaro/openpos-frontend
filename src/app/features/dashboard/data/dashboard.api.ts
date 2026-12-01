// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { DashboardData, DashboardPeriod } from './dashboard.models';

@Injectable({ providedIn: 'root' })
export class DashboardApi {
  private readonly api = inject(ApiClient);

  /** `branch_id` omitted = every branch the user may see (the backend answers 403 for a branch outside the scope). */
  get(period: DashboardPeriod, branchId: string | null): Observable<DashboardData> {
    return this.api.get<DashboardData>('/dashboard', {
      params: { period, branch_id: branchId },
      skipErrorToast: true,
    });
  }
}
