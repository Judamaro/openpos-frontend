// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { OverrideService } from '@core/override/override.service';
import { Sale, VoidSaleRequest } from '@shared/sales/sale.models';
import { SalesApi } from '@shared/sales/sales.api';
import { SubmitAttempt } from '@shared/util/submit-attempt';

/**
 * POS-06: voids a COMPLETED sale. `POST /sales/{id}/void` takes an Idempotency-Key but no If-Match.
 *
 * Authorization is the backend's: without `sales.void` it answers 403 FORBIDDEN (detail `sales.void`), above the
 * role's `max_void_amount` 403 VOID_AMOUNT_ABOVE_LIMIT; both are solved with a supervisor override token
 * (`X-Override-Token`, single use, 60 s, bound to `sales.void` and to the cashier it was issued to). The retry reuses
 * the SAME Idempotency-Key as the first request (the attempt), so it is one logical operation.
 * SESSION_CLOSED (sale of a closed session) is NOT override-able: the actor needs `sales.void.closed_session`.
 */
@Injectable({ providedIn: 'root' })
export class SaleVoidService {
  private readonly sales = inject(SalesApi);
  private readonly override = inject(OverrideService);

  /** One attempt per open dialog: kept while the outcome is unknown, renewed after a definite answer. */
  readonly attempt = new SubmitAttempt();

  async void(saleId: string, body: VoidSaleRequest): Promise<Sale> {
    const key = this.attempt.get().key;
    try {
      const sale = await firstValueFrom(
        this.override.run(
          (overrideToken) => this.sales.void(saleId, body, key, { overrideToken }),
          { permission: 'sales.void', context: { sale_id: saleId } },
        ),
      );
      this.attempt.reset();
      return sale;
    } catch (e) {
      this.attempt.failed(e);
      throw e;
    }
  }
}
