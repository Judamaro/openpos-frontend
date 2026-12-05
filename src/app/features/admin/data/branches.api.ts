// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import {
  Branch,
  CreateBranchRequest,
  CreateRegisterRequest,
  PairingCode,
  Register,
  RegisterCashSettings,
  RegisterCashSettingsRequest,
  Terminal,
  UpdateBranchRequest,
  UpdateRegisterRequest,
} from './models';

const OPTS = { skipErrorToast: true };

/** CFG-04: branches, registers and terminals. Updates and status changes carry the record's `If-Match` version. */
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

  createBranch(body: CreateBranchRequest): Observable<Branch> {
    return this.api.post<Branch>('/branches', body, OPTS);
  }

  updateBranch(id: string, body: UpdateBranchRequest, version: number): Observable<Branch> {
    return this.api.patch<Branch>(`/branches/${id}`, body, { version, ...OPTS });
  }

  /** BRANCH_IS_MAIN and BRANCH_HAS_ACTIVE_REGISTERS refuse a deactivation. */
  setBranchActive(b: Branch, active: boolean): Observable<Branch> {
    return this.api.post<Branch>(`/branches/${b.id}/${active ? 'activate' : 'deactivate'}`, null, {
      version: b.version,
      ...OPTS,
    });
  }

  /** The previous main branch stops being it (the caller reloads the list). */
  makeMainBranch(b: Branch): Observable<Branch> {
    return this.api.post<Branch>(`/branches/${b.id}/make-main`, null, {
      version: b.version,
      ...OPTS,
    });
  }

  createRegister(body: CreateRegisterRequest): Observable<Register> {
    return this.api.post<Register>('/registers', body, OPTS);
  }

  updateRegister(id: string, body: UpdateRegisterRequest, version: number): Observable<Register> {
    return this.api.patch<Register>(`/registers/${id}`, body, { version, ...OPTS });
  }

  /** Deactivating revokes the register's terminals; REGISTER_HAS_OPEN_SESSION refuses it. */
  setRegisterActive(r: Register, active: boolean): Observable<Register> {
    return this.api.post<Register>(
      `/registers/${r.id}/${active ? 'activate' : 'deactivate'}`,
      null,
      { version: r.version, ...OPTS },
    );
  }

  renameTerminal(t: Terminal, name: string): Observable<Terminal> {
    return this.api.patch<Terminal>(
      `/terminals/${t.id}`,
      { name },
      { version: t.version, ...OPTS },
    );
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
