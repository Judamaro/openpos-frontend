// SPDX-License-Identifier: AGPL-3.0-or-later
import { HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import {
  CashMovement,
  CashSession,
  DeclareRequest,
  DeclareResult,
  Denomination,
  OpenSessionRequest,
  PaymentMethod,
  RecordMovementRequest,
  RegisterOption,
  ZReport,
} from './models';

const QUIET = { skipErrorToast: true };

/**
 * Cash endpoints (CAJ-01..04). Mutations that create something take the Idempotency-Key from the caller
 * (a `SubmitAttempt`) so an override retry re-sends the same key. start-closing/declare/close/cancel-closing take
 * no If-Match in the backend (they are serialized with a row lock), so no version is sent.
 */
@Injectable({ providedIn: 'root' })
export class CashApi {
  private readonly api = inject(ApiClient);

  /** `current-session` is handled by `CurrentCashSessionStore` (404 carries the suggested float). */
  session(id: string): Observable<CashSession> {
    return this.api.get<CashSession>(`/cash-sessions/${id}`, QUIET);
  }

  openSession(body: OpenSessionRequest, key: string): Observable<CashSession> {
    return this.api.post<CashSession>('/cash-sessions', body, { idempotencyKey: key, ...QUIET });
  }

  startClosing(id: string): Observable<CashSession> {
    return this.api.post<CashSession>(`/cash-sessions/${id}/start-closing`, null, QUIET);
  }

  cancelClosing(id: string): Observable<CashSession> {
    return this.api.post<CashSession>(`/cash-sessions/${id}/cancel-closing`, null, QUIET);
  }

  declare(id: string, body: DeclareRequest): Observable<DeclareResult> {
    return this.api.post<DeclareResult>(`/cash-sessions/${id}/declare`, body, QUIET);
  }

  /** Beyond the tolerance it needs a note and `cash.difference.approve` (`X-Override-Token`). */
  close(id: string, note: string | null, overrideToken?: string): Observable<CashSession> {
    return this.api.post<CashSession>(
      `/cash-sessions/${id}/close`,
      { note },
      { overrideToken, ...QUIET },
    );
  }

  movements(sessionId: string): Observable<CashMovement[]> {
    return this.api
      .get<{ data: CashMovement[] }>(`/cash-sessions/${sessionId}/movements`, QUIET)
      .pipe(map((r) => r.data));
  }

  recordMovement(
    sessionId: string,
    body: RecordMovementRequest,
    key: string,
    overrideToken?: string,
  ): Observable<CashMovement> {
    return this.api.post<CashMovement>(`/cash-sessions/${sessionId}/movements`, body, {
      idempotencyKey: key,
      overrideToken,
      ...QUIET,
    });
  }

  reverseMovement(
    id: string,
    note: string | null,
    key: string,
    overrideToken?: string,
  ): Observable<CashMovement> {
    return this.api.post<CashMovement>(
      `/cash-movements/${id}/reverse`,
      { note },
      { idempotencyKey: key, overrideToken, ...QUIET },
    );
  }

  zReport(sessionId: string): Observable<ZReport> {
    return this.api.get<ZReport>(`/cash-sessions/${sessionId}/z-report`, QUIET);
  }

  zReportPdf(sessionId: string): Observable<HttpResponse<Blob>> {
    return this.api.getBlob(`/cash-sessions/${sessionId}/z-report`, {
      headers: { Accept: 'application/pdf' },
      ...QUIET,
    });
  }

  denominations(currency: string): Observable<Denomination[]> {
    return this.api
      .get<{ data: Denomination[] }>(`/currencies/${currency}/denominations`, QUIET)
      .pipe(map((r) => r.data));
  }

  /** Active methods offered in the branch (the cash method is excluded by the caller). */
  paymentMethods(branchId: string | null): Observable<PaymentMethod[]> {
    return this.api
      .get<{ data: PaymentMethod[] }>('/payment-methods', {
        params: { active: true, branch_id: branchId },
        ...QUIET,
      })
      .pipe(map((r) => r.data));
  }

  /** Needs `settings.branches.manage` (admins choosing a register when there is no paired terminal). */
  registers(branchId: string | null): Observable<RegisterOption[]> {
    return this.api
      .get<{ data: RegisterOption[] }>('/registers', { params: { branch_id: branchId }, ...QUIET })
      .pipe(map((r) => r.data));
  }
}
