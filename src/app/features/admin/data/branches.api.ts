// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import {
  Branch,
  PairingCode,
  Register,
  RegisterCashSettings,
  RegisterCashSettingsRequest,
  Terminal,
} from './models';

const OPTS = { skipErrorToast: true };

@Injectable({ providedIn: 'root' })
export class BranchesApi {
  private readonly api = inject(ApiClient);

  branches(): Observable<Branch[]> {
    return this.api.get<{ data: Branch[] }>('/branches', OPTS).pipe(map((r) => r.data));
  }

  registers(branchId?: string): Observable<Register[]> {
    return this.api
      .get<{ data: Register[] }>('/registers', { params: { branch_id: branchId }, ...OPTS })
      .pipe(map((r) => r.data));
  }

  terminals(registerId?: string): Observable<Terminal[]> {
    return this.api
      .get<{ data: Terminal[] }>('/terminals', { params: { register_id: registerId }, ...OPTS })
      .pipe(map((r) => r.data));
  }

  revokeTerminal(id: string): Observable<Terminal> {
    return this.api.post<Terminal>(`/terminals/${id}/revoke`, null, OPTS);
  }

  /** 8-character code valid for 10 minutes. */
  createPairingCode(registerId: string): Observable<PairingCode> {
    return this.api.post<PairingCode>(`/registers/${registerId}/pairing-codes`, null, OPTS);
  }

  cashSettings(registerId: string): Observable<RegisterCashSettings> {
    return this.api.get<RegisterCashSettings>(`/registers/${registerId}/cash-settings`, OPTS);
  }

  /** `If-Match` is the stored version, or 0 when the register has no stored settings yet. */
  saveCashSettings(
    registerId: string,
    body: RegisterCashSettingsRequest,
    version: number,
  ): Observable<RegisterCashSettings> {
    return this.api.put<RegisterCashSettings>(`/registers/${registerId}/cash-settings`, body, {
      version,
      ...OPTS,
    });
  }
}
