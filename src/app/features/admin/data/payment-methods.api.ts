// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { CreatePaymentMethodRequest, PaymentMethod, UpdatePaymentMethodRequest } from './models';

const OPTS = { skipErrorToast: true };

@Injectable({ providedIn: 'root' })
export class PaymentMethodsApi {
  private readonly api = inject(ApiClient);

  /** Without `active` the list includes inactive methods (admin view). */
  list(): Observable<PaymentMethod[]> {
    return this.api
      .get<{ data: PaymentMethod[] }>('/payment-methods', OPTS)
      .pipe(map((r) => r.data));
  }

  create(body: CreatePaymentMethodRequest): Observable<PaymentMethod> {
    return this.api.post<PaymentMethod>('/payment-methods', body, OPTS);
  }

  update(id: string, body: UpdatePaymentMethodRequest, version: number): Observable<PaymentMethod> {
    return this.api.patch<PaymentMethod>(`/payment-methods/${id}`, body, { version, ...OPTS });
  }

  delete(id: string): Observable<void> {
    return this.api.delete<void>(`/payment-methods/${id}`, OPTS);
  }
}
